"use client";

import type { UIMessage } from "ai";
import { ArrowLeft, CheckCircle2, ChevronRight, Gavel, Lightbulb, Loader2, MessagesSquare, ScanSearch, Search, ThumbsDown, ThumbsUp } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AppNav } from "@/components/app-nav";
import { ChatPanel } from "@/components/chat/chat-panel";
import { Markdown } from "@/components/chat/markdown";
import { ResultTable } from "@/components/chat/result-table";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { usePolling } from "@/hooks/use-polling";
import { formatDateTime } from "@/lib/format";
import { money } from "@/lib/goals";
import type { FindingDetailJson, FindingJson } from "@/lib/types";
import { cn } from "@/lib/utils";

const SUGGESTIONS = [
  "Which units or lines are behind this, and since when?",
  "What is fixing this worth, and what would it take?",
  "Is any other property showing the same pattern?",
  "Alert me when this changes",
];

/**
 * One finding as a case you can work: what patrol found and how (rules, hypothesis, evidence, critic),
 * its queries re-run on today's data, and a chat about it docked alongside. The chat is saved
 * (id finding-<id>), so coming back to the page, or a link from Teams, continues the conversation.
 */
export function FindingPage({ id }: { id: string }) {
  const detail = usePolling<FindingDetailJson>(`/api/patrol/findings/${id}`, 60_000);
  const chatId = `finding-${id}`;
  const [initialMessages, setInitialMessages] = useState<UIMessage[] | null>(null);

  useEffect(() => {
    void fetch(`/api/chats/${chatId}`)
      .then((r) => r.json())
      .then((body: { messages?: UIMessage[] }) => setInitialMessages(body.messages ?? []))
      .catch(() => setInitialMessages([]));
  }, [chatId]);

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-14 shrink-0 items-center gap-4 border-b px-4">
        <AppNav />
        <Link href="/patrol" className="ml-2 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" /> All findings
        </Link>
      </header>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_30rem]">
        <main className="min-h-0 overflow-y-auto">
          {detail.error && !detail.data ? (
            <p className="p-8 text-sm text-muted-foreground">This finding could not be found.</p>
          ) : !detail.data ? (
            <p className="flex items-center gap-2 p-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Loading the finding…
            </p>
          ) : (
            <Case detail={detail.data} onChange={() => void detail.refresh()} />
          )}
        </main>

        <aside className="hidden min-h-0 border-l bg-muted/20 lg:block">
          {initialMessages === null ? (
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
              docked={{
                title: (
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <MessagesSquare className="size-4 text-primary" /> Ask about this finding
                  </span>
                ),
                intro: "The analyst has this finding's evidence and SQL. Ask a follow-up; the conversation is saved here and in your chat history.",
                suggestions: SUGGESTIONS,
              }}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

function Case({ detail, onChange }: { detail: FindingDetailJson; onChange: () => void }) {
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
          <span className="text-2xl font-semibold tabular-nums">{money(finding.impactUsdPerYear)}</span>
          <span className="text-sm text-muted-foreground">a year if nothing changes · {finding.confidence} confidence · checked by the critic</span>
        </div>
        <Feedback finding={finding} onChange={onChange} />
      </section>

      <section className="rounded-xl border bg-card p-5 text-sm">
        <Markdown>{finding.body}</Markdown>
      </section>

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
          <Step icon={<Gavel className="size-3.5" />} title={`The critic ${finding.verdict === "approved" ? "approved it" : finding.verdict}`} note="AI skeptic: recalculates, looks for innocent explanations">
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
    const response = await fetch(`/api/findings/${finding.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ feedback }) });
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
