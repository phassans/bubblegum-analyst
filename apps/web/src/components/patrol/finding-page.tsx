"use client";

import { isWatchFinding } from "@bubblegum/core/goals/brief";
import type { UIMessage } from "ai";
import {
  AlarmClock,
  ArrowLeft,
  Bell,
  CheckCircle2,
  FileText,
  Mail,
  ChevronRight,
  Gavel,
  Lightbulb,
  Loader2,
  MessagesSquare,
  ScanSearch,
  Search,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AppHeader } from "@/components/app-header";
import { ChatPanel } from "@/components/chat/chat-panel";
import { FindingBriefView } from "./finding-brief";
import { StatusControl } from "./finding-status";
import { Markdown } from "@/components/chat/markdown";
import { ResultTable } from "@/components/chat/result-table";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { usePolling } from "@/hooks/use-polling";
import { formatDateTime } from "@/lib/format";
import { money } from "@/lib/goals";
import type { FindingDetailJson, FindingJson } from "@/lib/types";
import { cn } from "@/lib/utils";

const WATCH_SUGGESTIONS = ["Which ones are behind this, and since when?", "What is driving it?", "What should I do first?"];

const suggestionsFor = (property: string) => [
  `Which units or lines at ${property} are behind this, and since when?`,
  `What is fixing this worth for ${property}, and what would it take?`,
  `Is any property other than ${property} showing the same pattern?`,
];

/**
 * One finding as a case you can work: what patrol found and how (rules, hypothesis, evidence, critic),
 * its queries re-run on today's data, and a chat about it docked alongside. The chat is saved
 * (id finding-<id>), so coming back to the page, or a link from Teams, continues the conversation.
 */
