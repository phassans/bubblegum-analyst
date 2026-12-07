"use client";

import { useState } from "react";
import { useDefaultLayout } from "react-resizable-panels";
import { ActivityPanel } from "@/components/activity/activity-panel";
import { ChatPanel } from "@/components/chat/chat-panel";
import { DataPanel } from "@/components/data/data-panel";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { usePolling } from "@/hooks/use-polling";
import type { Scope } from "@/lib/scope";
import type { NotificationJson, ScheduleJson, UploadJson } from "@/lib/types";

/**
 * Three resizable columns: data and focus on the left, chat in the middle,
 * schedules and inbox on the right. Column widths are remembered per browser.
 */
export function Workspace() {
  const uploads = usePolling<UploadJson[]>("/api/uploads", 60_000);
  const schedules = usePolling<ScheduleJson[]>("/api/schedules", 15_000);
  const inbox = usePolling<NotificationJson[]>("/api/inbox", 5_000);
  const [scope, setScope] = useState<Scope>("all");
  const layout = useDefaultLayout({ id: "workspace-columns", onlySaveAfterUserInteractions: true });

  return (
    <ResizablePanelGroup orientation="horizontal" defaultLayout={layout.defaultLayout} onLayoutChanged={layout.onLayoutChanged} className="bg-background">
      <ResizablePanel id="data" defaultSize="20" minSize="14" maxSize="40" className="flex flex-col bg-muted/30">
        <div className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <span className="flex size-6 items-center justify-center rounded-md bg-primary text-[11px] font-bold text-primary-foreground">B</span>
          <span className="truncate text-sm font-semibold tracking-tight">BubbleGum Analyst</span>
        </div>
        <div className="min-h-0 flex-1">
          <DataPanel uploads={uploads.data} scope={scope} onScopeChange={setScope} onDataChanged={() => void uploads.refresh()} />
        </div>
      </ResizablePanel>

      <ResizableHandle withHandle />

      <ResizablePanel id="chat" defaultSize="58" minSize="35" className="min-w-0">
        <ChatPanel
          scope={scope}
          fileCount={uploads.data?.length ?? 0}
          onResetScope={() => setScope("all")}
          onTurnFinished={() => void schedules.refresh()}
        />
      </ResizablePanel>

      <ResizableHandle withHandle />

      <ResizablePanel id="activity" defaultSize="22" minSize="16" maxSize="40" className="bg-muted/30">
        <ActivityPanel schedules={schedules.data} inbox={inbox.data} onSchedulesChange={() => void schedules.refresh()} />
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
