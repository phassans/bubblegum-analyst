import { generateText, Output } from "ai";
import { z } from "zod";
import { env } from "../config";
import type { Finding, Goal } from "../db";
import { signalKey, type Signal, type WorkItem } from "../goals/types";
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
export async function plan(goal: Goal, input: { signals?: Signal[]; memory?: Finding[] }): Promise<WorkItem[]> {
  const prompt =
    goal.kind === "patrol"
      ? `You are the planner of a portfolio patrol for a multifamily asset manager.

Signals the rule scanner found this cycle (symptoms, not conclusions):
${(input.signals ?? []).map((s, i) => `${i + 1}. [${s.severity}] ${s.description}`).join("\n")}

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
  const signals = input.signals ?? [];
  const workItems: WorkItem[] = result.output.workItems.slice(0, MAX_WORK_ITEMS).map(({ signals: numbers, ...w }, i) => {
    const keys = (numbers ?? []).map((n) => signals[n - 1]).filter((s): s is Signal => Boolean(s)).map(signalKey);
    return { ...w, id: `H${i + 1}`, ...(keys.length > 0 ? { signal: keys[0], signals: [...new Set(keys)] } : {}) };
  });
  await recordEvent(goal.id, { role: "planner", summary: result.output.summary, workItems });
  return workItems;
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