export function FindingPage({ id }: { id: string }) {
  const detail = usePolling<FindingDetailJson>(`/api/patrol/findings/${id}`, 60_000);
  const watch = detail.data ? isWatchFinding(detail.data.finding) : false;
  const chatId = `finding-${id}`;
  const [initialMessages, setInitialMessages] = useState<UIMessage[] | null>(null);
  const [request, setRequest] = useState<{ text: string; n: number } | undefined>();
  const ask = (text: string) => setRequest((r) => ({ text, n: (r?.n ?? 0) + 1 }));

  useEffect(() => {
    void fetch(`/api/chats/${chatId}`)
      .then((r) => r.json())
      .then((body: { messages?: UIMessage[] }) => setInitialMessages(body.messages ?? []))
      .catch(() => setInitialMessages([]));
  }, [chatId]);

  return (
    <div className="flex h-full flex-col bg-background">
      <AppHeader>
        <Link href="/patrol" aria-label="All findings" className="ml-2 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" /> <span className="hidden sm:inline">All findings</span>
        </Link>
      </AppHeader>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_30rem]">
        <main className="min-h-0 overflow-y-auto">
          {detail.error && !detail.data ? (
            <p className="p-8 text-sm text-muted-foreground">This finding could not be found.</p>
          ) : !detail.data ? (
            <p className="flex items-center gap-2 p-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Loading the finding…
            </p>
          ) : (
            <Case detail={detail.data} onChange={() => void detail.refresh()} onAsk={ask} />
          )}
        </main>

        <aside className="hidden min-h-0 border-l bg-muted/20 lg:block">
          {initialMessages === null || !detail.data ? (
            <p className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Loading the conversation…
            </p>
          ) : (
            <ChatPanel
              key={chatId}
              chatId={chatId}
              initialMessages={initialMessages}
              scope="all"
              fileCount={0}
              onNewChat={() => {}}
              onResetScope={() => {}}
              onTurnFinished={() => void detail.refresh()}
              request={request}
              docked={{
                title: (
                  <span className="flex min-w-0 items-center gap-2">
                    <MessagesSquare className="size-4 shrink-0 text-primary" />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{watch ? "Discussing this finding" : `Discussing ${detail.data.finding.property}`}</span>
                      <span className="block truncate text-[11px] text-muted-foreground" title={detail.data.title}>
                        {detail.data.title}
                      </span>
                    </span>
                  </span>
                ),
                intro: watch
                  ? "The analyst knows this finding from your watch: what patrol saw, its evidence and its SQL. The conversation is saved here and in your chat history."
                  : `The analyst knows this ${detail.data.finding.property} finding: what patrol saw, its evidence and its SQL. Questions are about ${detail.data.finding.property} unless you name another property. The conversation is saved here and in your chat history.`,
                suggestions: watch ? WATCH_SUGGESTIONS : suggestionsFor(detail.data.finding.property),
                placeholder: watch ? "Ask about this finding…" : `Ask about ${detail.data.finding.property}…`,
              }}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

function Case({ detail, onChange, onAsk }: { detail: FindingDetailJson; onChange: () => void; onAsk: (text: string) => void }) {
  const { finding, run, signals, hypothesis, investigation, history } = detail;
  return (
    <div className="mx-auto max-w-3xl space-y-8 px-6 py-6">
      <section className="space-y-3">
        <p className="text-xs text-muted-foreground">
          {finding.property} · found {formatDateTime(finding.createdAt)}
          {run && (
            <>
              {" by "}
              <Link href={`/patrol?tab=runs&run=${run.id}`} className="text-primary hover:underline">
                {run.title}
              </Link>
            </>
          )}
        </p>
        <h1 className="text-xl font-semibold tracking-tight">{detail.title}</h1>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {finding.impactUsdPerYear > 0 ? (
            <>
              <span className="text-2xl font-semibold tabular-nums">{money(finding.impactUsdPerYear)}</span>
              <span className="text-sm text-muted-foreground">a year if nothing changes · {finding.confidence} confidence · checked by the critic</span>
            </>
          ) : (
            <span className="text-sm text-muted-foreground">
              {isWatchFinding(finding) ? "From a watch you set up in chat" : "No dollar figure"} · {finding.confidence} confidence · checked by the critic
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {finding.verdict === "approved" && <StatusControl finding={finding} onChange={onChange} />}
          <Feedback finding={finding} onChange={onChange} />
        </div>
        {finding.status === "resolved" && (
          <p className="flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
            <CheckCircle2 className="mt-px size-3.5 shrink-0" />
            <span>
              Resolved{finding.resolvedAt ? ` ${formatDateTime(finding.resolvedAt)}` : ""}
              {finding.resolvedBy === "patrol" ? " by patrol" : ""}. {finding.resolution}
              {finding.resolvedBy === "patrol" && " If it comes back, patrol will report it again."}
            </span>
          </p>
        )}
      </section>

      <section className="rounded-xl border bg-card p-5">
        <FindingBriefView body={finding.body} />
      </section>

      {finding.status !== "resolved" && <NextSteps title={detail.title} property={finding.property} watch={isWatchFinding(finding)} onAsk={onAsk} />}

      <section>
        <h2 className="mb-3 text-sm font-semibold">How patrol found it</h2>
        <ol className="space-y-4">
          <Step icon={<ScanSearch className="size-3.5" />} title="A rule fired" note="Scanner, code">
            {signals.length > 0 ? (
              <ul className="space-y-1">
                {signals.map((s) => (
                  <li key={`${s.rule}${s.subject}`} className="flex gap-2 text-xs">
                    <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", s.severity === "high" ? "bg-red-500" : "bg-amber-500")} />
                    <span>{s.description.startsWith(s.property) ? s.description : `${s.property} · ${s.description}`}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">Not linked to a single rule.</p>
            )}
          </Step>
          {hypothesis && (
            <Step icon={<Lightbulb className="size-3.5" />} title="The planner suspected" note="AI">
              <p className="text-xs">{hypothesis}</p>
            </Step>
          )}
          {investigation && (
            <Step
              icon={<Search className="size-3.5" />}
              title="An investigator checked it"
              note={`AI, with ${investigation.sql.length} quer${investigation.sql.length === 1 ? "y" : "ies"} over your data`}
            />
          )}
          <Step
            icon={<Gavel className="size-3.5" />}
            title={`The critic ${finding.verdict === "approved" ? "approved it" : finding.verdict}`}
            note="AI skeptic: recalculates, looks for innocent explanations"
          >
            {finding.verdictReason && <p className="text-xs">{finding.verdictReason}</p>}
          </Step>
        </ol>
      </section>

      {investigation && investigation.sql.length > 0 && <Evidence findingId={finding.id} count={investigation.sql.length} notes={investigation.evidence} />}

      {history.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold">The same problem in other runs</h2>
          <ul className="space-y-1.5">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap gap-x-2 text-xs">
                <Link href={`/patrol/findings/${h.id}`} className="text-primary hover:underline">
                  {formatDateTime(h.createdAt)}
                </Link>
                <span className="tabular-nums">{money(h.impactUsdPerYear)}/yr</span>
                <span className="text-muted-foreground">
                  {h.publishedAt ? "sent" : h.verdict}
                  {h.verdictReason && !h.publishedAt ? `: ${h.verdictReason}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/**
 * What to do about a finding. Each button puts a prepared request into the docked chat: the analyst
 * drafts it and, for anything that sends or schedules, asks before acting (its confirm-first rules).
 */
function NextSteps({ title, property, watch, onAsk }: { title: string; property: string; watch: boolean; onAsk: (text: string) => void }) {
  const steps: { icon: ReactNode; label: string; hint: string; prompt: string }[] = [
    {
      icon: <Mail className="size-3.5" />,
      label: watch ? "Ask the owner" : "Ask the property manager",
      hint: "A short note you can send by email or Teams",
      prompt: `Draft a short note to ${watch ? "whoever owns this (e.g. purchasing, the sales manager; ask me if unclear)" : `the ${property} property manager`} about this finding: what we see (the key numbers and the units or lines involved), what we need them to check or do, and by when. Under 120 words, plain and polite. Reply with only the note, no preamble, so I can send it as is with the Send menu under it.`,
    },
    {
      icon: <Bell className="size-3.5" />,
      label: "Watch it",
      hint: "An alert when this gets better or worse",
      prompt: `Set up an alert that tells me when this problem is resolved or gets worse: pick the metric and threshold from the finding, test the SQL, and show me what it will check, when and where before creating it.`,
    },
    {
      icon: <AlarmClock className="size-3.5" />,
      label: "Remind me",
      hint: "A follow-up in 3 days",
      prompt: `Remind me in 3 days at 9am to follow up on "${title}". Say in one line what I should check then, and create the reminder.`,
    },
    {
      icon: <FileText className="size-3.5" />,
      label: "Deep dive",
      hint: "A fuller report in a few minutes",
      prompt: `Propose a deeper report on this finding${watch ? "" : ` at ${property}`}: the plan in a few bullets, where it will be delivered, and ask me to confirm before starting it.`,
    },
  ];
  return (
    <section className="hidden lg:block">
      <h2 className="mb-2 text-sm font-semibold">Next steps</h2>
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
        {steps.map((step) => (
          <button
            key={step.label}
            type="button"
            onClick={() => onAsk(step.prompt)}
            className="group rounded-lg border bg-card px-3 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"
          >
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <span className="text-primary">{step.icon}</span>
              {step.label}
            </span>
            <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{step.hint}</span>
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-[11px] text-muted-foreground">The analyst drafts it in the chat; nothing is sent or scheduled until you confirm.</p>
    </section>
  );
}

/**
 * For the few who want to check the work: closed by default, and the queries only run when it is opened.
 * Notes first, then each query's result on today's data, with its SQL one more click away.
 */
function Evidence({ findingId, count, notes }: { findingId: string; count: number; notes: string }) {
  const [open, setOpen] = useState(false);
  const [queries, setQueries] = useState<FindingDetailJson["queries"] | null>(null);
  useEffect(() => {
    if (!open || queries) return;
    void fetch(`/api/patrol/findings/${findingId}?evidence=1`)
      .then((r) => r.json())
      .then((body: FindingDetailJson) => setQueries(body.queries ?? []))
      .catch(() => setQueries([]));
  }, [open, queries, findingId]);

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-xl border">
      <CollapsibleTrigger className="group flex w-full items-center gap-2 px-4 py-3 text-left">
        <ChevronRight className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
        <span className="text-sm font-medium">Show the evidence</span>
        <span className="text-xs text-muted-foreground">
          investigator&apos;s notes and {count} quer{count === 1 ? "y" : "ies"}, re-run on today&apos;s data
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-5 border-t px-4 py-4">
        <div className="text-xs">
          <p className="mb-1 font-medium">Investigator&apos;s notes</p>
          <Markdown>{notes}</Markdown>
        </div>
        {!queries ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Re-running the queries…
          </p>
        ) : (
          queries.map((q, i) => (
            <div key={i} className="space-y-2">
              <p className="text-xs font-medium">Query {i + 1}</p>
              {"error" in q ? (
                <p className="text-xs text-muted-foreground">This query no longer runs on the current data: {q.error}</p>
              ) : (
                <ResultTable columns={q.result.columns} rows={q.result.rows} rowCount={q.result.rowCount} />
              )}
              <Collapsible>
                <CollapsibleTrigger className="group flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
                  <ChevronRight className="size-3 transition-transform group-data-[state=open]:rotate-90" /> SQL
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <pre className="mt-1 overflow-x-auto rounded-md bg-muted p-3 text-[11px] leading-relaxed">{q.sql}</pre>
                </CollapsibleContent>
              </Collapsible>
            </div>
          ))
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function Step({ icon, title, note, children }: { icon: ReactNode; title: string; note: string; children?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-primary/30 bg-primary/10 text-primary">{icon}</span>
      <div className="min-w-0 flex-1 space-y-1.5 pt-0.5">
        <p className="text-sm font-medium">
          {title} <span className="text-xs font-normal text-muted-foreground">· {note}</span>
        </p>
        {children}
      </div>
    </li>
  );
}

const FEEDBACK_LABEL = { useful: "Marked useful", not_useful: "Marked not useful: patrol won't send this again", snoozed: "Snoozed for 30 days" } as const;

function Feedback({ finding, onChange }: { finding: FindingJson; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  if (finding.verdict !== "approved") return null;
  async function send(feedback: "useful" | "not_useful" | "snoozed" | "clear") {
    setBusy(true);
    const response = await fetch(`/api/findings/${finding.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ feedback }),
    });
    setBusy(false);
    if (!response.ok) return toast.error((await response.json()).error ?? "Could not save");
    onChange();
  }
  if (finding.feedback) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <CheckCircle2 className="size-3.5" /> {FEEDBACK_LABEL[finding.feedback]}
        <Button variant="link" size="sm" className="h-auto px-1 text-xs" disabled={busy} onClick={() => void send("clear")}>
          Undo
        </Button>
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button variant="outline" size="sm" className="h-7 text-xs" disabled={busy} onClick={() => void send("useful")}>
        <ThumbsUp className="size-3" /> Useful
      </Button>
      <Button variant="outline" size="sm" className="h-7 text-xs" disabled={busy} onClick={() => void send("not_useful")}>
        <ThumbsDown className="size-3" /> Not useful
      </Button>
      <Button variant="ghost" size="sm" className="h-7 text-xs" disabled={busy} onClick={() => void send("snoozed")}>
        Snooze 30 days
      </Button>
    </div>
  );
}
