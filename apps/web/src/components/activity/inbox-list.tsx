"use client";

import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { timeAgo } from "@/lib/format";
import { inboxKind } from "@/lib/schedule-kinds";
import type { NotificationJson } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DeliveryBadge } from "./delivery-badge";
import { InboxMessageDialog } from "./inbox-message-dialog";
import { EmptyHint } from "./schedule-list";

interface InboxListProps {
  items: NotificationJson[];
  onChanged: () => void;
  onAskFollowUp: (message: NotificationJson) => void;
}

/** Every message the app sent (web inbox, Teams, email): compact previews, the full message in a dialog. */
export function InboxList({ items, onChanged, onAskFollowUp }: InboxListProps) {
  const [open, setOpen] = useState<NotificationJson | null>(null);
  const fresh = useNewArrivals(items);

  if (items.length === 0) return <EmptyHint>Everything the analyst sends shows up here: reminders, reports and alerts, whether they went to this inbox, Teams or email.</EmptyHint>;

  async function clearAll() {
    const response = await fetch("/api/inbox", { method: "DELETE" });
    if (!response.ok) return toast.error("Could not clear the inbox");
    toast.success("Inbox cleared");
    onChanged();
  }

  return (
    <>
      <div className="mb-2 flex justify-end">
        <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs text-muted-foreground" onClick={() => void clearAll()}>
          <Trash2 className="size-3.5" />
          Clear all
        </Button>
      </div>
      <ul className="space-y-2">
        {items.map((item) => {
          const kind = inboxKind(item);
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => setOpen(item)}
                className={cn(
                  "w-full rounded-lg border bg-background p-3 text-left transition-colors hover:border-primary/40",
                  fresh.has(item.id) && "border-primary/50 bg-primary/5",
                )}
              >
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 rounded-md bg-primary/10 p-1.5 text-primary">
                    <kind.icon className="size-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[13px] font-medium">{item.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(item.createdAt)}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{preview(item.body)}</p>
                    <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground/80">
                      <span className="shrink-0">{kind.label}</span>
                      <span aria-hidden>·</span>
                      <DeliveryBadge delivery={item.delivery} past />
                    </div>
                  </div>
                </div>
              </button>
            </li>
          );
        })}
      </ul>

      <InboxMessageDialog message={open} onClose={() => setOpen(null)} onAskFollowUp={onAskFollowUp} onScheduleRun={onChanged} />
    </>
  );
}

/** First prose paragraph, without Markdown tables or emphasis. */
function preview(body: string): string {
  const paragraph = body.split("\n\n").find((p) => !p.trim().startsWith("|")) ?? body;
  return paragraph.replace(/[*_`#]/g, "").trim();
}

/** Ids that arrived since the panel first loaded; each new one also pops a toast. */
function useNewArrivals(items: NotificationJson[]): Set<string> {
  const known = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (known.current) {
      const arrived = items.filter((i) => !known.current!.has(i.id));
      for (const item of arrived) toast(item.title, { description: arrivalNote(item) });
      if (arrived.length) setFresh((prev) => new Set([...prev, ...arrived.map((a) => a.id)]));
    }
    known.current = new Set(items.map((i) => i.id));
  }, [items]);
  return fresh;
}

function arrivalNote(item: NotificationJson): string {
  if (item.delivery.status === "failed") return `Could not send to ${item.delivery.label}`;
  if (item.delivery.kind === "web") return "New message in your inbox";
  if (item.delivery.status === "sending") return `Sending to ${item.delivery.label}…`;
  return item.delivery.kind === "teams" ? "Sent to Teams" : `Emailed to ${item.delivery.label}`;
}
