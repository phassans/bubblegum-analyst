"use client";

import { useCallback, useState } from "react";
import { useDefaultLayout } from "react-resizable-panels";
import { ActivityPanel } from "@/components/activity/activity-panel";
import { AppNav } from "@/components/app-nav";
import { ChatHistory } from "@/components/chat/chat-history";
import { ChatPanel } from "@/components/chat/chat-panel";
import { DataPanel } from "@/components/data/data-panel";
import { TourButton, TourPanel, useTour } from "@/components/tour";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { useChatSession } from "@/hooks/use-chat-session";
import { usePolling } from "@/hooks/use-polling";
import { formatDateTime } from "@/lib/format";
import type { ChatSnapshot, ChatSummaryJson } from "@/lib/chats";
import type { Scope } from "@/lib/scope";
import type { FindingJson, GoalJson, NotificationJson, ScheduleJson, UploadJson } from "@/lib/types";

/**
 * Three resizable columns: data and focus on the left, chat in the middle,
 * schedules and inbox on the right. Column widths are remembered per browser;
 * the open chat is in the URL and its messages are saved on the server.
 */
export function Workspace() {
  const uploads = usePolling<UploadJson[]>("/api/uploads", 60_000);
  const schedules = usePolling<ScheduleJson[]>("/api/schedules", 15_000);
  const inbox = usePolling<NotificationJson[]>("/api/inbox", 5_000);
  const chats = usePolling<ChatSummaryJson[]>("/api/chats", 60_000);
  const goals = usePolling<GoalJson[]>("/api/goals", 5_000);
  const findings = usePolling<FindingJson[]>("/api/patrol/findings", 30_000);
  const [scope, setScope] = useState<Scope>("all");
  const [justAttached, setJustAttached] = useState<string[]>([]);
  const tour = useTour();
  const layout = useDefaultLayout({ id: "workspace-columns", onlySaveAfterUserInteractions: true });

  // Reopening a chat restores the file focus it was using.
  const restoreFocus = useCallback((snapshot: ChatSnapshot) => setScope(snapshot.uploadIds ?? "all"), []);
  const { session, open, startNew } = useChatSession(restoreFocus);

  const currentTitle = chats.data?.find((c) => c.id === session?.id)?.title ?? "New chat";

  // A follow-up question about an inbox message, sent as the first message of a fresh chat.
  const [seed, setSeed] = useState<{ chatId: string; prompt: string } | null>(null);

  function newChat() {
    setScope("all");
    return startNew();
  }

  const clearSeed = useCallback(() => setSeed(null), []);

  function askFollowUp(message: NotificationJson) {
    const chatId = newChat();
    setSeed({ chatId, prompt: followUpPrompt(message) });
  }

  return (
    <ResizablePanelGroup orientation="horizontal" defaultLayout={layout.defaultLayout} onLayoutChanged={layout.onLayoutChanged} className="bg-background">
      <ResizablePanel id="data" defaultSize="20" minSize="14" maxSize="40" className="flex flex-col bg-muted/30">
        <div className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <AppNav />
          <div className="ml-auto">
            <TourButton onClick={tour.show} />
          </div>
        </div>
        <div className="min-h-0 flex-1" data-tour="data">
          <DataPanel uploads={uploads.data} scope={scope} onScopeChange={setScope} onDataChanged={() => void uploads.refresh()} justAttached={justAttached} />
        </div>
      </ResizablePanel>

      <ResizableHandle withHandle />

      <ResizablePanel id="chat" defaultSize="58" minSize="35" className="min-w-0">
        {session && (
          <ChatPanel
            key={session.id}
            chatId={session.id}
            initialMessages={session.snapshot?.messages ?? []}
            toolbar={
              <ChatHistory
                chats={chats.data}
                currentId={session.id}
                currentTitle={currentTitle}
                onOpen={(id) => void open(id)}
                onDeleted={(id) => {
                  void chats.refresh();
                  if (id === session.id) newChat();
                }}
              />
            }
            onNewChat={newChat}
            scope={scope}
            fileCount={uploads.data?.length ?? 0}
            onResetScope={() => setScope("all")}
            onAttached={(ids) => {
              // Attached in chat: listed in the data panel like any upload and marked there. The selection is
              // kept (all data stays all data); a selection gains the new file so the analyst can see it.
              setScope((current) => (current === "all" ? "all" : [...new Set([...current, ...ids])]));
              setJustAttached(ids);
              void uploads.refresh();
            }}
            initialPrompt={seed?.chatId === session.id ? seed.prompt : undefined}
            onInitialPromptSent={clearSeed}
            onTurnFinished={() => {
              void schedules.refresh();
              void chats.refresh();
              void goals.refresh();
            }}
          />
        )}
      </ResizablePanel>

      <ResizableHandle withHandle />

      <ResizablePanel id="activity" defaultSize="22" minSize="16" maxSize="40" className="bg-muted/30">
        <div className="h-full" data-tour="activity">
          <ActivityPanel
            schedules={schedules.data}
            inbox={inbox.data}
            goals={goals.data}
            findings={findings.data}
            onSchedulesChange={() => void schedules.refresh()}
            onInboxChange={() => void inbox.refresh()}
            onAskFollowUp={askFollowUp}
          />
        </div>
      </ResizablePanel>
      {tour.open && <TourPanel onClose={tour.close} />}
    </ResizablePanelGroup>
  );
}

function followUpPrompt(message: NotificationJson): string {
  return `About my "${message.title}" message from ${formatDateTime(message.createdAt)}:\n\n${message.body}\n\nWhat stands out, and what should I look into next?`;
}
