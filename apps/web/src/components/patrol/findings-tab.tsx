"use client";

import { formatDateTime } from "@/lib/format";
import type { FindingJson, GoalJson } from "@/lib/types";
import { EmptyHint } from "@/components/activity/schedule-list";
import { FindingCard } from "./run-detail";

/** Open findings across runs, largest first. Feedback here steers the next cycles. */
export function FindingsTab({
  findings,
  goals,
  onChange,
  onShowRun,
}: {
  findings: FindingJson[] | undefined;
  goals: GoalJson[] | undefined;
  onChange: () => void;
  onShowRun: (goalId: string) => void;
}) {
  if (!findings) return null;
  if (findings.length === 0) {
    return <EmptyHint>No open findings. Run patrol to scan the latest data; only new, material problems show up here.</EmptyHint>;
  }
  const dismissed = (f: FindingJson) => f.feedback === "not_useful" || f.feedback === "snoozed";
  const ordered = [...findings].sort((a, b) => Number(dismissed(a)) - Number(dismissed(b)));
  return (
    <ul className="grid gap-3 lg:grid-cols-2">
      {ordered.map((f) => {
        const run = goals?.find((g) => g.id === f.goalId);
        return (
          <div key={f.id} className={dismissed(f) ? "opacity-60" : undefined}>
            <FindingCard finding={f} onChange={onChange} source={`Found ${formatDateTime(f.createdAt)}${run ? ` · ${run.title}` : ""}`} />
            {run && (
              <button type="button" onClick={() => onShowRun(run.id)} className="mt-1 px-1 text-[11px] text-primary hover:underline">
                See how patrol found this →
              </button>
            )}
          </div>
        );
      })}
    </ul>
  );
}
