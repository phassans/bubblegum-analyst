"use client";

import { CheckCircle2 } from "lucide-react";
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
  // Open first (being worked on, then the rest), dismissed last; resolved ones go in their own list below.
  const rank = (f: FindingJson) => (dismissed(f) ? 2 : f.status === "in_progress" ? 0 : 1);
  const ordered = findings.filter((f) => f.status !== "resolved").sort((a, b) => rank(a) - rank(b));
  const resolved = findings.filter((f) => f.status === "resolved");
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
      {ordered.length === 0 && <EmptyHint>Nothing open: every recent finding is resolved.</EmptyHint>}
      {resolved.length > 0 && (
        <section className="mt-8">
          <h3 className="mb-2 text-sm font-semibold">Resolved</h3>
          <ul className="divide-y rounded-lg border">
            {resolved.map((f) => (
              <li key={f.id} id={`finding-${f.id}`} className={cn("flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2 text-xs", f.id === highlight && "bg-primary/5")}>
                <CheckCircle2 className="size-3.5 shrink-0 self-center text-emerald-600" />
                <Link href={`/patrol/findings/${f.id}`} className="min-w-0 flex-1 font-medium hover:underline">
                  {f.headline.toLowerCase().startsWith(f.property.toLowerCase()) ? f.headline : `${f.property}: ${f.headline}`}
                </Link>
                <span className="text-muted-foreground">
                  {f.resolvedBy === "patrol" ? "by patrol" : "by you"}
                  {f.resolvedAt ? `, ${formatDateTime(f.resolvedAt)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
