/** Shared vocabulary of the goal engine (patrol and tasks). */

export type GoalKind = "patrol" | "task";
export type GoalStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type FindingVerdict = "approved" | "rejected" | "suppressed";
export type FindingFeedback = "useful" | "not_useful" | "snoozed";
/** Where a finding stands: open, being handled, or resolved (by the user, or by patrol when its rule stops firing). */
export type FindingStatus = "open" | "in_progress" | "resolved";
export type ResolvedBy = "user" | "patrol";

/** A rule that fired in the scanner: a symptom, not yet a finding. */
export interface Signal {
  rule: string;
  property: string;
  /** What moved, e.g. "Vacancy" or "Repairs & Maintenance". */
  subject: string;
  /** One line a person can read: "Vacancy 4.2% → 9.2% (+5.0 pts vs previous rent roll)". */
  description: string;
  value: number;
  baseline: number;
  severity: "high" | "medium";
}

/** One unit of work for an investigator: a hypothesis (patrol) or a sub-question (task). */
export interface WorkItem {
  id: string;
  /** What to prove or answer, in one or two sentences. */
  question: string;
  /** Why the planner chose it, e.g. which signals it explains. */
  rationale: string;
  property?: string;
  /** Patrol: key of the scanner signal this mainly explains. Stable across runs, so it anchors the fingerprint. */
  signal?: string;
  /** Patrol: keys of every signal it explains (includes `signal`). Novelty matches on any overlap. */
  signals?: string[];
}

/** Deterministic key for a signal: rule|property|subject, lower-cased. */
export const signalKey = (s: Pick<Signal, "rule" | "property" | "subject">) =>
  [s.rule, s.property, s.subject].map((part) => part.trim().toLowerCase()).join("|");

/**
 * "Have we told them this already?" A patrol finding is keyed by the scanner signal it explains,
 * which code computes identically every run. Free text the model writes (the subject) varies between
 * runs, so it is only the fallback for findings no signal anchors.
 */
export const fingerprintOf = (i: Pick<Investigation, "kind" | "property" | "subject" | "signal">) =>
  i.signal ? `signal|${i.signal}` : [i.kind, i.property, i.subject].map((part) => part.trim().toLowerCase().replace(/\s+/g, " ")).join("|");

export const FINDING_KINDS = [
  "slow_turns",
  "vacancy",
  "delinquency",
  "loss_to_lease",
  "expense_spike",
  "expirations",
  "revenue",
  "other",
] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];

/** What an investigator returns. */
export interface Investigation {
  workItemId: string;
  outcome: "confirmed" | "rejected" | "inconclusive" | "answered";
  /** One-line result. */
  headline: string;
  /** Markdown with the evidence: numbers, small tables, the limits of the data. */
  evidence: string;
  kind: FindingKind;
  property: string;
  /** Narrows the fingerprint, e.g. "2BR floor 1" or "Repairs & Maintenance". */
  subject: string;
  impactUsdPerYear: number;
  confidence: "high" | "medium" | "low";
  sql: string[];
  /** Copied from the work item: the scanner signals this explains. */
  signal?: string;
  signals?: string[];
}

/** Each entry in the progress log, by role. */
export type GoalEventDetail =
  | { role: "scanner"; signals: Signal[] }
  | { role: "planner"; summary: string; workItems: WorkItem[] }
  | { role: "investigator"; workItemId: string; status: "started" }
  | { role: "investigator"; workItemId: string; status: "step"; note: string }
  | { role: "investigator"; workItemId: string; status: "done"; investigation: Investigation }
  | { role: "critic"; findingHeadline: string; verdict: FindingVerdict; reason: string }
  | { role: "writer"; summary: string }
  | { role: "publisher"; summary: string; delivered: number; held: number }
  | { role: "system"; message: string };
