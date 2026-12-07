"use client";

import { useState } from "react";
import { ActivityPanel } from "@/components/activity/activity-panel";
import { ChatPanel } from "@/components/chat/chat-panel";
import { DataPanel } from "@/components/data/data-panel";
import { usePolling } from "@/hooks/use-polling";
import type { Scope } from "@/lib/scope";
import type { NotificationJson, ScheduleJson, UploadJson } from "@/lib/types";

/** Three columns: data and focus on the left, chat in the middle, schedules and inbox on the right. */
export function Workspace() {
  const uploads = usePolling<UploadJson[]>("/api/uploads", 60_000);
  const schedules = usePolling<ScheduleJson[]>("/api/schedules", 15_000);
  const inbox = usePolling<NotificationJson[]>("/api/inbox", 5_000);
  const [scope, setScope] = useState<Scope>("all");

  return (
    <div className="grid h-full grid-cols-[280px_minmax(0,1fr)_320px] bg-background">
      <aside className="flex min-h-0 flex-col border-r bg-muted/30">
        <div className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <span className="flex size-6 items-center justify-center rounded-md bg-primary text-[11px] font-bold text-primary-foreground">B</span>
          <span className="text-sm font-semibold tracking-tight">BubbleGum Analyst</span>
        </div>
        <DataPanel
          uploads={uploads.data}
          scope={scope}
          onScopeChange={setScope}
          onDataChanged={() => void uploads.refresh()}
        />
      </aside>

      <main className="min-h-0 min-w-0">
        <ChatPanel
          scope={scope}
          fileCount={uploads.data?.length ?? 0}
          onResetScope={() => setScope("all")}
          onTurnFinished={() => void schedules.refresh()}
        />
      </main>

      <aside className="min-h-0 border-l bg-muted/30">
        <ActivityPanel schedules={schedules.data} inbox={inbox.data} onSchedulesChange={() => void schedules.refresh()} />
      </aside>
    </div>
  );
}
