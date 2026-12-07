"use client";

import type { ReactNode } from "react";
import { ChatPanel } from "@/components/chat/chat-panel";
import { TablesList } from "@/components/data/tables-list";
import { UploadZone } from "@/components/data/upload-zone";
import { InboxPanel } from "@/components/inbox/inbox-panel";
import { SchedulesPanel } from "@/components/schedules/schedules-panel";
import { ScrollArea } from "@/components/ui/scroll-area";
import { usePolling } from "@/hooks/use-polling";
import type { NotificationJson, ScheduleJson, TableJson } from "@/lib/types";

/** Three-column workspace: data on the left, chat in the middle, schedules and inbox on the right. */
export function Workspace() {
  const tables = usePolling<TableJson[]>("/api/tables", 60_000);
  const schedules = usePolling<ScheduleJson[]>("/api/schedules", 15_000);
  const inbox = usePolling<NotificationJson[]>("/api/inbox", 5_000);

  return (
    <div className="grid h-full grid-cols-[260px_1fr_300px]">
      <aside className="flex flex-col border-r bg-background">
        <header className="flex items-center gap-2 border-b px-4 py-3">
          <span className="size-2.5 rounded-full bg-primary" />
          <span className="text-sm font-semibold">BubbleGum Analyst</span>
        </header>
        <ScrollArea className="flex-1">
          <div className="space-y-4 p-4">
            <UploadZone onUploaded={() => void tables.refresh()} />
            <Section title="Tables">
              <TablesList tables={tables.data} />
            </Section>
          </div>
        </ScrollArea>
      </aside>

      <main className="min-h-0 bg-background/60">
        <ChatPanel onActivity={() => void schedules.refresh()} />
      </main>

      <aside className="flex min-h-0 flex-col border-l bg-background">
        <ScrollArea className="flex-1">
          <div className="space-y-6 p-4">
            <Section title="Schedules">
              <SchedulesPanel schedules={schedules.data} onChange={() => void schedules.refresh()} />
            </Section>
            <Section title="Inbox">
              <InboxPanel items={inbox.data} />
            </Section>
          </div>
        </ScrollArea>
      </aside>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{title}</h2>
      {children}
    </section>
  );
}
