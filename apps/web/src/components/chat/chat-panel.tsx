"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { ArrowUp, Loader2, SquarePen, Square } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { usePolling } from "@/hooks/use-polling";
import { scopeToRequest, type Scope } from "@/lib/scope";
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
}

export function ChatPanel({ chatId, initialMessages, toolbar, onNewChat, scope, fileCount, onResetScope, onTurnFinished, initialPrompt, onInitialPromptSent, docked, request }: ChatPanelProps) {
  const [input, setInput] = useState("");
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
  const noFiles = scope !== "all" && scope.length === 0;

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

  function submit(text: string) {
    if (!text.trim() || busy) return;
    // Scope travels with each message, so changing the selection mid-conversation applies to the next question.
    void sendMessage({ text }, { body: scopeToRequest(scope) });
    setInput("");
  }

  return (
    <div className="flex h-full flex-col">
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
        <div className={docked ? "flex flex-col gap-6 px-4 py-5" : "mx-auto flex max-w-3xl flex-col gap-6 px-6 py-8"}>
          {messages.length === 0 && docked ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">{docked.intro}</p>
              <div className="flex flex-col gap-2">
                {docked.suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => submit(s)}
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
                <h1 className="text-2xl font-semibold tracking-tight">Ask your portfolio anything</h1>
                <p className="text-sm text-muted-foreground">
                  Answers are computed with SQL over your rent rolls, T12s and other sheets. Open any step to see the query and its rows.
                  Ask for a schedule and it is delivered here or in Teams.
                </p>
              </div>
              <Suggestions onPick={submit} />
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
        className={docked ? "shrink-0 px-4 pb-4" : "shrink-0 px-6 pb-5"}
        onSubmit={(e) => {
          e.preventDefault();
          submit(input);
        }}
      >
        <div className="relative mx-auto w-full max-w-3xl rounded-xl border bg-background shadow-sm focus-within:border-primary/50 focus-within:ring-3 focus-within:ring-primary/10">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit(input);
              }
            }}
            placeholder={docked ? (docked.placeholder ?? "Ask about this finding…") : noFiles ? "Select at least one file on the left" : "Ask about your data, or “every Monday at 9am send me…”"}
            disabled={noFiles}
            className="max-h-48 min-h-[52px] resize-none border-0 bg-transparent py-3.5 pr-14 shadow-none focus-visible:ring-0"
          />
          {busy ? (
            <Button type="button" size="icon" variant="secondary" className="absolute right-2.5 bottom-2.5 size-8" onClick={stop} aria-label="Stop">
              <Square className="size-3.5" />
            </Button>
          ) : (
            <Button type="submit" size="icon" className="absolute right-2.5 bottom-2.5 size-8" disabled={!input.trim() || noFiles} aria-label="Send">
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
    if (m?.role === "user") return m.parts.map((p) => p.text ?? "").join("").trim() || undefined;
  }
  return undefined;
}
