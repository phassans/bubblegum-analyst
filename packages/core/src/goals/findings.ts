import { and, asc, desc, eq, ne } from "drizzle-orm";
import { db, findings, goalEvents, goals, type Finding } from "../db";
import { isWatchFinding } from "./brief";
import { findingTitle, money } from "./card";
import { fingerprintOf, signalKey, type GoalEventDetail, type Investigation, type Signal } from "./types";

export interface FindingDetail {
  finding: Finding;
  title: string;
  run: { id: string; title: string; createdAt: Date } | null;
  /** The scanner signals (rules that fired) this finding explains. */
  signals: Signal[];
  /** What the planner asked the investigator to prove. */
  hypothesis: string | null;
  investigation: Investigation | null;
  /** The same problem in other runs (same fingerprint), newest first. */
  history: Pick<Finding, "id" | "goalId" | "createdAt" | "impactUsdPerYear" | "verdict" | "verdictReason" | "publishedAt">[];
}

/**
 * Everything behind one finding, for the finding page and the analyst: the rules that fired, the
 * hypothesis, the investigator's evidence and SQL, the critic's verdict, and the problem's history.
 */
export async function findingDetail(id: string): Promise<FindingDetail | null> {
  // A truncated or malformed link is "not found", not a Postgres error.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const finding = await db().query.findings.findFirst({ where: eq(findings.id, id) });
  if (!finding) return null;
  const [run, events, history] = await Promise.all([
    db().query.goals.findFirst({ where: eq(goals.id, finding.goalId) }),
    db().select().from(goalEvents).where(eq(goalEvents.goalId, finding.goalId)).orderBy(asc(goalEvents.createdAt)),
    db()
      .select({
        id: findings.id,
        goalId: findings.goalId,
        createdAt: findings.createdAt,
        impactUsdPerYear: findings.impactUsdPerYear,
        verdict: findings.verdict,
        verdictReason: findings.verdictReason,
        publishedAt: findings.publishedAt,
      })
      .from(findings)
      .where(and(eq(findings.fingerprint, finding.fingerprint), ne(findings.id, finding.id)))
      .orderBy(desc(findings.createdAt))
      .limit(10),
  ]);
  const details = events.map((e) => e.detail as GoalEventDetail);
  const keys = new Set(finding.signalKeys);
  const signals = details.flatMap((d) => (d.role === "scanner" ? d.signals : [])).filter((s) => keys.has(signalKey(s)));
  // Findings saved before the investigation was stored recover it from the run log, by fingerprint.
  const investigation =
    finding.investigation ??
    details.flatMap((d) => (d.role === "investigator" && d.status === "done" ? [d.investigation] : [])).find((i) => fingerprintOf(i) === finding.fingerprint) ??
    null;
  const workItems = details.flatMap((d) => (d.role === "planner" ? d.workItems : []));
  const hypothesis = investigation ? (workItems.find((w) => w.id === investigation.workItemId)?.question ?? null) : null;
  return {
    finding,
    title: findingTitle(finding),
    run: run ? { id: run.id, title: run.title, createdAt: run.createdAt } : null,
    signals,
    hypothesis,
    investigation,
    history,
  };
}

/** A compact brief of a finding for the analyst's instructions or a tool result (bounded size). */
export function findingBrief(detail: FindingDetail): string {
  const { finding, investigation } = detail;
  const feedback = finding.feedback ? `\nUser feedback: ${finding.feedback.replace("_", " ")}.` : "";
  const status = {
    open: "Open.",
    in_progress: "Working on it (the user is handling it).",
    resolved: `Resolved${finding.resolvedAt ? ` on ${finding.resolvedAt.toISOString().slice(0, 10)}` : ""}: ${finding.resolution ?? ""}`,
  }[finding.status];
  return [
    `Finding ${finding.id}: ${detail.title}`,
    `Property: ${finding.property}. Kind: ${finding.kind}. Impact: ${isWatchFinding(finding) ? "from the user's watch (the condition they asked about; no dollar figure)" : `about ${money(finding.impactUsdPerYear)} a year`} (${finding.confidence} confidence). Found ${finding.createdAt.toISOString().slice(0, 10)}${detail.run ? ` by "${detail.run.title}"` : ""}.\nStatus: ${status}${feedback}`,
    detail.signals.length ? `Rules that fired: ${detail.signals.map((s) => `${s.property} · ${s.description}`).join("; ")}` : "",
    detail.hypothesis ? `Hypothesis tested: ${detail.hypothesis}` : "",
    `What patrol reported:\n${finding.body}`,
    investigation ? `Investigator's evidence:\n${investigation.evidence.slice(0, 4000)}` : "",
    investigation?.sql.length
      ? `Investigator's SQL (re-run or adapt with run_sql):\n${investigation.sql
          .slice(0, 8)
          .map((q, i) => `-- query ${i + 1}\n${q}`)
          .join("\n")}`
      : "",
    finding.verdictReason ? `Critic: ${finding.verdict} (${finding.verdictReason})` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
