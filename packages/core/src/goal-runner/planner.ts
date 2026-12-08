import { generateText, Output } from "ai";
import { z } from "zod";
import { env } from "../config";
import type { Finding, Goal } from "../db";
import { signalKey, type Signal, type WorkItem } from "../goals/types";
import { isWatchSignal } from "../rules";
import { addCost, costOf, DEFINITIONS, MAX_WORK_ITEMS, recordEvent } from "./shared";

const PlanSchema = z.object({
  summary: z.string().describe("Two sentences: what you will check and why, for the person following along"),
  workItems: z
    .array(
      z.object({
        question: z.string().describe("A hypothesis to prove or disprove (patrol) or a sub-question to answer (task), checkable with SQL"),
        rationale: z.string().describe("Why: which signals it explains, or which part of the goal it covers"),
        property: z.string().optional(),
        signals: z
          .array(z.number().int())
          .optional()
          .describe("Patrol only: the numbers of every signal this hypothesis explains, the main one (most dollar impact) first"),
      }),
    )
    .max(MAX_WORK_ITEMS),
});

/**
 * The planner (orchestrator). For patrol it turns symptoms into checkable suspicions, connecting
 * signals (vacancy up plus an R&M spike at one property suggests slow unit turns) and skipping
 * what users already heard or dismissed. For a task it splits the goal into parallel sub-questions.
 */
export async function plan(goal: Goal, input: { signals?: Signal[]; memory?: Finding[]; lastPlanned?: Map<string, number> }): Promise<WorkItem[]> {
  const all = input.signals ?? [];
  // Watch hits are planned in code (one work item per watch, below), so they can never crowd the
  // multifamily signals out of the planner's 4 slots, nor be merged with them.
  const signals = goal.kind === "patrol" ? all.filter((s) => !isWatchSignal(signalKey(s))) : all;
  const watchItems = (offset: number) => (goal.kind === "patrol" ? uncoveredWatches(all, [], input.memory ?? [], offset, new Date(), input.lastPlanned) : []);
  if (goal.kind === "patrol" && signals.length === 0) {
    const workItems = watchItems(0);
    const summary =
      workItems.length > 0
        ? `Checking ${workItems.length} watch${workItems.length === 1 ? "" : "es"} you set up in chat.`
        : "Only watch hits already reported or dismissed: nothing new to check.";
    await recordEvent(goal.id, { role: "planner", summary, workItems });
    return workItems;
  }
  const prompt =
    goal.kind === "patrol"
      ? `You are the planner of a portfolio patrol for a multifamily asset manager.

Signals the rule scanner found this cycle (symptoms, not conclusions):
${signals.map((s, i) => `${i + 1}. [${s.severity}] ${s.description}`).join("\n")}

What earlier cycles found and what users said (do not re-investigate snoozed or "not useful" items; an already-published finding only needs re-checking if its signal got clearly worse):
${memoryLines(input.memory ?? [])}

Propose at most ${MAX_WORK_ITEMS} hypotheses, most valuable first. Connect signals that share a cause at the same property into one hypothesis instead of one per signal. Each must be provable or disprovable with SQL over the rent_roll and t12 tables, and should lead to a dollar figure.

${DEFINITIONS}`
      : `You are the planner for a one-time analysis task from a multifamily asset manager.

Task: ${goal.goal}

Split it into at most ${MAX_WORK_ITEMS} independent sub-questions that can be answered in parallel with SQL over the uploaded rent_roll and t12 tables, and that together cover the task. A writer will combine the answers into one report.

${DEFINITIONS}`;

  const result = await generateText({
    model: env().CHAT_MODEL,
    output: Output.object({ schema: PlanSchema }),
    prompt,
    maxRetries: 1,
  });
  await addCost(goal.id, costOf(result));
  const workItems: WorkItem[] = result.output.workItems.slice(0, MAX_WORK_ITEMS).map(({ signals: numbers, ...w }, i) => {
    const keys = (numbers ?? [])
      .map((n) => signals[n - 1])
      .filter((s): s is Signal => Boolean(s))
      .map(signalKey);
    return { ...w, id: `H${i + 1}`, ...(keys.length > 0 ? { signal: keys[0], signals: [...new Set(keys)] } : {}) };
  });
  const watches = watchItems(workItems.length);
  workItems.push(...watches);
  const summary =
    watches.length > 0
      ? `${result.output.summary} Also checking ${watches.length} watch${watches.length === 1 ? "" : "es"} you set up in chat.`
      : result.output.summary;
  await recordEvent(goal.id, { role: "planner", summary, workItems });
  return workItems;
}

