"use client";

import { Check, ChevronDown, Copy, Mail, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { rememberEmail, shareAnswer, type ShareTargetJson, type ShareTargets } from "@/lib/share";
import { EmailDialog } from "./email-dialog";

interface MessageActionsProps {
  messageId: string;
  /** The user's question: becomes the Teams heading or email subject. */
  question: string;
  answer: string;
  targets: ShareTargets | undefined;
}

/** Copy or send a finished answer to Teams or email: the same outbox as scheduled messages. */
export function MessageActions({ messageId, question, answer, targets }: MessageActionsProps) {
  const [copied, setCopied] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const title = question.length > 120 ? `${question.slice(0, 117)}…` : question;

  async function send(target: ShareTargetJson, label: string) {
    const pending = toast.loading(`Sending to ${label}…`);
    try {
      await shareAnswer({ messageId, title, body: answer, target });
      toast.success(`Sent to ${label}`, { id: pending });
    } catch (error) {
      toast.error(`Could not send to ${label}`, { id: pending, description: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(answer);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="flex items-center gap-1 pt-1">
      <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs text-muted-foreground" onClick={() => void copy()}>
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        {copied ? "Copied" : "Copy"}
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs text-muted-foreground">
            <Send className="size-3.5" />
            Send
            <ChevronDown className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuLabel className="text-xs text-muted-foreground">Microsoft Teams</DropdownMenuLabel>
          {targets?.teams.map((t) => (
            <DropdownMenuItem key={t.id} onSelect={() => void send({ kind: "destination", destinationId: t.id }, "Teams").catch(() => {})}>
              <TeamsGlyph />
              Send to {t.label}
            </DropdownMenuItem>
          ))}
          {targets && targets.teams.length === 0 && (
            <DropdownMenuItem disabled className="text-xs">
              {targets.teamsNeedsHello ? "Message the bot in Teams once to connect" : "Teams is not set up on this server"}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!targets?.email} onSelect={() => setEmailOpen(true)}>
            <Mail className="size-4" />
            {targets?.email ? "Send by email…" : "Email is not set up"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <EmailDialog
        open={emailOpen}
        onOpenChange={setEmailOpen}
        onSend={async (to) => {
          await send({ kind: "email", to }, to);
          rememberEmail(to);
        }}
      />
    </div>
  );
}

function TeamsGlyph() {
  return <span className="flex size-4 items-center justify-center rounded-sm bg-[#5059C9] text-[9px] font-bold text-white">T</span>;
}
