import { NoOutputGeneratedError } from "ai";
import { and, eq, gt, ne } from "drizzle-orm";
import { db, goalEvents, goals } from "../db";
import { goalService } from "../goals";
import { signalKey, type GoalEventDetail, type GoalKind, type Investigation, type Signal, type WorkItem } from "../goals/types";
import { critique } from "./critic";
import { investigate } from "./investigator";
import { plan } from "./planner";
import { publishFindings, publishReport } from "./publisher";
import { effectiveRuleSet, scanWithCoverage } from "../rules";
import { resolveCleared } from "./resolver";
import { isCancelled, loadGoal, overBudget, recordEvent } from "./shared";
import { writeReport } from "./writer";

/**
 * One function per stage of a goal, each run as a Temporal activity by `goalWorkflow`.
 * Inputs and outputs are small and serialisable; everything else is read from Postgres.
 */

export async function beginGoal(goalId: string): Promise<GoalKind> {
  const [goal] = await db().update(goals).set({ status: "running" }).where(eq(goals.id, goalId)).returning();
  if (!goal) throw new Error(`Goal ${goalId} not found`);
  return goal.kind;
}

export async function scanStep(goalId: string): Promise<Signal[]> {
  const { signals, checked, errors } = await scanWithCoverage(await effectiveRuleSet());
  await recordEvent(goalId, { role: "scanner", signals });
  // A watch whose SQL no longer runs (its file was re-uploaded with other columns) is skipped, visibly.
  for (const error of errors) await recordEvent(goalId, { role: "system", message: `Skipped watch ${error.slice(0, 300)}` });
  // Earlier findings whose rules no longer fire are resolved now, and announced by this run's publisher.
  await resolveCleared(goalId, new Set(signals.map(signalKey)), checked);
  return signals;
}

export async function planStep(goalId: string, signals: Signal[]): Promise<WorkItem[]> {
  const goal = await loadGoal(goalId);
  if (goal.kind !== "patrol") return plan(goal, { signals, memory: [] });
  const [memory, lastPlanned] = await Promise.all([earlierFindings(goalId), watchesLastPlanned(goalId)]);
  return plan(goal, { signals, memory, lastPlanned });
}

/** Recent findings from other runs: a retried step must not mistake this run's own findings for old news. */
async function earlierFindings(goalId: string) {
  return (await goalService.recentFindings()).filter((f) => f.goalId !== goalId);
}

/** When each watch was last given to an investigator (from planner events), so firing watches take turns. */
async function watchesLastPlanned(goalId: string): Promise<Map<string, number>> {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const rows = await db()
    .select()
    .from(goalEvents)
    .where(and(gt(goalEvents.createdAt, since), ne(goalEvents.goalId, goalId)));
  const last = new Map<string, number>();
  for (const row of rows) {
    const detail = row.detail as GoalEventDetail;
    if (detail.role !== "planner") continue;
    for (const key of detail.workItems.flatMap((w) => w.signals ?? [])) {
      const rule = key.split("|")[0]!;
      last.set(rule, Math.max(last.get(rule) ?? 0, row.createdAt.getTime()));
    }
  }
  return last;
}

/** A budget overrun or a loop that ends without an answer becomes "inconclusive", not a failed cycle. */
/** A hypothesis that was not investigated to a conclusion (cancelled, over budget, out of steps, or failed). */
function skippedInvestigation(item: WorkItem, headline: string): Investigation {
  return {
    workItemId: item.id,
    outcome: "inconclusive",
    headline,
    evidence: "",
    kind: "other",
    property: item.property ?? "Portfolio",
    subject: item.question.slice(0, 60),
    impactUsdPerYear: 0,
    confidence: "low",
    sql: [],
    ...(item.signal ? { signal: item.signal, signals: item.signals ?? [item.signal] } : {}),
  };
}

/**
 * An investigator failed even after retries (e.g. the model provider errored): record it as unfinished so the
 * run goes on with the other hypotheses instead of losing their work. The critic never approves it.
 */
export async function investigationFailedStep(goalId: string, item: WorkItem, reason: string): Promise<Investigation> {
  const result = skippedInvestigation(item, `Could not finish: ${reason.slice(0, 200)}`);
  await recordEvent(goalId, { role: "investigator", workItemId: item.id, status: "done", investigation: result });
  return result;
}

export async function investigateStep(goalId: string, item: WorkItem): Promise<Investigation> {
  const goal = await loadGoal(goalId);
  const skipped = (headline: string) => skippedInvestigation(item, headline);
  if (goal.status === "cancelled") return skipped("Cancelled.");
  if (await overBudget(goal)) {
    const result = skipped("Skipped: the spend cap for this run was reached.");
    await recordEvent(goalId, { role: "investigator", workItemId: item.id, status: "done", investigation: result });
    return result;
  }
  try {
    return await investigate(goal, item);
  } catch (error) {
    if (!NoOutputGeneratedError.isInstance(error)) throw error;
    const result = skipped(
      (await isCancelled(goalId))
        ? "Cancelled."
        : (await overBudget(goal))
          ? "Stopped: the spend cap for this run was reached."
          : "Ran out of steps before reaching a conclusion.",
    );
    await recordEvent(goalId, { role: "investigator", workItemId: item.id, status: "done", investigation: result });
    return result;
  }
}

export async function critiqueAndPublishStep(goalId: string, investigations: Investigation[]): Promise<number> {
  const goal = await loadGoal(goalId);
  if (goal.status === "cancelled") return 0;
  const reviewed = await critique(goal, investigations, await earlierFindings(goalId));
  await publishFindings(goal);
  return reviewed.filter((f) => f.verdict === "approved").length;
}

export async function writeAndPublishStep(goalId: string, investigations: Investigation[]): Promise<void> {
  const goal = await loadGoal(goalId);
  if (goal.status === "cancelled") return;
  await publishReport(goal, await writeReport(goal, investigations));
}

/** Nothing to investigate; the publisher still announces anything this run resolved. */
export async function noSignalsStep(goalId: string): Promise<void> {
  await publishFindings(await loadGoal(goalId), "No rule fired: nothing to investigate this cycle.");
}

export async function completeGoal(goalId: string): Promise<void> {
  await db()
    .update(goals)
    .set({ status: "completed", finishedAt: new Date() })
    .where(and(eq(goals.id, goalId), ne(goals.status, "cancelled")));
}

export async function failGoal(goalId: string, reason: string): Promise<void> {
  await db()
    .update(goals)
    .set({ status: "failed", error: reason.slice(0, 500), finishedAt: new Date() })
    .where(eq(goals.id, goalId));
  await recordEvent(goalId, { role: "system", message: `Stopped: ${reason.slice(0, 300)}` });
}
