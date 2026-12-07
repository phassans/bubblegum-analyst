"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ShareTargets } from "@/lib/share";
import { SendMenu } from "./send-menu";

interface MessageActionsProps {
  messageId: string;
  /** The user's question: becomes the Teams heading or email subject. */
  question: string;
  answer: string;
  targets: ShareTargets | undefined;
}

/** Copy or send a finished answer to Teams or email. */
export function MessageActions({ messageId, question, answer, targets }: MessageActionsProps) {
  const title = question.length > 120 ? `${question.slice(0, 117)}…` : question;
  return (
    <div className="flex items-center gap-1 pt-1">
      <CopyButton text={answer} />
      <SendMenu messageId={messageId} title={title} body={answer} targets={targets} />
    </div>
  );
}

export function CopyButton({ text, variant = "ghost" }: { text: string; variant?: "ghost" | "outline" }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <Button
      variant={variant}
      size="sm"
      className={variant === "ghost" ? "h-7 gap-1.5 px-2 text-xs text-muted-foreground" : "h-7 gap-1.5 px-2 text-xs"}
      onClick={() => void copy()}
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}
