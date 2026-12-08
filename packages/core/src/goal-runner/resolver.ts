import { and, eq, isNotNull, ne } from "drizzle-orm";
import { db, findings, type Finding } from "../db";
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

/**
 * Close the loop: open findings that were sent, whose rules stopped firing, are marked resolved by patrol
 * in this run (which then announces them once). Not useful findings are left alone: the user dismissed them.
 */
export async function resolveCleared(goalId: string, fired: Set<string>, checked: ScanCoverage): Promise<Finding[]> {
  const candidates = await db()
    .select()
    .from(findings)
    .where(and(eq(findings.verdict, "approved"), isNotNull(findings.publishedAt), ne(findings.status, "resolved")));
  const resolved: Finding[] = [];
  for (const f of candidates) {
    if (f.feedback === "not_useful") continue;
    const resolution = clearedResolution(f, fired, checked);
    if (!resolution) continue;
    const [row] = await db()
      .update(findings)
      .set({ status: "resolved", resolvedAt: new Date(), resolvedBy: "patrol", resolution, resolvedInGoalId: goalId })
      .where(and(eq(findings.id, f.id), ne(findings.status, "resolved")))
      .returning();
    if (row) resolved.push(row);
  }
  if (resolved.length > 0) {
    await recordEvent(goalId, {
      role: "system",
      message: `Resolved ${resolved.length} earlier finding${resolved.length === 1 ? "" : "s"}: their rules no longer fire on the latest data (${resolved.map((f) => f.headline).join("; ")}).`,
    });
  }
  return resolved;
}
