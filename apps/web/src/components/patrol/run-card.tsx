"use client";

import { AlertTriangle, CheckCircle2, Loader2, Square, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { timeAgo } from "@/lib/format";
import { money, stageOf } from "@/lib/goals";
import { GOAL_KINDS } from "@/lib/schedule-kinds";
import type { GoalJson } from "@/lib/types";
import { cn } from "@/lib/utils";

/** One run as a compact row in the runs list: what it was, where it got to, what it found. */
export function RunCard({ goal, onOpen, selected = false }: { goal: GoalJson; onOpen: () => void; selected?: boolean }) {
  const kind = GOAL_KINDS[goal.kind];
  const Icon = kind.icon;
  const approved = goal.findings.filter((f) => f.verdict === "approved");
  const impact = approved.reduce((sum, f) => sum + f.impactUsdPerYear, 0);
  const dot = {
    running: "bg-primary animate-pulse",
    queued: "bg-primary animate-pulse",
    completed: "bg-emerald-500",
    failed: "bg-destructive",
    cancelled: "bg-muted-foreground/40",
  }[goal.status];
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-current={selected ? "true" : undefined}
        className={cn("relative flex w-full items-start gap-3 px-3.5 py-3 text-left transition-colors hover:bg-muted/50", selected && "bg-primary/5 hover:bg-primary/5")}
      >
        {selected && <span className="absolute inset-y-0 left-0 w-0.5 bg-primary" aria-hidden />}
        <span className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md border bg-background", selected ? "text-primary" : "text-muted-foreground")}>
          <Icon className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className={cn("truncate text-sm", selected ? "font-semibold" : "font-medium")}>{goal.title}</p>
            <span className={cn("ml-auto size-2 shrink-0 rounded-full", dot)} title={goal.status} />
          </div>
          <p className={cn("mt-0.5 truncate text-xs", goal.status === "failed" ? "text-destructive" : "text-muted-foreground")}>{stageOf(goal)}</p>
          <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground/80">
            <span>{kind.label}</span>
            <span aria-hidden>·</span>
            <span>{timeAgo(goal.createdAt)}</span>
            {goal.costUsd > 0 && (
              <>
                <span aria-hidden>·</span>
                <span className="tabular-nums">${goal.costUsd.toFixed(2)}</span>
              </>
            )}
            {approved.length > 0 && (
              <span className="ml-auto shrink-0 font-medium tabular-nums text-foreground">
                {approved.length} · {money(impact)}/yr
              </span>
            )}
          </p>
        </div>
      </button>
    </li>
  );
}

export function StatusBadge({ status }: { status: GoalJson["status"] }) {
  if (status === "running" || status === "queued") {
    return (
      <Badge variant="secondary" className="shrink-0 gap-1 font-normal text-primary">
        <Loader2 className="size-3 animate-spin" />
        {status === "queued" ? "Queued" : "Running"}
      </Badge>
    );
  }
  if (status === "completed") {
    return (
      <Badge variant="secondary" className="shrink-0 gap-1 font-normal text-emerald-700">
        <CheckCircle2 className="size-3" />
        Done
      </Badge>
    );
  }
  if (status === "failed") {
    return (
      <Badge variant="destructive" className="shrink-0 gap-1 font-normal">
        <AlertTriangle className="size-3" />
        Failed
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="shrink-0 gap-1 font-normal">
      {status === "cancelled" ? <Square className="size-3" /> : <XCircle className="size-3" />}
      Cancelled
    </Badge>
  );
}
