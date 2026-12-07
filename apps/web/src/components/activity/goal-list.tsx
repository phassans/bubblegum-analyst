"use client";

import { AlertTriangle, CheckCircle2, Loader2, Radar, Square, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { timeAgo } from "@/lib/format";
import { money, stageOf } from "@/lib/goals";
import { GOAL_KINDS } from "@/lib/schedule-kinds";
import type { GoalJson } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DeliveryBadge } from "./delivery-badge";
import { GoalDialog } from "./goal-dialog";
import { EmptyHint } from "./schedule-list";

/** Long-running work: patrol cycles and tasks handed off from chat, with live progress. */
export function GoalList({ goals, onChange }: { goals: GoalJson[]; onChange: () => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const open = goals.find((g) => g.id === openId) ?? null;
  const running = goals.some((g) => g.kind === "patrol" && (g.status === "running" || g.status === "queued"));

  async function runPatrol() {
    setStarting(true);
    try {
      const response = await fetch("/api/goals", { method: "POST" });
      if (!response.ok) throw new Error((await response.json()).error ?? "Could not start patrol");
      const goal = (await response.json()) as GoalJson;
      toast.success("Patrol started: scanning the latest data");
      onChange();
      setOpenId(goal.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="rounded-lg border bg-muted/30 p-3">
        <div className="flex items-start gap-2.5">
          <Radar className="mt-0.5 size-4 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Patrol</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Rules scan the latest data, AI analysts investigate what fired in parallel, a critic re-checks every number, and only new, material findings are pushed.
            </p>
          </div>
        </div>
        <Button size="sm" className="mt-3 w-full" onClick={() => void runPatrol()} disabled={starting || running}>
          {starting || running ? <Loader2 className="size-3.5 animate-spin" /> : <Radar className="size-3.5" />}
          {running ? "Patrol running…" : "Run patrol now"}
        </Button>
      </div>

      {goals.length === 0 ? (
        <EmptyHint>No runs yet. Run patrol, or ask in chat for a long report, e.g. “prepare a health report on Maple Court”.</EmptyHint>
      ) : (
        <ul className="space-y-2">
          {goals.map((goal) => (
            <GoalCard key={goal.id} goal={goal} onOpen={() => setOpenId(goal.id)} />
          ))}
        </ul>
      )}

      <GoalDialog goal={open} onClose={() => setOpenId(null)} onChange={onChange} />
    </div>
  );
}

function GoalCard({ goal, onOpen }: { goal: GoalJson; onOpen: () => void }) {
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
