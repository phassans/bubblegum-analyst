import { generateText } from "ai";
import { eq } from "drizzle-orm";
import { catalog } from "../catalog";
import { env } from "../config";
import { db, schedules, type Schedule } from "../db";
import { deliver, getDestination } from "../delivery";
import { toMarkdownTable } from "../format";
import type { QueryResult } from "../query";
import type { AlertCondition, ScheduleAction } from "./types";

export interface RunContext {
  /** Identifies this firing; makes delivery idempotent across activity retries. */
  runId: string;
  manual?: boolean;
}

/** What one firing produced. `message` is undefined when there is nothing to say (alert still OK). */
interface RunOutcome {
  message?: { title: string; body: string };
  alertState?: Schedule["alertState"];
}

/**
 * Execute one firing of a schedule. Called by the Temporal activity, so it must be
 * safe to retry: the only side effects are an idempotent delivery and a state update.
 */
export async function runSchedule(scheduleId: string, context: RunContext): Promise<{ delivered: boolean }> {
  const schedule = await db().query.schedules.findFirst({ where: eq(schedules.id, scheduleId) });
  if (!schedule || schedule.status !== "active") return { delivered: false };

  const outcome = await produce(schedule, schedule.action, context);
  if (outcome.message) {
    const destination = await getDestination(schedule.destinationId);
    await deliver(destination, {
      ...outcome.message,
      scheduleId: schedule.id,
      idempotencyKey: `${schedule.id}:${context.runId}`,
    });
  }

  await db()
    .update(schedules)
    .set({
      lastRunAt: new Date(),
      lastError: null,
      alertState: outcome.alertState ?? schedule.alertState,
      status: schedule.cadence.type === "once" && !context.manual ? "completed" : schedule.status,
    })
    .where(eq(schedules.id, schedule.id));
  return { delivered: Boolean(outcome.message) };
}

/**
 * Record a run that failed after every retry, so it does not look pending forever.
 * A one-off is finished either way ("failed"); a recurring schedule stays active and will try again next time.
 */
export async function recordRunFailure(scheduleId: string, context: RunContext, reason: string): Promise<void> {
  const schedule = await db().query.schedules.findFirst({ where: eq(schedules.id, scheduleId) });
  if (!schedule || schedule.status !== "active") return;
  await db()
    .update(schedules)
    .set({
      lastRunAt: new Date(),
      lastError: reason.slice(0, 500),
      status: schedule.cadence.type === "once" && !context.manual ? "failed" : schedule.status,
    })
    .where(eq(schedules.id, schedule.id));
}

async function produce(schedule: Schedule, action: ScheduleAction, context: RunContext): Promise<RunOutcome> {
  switch (action.type) {
    case "message":
      return { message: { title: schedule.title, body: action.text } };

    case "report": {
      const result = await catalog.withDatabase((database) => database.query(action.sql, { maxRows: 50 }), { forSql: action.sql });
      const summary = await narrate(action.question, result);
      return { message: { title: schedule.title, body: `${summary}\n\n${toMarkdownTable(result)}` } };
    }

    case "alert": {
      const result = await catalog.withDatabase((database) => database.query(action.sql, { maxRows: 1 }), { forSql: action.sql });
      const value = firstNumber(result);
      const firing = value !== undefined && compare(value, action.condition);
      const nextState = firing ? "firing" : "ok";
      // Notify on the transition into firing (and always on a manual test run), never every tick.
      const shouldNotify = firing && (schedule.alertState === "ok" || context.manual);
      if (!shouldNotify) return { alertState: nextState };
      return {
        alertState: nextState,
        message: {
          title: `Alert: ${schedule.title}`,
          body: `${action.question}\n\nCurrent value **${value}** is ${action.condition.op} ${action.condition.threshold}.`,
        },
      };
    }
  }
}

function compare(value: number, { op, threshold }: AlertCondition): boolean {
  switch (op) {
    case ">":
      return value > threshold;
    case ">=":
      return value >= threshold;
    case "<":
      return value < threshold;
    case "<=":
      return value <= threshold;
  }
}

function firstNumber(result: QueryResult): number | undefined {
  const row = result.rows[0];
  if (!row) return undefined;
  const value = Object.values(row).find((v) => typeof v === "number");
  return typeof value === "number" ? value : undefined;
}

/** Two-sentence lead for a scheduled report, written by the small model from the actual rows. */
async function narrate(question: string, result: QueryResult): Promise<string> {
  try {
    const { text } = await generateText({
      model: env().FAST_MODEL,
      maxRetries: 0, // Temporal owns retries
      instructions:
        "You write the opening of a scheduled analytics report for a multifamily asset manager. " +
        "Two sentences max. State the key numbers from the data exactly; do not invent anything.",
      prompt: `Report request: ${question}\n\nData (JSON):\n${JSON.stringify(result.rows.slice(0, 30))}`,
    });
    return text.trim();
  } catch (error) {
    // The data table is the report; the summary is a nicety, so degrade rather than fail the run.
    console.warn("Report narration failed:", error);
    return `Scheduled report: ${question}`;
  }
}
