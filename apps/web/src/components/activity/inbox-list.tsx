"use client";

import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Markdown } from "@/components/chat/markdown";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDateTime, timeAgo } from "@/lib/format";
import type { NotificationJson } from "@/lib/types";
import { cn } from "@/lib/utils";
import { EmptyHint } from "./schedule-list";

/** Scheduled messages delivered to the web: compact previews, full message in a dialog. */
export function InboxList({ items, onCleared }: { items: NotificationJson[]; onCleared: () => void }) {
  const [open, setOpen] = useState<NotificationJson | null>(null);
  const fresh = useNewArrivals(items);

  if (items.length === 0) return <EmptyHint>Scheduled messages for the web land here. Teams schedules are delivered in Teams.</EmptyHint>;

  async function clearAll() {
    const response = await fetch("/api/inbox", { method: "DELETE" });
    if (!response.ok) return toast.error("Could not clear the inbox");
    toast.success("Inbox cleared");
    onCleared();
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
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => setOpen(item)}
              className={cn(
                "w-full rounded-lg border bg-background p-3 text-left transition-colors hover:border-primary/40",
                fresh.has(item.id) && "border-primary/50 bg-primary/5",
              )}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[13px] font-medium">{item.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(item.createdAt)}</span>
              </div>
              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{preview(item.body)}</p>
            </button>
          </li>
        ))}
      </ul>

      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-2xl">
          {open && (
            <>
              <DialogHeader>
                <DialogTitle>{open.title}</DialogTitle>
                <DialogDescription>Delivered {formatDateTime(open.createdAt)}</DialogDescription>
              </DialogHeader>
              <Markdown>{open.body}</Markdown>
            </>
          )}
        </DialogContent>
      </Dialog>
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
