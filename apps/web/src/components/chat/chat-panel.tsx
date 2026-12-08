"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { formatAttachmentNote, questionText } from "@bubblegum/core/catalog/attachment-note";
import { ArrowUp, FileSpreadsheet, Loader2, Paperclip, SquarePen, Square, X } from "lucide-react";
import { toast } from "sonner";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { usePolling } from "@/hooks/use-polling";
import { cn } from "@/lib/utils";
import { scopeToRequest, type Scope } from "@/lib/scope";
import { TOUR_ASK, TOUR_ATTACH } from "@/components/tour";
import type { ShareTargets } from "@/lib/share";
import { MessageView } from "./message-view";
import { ScopeBar } from "./scope-bar";
import { Suggestions } from "./suggestions";

interface ChatPanelProps {
  /** Mount a new panel (key) per chat: useChat state belongs to one conversation. */
  chatId: string;
  initialMessages: UIMessage[];
  /** Left side of the header, e.g. the chat history menu. */
  toolbar?: ReactNode;
  onNewChat: () => void;
  scope: Scope;
  fileCount: number;
  onResetScope: () => void;
  /** Called after each answer: the agent may have created or cancelled schedules. */
  onTurnFinished?: () => void;
  /** Sent once when the panel mounts, e.g. a follow-up about an inbox message. */
  initialPrompt?: string;
  /** Called once the initial prompt is sent, so the parent can forget it. */
  onInitialPromptSent?: () => void;
  /** A request from the page around the chat (e.g. a Next steps button); sent once per `n`, when the chat is free. */
  request?: { text: string; n: number };
  /** Docked beside other content (the finding page): a title instead of scope and New chat, and its own starters. */
  docked?: { title: ReactNode; intro: string; suggestions: string[]; placeholder?: string };
  /**
   * Spreadsheets attached in the chat are uploaded like any other (they appear in the data panel), and the
   * conversation focuses on them. Called with the new upload ids before the message is sent.
   */
  onAttached?: (uploadIds: string[]) => void;
}

const SPREADSHEET = /\.(xlsx|xlsm|xls|ods|csv|tsv)$/i;
const MAX_BYTES = 4 * 1024 * 1024;

interface UploadResult {
  uploadId?: string;
  format?: string;
  fileName: string;
  summary?: string;
  notes?: string[];
  error?: string;
}

