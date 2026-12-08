"use client";

import type { AutoPatrolStatus } from "@bubblegum/core/goals";
import { ChevronRight, Loader2, Radar } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AppHeader } from "@/components/app-header";
import { TOUR_PATROL_TAB, TOUR_RUN_PATROL, useTourStart } from "@/components/tour";
import { WhatIsPatrolButton, WhatIsPatrolDialog } from "./patrol-guide";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePolling } from "@/hooks/use-polling";
import { formatDateTime, timeAgo } from "@/lib/format";
import { money } from "@/lib/goals";
import type { FindingJson, GoalJson, RulesJson } from "@/lib/types";
import { cn } from "@/lib/utils";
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
  const [explainer, setExplainer] = useState(false);
  const startTour = useTourStart();

  const running = goals.data?.find((g) => g.kind === "patrol" && (g.status === "running" || g.status === "queued"));
  const lastPatrol = goals.data?.find((g) => g.kind === "patrol");
  const open = (findings.data ?? []).filter((f) => f.status !== "resolved" && f.feedback !== "not_useful" && f.feedback !== "snoozed");
  const activeRules = rules.data?.rules.filter((r) => r.enabled).length;
  const resolved = (findings.data ?? []).filter((f) => f.status === "resolved").length;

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

  // The tour switches tabs and can start a run.
  const runPatrolRef = useRef(runPatrol);
  useEffect(() => {
    runPatrolRef.current = runPatrol;
  });
  useEffect(() => {
    const onTab = (event: Event) => setTab((event as CustomEvent<Tab>).detail);
    const onRun = () => void runPatrolRef.current();
    window.addEventListener(TOUR_PATROL_TAB, onTab);
    window.addEventListener(TOUR_RUN_PATROL, onRun);
    return () => {
      window.removeEventListener(TOUR_PATROL_TAB, onTab);
      window.removeEventListener(TOUR_RUN_PATROL, onRun);
    };
  }, []);

  function refreshAll() {
    void goals.refresh();
    void findings.refresh();
    void rules.refresh();
  }

  return (
    <div className="flex h-full flex-col bg-background">
      <AppHeader
        actions={
          <>
            <WhatIsPatrolButton onClick={() => setExplainer(true)} />
            <div className="flex items-center gap-3" data-tour="patrol-run">
              {lastPatrol && !running && <span className="hidden text-xs text-muted-foreground sm:inline">Last run {timeAgo(lastPatrol.createdAt)}</span>}
              <Button size="sm" onClick={() => void runPatrol()} disabled={starting || Boolean(running)}>
                {starting || running ? <Loader2 className="size-3.5 animate-spin" /> : <Radar className="size-3.5" />}
                <span className="sm:hidden">{running ? "Running…" : "Run"}</span>
                <span className="hidden sm:inline">{running ? "Patrol running…" : "Run patrol now"}</span>
              </Button>
            </div>
          </>
        }
      />

      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl px-6 py-6">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div data-tour="patrol-intro">
              <h1 className="flex items-baseline gap-3 text-2xl font-semibold tracking-tight">
                Patrol
                <span className="text-base font-normal text-muted-foreground">Asks the questions you didn&rsquo;t</span>
              </h1>
              <Pipeline />
            </div>
            {auto.data && <AutoLine status={auto.data} />}
          </div>

          <div
            data-tour="patrol-metrics"
            className="mb-8 grid grid-cols-2 divide-y overflow-hidden rounded-xl border bg-card sm:divide-y-0 lg:grid-cols-4 lg:divide-x"
          >
            <Metric
              label="At stake"
              value={findings.data ? (open.length > 0 ? money(open.reduce((s, f) => s + f.impactUsdPerYear, 0)) : "$0") : "…"}
              unit={open.length > 0 ? "/ year" : undefined}
              detail={findings.data ? (open.length > 0 ? `across ${open.length} open finding${open.length === 1 ? "" : "s"}` : "nothing needs attention") : ""}
              accent
            />
            <Metric label="Resolved" value={findings.data ? `${resolved}` : "…"} detail="of findings from the last 30 days" />
            <Metric
              label="Last run"
              value={!goals.data ? "…" : running ? "Running" : lastPatrol ? timeAgo(lastPatrol.createdAt) : "Never"}
              detail={
                !goals.data
                  ? ""
                  : running
                    ? "scanning the latest data…"
                    : lastPatrol
                      ? `${lastPatrol.status} · $${lastPatrol.costUsd.toFixed(2)} model spend`
                      : "press Run patrol now"
              }
            />
            <Metric
              label="Rules on"
              value={activeRules === undefined ? "…" : `${activeRules} / ${rules.data!.rules.length}`}
              detail="vacancy, delinquency, rent, expenses"
            />
          </div>

          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="gap-4" data-tour="patrol-tabs">
            <TabsList variant="line" className="w-full justify-start gap-4 border-b">
              <TabsTrigger value="findings" className="flex-none px-1 pb-2.5">
                Findings{open.length > 0 && <Count n={open.length} />}
              </TabsTrigger>
              <TabsTrigger value="runs" className="flex-none px-1 pb-2.5">
                Runs{goals.data && goals.data.length > 0 && <Count n={goals.data.length} />}
              </TabsTrigger>
              <TabsTrigger value="rules" className="flex-none px-1 pb-2.5">
                Rules
              </TabsTrigger>
            </TabsList>
            <TabsContent value="findings">
              <FindingsTab highlight={params.get("finding")} findings={findings.data} onChange={refreshAll} />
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
      <WhatIsPatrolDialog open={explainer} onOpenChange={setExplainer} onTour={() => startTour("Patrol")} goals={goals.data} findings={findings.data} />
    </div>
  );
}

