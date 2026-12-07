import { eq, inArray } from "drizzle-orm";
import { db, findings, goals, type Finding, type Goal } from "../db";
import { deliver, getDestination } from "../delivery";
import { recordEvent } from "./shared";

/** At most this many findings per push; the rest wait for the next digest. */
export const MAX_FINDINGS_PER_PUSH = 3;
const CONFIDENCE_WEIGHT = { high: 1, medium: 0.7, low: 0.4 } as const;

/**
 * The publisher is plain code: the critic decides what is true and worth saying; the publisher
 * decides what goes out, in what order and form, sends it once, and records it.
 */
export async function publishFindings(goal: Goal, approved: Finding[]): Promise<void> {
  const ranked = rankFindings(approved);
  const sending = ranked.slice(0, MAX_FINDINGS_PER_PUSH);
  const held = ranked.length - sending.length;
  if (sending.length === 0) {
    await finish(goal, "No new material findings this cycle.");
    await recordEvent(goal.id, { role: "publisher", summary: "Nothing new and material to push.", delivered: 0, held: 0 });
    return;
  }

  const total = sending.reduce((sum, f) => sum + f.impactUsdPerYear, 0);
  const body = [
    `Patrol checked the latest data and found **${sending.length} issue${sending.length === 1 ? "" : "s"}** worth about **${money(total)} a year** if nothing changes.`,
    ...sending.map((f, i) => `### ${i + 1}. ${f.property}: ${f.headline}\n_~${money(f.impactUsdPerYear)}/yr · ${f.confidence} confidence · checked by the critic_\n\n${f.body}`),
    held > 0 ? `_${held} smaller finding${held === 1 ? "" : "s"} held for the next digest._` : "",
    `_Reply here to ask about any of these, or mark them Useful, Not useful or Snooze in the web app's Goals tab._`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const destination = await getDestination(goal.destinationId);
  await deliver(destination, { title: `Patrol: ${sending.length} finding${sending.length === 1 ? "" : "s"} to review`, body, goalId: goal.id, idempotencyKey: `${goal.id}:publish` });
  await db().update(findings).set({ publishedAt: new Date() }).where(inArray(findings.id, sending.map((f) => f.id)));
  await finish(goal, body);
  await recordEvent(goal.id, { role: "publisher", summary: `Sent ${sending.length} finding(s) to ${destination.kind === "web" ? "the web inbox" : destination.kind === "teams" ? "Teams" : destination.address}.`, delivered: sending.length, held });
}

/** A task's report, delivered once to where the user asked. */
export async function publishReport(goal: Goal, report: string): Promise<void> {
  const destination = await getDestination(goal.destinationId);
  await deliver(destination, { title: goal.title, body: report, goalId: goal.id, idempotencyKey: `${goal.id}:report` });
  await finish(goal, report);
  await recordEvent(goal.id, { role: "publisher", summary: `Report sent to ${destination.kind === "web" ? "the web inbox" : destination.kind === "teams" ? "Teams" : destination.address}.`, delivered: 1, held: 0 });
}

/** Annual dollar impact x confidence. Exported for tests. */
export function rankFindings(approved: Finding[]): Finding[] {
  const score = (f: Finding) => f.impactUsdPerYear * CONFIDENCE_WEIGHT[f.confidence];
  return approved.filter((f) => f.verdict === "approved").sort((a, b) => score(b) - score(a));
}

async function finish(goal: Goal, result: string) {
  await db().update(goals).set({ result }).where(eq(goals.id, goal.id));
}

const money = (usd: number) => (usd >= 1000 ? `$${(usd / 1000).toFixed(usd >= 100_000 ? 0 : 1)}k` : `$${Math.round(usd)}`);
