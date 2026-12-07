"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { Markdown } from "@/components/chat/markdown";
import { timeAgo } from "@/lib/format";
import type { NotificationJson } from "@/lib/types";

/** Scheduled messages delivered to the web. New arrivals also pop a toast. */
export function InboxPanel({ items }: { items: NotificationJson[] | undefined }) {
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!items) return;
    if (seen.current) {
      for (const item of items) if (!seen.current.has(item.id)) toast(item.title, { description: "New message in your inbox" });
    }
    seen.current = new Set(items.map((i) => i.id));
  }, [items]);

  if (!items) return null;
  if (items.length === 0) return <p className="text-xs text-muted-foreground">Scheduled messages for the web land here.</p>;
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item.id} className="rounded-md border bg-background px-2.5 py-2">
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="font-medium">{item.title}</span>
            <span className="shrink-0 text-muted-foreground">{timeAgo(item.createdAt)}</span>
          </div>
          <div className="mt-1 max-h-48 overflow-auto text-muted-foreground [&_.prose-chat]:text-xs">
            <Markdown>{item.body}</Markdown>
          </div>
        </li>
      ))}
    </ul>
  );
}
