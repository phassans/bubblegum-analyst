"use client";

import Link from "next/link";
import { useEffect } from "react";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { FindingJson, GoalJson } from "@/lib/types";
import { EmptyHint } from "@/components/activity/schedule-list";
import { FindingCard } from "./run-detail";

/** Open findings across runs, largest first. Feedback here steers the next cycles. */
export function FindingsTab({
  highlight,
  findings,
  goals,
  onChange,
  onShowRun,
}: {
  /** A finding opened from a Teams card's Show me: scrolled to and outlined. */
  highlight?: string | null;
  findings: FindingJson[] | undefined;
  goals: GoalJson[] | undefined;
  onChange: () => void;
  onShowRun: (goalId: string) => void;
}) {
  const loaded = Boolean(findings);
  useEffect(() => {
    if (loaded && highlight) document.getElementById(`finding-${highlight}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [loaded, highlight]);
  if (!findings) return null;
  if (findings.length === 0) {
    return <EmptyHint>No open findings. Run patrol to scan the latest data; only new, material problems show up here.</EmptyHint>;
  }
  const missing = highlight && !findings.some((f) => f.id === highlight);
  const dismissed = (f: FindingJson) => f.feedback === "not_useful" || f.feedback === "snoozed";
  const ordered = [...findings].sort((a, b) => Number(dismissed(a)) - Number(dismissed(b)));
  return (
    <>
      {missing && (
        <p className="mb-3 rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          The finding you opened is no longer open: a later run re-checked it (its latest version is below) or it is more than 30 days old. Its full history is
          on the Runs tab.
        </p>
      )}
      <ul className="grid gap-3 lg:grid-cols-2">
        {ordered.map((f) => {
          const run = goals?.find((g) => g.id === f.goalId);
          return (
            <div
              key={f.id}
              id={`finding-${f.id}`}
              className={cn(dismissed(f) && "opacity-60", f.id === highlight && "rounded-xl ring-2 ring-primary ring-offset-2")}
            >
              <FindingCard finding={f} onChange={onChange} source={`Found ${formatDateTime(f.createdAt)}${run ? ` · ${run.title}` : ""}`} />
              <div className="mt-1 flex gap-3 px-1 text-[11px]">
                <Link href={`/patrol/findings/${f.id}`} className="font-medium text-primary hover:underline">
                  Open and ask about it →
                </Link>
                {run && (
                  <button type="button" onClick={() => onShowRun(run.id)} className="text-muted-foreground hover:text-foreground hover:underline">
                    The run that found it
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </ul>
    </>
  );
}