function Metric({ label, value, unit, detail, accent = false }: { label: string; value: string; unit?: string; detail: string; accent?: boolean }) {
  return (
    <div className="px-5 py-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1.5 flex items-baseline gap-1">
        <span className={cn("text-2xl font-semibold tabular-nums tracking-tight", accent && "text-primary")}>{value}</span>
        {unit && <span className="text-xs text-muted-foreground">{unit}</span>}
      </p>
      <p className="mt-0.5 truncate text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

/** How a finding is made, in one line: code finds symptoms, AI explains and checks them, only what survives reaches you. */
function Pipeline() {
  const steps = [
    "Rules scan every upload",
    "Planner forms hypotheses",
    "Investigators test them in SQL",
    "Critic re-checks every number",
    "You get what's new and material",
  ];
  return (
    <ol className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
      {steps.map((step, i) => (
        <li key={step} className="flex items-center gap-1.5">
          {i > 0 && <ChevronRight className="size-3 text-muted-foreground/50" />}
          <span className={cn(i === steps.length - 1 && "font-medium text-foreground")}>{step}</span>
        </li>
      ))}
    </ol>
  );
}

const AFTER_UPLOAD: Record<NonNullable<AutoPatrolStatus["afterUpload"]>, string> = {
  settling: "New data arrived: starting once uploads settle.",
  waiting_for_running_patrol: "New data arrived: starting when the running patrol finishes.",
  starting: "New data arrived: starting now.",
};

function AutoLine({ status }: { status: AutoPatrolStatus }) {
  if (!status.enabled) {
    return <p className="text-xs text-muted-foreground">Automatic patrol is off. Run it with the button above, or ask in chat.</p>;
  }
  return (
    <div className="flex items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-xs text-muted-foreground">
      <span className="relative flex size-2">
        <span className={cn("absolute inline-flex size-full rounded-full opacity-60", status.afterUpload ? "animate-ping bg-amber-400" : "bg-emerald-400")} />
        <span className={cn("relative inline-flex size-2 rounded-full", status.afterUpload ? "bg-amber-500" : "bg-emerald-500")} />
      </span>
      {status.afterUpload ? (
        <span className="font-medium text-foreground">{AFTER_UPLOAD[status.afterUpload]}</span>
      ) : status.scheduled ? (
        <span>
          Automatic · {status.daily.replace(/^Daily/, "daily")} and after uploads
          {status.nextRunAt && <span className="text-foreground"> · next {formatDateTime(status.nextRunAt)}</span>}
        </span>
      ) : (
        <span className="text-amber-700">Daily schedule not set up yet (created when the worker starts)</span>
      )}
    </div>
  );
}

function Count({ n }: { n: number }) {
  return <span className="ml-1.5 rounded-full bg-muted-foreground/15 px-1.5 text-[10px] tabular-nums">{n}</span>;
}
