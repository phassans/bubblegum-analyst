"use client";

import type { AutoPatrolStatus } from "@bubblegum/core/goals";
import { CalendarClock, Gavel, Loader2, Radar, ScrollText, Search } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AppNav } from "@/components/app-nav";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePolling } from "@/hooks/use-polling";
import { formatDateTime, timeAgo } from "@/lib/format";
import { money } from "@/lib/goals";
import type { FindingJson, GoalJson, RulesJson } from "@/lib/types";
import { FindingsTab } from "./findings-tab";
import { RulesTab } from "./rules-tab";
import { RunsTab } from "./runs-tab";

type Tab = "findings" | "runs" | "rules";

/** Patrol: agents that look for costly problems and push what matters. Findings, every run in detail, and the rules. */
export function PatrolPage() {
  const goals = usePolling<GoalJson[]>("/api/goals", 3_000);
  const findings = usePolling<FindingJson[]>("/api/patrol/findings", 10_000);
  const rules = usePolling<RulesJson>("/api/patrol/rules", 60_000);
  const auto = usePolling<AutoPatrolStatus>("/api/patrol/schedule", 15_000);
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>((["findings", "runs", "rules"] as const).find((t) => t === params.get("tab")) ?? "findings");
  const [selectedRun, setSelectedRun] = useState<string | null>(params.get("run"));
  const [starting, setStarting] = useState(false);

  const running = goals.data?.find((g) => g.kind === "patrol" && (g.status === "running" || g.status === "queued"));
  const lastPatrol = goals.data?.find((g) => g.kind === "patrol");
  const open = (findings.data ?? []).filter((f) => f.status !== "resolved" && f.feedback !== "not_useful" && f.feedback !== "snoozed");
  const activeRules = rules.data?.rules.filter((r) => r.enabled).length;

  async function runPatrol() {
    setStarting(true);
    try {
      const response = await fetch("/api/goals", { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Could not start patrol");
      toast.success("Patrol started: scanning the latest data");
      await goals.refresh();
      setSelectedRun((body as GoalJson).id);
      setTab("runs");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setStarting(false);
    }
  }

  function refreshAll() {
    void goals.refresh();
    void findings.refresh();
    void rules.refresh();
  }

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-14 shrink-0 items-center gap-4 border-b px-4">
        <AppNav />
        <div className="ml-auto flex items-center gap-3">
          {lastPatrol && !running && <span className="hidden text-xs text-muted-foreground sm:inline">Last run {timeAgo(lastPatrol.createdAt)}</span>}
          <Button size="sm" onClick={() => void runPatrol()} disabled={starting || Boolean(running)}>
            {starting || running ? <Loader2 className="size-3.5 animate-spin" /> : <Radar className="size-3.5" />}
            {running ? "Patrol running…" : "Run patrol now"}
          </Button>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl px-6 py-6">
          <div className="mb-6">
            <h1 className="text-xl font-semibold tracking-tight">Patrol</h1>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
              Rules scan every rent roll and T12 for symptoms. A planner turns them into hypotheses, investigators test them in parallel with SQL, a critic
              re-checks every number, and only new, material findings are pushed to you, with a dollar figure.
            </p>
            {auto.data && <AutoLine status={auto.data} />}
          </div>

          <div className="mb-6 grid gap-3 sm:grid-cols-3">
            <Stat icon={<Gavel className="size-4" />} label="Open findings" value={findings.data ? `${open.length}` : "…"} detail={open.length > 0 ? `about ${money(open.reduce((s, f) => s + f.impactUsdPerYear, 0))} a year at stake` : "nothing needs attention"} />
            <Stat
              icon={<Search className="size-4" />}
              label="Last run"
              value={lastPatrol ? timeAgo(lastPatrol.createdAt) : "never"}
              detail={lastPatrol ? `${lastPatrol.status === "running" ? "running now" : lastPatrol.status} · $${lastPatrol.costUsd.toFixed(2)} model spend` : "press Run patrol now"}
            />
            <Stat icon={<ScrollText className="size-4" />} label="Rules on" value={activeRules === undefined ? "…" : `${activeRules} of ${rules.data!.rules.length}`} detail="compare each metric with its past, trend or peers" />
          </div>

          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="gap-4">
            <TabsList>
              <TabsTrigger value="findings">Findings{open.length > 0 && <Count n={open.length} />}</TabsTrigger>
              <TabsTrigger value="runs">Runs{goals.data && goals.data.length > 0 && <Count n={goals.data.length} />}</TabsTrigger>
              <TabsTrigger value="rules">Rules</TabsTrigger>
            </TabsList>
            <TabsContent value="findings">
              <FindingsTab highlight={params.get("finding")} findings={findings.data} goals={goals.data} onChange={refreshAll} onShowRun={(id) => { setSelectedRun(id); setTab("runs"); }} />
            </TabsContent>
            <TabsContent value="runs">
              <RunsTab goals={goals.data} selectedId={selectedRun} onSelect={setSelectedRun} onChange={refreshAll} />
            </TabsContent>
            <TabsContent value="rules">
              <RulesTab data={rules.data} onChange={() => void rules.refresh()} />
            </TabsContent>
          </Tabs>
        </div>
      </main>
    </div>
  );
}

function Stat({ icon, label, value, detail }: { icon: React.ReactNode; label: string; value: string; detail: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="text-primary">{icon}</span>
        {label}
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

const AFTER_UPLOAD: Record<NonNullable<AutoPatrolStatus["afterUpload"]>, string> = {
  settling: "New data arrived: starting once uploads settle.",
  waiting_for_running_patrol: "New data arrived: starting when the running patrol finishes.",
  starting: "New data arrived: starting now.",
};

function AutoLine({ status }: { status: AutoPatrolStatus }) {
  if (!status.enabled) {
    return <p className="mt-3 text-xs text-muted-foreground">Automatic patrol is off. Run it with the button above, or ask in chat.</p>;
  }
  return (
    <p className="mt-3 inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-lg border bg-muted/30 px-3 py-1.5 text-xs text-muted-foreground">
      <CalendarClock className="size-3.5 text-primary" />
      <span>
        Runs by itself: <span className="text-foreground">{status.daily.replace(/^Daily/, "daily")}</span>, and 2 minutes after new data is uploaded.
      </span>
      {status.afterUpload && <span className="font-medium text-foreground">{AFTER_UPLOAD[status.afterUpload]}</span>}
      {status.nextRunAt && <span>Next daily run {formatDateTime(status.nextRunAt)}.</span>}
      {!status.scheduled && <span className="text-amber-700">The daily schedule is not set up yet (it is created when the worker starts).</span>}
    </p>
  );
}

function Count({ n }: { n: number }) {
  return <span className="ml-1.5 rounded-full bg-muted-foreground/15 px-1.5 text-[10px] tabular-nums">{n}</span>;
}
