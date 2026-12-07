"use client";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PatrolStatusCard } from "@/components/patrol/patrol-status-card";
import type { FindingJson, GoalJson, NotificationJson, ScheduleJson } from "@/lib/types";
import { InboxList } from "./inbox-list";
import { ScheduleList } from "./schedule-list";

interface ActivityPanelProps {
  schedules: ScheduleJson[] | undefined;
  inbox: NotificationJson[] | undefined;
  goals: GoalJson[] | undefined;
  findings: FindingJson[] | undefined;
  onSchedulesChange: () => void;
  onInboxChange: () => void;
  onAskFollowUp: (message: NotificationJson) => void;
}

/** Right column: patrol at a glance, what will be sent (schedules), and what has been sent (inbox). */
export function ActivityPanel({ schedules, inbox, goals, findings, onSchedulesChange, onInboxChange, onAskFollowUp }: ActivityPanelProps) {
  const active = (schedules ?? []).filter((s) => s.status === "active");
  return (
    <Tabs defaultValue="schedules" className="flex h-full flex-col gap-0">
      <div className="space-y-3 px-4 pt-4 pb-3">
        <PatrolStatusCard goals={goals} findings={findings} />
        <TabsList className="w-full">
          <TabsTrigger value="schedules">Schedules{active.length > 0 && <Count n={active.length} />}</TabsTrigger>
          <TabsTrigger value="inbox">Inbox{inbox && inbox.length > 0 && <Count n={inbox.length} />}</TabsTrigger>
        </TabsList>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="px-4 pb-4">
          <TabsContent value="schedules">
            {schedules && <ScheduleList schedules={schedules} onChange={onSchedulesChange} />}
          </TabsContent>
          <TabsContent value="inbox">
            {inbox && (
              <InboxList
                items={inbox}
                onChanged={() => {
                  onInboxChange();
                  onSchedulesChange();
                }}
                onAskFollowUp={onAskFollowUp}
              />
            )}
          </TabsContent>
        </div>
      </div>
    </Tabs>
  );
}

function Count({ n }: { n: number }) {
  return <span className="ml-1.5 rounded-full bg-muted-foreground/15 px-1.5 text-[10px] tabular-nums">{n}</span>;
}
