"use client";

import { Brain, CheckCircle2, ChevronRight, FileText, Gavel, Loader2, ScanSearch, Search, Send, ThumbsDown, ThumbsUp, TimerOff } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Markdown } from "@/components/chat/markdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatDateTime, timeAgo } from "@/lib/format";
import { money, progressOf } from "@/lib/goals";
import { GOAL_KINDS } from "@/lib/schedule-kinds";
import type { Investigation } from "@bubblegum/core/goals";
import type { FindingJson, GoalJson } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DeliveryBadge } from "@/components/activity/delivery-badge";
import { StatusBadge } from "./run-card";
import { isWatchFinding, namesProperty } from "@bubblegum/core/goals/brief";
import { FindingBriefView } from "./finding-brief";
import { FindingStatusBadge } from "./finding-status";

/** One patrol cycle or task, role by role: what each agent did, what the critic decided, what went out. */
export function RunDetail({ goal, onChange }: { goal: GoalJson; onChange: () => void }) {
  const kind = GOAL_KINDS[goal.kind];
  const Icon = kind.icon;
  const p = progressOf(goal);
  const live = goal.status === "running" || goal.status === "queued";

  const [sending, setSending] = useState(false);
  const canResend = goal.kind === "patrol" && !live && goal.findings.some((f) => f.verdict === "approved" && f.publishedAt);

  async function resend() {
    setSending(true);
    try {
      const response = await fetch(`/api/goals/${goal.id}/send`, { method: "POST" });
      const body = await response.json();
      if (!response.ok) toast.error(body.error ?? "Could not send to Teams");
      else toast.success(`Card sent to Teams (${body.to})`);
    } finally {
      setSending(false);
    }
  }

  async function cancel() {
    const response = await fetch(`/api/goals/${goal.id}`, { method: "DELETE" });
    if (!response.ok) toast.error((await response.json()).error ?? "Could not cancel");
    else toast.success("Cancelled");
    onChange();
  }

  return (
    <div>
      <header className="border-b px-6 pt-5 pb-4">
        <div className="flex items-start gap-3 pr-6">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-base font-semibold">{goal.title}</h2>
              <StatusBadge status={goal.status} />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span>Started {formatDateTime(goal.createdAt)} · {timeAgo(goal.createdAt)}</span>
                <span aria-hidden>·</span>
                <span className="tabular-nums">Model spend ${goal.costUsd.toFixed(2)}</span>
                <span aria-hidden>·</span>
                <DeliveryBadge delivery={goal.delivery} />
            </div>
          </div>
        </div>
        {goal.kind === "task" && <p className="mt-3 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">{goal.goal}</p>}
      </header>

      <div className="space-y-5 px-6 py-5">
        {goal.kind === "patrol" && (
          <Stage icon={<ScanSearch className="size-3.5" />} title="Scanner" note="Code rules, no AI" done={p.signals !== null} live={live}>
            {p.signals && (p.signals.length === 0 ? (
              <p className="text-xs text-muted-foreground">No rule fired.</p>
            ) : (
              <ul className="space-y-1">
                {p.signals.map((s, i) => (
                  <li key={i} className="flex gap-2 text-xs">
                    <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", s.severity === "high" ? "bg-destructive" : "bg-amber-500")} />
                    <span>{s.description}</span>
                  </li>
                ))}
              </ul>
            ))}
          </Stage>
        )}

        <Stage icon={<Brain className="size-3.5" />} title="Planner" note="AI: turns symptoms into checkable hypotheses" done={p.plan !== null} live={live}>
          {p.plan && (
            <>
              <p className="text-xs text-muted-foreground">{p.plan.summary}</p>
              <ol className="mt-2 space-y-1">
                {p.plan.workItems.map((w) => (
                  <li key={w.id} className="text-xs">
                    <span className="font-medium">{w.id}</span> {w.question}
                  </li>
                ))}
              </ol>
            </>
          )}
        </Stage>

        <Stage
          icon={<Search className="size-3.5" />}
          title="Investigators"
          note="AI, one per hypothesis, in parallel, each with SQL"
          done={p.plan !== null && [...p.investigators.values()].every((i) => i.result)}
          live={live && p.plan !== null}
        >
          <ul className="space-y-2">
            {[...p.investigators.entries()].map(([id, entry]) => (
              <Investigator key={id} id={id} question={p.plan?.workItems.find((w) => w.id === id)?.question ?? ""} entry={entry} live={live} />
            ))}
          </ul>
        </Stage>

        {goal.kind === "patrol" ? (
          <Stage icon={<Gavel className="size-3.5" />} title="Critic" note="AI skeptic: recalculates, looks for innocent explanations, checks materiality and novelty" done={p.publisher !== null} live={live && p.investigators.size > 0 && [...p.investigators.values()].every((i) => i.result)}>
            {p.critic.length > 0 && (
              <ul className="space-y-2">
                {p.critic.map((c, i) => (
                  <li key={i} className="text-xs">
                    <VerdictBadge verdict={c.verdict} /> <span className="font-medium">{c.headline}</span>
                    <p className="mt-0.5 text-muted-foreground">{c.reason}</p>
                  </li>
                ))}
              </ul>
            )}
          </Stage>
        ) : (
          <Stage icon={<FileText className="size-3.5" />} title="Writer" note="AI: combines the answers, using only their numbers" done={p.writer !== null} live={live && [...p.investigators.values()].every((i) => i.result)}>
            {p.writer && <p className="text-xs text-muted-foreground">{p.writer}</p>}
          </Stage>
        )}

        <Stage icon={<Send className="size-3.5" />} title="Publisher" note="Code: ranks, caps, sends once, records" done={p.publisher !== null} live={false}>
          {p.publisher && <p className="text-xs text-muted-foreground">{p.publisher}</p>}
          {p.system.map((m, i) => (
            <p key={i} className="text-xs text-destructive">{m}</p>
          ))}
        </Stage>

        {goal.kind === "patrol" && goal.findings.length > 0 && (
          <section>
            <h3 className="mb-2 text-sm font-medium">Findings</h3>
            <ul className="space-y-2">
              {goal.findings.map((f) => (
                <FindingCard key={f.id} finding={f} onChange={onChange} />
              ))}
            </ul>
          </section>
        )}

        {goal.kind === "task" && goal.result && (
          <section className="rounded-lg border p-4">
            <Markdown>{goal.result}</Markdown>
          </section>
        )}
      </div>

      {(live || canResend) && (
        <footer className="flex justify-end gap-2 border-t px-6 py-3">
          {canResend && (
            <Button variant="outline" size="sm" disabled={sending} onClick={() => void resend()} title="Send this run's findings card to Teams again">
              {sending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
              Send to Teams
            </Button>
          )}
          {live && (
            <Button variant="outline" size="sm" onClick={() => void cancel()}>
              Cancel run
            </Button>
          )}
        </footer>
      )}
    </div>
  );
}

function Stage({ icon, title, note, done, live, children }: { icon: ReactNode; title: string; note: string; done: boolean; live: boolean; children?: ReactNode }) {
  return (
    <section className="flex gap-3">
      <div className="flex flex-col items-center">
        <span className={cn("flex size-6 items-center justify-center rounded-full border", done ? "border-primary/30 bg-primary/10 text-primary" : "text-muted-foreground")}>
          {!done && live ? <Loader2 className="size-3.5 animate-spin" /> : icon}
        </span>
        <span className="mt-1 w-px flex-1 bg-border" />
      </div>
      <div className="min-w-0 flex-1 pb-1">
        <p className="text-sm font-medium">
          {title} <span className="text-xs font-normal text-muted-foreground">· {note}</span>
        </p>
        {children && <div className="mt-1.5">{children}</div>}
      </div>
    </section>
  );
}

const OUTCOMES = {
  confirmed: { label: "Problem found", className: "bg-amber-100 text-amber-900" },
  rejected: { label: "No problem", className: "bg-muted text-muted-foreground" },
  inconclusive: { label: "Inconclusive", className: "bg-muted text-muted-foreground" },
  answered: { label: "Answered", className: "bg-emerald-50 text-emerald-800" },
} as const;

function Investigator({ id, question, entry, live }: { id: string; question: string; entry: { notes: string[]; result?: Investigation }; live: boolean }) {
  const result = entry.result;
  return (
    <li className="rounded-md border p-2.5">
      <div className="flex items-start gap-2">
        <Badge variant="outline" className="shrink-0 font-mono text-[10px]">{id}</Badge>
        <p className="min-w-0 flex-1 text-xs text-muted-foreground line-clamp-2">{question}</p>
        {result ? (
          <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium", OUTCOMES[result.outcome].className)}>{OUTCOMES[result.outcome].label}</span>
        ) : live ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
        ) : (
          <TimerOff className="size-3.5 shrink-0 text-muted-foreground" />
        )}
      </div>
      {!result && entry.notes.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 pl-1">
          {entry.notes.slice(-3).map((n, i) => (
            <li key={i} className="text-[11px] text-muted-foreground">↳ {n}</li>
          ))}
        </ul>
      )}
      {result && (
        <Collapsible>
          <CollapsibleTrigger className="group mt-1.5 flex w-full items-start gap-1 text-left text-xs">
            <ChevronRight className="mt-0.5 size-3 shrink-0 transition-transform group-data-[state=open]:rotate-90" />
            <span className="flex-1 font-medium">{result.headline}</span>
            {result.impactUsdPerYear > 0 && <span className="shrink-0 tabular-nums text-muted-foreground">{money(result.impactUsdPerYear)}/yr</span>}
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-2 border-t pt-2 text-xs">
            <Markdown>{result.evidence || "_No evidence recorded._"}</Markdown>
            <p className="mt-2 text-[11px] text-muted-foreground">
              {result.sql.length} quer{result.sql.length === 1 ? "y" : "ies"} · {entry.notes.length} step{entry.notes.length === 1 ? "" : "s"} · confidence {result.confidence}
            </p>
          </CollapsibleContent>
        </Collapsible>
      )}
    </li>
  );
}

