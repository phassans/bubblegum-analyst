"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { ArrowUp, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MessageView } from "./message-view";
import { Suggestions } from "./suggestions";

export function ChatPanel({ onActivity }: { onActivity?: () => void }) {
  const [input, setInput] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const { messages, sendMessage, status, stop, error } = useChat({
    transport: new DefaultChatTransport({
      api: "/api/chat",
      body: () => ({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    }),
    onFinish: () => onActivity?.(), // schedules may have changed
  });
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const submit = (text: string) => {
    if (!text.trim() || busy) return;
    void sendMessage({ text });
    setInput("");
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto flex max-w-3xl flex-col gap-5">
          {messages.length === 0 && (
            <div className="mt-20 space-y-6 text-center">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">Ask your portfolio anything</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  Upload rent rolls, T12s or any spreadsheet, then ask in plain English. Every number is computed with SQL you can inspect.
                </p>
              </div>
              <Suggestions onPick={submit} />
            </div>
          )}
          {messages.map((m) => (
            <MessageView key={m.id} message={m} />
          ))}
          {status === "submitted" && <p className="animate-pulse text-sm text-muted-foreground">Thinking…</p>}
          {error && <p className="text-sm text-destructive">Something went wrong: {error.message}</p>}
          <div ref={bottom} />
        </div>
      </div>

      <form
        className="border-t bg-background px-6 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit(input);
        }}
      >
        <div className="relative mx-auto max-w-3xl">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit(input);
              }
            }}
            placeholder="Ask about your data, or say “every Monday at 9am send me…”"
            className="min-h-14 resize-none pr-14"
          />
          {busy ? (
            <Button type="button" size="icon" variant="secondary" className="absolute right-2 bottom-2" onClick={stop} aria-label="Stop">
              <Square className="size-4" />
            </Button>
          ) : (
            <Button type="submit" size="icon" className="absolute right-2 bottom-2" disabled={!input.trim()} aria-label="Send">
              <ArrowUp className="size-4" />
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
