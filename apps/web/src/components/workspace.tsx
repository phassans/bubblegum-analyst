"use client";

import { useCallback, useEffect, useState } from "react";
import { useDefaultLayout } from "react-resizable-panels";
import { ActivityPanel } from "@/components/activity/activity-panel";
import { AppHeader } from "@/components/app-header";
import { ChatHistory } from "@/components/chat/chat-history";
import { ChatPanel } from "@/components/chat/chat-panel";
import { DataPanel } from "@/components/data/data-panel";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { TOUR_ASK, TOUR_TARGET } from "@/components/tour";
import { useChatSession } from "@/hooks/use-chat-session";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { usePolling } from "@/hooks/use-polling";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ChatSnapshot, ChatSummaryJson } from "@/lib/chats";
import type { Scope } from "@/lib/scope";
import type { FindingJson, GoalJson, NotificationJson, ScheduleJson, UploadJson } from "@/lib/types";

/**
 * Three resizable columns: data and focus on the left, chat in the middle,
 * schedules and inbox on the right (on a phone, one at a time behind a Data / Chat / Activity switch). Column widths are remembered per browser;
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
    setPane("chat");
  }

  // Phones show one pane at a time: the tour (and asking from the tour) brings the right one forward.
  const isMobile = useIsMobile();
  const [pane, setPane] = useState<Pane>("chat");
  useEffect(() => {
    const onTarget = (event: Event) => {
      const target = PANE_OF_TARGET[(event as CustomEvent<string>).detail];
      if (target) setPane(target);
    };
    const toChat = () => setPane("chat");
    window.addEventListener(TOUR_TARGET, onTarget);
    window.addEventListener(TOUR_ASK, toChat);
    return () => {
      window.removeEventListener(TOUR_TARGET, onTarget);
      window.removeEventListener(TOUR_ASK, toChat);
    };
  }, []);

  const dataPane = (
    <div className="h-full min-h-0" data-tour="data">
      <DataPanel uploads={uploads.data} scope={scope} onScopeChange={setScope} onDataChanged={() => void uploads.refresh()} justAttached={justAttached} />
    </div>
  );

  const chatPane = session && (
    <ChatPanel
      key={session.id}
      chatId={session.id}
      initialMessages={session.snapshot?.messages ?? []}
      toolbar={
        <ChatHistory
          chats={chats.data}
          currentId={session.id}
          currentTitle={currentTitle}
          onOpen={(id) => {
            void open(id);
            setPane("chat");
          }}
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
  );

  const activityPane = (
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
  );

  // Until the browser says which layout (the server cannot), show only the header, so no pane mounts twice.
  if (isMobile === null) {
    return (
      <div className="flex h-full flex-col bg-background">
        <AppHeader />
      </div>
    );
  }

  if (isMobile) {
    // Phones: one pane at a time, all kept mounted so a streaming answer or an upload is never cut off.
    return (
      <div className="flex h-full flex-col bg-background">
        <AppHeader />
        <div className="flex shrink-0 gap-1 border-b bg-muted/30 p-1.5" role="tablist" aria-label="Workspace">
          {PANES.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={pane === id}
              onClick={() => setPane(id)}
              className={cn(
                "flex-1 rounded-md py-1.5 text-xs font-medium transition-colors",
                pane === id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              {label}
              {id === "data" && uploads.data ? ` · ${uploads.data.length}` : ""}
            </button>
          ))}
        </div>
        <div className={cn("min-h-0 flex-1 bg-muted/30", pane !== "data" && "hidden")}>{dataPane}</div>
        <div className={cn("min-h-0 flex-1", pane !== "chat" && "hidden")}>{chatPane}</div>
        <div className={cn("min-h-0 flex-1 bg-muted/30", pane !== "activity" && "hidden")}>{activityPane}</div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-background">
      <AppHeader />
      <ResizablePanelGroup
        orientation="horizontal"
        defaultLayout={layout.defaultLayout}
        onLayoutChanged={layout.onLayoutChanged}
        className="min-h-0 flex-1 bg-background"
      >
        <ResizablePanel id="data" defaultSize="20" minSize="14" maxSize="40" className="flex flex-col bg-muted/30">
          {dataPane}
        </ResizablePanel>

        <ResizableHandle withHandle />

        <ResizablePanel id="chat" defaultSize="58" minSize="35" className="min-w-0">
          {chatPane}
        </ResizablePanel>

        <ResizableHandle withHandle />

        <ResizablePanel id="activity" defaultSize="22" minSize="16" maxSize="40" className="bg-muted/30">
          {activityPane}
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

type Pane = "data" | "chat" | "activity";
const PANES: { id: Pane; label: string }[] = [
  { id: "data", label: "Data" },
  { id: "chat", label: "Chat" },
  { id: "activity", label: "Activity" },
];
/** Which pane each tour step's outlined element lives in, so the tour can show it on a phone. */
const PANE_OF_TARGET: Record<string, Pane> = { data: "data", chat: "chat", composer: "chat", activity: "activity" };

function followUpPrompt(message: NotificationJson): string {
  return `About my "${message.title}" message from ${formatDateTime(message.createdAt)}:\n\n${message.body}\n\nWhat stands out, and what should I look into next?`;
}