export function ChatPanel({
  chatId,
  initialMessages,
  toolbar,
  onNewChat,
  scope,
  fileCount,
  onResetScope,
  onTurnFinished,
  initialPrompt,
  onInitialPromptSent,
  docked,
  request,
  onAttached,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const isMobile = useIsMobile();
  const [attached, setAttached] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const canAttach = Boolean(onAttached);
  const bottom = useRef<HTMLDivElement>(null);
  const [transport] = useState(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        // The server owns history: send only the new message plus request options.
        prepareSendMessagesRequest: ({ id, messages, body }) => ({
          body: { ...body, id, message: messages.at(-1), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
        }),
      }),
  );
  const { messages, sendMessage, status, stop, error } = useChat({
    id: chatId,
    messages: initialMessages,
    transport,
    onFinish: () => onTurnFinished?.(),
  });
  const busy = status === "submitted" || status === "streaming";
  const targets = usePolling<ShareTargets>("/api/share", 30_000);
  // With files attached, the message itself brings data, whatever the current focus.
  const noFiles = scope !== "all" && scope.length === 0 && attached.length === 0;

  // Each panel is keyed by chat, so this sends the seeded prompt exactly once for its new chat.
  const seeded = useRef(false);
  useEffect(() => {
    if (!initialPrompt || seeded.current) return;
    seeded.current = true;
    void sendMessage({ text: initialPrompt }, { body: scopeToRequest(scope) });
    onInitialPromptSent?.();
  }, [initialPrompt, sendMessage, scope, onInitialPromptSent]);

  // Requests from the page queue up (several quick clicks are all kept), and go out one at a time,
  // each once the previous answer is done.
  const lastRequest = useRef(0);
  const sending = useRef(false);
  const [queued, setQueued] = useState<string[]>([]);
  useEffect(() => {
    if (!request || request.n === lastRequest.current) return;
    lastRequest.current = request.n;
    setQueued((q) => [...q, request.text]);
  }, [request]);
  useEffect(() => {
    if (busy || sending.current || queued.length === 0) return;
    const [next, ...rest] = queued;
    sending.current = true;
    setQueued(rest);
    void sendMessage({ text: next! }, { body: scopeToRequest(scope) }).finally(() => {
      sending.current = false;
      setQueued((q) => [...q]);
    });
  }, [busy, queued, sendMessage, scope]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  function attach(files: FileList | File[]) {
    const list = [...files];
    const rejected = list.filter((f) => !SPREADSHEET.test(f.name) || f.size > MAX_BYTES);
    if (rejected.length > 0) toast.error(`${rejected.map((f) => f.name).join(", ")}: attach Excel, CSV or OpenDocument files up to 4 MB.`);
    // One file per name: uploads replace by name anyway, so a second "Report.xlsx" would be ambiguous.
    const next = [...attached];
    const skipped: string[] = [];
    for (const f of list.filter((f) => !rejected.includes(f))) {
      if (next.some((c) => c.name === f.name)) skipped.push(f.name);
      else next.push(f);
    }
    if (skipped.length > 0) toast.message(`Already attached: ${[...new Set(skipped)].join(", ")}`);
    setAttached(next);
  }

  /** One request per file: Vercel caps a request body at 4.5 MB, so several files together could be refused. */
  async function uploadOne(file: File): Promise<UploadResult> {
    try {
      const form = new FormData();
      form.append("files", file);
      const response = await fetch("/api/uploads", { method: "POST", body: form });
      const body = (await response.json().catch(() => ({ error: `${response.status} ${response.statusText}`.trim() }))) as {
        results?: UploadResult[];
        error?: string;
      };
      return body.results?.[0] ?? { fileName: file.name, error: body.error ?? "Upload failed" };
    } catch (error) {
      return { fileName: file.name, error: error instanceof Error ? error.message : String(error) };
    }
  }

  // The tour's "Try it" buttons: ask a real question, or open the file picker (workspace chat only).
  const submitRef = useRef<(text: string) => Promise<void>>(async () => undefined);
  useEffect(() => {
    submitRef.current = submit;
  });
  useEffect(() => {
    if (!canAttach) return;
    const ask = (event: Event) => void submitRef.current((event as CustomEvent<string>).detail);
    const choose = () => picker.current?.click();
    window.addEventListener(TOUR_ASK, ask);
    window.addEventListener(TOUR_ATTACH, choose);
    return () => {
      window.removeEventListener(TOUR_ASK, ask);
      window.removeEventListener(TOUR_ATTACH, choose);
    };
  }, [canAttach]);

  async function submit(text: string) {
    if ((!text.trim() && attached.length === 0) || busy || uploading) return;
    let message = text.trim();
    let nextScope = scope;
    if (attached.length > 0) {
      // Upload first, exactly as the data panel does, then send the message with one line per file.
      setUploading(true);
      const sent = attached;
      try {
        const results = await Promise.all(sent.map(uploadOne));
        const ids = results.flatMap((r) => (r.uploadId ? [r.uploadId] : []));
        const notes = results.map((r) => formatAttachmentNote({ fileName: r.fileName, format: r.format, summary: r.summary, notes: r.notes, error: r.error }));
        message = [...notes, message].filter(Boolean).join("\n");
        if (ids.length > 0) {
          // The attached file is preferred, not exclusive: the analyst answers from it by default and can still
          // reach the rest. With a selection, the new file joins it (otherwise the analyst couldn't see it).
          nextScope = scope === "all" ? "all" : [...new Set([...scope, ...ids])];
          onAttached?.(ids);
        }
        // Only what was sent: a file dropped while these uploaded stays attached for the next message.
        setAttached((current) => current.filter((f) => !sent.includes(f)));
      } finally {
        setUploading(false);
      }
    }
    // Scope travels with each message, so changing the selection mid-conversation applies to the next question.
    void sendMessage({ text: message }, { body: scopeToRequest(nextScope) });
    setInput("");
  }

  return (
    <div
      className="relative flex h-full flex-col"
      data-tour={canAttach ? "chat" : undefined}
      onDragOver={(e) => {
        if (!canAttach || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        if (!canAttach) return;
        e.preventDefault();
        setDragging(false);
        attach(e.dataTransfer.files);
      }}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-primary/60 bg-background/90">
          <FileSpreadsheet className="size-8 text-primary" />
          <p className="text-sm font-medium">Drop to attach to this conversation</p>
          <p className="text-xs text-muted-foreground">Excel, CSV or OpenDocument. It is added to your data and the chat focuses on it.</p>
        </div>
      )}
      <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
        {docked ? (
          docked.title
        ) : (
          <>
            {toolbar}
            <ScopeBar scope={scope} total={fileCount} onReset={onResetScope} />
            <Button variant="ghost" size="sm" className="ml-auto shrink-0 text-muted-foreground" onClick={onNewChat} disabled={busy || messages.length === 0}>
              <SquarePen className="size-4" />
              New chat
            </Button>
          </>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={docked ? "flex flex-col gap-6 px-4 py-5" : "mx-auto flex max-w-3xl flex-col gap-6 px-4 py-5 sm:px-6 sm:py-8"}>
          {messages.length === 0 && docked ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">{docked.intro}</p>
              <div className="flex flex-col gap-2">
                {docked.suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void submit(s)}
                    className="rounded-lg border bg-card px-3 py-2 text-left text-sm transition-colors hover:border-primary/40 hover:bg-primary/5"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : messages.length === 0 ? (
            <div className="space-y-8 pt-8">
              <div className="space-y-2">
                <h1 className="text-2xl font-semibold tracking-tight">Ask your data anything</h1>
                <p className="text-sm text-muted-foreground">
                  Attach any spreadsheet with the paperclip (or drop it here) and ask about it: sales, inventory, budgets, rent rolls, T12s. Answers are
                  computed with SQL; open any step to see the query and its rows. Ask for a schedule, an alert, or a watch that patrol keeps on your data, and
                  it is delivered here or in Teams.
                </p>
              </div>
              <Suggestions onPick={(s) => void submit(s)} />
            </div>
          ) : (
            messages.map((m, i) => (
              <MessageView
                key={m.id}
                message={m}
                question={questionBefore(messages, i)}
                complete={!(busy && i === messages.length - 1)}
                shareTargets={targets.data}
              />
            ))
          )}
          {status === "submitted" && (
            <p className="flex items-center gap-2 pl-10 text-sm text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Thinking…
            </p>
          )}
          {error && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">Something went wrong: {error.message}</p>}
          <div ref={bottom} />
        </div>
      </div>

      <form
        data-tour={canAttach ? "composer" : undefined}
        className={docked ? "shrink-0 px-4 pb-4" : "shrink-0 px-3 pb-3 sm:px-6 sm:pb-5"}
        onSubmit={(e) => {
          e.preventDefault();
          void submit(input);
        }}
      >
        <div className="relative mx-auto w-full max-w-3xl rounded-xl border bg-background shadow-sm focus-within:border-primary/50 focus-within:ring-3 focus-within:ring-primary/10">
          {attached.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-3 pt-3">
              {attached.map((f) => (
                <span
                  key={`${f.name}-${f.size}-${f.lastModified}`}
                  className="flex max-w-64 items-center gap-1.5 rounded-lg border bg-muted/40 py-1 pr-1 pl-2 text-xs"
                >
                  <FileSpreadsheet className="size-3.5 shrink-0 text-emerald-700" />
                  <span className="truncate">{f.name}</span>
                  <button
                    type="button"
                    className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                    onClick={() => setAttached((current) => current.filter((c) => c !== f))}
                    disabled={uploading}
                    aria-label={`Remove ${f.name}`}
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void submit(input);
              }
            }}
            placeholder={
              docked
                ? (docked.placeholder ?? "Ask about this finding…")
                : attached.length > 0
                  ? "Add a question, or just send to get a first look"
                  : noFiles
                    ? isMobile
                      ? "Select a file under Data, or attach one"
                      : "Select at least one file on the left, or attach one"
                    : isMobile
                      ? "Ask about your data…"
                      : "Ask about your data, attach a spreadsheet, or “every Monday at 9am send me…”"
            }
            disabled={noFiles || uploading}
            className={cn("max-h-48 min-h-[52px] resize-none border-0 bg-transparent py-3.5 pr-14 shadow-none focus-visible:ring-0", canAttach && "pl-11")}
          />
          {canAttach && (
            <>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="absolute bottom-2.5 left-2 size-8 text-muted-foreground"
                onClick={() => picker.current?.click()}
                disabled={busy || uploading}
                aria-label="Attach a spreadsheet"
                title="Attach a spreadsheet"
              >
                <Paperclip className="size-4" />
              </Button>
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                accept=".xlsx,.xlsm,.xls,.ods,.csv,.tsv"
                onChange={(e) => {
                  if (e.target.files) attach(e.target.files);
                  e.target.value = "";
                }}
              />
            </>
          )}
          {uploading && (
            <p className="flex items-center gap-1.5 px-3 pb-2 text-xs text-muted-foreground">
              <Loader2 className="size-3 animate-spin" /> Reading {attached.length === 1 ? attached[0]!.name : `${attached.length} files`}…
            </p>
          )}
          {busy ? (
            <Button type="button" size="icon" variant="secondary" className="absolute right-2.5 bottom-2.5 size-8" onClick={stop} aria-label="Stop">
              <Square className="size-3.5" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon"
              className="absolute right-2.5 bottom-2.5 size-8"
              disabled={(!input.trim() && attached.length === 0) || noFiles || uploading}
              aria-label="Send"
            >
              <ArrowUp className="size-4" />
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}

/** Text of the nearest user message before index i. */
function questionBefore(messages: { role: string; parts: { type: string; text?: string }[] }[], i: number): string | undefined {
  for (let j = i - 1; j >= 0; j--) {
    const m = messages[j];
    if (m?.role === "user") return questionText(m.parts.map((p) => p.text ?? "").join("")).trim() || undefined;
  }
  return undefined;
}
