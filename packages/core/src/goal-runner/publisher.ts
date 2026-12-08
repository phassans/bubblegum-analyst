import { and, eq, gt, inArray, isNull, ne, or } from "drizzle-orm";
import { db, findings, goals, type Finding, type Goal } from "../db";
import { deliver, getDestination } from "../delivery";
import { findingTitle, impactText, patrolCard, patrolSummary, patrolTitle, pushSelection, rankFindings } from "../goals/card";

export { rankFindings };
import { claimUnannounced } from "./resolver";
import { isCancelled, recordEvent } from "./shared";

/** At most this many findings per push (and as many watch hits); the rest wait for the next digest. */
export const MAX_FINDINGS_PER_PUSH = 3;
/** Approved findings held back by the push limit are sent by a later run within this many days. */
const HELD_DAYS = 7;

/**
 * The publisher is plain code: the critic decides what is true and worth saying; the publisher
 * decides what goes out, in what order and form, sends it once, and records it.
 */
export async function publishFindings(goal: Goal, nothingNew = "No new material findings this cycle."): Promise<void> {
  if (await isCancelled(goal.id)) return;
  // Earlier findings this run saw clear up (resolver), plus any a failed or cancelled run never announced: once, here.
  await claimUnannounced(goal.id);
  const resolved = await db().select().from(findings).where(eq(findings.resolvedInGoalId, goal.id));
  // From the table, not the critic's return value: after a retry this is the one current row per problem.
  // Plus findings earlier runs approved but held back (over the per-push limit): "held for the next digest" means
  // this one. Only recent, still open and not dismissed; deduped against this run's by fingerprint below.
  const heldSince = new Date(Date.now() - HELD_DAYS * 86_400_000);
  const approved = await db()
    .select()
    .from(findings)
    .where(
      and(
        eq(findings.verdict, "approved"),
        or(
          eq(findings.goalId, goal.id),
          and(isNull(findings.publishedAt), gt(findings.createdAt, heldSince), ne(findings.status, "resolved"), isNull(findings.feedback)),
        ),
      ),
    );
  const { kept: ranked, duplicates } = dedupeWithinRun(rankFindings(approved));
  if (duplicates.length > 0) {
    await db()
      .update(findings)
      .set({ verdict: "suppressed", verdictReason: "Same problem as a higher-ranked finding in this run." })
      .where(
        inArray(
          findings.id,
          duplicates.map((f) => f.id),
        ),
      );
  }
  const sending = pushSelection(ranked, MAX_FINDINGS_PER_PUSH);
  const held = ranked.length - sending.length;
  if (sending.length === 0 && resolved.length === 0) {
    await finish(goal, nothingNew);
    await recordEvent(goal.id, {
      role: "publisher",
      summary: nothingNew === "No new material findings this cycle." ? "Nothing new and material to push." : nothingNew,
      delivered: 0,
      held: 0,
    });
    return;
  }

  // Markdown for the web inbox and the run's record; Teams gets the same content as a card with buttons.
  const body = [
    sending.length > 0 ? patrolSummary(sending) : "",
    ...sending.map((f, i) => `### ${i + 1}. ${findingTitle(f)}\n_${impactText(f)} · ${f.confidence} confidence · checked by the critic_\n\n${f.body}`),
    held > 0 ? `_${held} more finding${held === 1 ? "" : "s"} held for the next digest._` : "",
    resolved.length > 0 ? `### Resolved since last time\n${resolved.map((f) => `- ✓ ${findingTitle(f)}: ${f.resolution}`).join("\n")}` : "",
    sending.length > 0 ? `_Mark them Useful, Not useful or Snooze on the Patrol page (or with the buttons in Teams)._` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const destination = await getDestination(goal.destinationId);
  await deliver(destination, {
    title: patrolTitle(sending.length, resolved.length),
    body,
    card: patrolCard(sending, held, resolved),
    goalId: goal.id,
    idempotencyKey: `${goal.id}:publish`,
  });
  if (sending.length > 0)
    await db()
      .update(findings)
      .set({ publishedAt: new Date() })
      .where(
        inArray(
          findings.id,
          sending.map((f) => f.id),
        ),
      );
  await finish(goal, body);
  const where = destination.kind === "web" ? "the web inbox" : destination.kind === "teams" ? "Teams" : destination.address;
  const what = [sending.length > 0 ? `${sending.length} finding(s)` : "", resolved.length > 0 ? `${resolved.length} resolved` : ""]
    .filter(Boolean)
    .join(" and ");
  await recordEvent(goal.id, { role: "publisher", summary: `Sent ${what} to ${where}.`, delivered: sending.length, held });
}

/** A task's report, delivered once to where the user asked. */
export async function publishReport(goal: Goal, report: string): Promise<void> {
  if (await isCancelled(goal.id)) return;
  const destination = await getDestination(goal.destinationId);
  await deliver(destination, { title: goal.title, body: report, goalId: goal.id, idempotencyKey: `${goal.id}:report` });
  await finish(goal, report);
  await recordEvent(goal.id, {
    role: "publisher",
    summary: `Report sent to ${destination.kind === "web" ? "the web inbox" : destination.kind === "teams" ? "Teams" : destination.address}.`,
    delivered: 1,
    held: 0,
  });
}

/**
 * Two findings in one run that share a scanner signal are the same problem seen twice (the planner can
 * overlap hypotheses). Keep the higher-ranked one so a digest never counts a problem's dollars twice.
 */
export function dedupeWithinRun(ranked: Finding[]): { kept: Finding[]; duplicates: Finding[] } {
  const seen = new Set<string>();
  const kept: Finding[] = [];
  const duplicates: Finding[] = [];
  for (const f of ranked) {
    const keys = [f.fingerprint, ...f.signalKeys];
    if (keys.some((k) => seen.has(k))) duplicates.push(f);
    else {
      kept.push(f);
      keys.forEach((k) => seen.add(k));
    }
  }
  return { kept, duplicates };
}

async function finish(goal: Goal, result: string) {
  await db().update(goals).set({ result }).where(eq(goals.id, goal.id));
}
