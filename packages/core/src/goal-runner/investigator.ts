import { isStepCount, Output, ToolLoopAgent } from "ai";
import { z } from "zod";
import { env } from "../config";
import type { Goal } from "../db";
import { FINDING_KINDS, type Investigation, type WorkItem } from "../goals/types";
import { isWatchSignal } from "../rules";
import { analysisTools, budgetStop, DEFINITIONS, INVESTIGATOR_STEPS, recordEvent, WATCH_GUIDANCE } from "./shared";

const ResultSchema = z.object({
  hypothesisHeld: z.boolean().describe("Did the hypothesis, as worded, turn out true?"),
  problemFound: z
    .boolean()
    .describe("Is something costing money here, whatever its cause? True even when the hypothesis was wrong about the cause"),
  dataSufficient: z.boolean().describe("False only if the data cannot tell whether there is a problem at all"),
  headline: z.string().describe("One line with the key number, e.g. '6 floor-1 2BRs vacant 45+ days, about $8.7k a month'"),
  evidence: z.string().describe("Markdown: the numbers that prove it, a small table if useful, and the limits of the data. No speculation."),
  kind: z.enum(FINDING_KINDS),
  property: z.string().describe("Property name, or 'Portfolio'"),
  subject: z.string().describe("Narrow subject, e.g. '2BR floor 1' or 'Repairs & Maintenance'"),
  impactUsdPerYear: z.number().describe("Annualised dollar impact if nothing changes; 0 if none or not applicable"),
  confidence: z.enum(["high", "medium", "low"]),
});

/**
 * An investigator: one assignment, proved or disproved with SQL. Each query builds on the last,
 * and it stops when the evidence is enough or its step budget runs out. Investigators run in
 * parallel, one Temporal activity each.
 */
export async function investigate(goal: Goal, item: WorkItem): Promise<Investigation> {
  const sql: string[] = [];
  await recordEvent(goal.id, { role: "investigator", workItemId: item.id, status: "started" });
  const notes: Promise<void>[] = [];
  const watch = (item.signals ?? (item.signal ? [item.signal] : [])).some(isWatchSignal);
  const agent = new ToolLoopAgent({
    model: env().CHAT_MODEL,
    instructions: `You are an investigator for ${watch ? "a business user" : "a multifamily asset manager"}. ${
      goal.kind === "patrol" && watch
        ? `This assignment is a hit of a watch the user set up. Confirm with SQL that the condition really holds, then find why: the drivers behind it (which items, periods, people or categories), and what changed.
problemFound is true when the condition holds and is not a data quirk, even if the change looks like normal variance to you (say so in the evidence); false only when it is a quirk (partial period, duplicate or total rows) or no longer holds.
${WATCH_GUIDANCE}`
        : goal.kind === "patrol"
        ? `Test one hypothesis with SQL and put a dollar figure on the problem behind it.
The hypothesis is a starting point. Answer two questions separately: did the hypothesis hold, and is something costing money here? A wrong cause with a real cost (e.g. "pre-leases fell through" rather than "a wave of move-outs"; "broad-based delinquency" rather than "a few large balances") means hypothesisHeld false and problemFound true; describe the cause the data shows. A link the data cannot show is a limit to note in the evidence, not a reason to say no problem. problemFound is false only when nothing costly is happening or an innocent explanation (renovation, model units, an annual true-up that reverses) accounts for it.
impactUsdPerYear: computed with SQL using the dollar sizing method for the kind (below). Never 0 when problemFound is true. Never double count.`
        : "Answer one sub-question of a larger task with SQL. Set problemFound to whether the answer reveals a costly issue."
    }
Call describe_data once, then run_sql. Every number you state must come from a query. If the data cannot show something, say so instead of guessing.
${DEFINITIONS}`,
    tools: analysisTools(sql, (purpose) => notes.push(recordEvent(goal.id, { role: "investigator", workItemId: item.id, status: "step", note: purpose }))),
    output: Output.object({ schema: ResultSchema }),
    stopWhen: [isStepCount(INVESTIGATOR_STEPS), budgetStop(goal)],
    maxRetries: 1,
  });

  const result = await agent.generate({
    prompt: `${item.id}: ${item.question}\nWhy this was chosen: ${item.rationale}${item.property ? `\nProperty: ${item.property}` : ""}${
      goal.kind === "task" ? `\nThe overall task: ${goal.goal}` : ""
    }`,
  });
  await Promise.all(notes);
  const { hypothesisHeld: _held, problemFound, dataSufficient, ...rest } = result.output;
  const investigation: Investigation = {
    ...rest,
    outcome: goal.kind === "task" ? "answered" : !dataSufficient ? "inconclusive" : problemFound ? "confirmed" : "rejected",
    workItemId: item.id,
    sql,
    ...(item.signal ? { signal: item.signal, signals: item.signals ?? [item.signal] } : {}),
  };
  await recordEvent(goal.id, { role: "investigator", workItemId: item.id, status: "done", investigation });
  return investigation;
}