/** Extra hypotheses so no watch hit is dropped: the planner is capped and the user asked for these. */
const MAX_WATCH_ITEMS = 3;
const RECENT_DAYS = 30;

/**
 * Watch signals no planned hypothesis covers, one work item per watch. Skips hits the user dismissed or
 * snoozed, and ones already reported in the last 30 days and still open (the critic would hold them anyway).
 * Exported for tests.
 */
export function uncoveredWatches(
  signals: Signal[],
  planned: WorkItem[],
  memory: Finding[],
  offset: number,
  now = new Date(),
  lastPlanned: Map<string, number> = new Map(),
): WorkItem[] {
  const covered = new Set(planned.flatMap((w) => w.signals ?? []));
  const handled = new Set(
    memory
      .filter(
        (f) =>
          f.feedback === "not_useful" ||
          (f.feedback === "snoozed" && f.snoozedUntil && f.snoozedUntil > now) ||
          // Like the critic: a hit the user resolved that still fires is not news (data lags); one patrol saw clear is.
          (f.publishedAt && (f.status !== "resolved" || f.resolvedBy !== "patrol") && now.getTime() - f.publishedAt.getTime() < RECENT_DAYS * 86_400_000),
      )
      .flatMap((f) => f.signalKeys),
  );
  const byRule = new Map<string, Signal[]>();
  for (const s of signals) {
    const key = signalKey(s);
    if (!isWatchSignal(key) || covered.has(key) || handled.has(key)) continue;
    byRule.set(s.rule, [...(byRule.get(s.rule) ?? []), s]);
  }
  // Least recently checked first, so with more than MAX_WATCH_ITEMS firing they take turns across runs. "Checked"
  // counts every time a watch was planned, not only when it produced a finding: one whose hits keep being rejected
  // would otherwise stay "never checked" and crowd the others out.
  const lastChecked = (rule: string) =>
    Math.max(lastPlanned.get(rule) ?? 0, ...memory.filter((f) => f.signalKeys.some((k) => k.startsWith(`${rule}|`))).map((f) => f.createdAt.getTime()));
  const queue = [...byRule.entries()].sort(([a], [b]) => lastChecked(a) - lastChecked(b)).map(([, hits]) => hits);
  return queue.slice(0, MAX_WATCH_ITEMS).map((hits, i) => {
    const keys = hits.map(signalKey);
    const things = [...new Set(hits.map((s) => s.property))];
    return {
      id: `H${offset + i + 1}`,
      question: `The user's watch fired for ${things.slice(0, 5).join(", ")}${things.length > 5 ? ` and ${things.length - 5} more` : ""}. Confirm the condition holds and find why: ${hits
        .slice(0, 5)
        .map((s) => s.description)
        .join(" ")}`,
      rationale: "A watch the user set up in chat fired; every watch hit is checked.",
      ...(things.length === 1 ? { property: things[0] } : {}),
      signal: keys[0],
      signals: keys,
    };
  });
}

function memoryLines(memory: Finding[]): string {
  if (memory.length === 0) return "(nothing yet)";
  return memory
    .slice(0, 15)
    .map((f) => {
      const said = f.feedback === "snoozed" ? "SNOOZED" : f.feedback === "not_useful" ? "NOT USEFUL" : f.feedback === "useful" ? "useful" : "no feedback";
      return `- ${f.property}: ${f.headline} (${f.verdict}${f.publishedAt ? ", published" : ""}, ${said}, ${f.createdAt.toISOString().slice(0, 10)})`;
    })
    .join("\n");
}
