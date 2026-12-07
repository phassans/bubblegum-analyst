"use client";

import { Bell, CalendarClock, FileBarChart, MessageSquare, Play, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import type { ScheduleJson } from "@/lib/types";

const KIND_ICON = { message: MessageSquare, report: FileBarChart, alert: Bell } as const;

export function SchedulesPanel({ schedules, onChange }: { schedules: ScheduleJson[] | undefined; onChange: () => void }) {
  if (!schedules) return null;
  const visible = schedules.filter((s) => s.status === "active");
  if (visible.length === 0)
    return <p className="text-xs text-muted-foreground">Nothing scheduled. Ask in chat, e.g. “every weekday at 8am send me delinquency”.</p>;

  async function act(id: string, action: "trigger" | "cancel") {
    const response = await fetch(action === "trigger" ? `/api/schedules/${id}/trigger` : `/api/schedules/${id}`, {
      method: action === "trigger" ? "POST" : "DELETE",
    });
    if (!response.ok) toast.error((await response.json()).error ?? "Request failed");
    else toast.success(action === "trigger" ? "Running now. It will arrive in a few seconds." : "Schedule cancelled");
    onChange();
  }

  return (
    <ul className="space-y-2">
      {visible.map((s) => {
        const Icon = KIND_ICON[s.action.type];
        return (
          <li key={s.id} className="group rounded-md border bg-background px-2.5 py-2 text-xs">
            <div className="flex items-center gap-1.5">
              <Icon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate font-medium">{s.title}</span>
              {s.action.type === "alert" && s.alertState === "firing" && <Badge variant="destructive" className="h-4 px-1 text-[10px]">firing</Badge>}
              <div className="ml-auto flex opacity-0 transition-opacity group-hover:opacity-100">
                <Button size="icon" variant="ghost" className="size-6" onClick={() => void act(s.id, "trigger")} aria-label="Run now">
                  <Play className="size-3" />
                </Button>
                <Button size="icon" variant="ghost" className="size-6" onClick={() => void act(s.id, "cancel")} aria-label="Cancel">
                  <X className="size-3" />
                </Button>
              </div>
            </div>
            <p className="mt-1 flex items-center gap-1 pl-5 text-muted-foreground">
              <CalendarClock className="size-3" />
              {s.nextRunAt ? formatDateTime(s.nextRunAt) : "—"}
              {s.cadence.type === "cron" && <span className="font-mono">· {s.cadence.cron}</span>}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
