import { and, desc, eq, inArray, isNotNull, ne, or } from "drizzle-orm";
import { db, findings, goals, type Finding } from "../db";
import type { ScanCoverage } from "../rules";
import { recordEvent } from "./shared";

/**
 * Why a finding is resolved, or null while it is not: every scanner rule it explains was checked on the
 * current data and none fired. Findings with no rule behind them (free-text fingerprints) are never
 * auto-resolved, nor are rules this scan did not check (disabled, or their data is not loaded).
 */
export function clearedResolution(finding: Pick<Finding, "signalKeys">, fired: Set<string>, checked: ScanCoverage): string | null {
  if (finding.signalKeys.length === 0) return null;
  const seen = finding.signalKeys.map((key) => checked.get(key));
  if (seen.some((s) => !s) || finding.signalKeys.some((key) => fired.has(key))) return null;
  const latest = seen.map((s) => s!.period).sort().at(-1);
  const labels = [...new Set(seen.map((s) => s!.label))].join("; ");
  return `Back within the rule (${labels}) as of ${latest}.`;
}

/** Only problems sent this recently are announced when they clear; older ones are closed quietly. */
const ANNOUNCE_DAYS = 30;

/**
 * Close the loop, per problem (fingerprint), judged on its latest sent row:
 * - open problems whose rules stopped firing are resolved by patrol; the latest row, if sent within
 *   ANNOUNCE_DAYS, is announced by this run (resolvedInGoalId), older rows of the same problem are closed quietly;
 * - problems the user already resolved are marked as cleared by patrol (no announcement), so if they come
 *   back the novelty check reports them again.
 * Not useful problems are left alone: the user dismissed them.
 */
export async function resolveCleared(goalId: string, fired: Set<string>, checked: ScanCoverage, now = new Date()): Promise<Finding[]> {
  const rows = await db()
    .select()
    .from(findings)
    .where(and(eq(findings.verdict, "approved"), isNotNull(findings.publishedAt), or(ne(findings.status, "resolved"), eq(findings.resolvedBy, "user"))))
    .orderBy(desc(findings.publishedAt));
  const byProblem = new Map<string, Finding[]>();
  for (const f of rows) byProblem.set(f.fingerprint, [...(byProblem.get(f.fingerprint) ?? []), f]);

  const announced: Finding[] = [];
  for (const group of byProblem.values()) {
    const latest = group[0]!;
    if (group.some((f) => f.feedback === "not_useful")) continue;
    const resolution = clearedResolution(latest, fired, checked);
    if (!resolution) continue;
    const resolvedAt = now;
    for (const f of group) {
      if (f.status === "resolved") {
        // The user closed it and the data now agrees: a comeback is news again.
        await db()
          .update(findings)
          .set({ resolvedBy: "patrol", resolution: `Marked resolved by you; patrol confirmed: ${resolution}` })
          .where(and(eq(findings.id, f.id), eq(findings.resolvedBy, "user")));
        continue;
      }
      const announce = f.id === latest.id && now.getTime() - f.publishedAt!.getTime() < ANNOUNCE_DAYS * 86_400_000;
      const [row] = await db()
        .update(findings)
        .set({ status: "resolved", resolvedAt, resolvedBy: "patrol", resolution, resolvedInGoalId: announce ? goalId : null })
        .where(and(eq(findings.id, f.id), ne(findings.status, "resolved")))
        .returning();
      if (row && announce) announced.push(row);
    }
  }
  if (announced.length > 0) {
    await recordEvent(goalId, {
      role: "system",
      message: `Resolved ${announced.length} earlier finding${announced.length === 1 ? "" : "s"}: their rules no longer fire on the latest data (${announced.map((f) => f.headline).join("; ")}).`,
    });
  }
  return announced;
}

/**
 * Resolutions a failed or cancelled run never got to announce: this run takes them over, so a problem
 * clearing up is never announced zero times (or twice: each row is claimed by exactly one run).
 */
export async function claimUnannounced(goalId: string): Promise<void> {
  const orphaned = await db()
    .select({ id: findings.id })
    .from(findings)
    .innerJoin(goals, eq(goals.id, findings.resolvedInGoalId))
    .where(and(eq(findings.resolvedBy, "patrol"), inArray(goals.status, ["failed", "cancelled"])));
  if (orphaned.length === 0) return;
  await db().update(findings).set({ resolvedInGoalId: goalId }).where(inArray(findings.id, orphaned.map((f) => f.id)));
}
