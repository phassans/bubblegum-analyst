"use client";

import { ArrowRight, ChevronRight, CircleHelp, Compass, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { money } from "@/lib/goals";
import type { FindingDetailJson, FindingJson, GoalJson } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * "What is Patrol?", answered with the user's own data rather than a diagram: what Patrol did in the last
 * 30 days (how much it looked at, and how much it threw away before bothering anyone), and one real finding
 * traced from the rule that fired to what reached the user.
 */

export function WhatIsPatrolButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" className="gap-1.5 px-2 text-muted-foreground sm:px-3" onClick={onClick} aria-label="What is Patrol?">
      <CircleHelp className="size-3.5" />
      <span className="hidden sm:inline">What is Patrol?</span>
    </Button>
  );
}

const QUESTIONS = [
  "Is any unit sitting empty too long?",
  "Is anyone falling further behind on rent?",
  "Did a bill jump for no reason?",
  "Did my inventory drop below reorder level?",
];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onTour: () => void;
  goals: GoalJson[] | undefined;
  findings: FindingJson[] | undefined;
}

export function WhatIsPatrolDialog({ open, onOpenChange, onTour, goals, findings }: Props) {
  const funnel = useMemo(() => funnelOf(goals ?? []), [goals]);
  // The example: the biggest open finding (else the latest one that was sent).
  const example = useMemo(() => {
    const sent = (findings ?? []).filter((f) => f.verdict === "approved" && f.publishedAt);
    const openOnes = sent.filter((f) => f.status !== "resolved").sort((a, b) => b.impactUsdPerYear - a.impactUsdPerYear);
    return openOnes[0] ?? sent[0];
  }, [findings]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg">Patrol asks the questions you didn&rsquo;t</DialogTitle>
          <DialogDescription className="text-[13px] leading-relaxed">
            The Analyst answers when you ask. But nobody asks every morning whether a unit has sat empty too long or a bill quietly doubled. Patrol does, after
            every upload and each morning, and interrupts you only when the answer is worth money.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-1.5">
          {QUESTIONS.map((q) => (
            <span key={q} className="rounded-full border bg-muted/40 px-2.5 py-1 text-xs text-muted-foreground">
              {q}
            </span>
          ))}
        </div>

        <section className="space-y-2.5">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {funnel.runs > 0 ? `Your last ${funnel.runs} run${funnel.runs === 1 ? "" : "s"}` : "Your runs"}
          </h3>
          {funnel.runs === 0 ? (
            <p className="text-[13px] text-muted-foreground">No runs yet. Upload a file or press Run patrol now, and this fills in.</p>
          ) : (
            <>
              <ol className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                {[
                  { n: funnel.symptoms, label: "symptoms flagged by rules", who: "Code, no AI" },
                  { n: funnel.hypotheses, label: "hypotheses worth testing", who: "Planner" },
                  { n: funnel.confirmed, label: "confirmed with SQL", who: "Investigators" },
                  { n: funnel.approved, label: "passed the critic", who: "Critic" },
                  { n: funnel.delivered, label: "sent to you", who: "You", strong: true },
                ].map((s, i) => (
                  <li key={s.label} className={cn("relative rounded-lg border px-2.5 py-2", s.strong ? "border-primary/40 bg-primary/5" : "bg-card")}>
                    {i > 0 && <ChevronRight className="absolute top-1/2 -left-[13px] hidden size-3.5 -translate-y-1/2 text-muted-foreground/60 sm:block" />}
                    <p className={cn("text-xl font-semibold tabular-nums", s.strong && "text-primary")}>{s.n}</p>
                    <p className="text-[11px] leading-tight text-muted-foreground">{s.label}</p>
                    <p className="mt-1 text-[10px] font-medium tracking-wide text-muted-foreground/80 uppercase">{s.who}</p>
                  </li>
                ))}
              </ol>
              <p className="text-xs text-muted-foreground">
                {funnel.runs} run{funnel.runs === 1 ? "" : "s"}, ${funnel.costUsd.toFixed(2)} of AI in total.{" "}
                {funnel.heldBack > 0 && (
                  <>
                    The critic held back <span className="font-medium text-foreground">{funnel.heldBack}</span> that were already reported, too small to matter,
                    or not supported by the numbers.{" "}
                  </>
                )}
                That filter is the point: you hear about {funnel.delivered} thing{funnel.delivered === 1 ? "" : "s"}, not {funnel.symptoms}.
              </p>
            </>
          )}
        </section>

        {example && open && <Example findingId={example.id} />}

        <section className="space-y-1.5">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Not just rent rolls</h3>
          <p className="text-[13px]">
            Say &ldquo;tell me when an item drops below its reorder level&rdquo; in the chat, about any spreadsheet. The analyst writes the rule, shows what it
            would flag today, and once you agree Patrol asks that question on every run too.
          </p>
        </section>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button
            onClick={() => {
              onOpenChange(false);
              onTour();
            }}
          >
            <Compass className="size-3.5" />
            Take the Patrol tour
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One real finding, stage by stage, in the words each agent wrote. */
function Example({ findingId }: { findingId: string }) {
  const [detail, setDetail] = useState<FindingDetailJson | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetch(`/api/patrol/findings/${findingId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: FindingDetailJson | null) => live && setDetail(d))
      .catch(() => live && setDetail(null));
    return () => {
      live = false;
    };
  }, [findingId]);

  if (detail === null) return null;
  const stages = detail
    ? [
        { who: "A rule fired", text: detail.signals[0]?.description.replace(/\s*Rule: .*$/, "") ?? "A rule flagged a change in the data." },
        { who: "The planner asked", text: detail.hypothesis ?? "Why did this happen, and what does it cost?" },
        {
          who: "An investigator found",
          text: `${detail.investigation?.headline ?? detail.finding.headline}${detail.investigation ? ` (${detail.investigation.sql.length} SQL quer${detail.investigation.sql.length === 1 ? "y" : "ies"}, ${detail.investigation.confidence} confidence)` : ""}`,
        },
        { who: "The critic checked", text: detail.finding.verdictReason ?? "Re-ran the numbers and approved it." },
      ]
    : [];

  return (
    <section className="space-y-2.5">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">One finding, start to finish</h3>
      {!detail ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> Loading a real example…
        </p>
      ) : (
        <ol className="space-y-2 border-l-2 border-primary/20 pl-4">
          {stages.map((s) => (
            <li key={s.who}>
              <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{s.who}</p>
              <p className="line-clamp-3 text-[13px] leading-snug">{s.text}</p>
            </li>
          ))}
          <li>
            <p className="text-[11px] font-semibold tracking-wide text-primary uppercase">What reached you</p>
            <Link
              href={`/patrol/findings/${detail.finding.id}`}
              className="group mt-0.5 flex items-start gap-3 rounded-lg border border-primary/30 bg-primary/5 p-2.5"
            >
              <span className="min-w-0 flex-1 text-[13px] leading-snug font-medium">{detail.title}</span>
              {detail.finding.impactUsdPerYear > 0 && (
                <span className="shrink-0 text-sm font-semibold text-primary tabular-nums">{money(detail.finding.impactUsdPerYear)}/yr</span>
              )}
              <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </Link>
          </li>
        </ol>
      )}
    </section>
  );
}

type Detail =
  | { role: "scanner"; signals: unknown[] }
  | { role: "planner"; workItems: unknown[] }
  | { role: "investigator"; status: string; investigation?: { outcome: string } }
  | { role: "critic"; verdict: string }
  | { role: "publisher"; delivered: number };

/** What Patrol looked at and what it kept, over the last 30 days of runs. */
function funnelOf(goals: GoalJson[]) {
  const since = Date.now() - 30 * 86_400_000;
  const runs = goals.filter((g) => g.kind === "patrol" && Date.parse(g.createdAt) >= since);
  const f = { runs: runs.length, symptoms: 0, hypotheses: 0, confirmed: 0, approved: 0, heldBack: 0, delivered: 0, costUsd: 0 };
  for (const run of runs) {
    f.costUsd += run.costUsd;
    for (const event of run.events) {
      const d = event.detail as Detail;
      if (d.role === "scanner") f.symptoms += d.signals.length;
      else if (d.role === "planner") f.hypotheses += d.workItems.length;
      else if (d.role === "investigator" && d.status === "done" && d.investigation?.outcome === "confirmed") f.confirmed += 1;
      else if (d.role === "critic") {
        if (d.verdict === "approved") f.approved += 1;
        else f.heldBack += 1;
      } else if (d.role === "publisher") f.delivered += d.delivered;
    }
  }
  return f;
}
