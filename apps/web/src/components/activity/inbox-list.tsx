"use client";

import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { timeAgo } from "@/lib/format";
import { SCHEDULE_KINDS } from "@/lib/schedule-kinds";
import type { NotificationJson } from "@/lib/types";
import { cn } from "@/lib/utils";
import { InboxMessageDialog } from "./inbox-message-dialog";
import { EmptyHint } from "./schedule-list";

interface InboxListProps {
  items: NotificationJson[];
  onChanged: () => void;
  onAskFollowUp: (message: NotificationJson) => void;
}

/** Scheduled messages delivered to the web: compact previews, the full message in a dialog. */
export function InboxList({ items, onChanged, onAskFollowUp }: InboxListProps) {
  const [open, setOpen] = useState<NotificationJson | null>(null);
  const fresh = useNewArrivals(items);

  if (items.length === 0) return <EmptyHint>Scheduled messages for the web land here. Teams schedules are delivered in Teams.</EmptyHint>;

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
          const kind = SCHEDULE_KINDS[item.source?.kind ?? "message"];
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
                    <p className="mt-1.5 text-[11px] text-muted-foreground/80">
                      {kind.label}
                      {item.source?.cadenceLabel && item.source.status !== "completed" ? ` · ${item.source.cadenceLabel}` : ""}
                    </p>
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
      for (const item of arrived) toast(item.title, { description: "New message in your inbox" });
      if (arrived.length) setFresh((prev) => new Set([...prev, ...arrived.map((a) => a.id)]));
    }
    known.current = new Set(items.map((i) => i.id));
  }, [items]);
  return fresh;
}
