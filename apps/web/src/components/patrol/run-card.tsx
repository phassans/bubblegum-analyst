"use client";

import { AlertTriangle, CheckCircle2, Loader2, Square, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { timeAgo } from "@/lib/format";
import { money, stageOf } from "@/lib/goals";
import { GOAL_KINDS } from "@/lib/schedule-kinds";
import type { GoalJson } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DeliveryBadge } from "@/components/activity/delivery-badge";

export function RunCard({ goal, onOpen, selected = false }: { goal: GoalJson; onOpen: () => void; selected?: boolean }) {
  const kind = GOAL_KINDS[goal.kind];
  const Icon = kind.icon;
  const live = goal.status === "running" || goal.status === "queued";
  const approved = goal.findings.filter((f) => f.verdict === "approved");
  const impact = approved.reduce((sum, f) => sum + f.impactUsdPerYear, 0);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "w-full rounded-lg border bg-card p-3 text-left transition-colors hover:bg-accent/50",
          !live && goal.status !== "completed" && "bg-muted/40",
          selected && "border-primary/50 bg-primary/5 ring-1 ring-primary/20 hover:bg-primary/5",
        )}
      >
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Icon className="size-3.5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className="truncate text-sm font-medium">{goal.title}</p>
              <StatusBadge status={goal.status} />
            </div>
            <p className={cn("mt-0.5 line-clamp-2 text-xs", goal.status === "failed" ? "text-destructive" : "text-muted-foreground")}>
              {stageOf(goal)}
            </p>
            <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground/80">
              <span className="shrink-0">{kind.label}</span>
              <span aria-hidden>·</span>
              <span className="shrink-0">{timeAgo(goal.createdAt)}</span>
              {goal.costUsd > 0 && (
                <>
                  <span aria-hidden>·</span>
                  <span className="shrink-0 tabular-nums">${goal.costUsd.toFixed(2)}</span>
                </>
              )}
              {approved.length > 0 && (
                <>
                  <span aria-hidden>·</span>
                  <span className="shrink-0 font-medium text-foreground">
                    {approved.length} finding{approved.length === 1 ? "" : "s"} · {money(impact)}/yr
                  </span>
                </>
              )}
            </div>
            <div className="mt-1">
              <DeliveryBadge delivery={goal.delivery} />
            </div>
          </div>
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
