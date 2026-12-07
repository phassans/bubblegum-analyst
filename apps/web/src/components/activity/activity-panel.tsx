"use client";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { GoalJson, NotificationJson, ScheduleJson } from "@/lib/types";
import { GoalList } from "./goal-list";
import { InboxList } from "./inbox-list";
import { ScheduleList } from "./schedule-list";

interface ActivityPanelProps {
  schedules: ScheduleJson[] | undefined;
  inbox: NotificationJson[] | undefined;
  goals: GoalJson[] | undefined;
  onGoalsChange: () => void;
  onSchedulesChange: () => void;
  onInboxChange: () => void;
  onAskFollowUp: (message: NotificationJson) => void;
}

/** Right column: what will be sent (schedules), long-running work (goals: patrol and tasks), and what has been sent (inbox). */
export function ActivityPanel({ schedules, inbox, goals, onGoalsChange, onSchedulesChange, onInboxChange, onAskFollowUp }: ActivityPanelProps) {
  const active = (schedules ?? []).filter((s) => s.status === "active");
  const running = (goals ?? []).filter((g) => g.status === "running" || g.status === "queued");
  return (
    <Tabs defaultValue="schedules" className="flex h-full flex-col gap-0">
      <div className="px-4 pt-4 pb-3">
        <TabsList className="w-full">
          <TabsTrigger value="schedules">Schedules{active.length > 0 && <Count n={active.length} />}</TabsTrigger>
          <TabsTrigger value="goals">Goals{running.length > 0 && <Count n={running.length} />}</TabsTrigger>
          <TabsTrigger value="inbox">Inbox{inbox && inbox.length > 0 && <Count n={inbox.length} />}</TabsTrigger>
        </TabsList>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="px-4 pb-4">
          <TabsContent value="schedules">
            {schedules && <ScheduleList schedules={schedules} onChange={onSchedulesChange} />}
          </TabsContent>
          <TabsContent value="goals">{goals && <GoalList goals={goals} onChange={onGoalsChange} />}</TabsContent>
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
