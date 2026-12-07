"use client";

import { ArrowRight, Loader2, Radar } from "lucide-react";
import Link from "next/link";
import { timeAgo } from "@/lib/format";
import { money, stageOf } from "@/lib/goals";
import type { FindingJson, GoalJson } from "@/lib/types";

/** Patrol at a glance beside the chat: what is running, or what it last found. The details live on /patrol. */
export function PatrolStatusCard({ goals, findings }: { goals: GoalJson[] | undefined; findings: FindingJson[] | undefined }) {
  const live = goals?.filter((g) => g.status === "running" || g.status === "queued") ?? [];
  const lastPatrol = goals?.find((g) => g.kind === "patrol");
  const open = (findings ?? []).filter((f) => f.feedback !== "not_useful" && f.feedback !== "snoozed");
  const total = open.reduce((sum, f) => sum + f.impactUsdPerYear, 0);

  return (
    <Link href="/patrol" className="group block rounded-lg border bg-card p-3 transition-colors hover:bg-accent/50">
      <div className="flex items-center gap-2">
        <span className="flex size-6 items-center justify-center rounded-md bg-primary/10 text-primary">
          {live.length > 0 ? <Loader2 className="size-3.5 animate-spin" /> : <Radar className="size-3.5" />}
        </span>
        <span className="text-sm font-medium">Patrol</span>
        <ArrowRight className="ml-auto size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </div>
      <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">
        {live.length > 0
          ? `${live[0]!.title}: ${stageOf(live[0]!)}`
          : open.length > 0
            ? `${open.length} open finding${open.length === 1 ? "" : "s"} worth about ${money(total)} a year`
            : lastPatrol
              ? `Last run ${timeAgo(lastPatrol.createdAt)}: nothing open`
              : "Agents that scan your data for costly problems. Not run yet."}
      </p>
    </Link>
  );
}
