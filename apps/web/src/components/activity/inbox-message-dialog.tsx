"use client";

import { AlertTriangle, CalendarClock, CheckCircle2, MessageSquarePlus, Play, Repeat } from "lucide-react";
import { toast } from "sonner";
import { CopyButton } from "@/components/chat/message-actions";
import { Markdown } from "@/components/chat/markdown";
import { SendMenu } from "@/components/chat/send-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePolling } from "@/hooks/use-polling";
import { formatDateTime, timeAgo } from "@/lib/format";
import { inboxKind } from "@/lib/schedule-kinds";
import type { ShareTargets } from "@/lib/share";
import type { NotificationJson } from "@/lib/types";
import { DeliveryBadge } from "./delivery-badge";

interface InboxMessageDialogProps {
  message: NotificationJson | null;
  onClose: () => void;
  /** Open a new chat seeded with this message, to ask about it. */
  onAskFollowUp: (message: NotificationJson) => void;
  onScheduleRun: () => void;
}

/** One delivered message in full: where it came from, the content, and what you can do next. */
export function InboxMessageDialog({ message, onClose, onAskFollowUp, onScheduleRun }: InboxMessageDialogProps) {
  const targets = usePolling<ShareTargets>("/api/share", 60_000);
  return (
    <Dialog open={message !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-0 p-0 sm:max-w-3xl" onOpenAutoFocus={(event) => event.preventDefault()}>
        {message && (
          <Body message={message} targets={targets.data} onClose={onClose} onAskFollowUp={onAskFollowUp} onScheduleRun={onScheduleRun} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Body({
  message,
  targets,
  onClose,
  onAskFollowUp,
  onScheduleRun,
}: Omit<InboxMessageDialogProps, "message"> & { message: NotificationJson; targets: ShareTargets | undefined }) {
  const source = message.source;
  const kind = inboxKind(message);

  async function runAgain() {
    if (!source) return;
    const response = await fetch(`/api/schedules/${source.scheduleId}/trigger`, { method: "POST" });
    if (!response.ok) return toast.error("Could not run the schedule");
    toast.success("Running now", { description: "A fresh copy will arrive in a few seconds." });
    onScheduleRun();
  }

  return (
    <>
      <DialogHeader className="border-b px-6 py-4 text-left">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 rounded-lg bg-primary/10 p-2 text-primary">
            <kind.icon className="size-4" />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <DialogTitle className="text-base leading-snug">{message.title}</DialogTitle>
            <DialogDescription className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <Badge variant="secondary" className="font-normal">{kind.label}</Badge>
              <DeliveryBadge delivery={message.delivery} past />
              <span>
                · {formatDateTime(message.createdAt)} · {timeAgo(message.createdAt)}
              </span>
            </DialogDescription>
          </div>
        </div>

        {source && (
          <div className="mt-3 flex items-center gap-2 rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
            {source.cadenceLabel.startsWith("One-time") ? <CalendarClock className="size-3.5 shrink-0" /> : <Repeat className="size-3.5 shrink-0" />}
            <span className="min-w-0 truncate">
              From <span className="font-medium text-foreground">{source.title}</span> · {source.cadenceLabel}
            </span>
            <span className="ml-auto shrink-0">
              {source.status === "active" ? (
                <Badge variant="outline" className="font-normal">Active</Badge>
              ) : source.status === "completed" ? (
                <Badge variant="outline" className="gap-1 font-normal text-emerald-700">
                  <CheckCircle2 className="size-3" />
                  Done
                </Badge>
              ) : (
                <Badge variant="outline" className="font-normal capitalize">{source.status}</Badge>
              )}
            </span>
          </div>
        )}
      </DialogHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        {message.delivery.status === "failed" && message.error && (
          <p className="mb-4 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <AlertTriangle className="mt-px size-3.5 shrink-0" />
            <span className="line-clamp-3">This message was not delivered: {message.error.replace(/^[A-Za-z]*Error:\s*/, "")}</span>
          </p>
        )}
        <Markdown>{message.body}</Markdown>
      </div>

      <DialogFooter className="m-0 flex-row items-center gap-1.5 rounded-b-xl border-t bg-muted/30 px-6 py-3 sm:justify-start">
        <CopyButton text={message.body} variant="outline" />
        <SendMenu messageId={`inbox-${message.id}`} title={message.title} body={message.body} targets={targets} variant="outline" />
        {source?.status === "active" && (
          <Button variant="outline" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={() => void runAgain()}>
            <Play className="size-3.5" />
            Run again
          </Button>
        )}
        <Button
          size="sm"
          className="ml-auto h-7 gap-1.5 px-2.5 text-xs"
          onClick={() => {
            onAskFollowUp(message);
            onClose();
          }}
        >
          <MessageSquarePlus className="size-3.5" />
          Ask a follow-up
        </Button>
      </DialogFooter>
    </>
  );
}
