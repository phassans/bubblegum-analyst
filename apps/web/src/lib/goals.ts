import type { GoalEventDetail, Investigation, Signal, WorkItem } from "@bubblegum/core/goals";
import type { GoalJson } from "./types";

/** The progress log, folded into what the UI shows: one entry per role, investigators by work item. */
export interface GoalProgress {
  signals: Signal[] | null;
  plan: { summary: string; workItems: WorkItem[] } | null;
  investigators: Map<string, { notes: string[]; result?: Investigation }>;
  critic: { headline: string; verdict: "approved" | "rejected" | "suppressed"; reason: string }[];
  writer: string | null;
  publisher: string | null;
  system: string[];
}

export function progressOf(goal: GoalJson): GoalProgress {
  const progress: GoalProgress = { signals: null, plan: null, investigators: new Map(), critic: [], writer: null, publisher: null, system: [] };
  for (const { detail } of goal.events) {
    const d = detail as GoalEventDetail;
    switch (d.role) {
      case "scanner":
        progress.signals = d.signals;
        break;
      case "planner":
        progress.plan = { summary: d.summary, workItems: d.workItems };
        for (const w of d.workItems) progress.investigators.set(w.id, { notes: [] });
        break;
      case "investigator": {
        const entry = progress.investigators.get(d.workItemId) ?? { notes: [] };
        if (d.status === "step") entry.notes.push(d.note);
        if (d.status === "done") entry.result = d.investigation;
        progress.investigators.set(d.workItemId, entry);
        break;
      }
      case "critic":
        progress.critic.push({ headline: d.findingHeadline, verdict: d.verdict, reason: d.reason });
        break;
      case "writer":
        progress.writer = d.summary;
        break;
      case "publisher":
        progress.publisher = d.summary;
        break;
      case "system":
        progress.system.push(d.message);
        break;
    }
  }
  return progress;
}

/** One line for a card: where the run is now. */
export function stageOf(goal: GoalJson): string {
  if (goal.status === "failed") return goal.error ?? "Failed";
  if (goal.status === "cancelled") return "Cancelled";
  const p = progressOf(goal);
  if (p.publisher) return p.publisher;
  if (goal.status === "queued") return "Waiting for the worker…";
  if (p.critic.length > 0) return `Critic checked ${p.critic.length} finding${p.critic.length === 1 ? "" : "s"}…`;
  if (p.writer) return "Writing the report…";
  if (p.plan) {
    const done = [...p.investigators.values()].filter((i) => i.result).length;
    if (done === p.plan.workItems.length) return goal.kind === "patrol" ? "Critic is checking the findings…" : "Writing the report…";
    return `Investigating: ${done} of ${p.plan.workItems.length} done`;
  }
  if (p.signals) return `${p.signals.length} rule${p.signals.length === 1 ? "" : "s"} fired; planning hypotheses…`;
  return goal.kind === "patrol" ? "Scanning the latest data…" : "Planning…";
}

export const money = (usd: number) =>
  usd >= 1000 ? `$${(usd / 1000).toFixed(usd >= 100_000 ? 0 : 1)}k` : `$${Math.round(usd).toLocaleString("en-US")}`;
