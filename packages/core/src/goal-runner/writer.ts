import { generateText } from "ai";
import { env } from "../config";
import type { Goal } from "../db";
import type { Investigation } from "../goals/types";
import { addCost, costOf, overBudget, recordEvent } from "./shared";

/** The writer: turns the investigators' answers into one report. It may only use their numbers. */
export async function writeReport(goal: Goal, investigations: Investigation[]): Promise<string> {
  if (await overBudget(goal)) {
    await recordEvent(goal.id, { role: "writer", summary: "Spend cap reached: delivering the analysts' answers without a written summary." });
    return investigations.map((i) => `## ${i.headline}\n\n${i.evidence || "_Not answered within the spend cap._"}`).join("\n\n");
  }
  const result = await generateText({
    model: env().CHAT_MODEL,
    maxRetries: 1,
    prompt: `Write a concise report for a multifamily asset manager.

Task: ${goal.goal}

Answers from the analysts (each computed with SQL):
${investigations.map((i) => `### ${i.workItemId}: ${i.headline}\n${i.evidence}`).join("\n\n")}

Rules:
- Use only numbers that appear above. Do not compute new ones or round them differently.
- Start with "## Summary" (3-5 bullets with the headline numbers), then one short section per topic with a small table where it helps, then "## Suggested next steps" (2-4 bullets).
- If an analyst could not answer something, say what data is missing.
- Markdown only, no preamble.`,
  });
  await addCost(goal.id, costOf(result));
  await recordEvent(goal.id, { role: "writer", summary: `Report written (${result.text.length.toLocaleString("en-US")} characters)` });
  return result.text;
}