function VerdictBadge({ verdict }: { verdict: FindingJson["verdict"] }) {
  const style = { approved: "bg-emerald-50 text-emerald-800", rejected: "bg-red-50 text-red-800", suppressed: "bg-muted text-muted-foreground" }[verdict];
  const label = { approved: "Approved", rejected: "Rejected", suppressed: "Suppressed" }[verdict];
  return <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium", style)}>{label}</span>;
}

export function FindingCard({ finding, onChange, source }: { finding: FindingJson; onChange: () => void; source?: string }) {
  const [busy, setBusy] = useState(false);
  async function send(feedback: "useful" | "not_useful" | "snoozed" | "clear") {
    setBusy(true);
    const response = await fetch(`/api/findings/${finding.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ feedback }),
    });
    setBusy(false);
    if (!response.ok) return toast.error((await response.json()).error ?? "Could not save");
    toast.success({ useful: "Thanks: patrol will keep looking for this", not_useful: "Got it: patrol won't push this again", snoozed: "Snoozed for 30 days", clear: "Feedback cleared" }[feedback]);
    onChange();
  }
  return (
    <li className={cn("rounded-lg border p-3", finding.verdict !== "approved" && "bg-muted/40")}>
      <div className="flex items-start gap-2">
        <VerdictBadge verdict={finding.verdict} />
        {finding.verdict === "approved" && <FindingStatusBadge status={finding.status} />}
        <p className="min-w-0 flex-1 text-sm font-medium">
          {namesProperty(finding.headline, finding.property) ? finding.headline : `${finding.property}: ${finding.headline}`}
        </p>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{finding.impactUsdPerYear > 0 ? `${money(finding.impactUsdPerYear)}/yr` : isWatchFinding(finding) ? "Your watch" : ""}</span>
      </div>
      {source && <p className="mt-1 text-[11px] text-muted-foreground">{source}</p>}
      {finding.verdict === "approved" ? (
        <div className="mt-2 text-xs">
          <FindingBriefView body={finding.body} compact />
        </div>
      ) : (
        finding.verdictReason && <p className="mt-1 text-xs text-muted-foreground">{finding.verdictReason}</p>
      )}
      {finding.verdict === "approved" && (
        <div className="mt-2 flex items-center gap-1.5">
          {finding.feedback ? (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <CheckCircle2 className="size-3" />
              {{ useful: "Marked useful", not_useful: "Marked not useful", snoozed: "Snoozed for 30 days" }[finding.feedback]}
              <Button variant="link" size="sm" className="h-auto px-1 text-xs" disabled={busy} onClick={() => void send("clear")}>
                Undo
              </Button>
            </span>
          ) : (
            <>
              <Button variant="outline" size="sm" className="h-7 text-xs" disabled={busy} onClick={() => void send("useful")}>
                <ThumbsUp className="size-3" /> Useful
              </Button>
              <Button variant="outline" size="sm" className="h-7 text-xs" disabled={busy} onClick={() => void send("not_useful")}>
                <ThumbsDown className="size-3" /> Not useful
              </Button>
              <Button variant="ghost" size="sm" className="h-7 text-xs" disabled={busy} onClick={() => void send("snoozed")}>
                Snooze 30 days
              </Button>
            </>
          )}
        </div>
      )}
    </li>
  );
}
