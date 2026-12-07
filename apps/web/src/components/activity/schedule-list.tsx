"use client";

import { Bell, CalendarClock, FileBarChart, MessageSquare, Play, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDateTime } from "@/lib/format";
import type { ScheduleJson } from "@/lib/types";

const KIND = {
  message: { icon: MessageSquare, label: "Reminder" },
  report: { icon: FileBarChart, label: "Report" },
  alert: { icon: Bell, label: "Alert" },
} as const;

export function ScheduleList({ schedules, onChange }: { schedules: ScheduleJson[]; onChange: () => void }) {
  if (schedules.length === 0) {
    return (
      <EmptyHint>
        Nothing scheduled yet. Try “every Monday at 9am send me vacancy by property” or “alert me if delinquency goes above 5%”.
      </EmptyHint>
    );
  }

  async function act(id: string, action: "run" | "cancel") {
    const response = await fetch(action === "run" ? `/api/schedules/${id}/trigger` : `/api/schedules/${id}`, {
      method: action === "run" ? "POST" : "DELETE",
    });
    if (!response.ok) toast.error((await response.json()).error ?? "Request failed");
    else toast.success(action === "run" ? "Running now: it will arrive in a few seconds" : "Schedule cancelled");
    onChange();
  }

  return (
    <ul className="space-y-2">
      {schedules.map((s) => {
        const kind = KIND[s.action.type];
        return (
          <li key={s.id} className="rounded-lg border bg-background p-3">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 rounded-md bg-primary/10 p-1.5 text-primary">
                <kind.icon className="size-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] leading-snug font-medium">{s.title}</p>
                <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                  <CalendarClock className="size-3" />
                  {s.nextRunAt ? `Next ${formatDateTime(s.nextRunAt)}` : "Not scheduled"}
                </p>
              </div>
              {s.action.type === "alert" && s.alertState === "firing" && <Badge variant="destructive">Firing</Badge>}
            </div>
            <div className="mt-2.5 flex items-center gap-1 pl-9">
              <Badge variant="secondary" className="font-normal">{kind.label}</Badge>
              <div className="ml-auto flex gap-0.5">
                <IconAction label="Run now" onClick={() => void act(s.id, "run")}>
                  <Play className="size-3.5" />
                </IconAction>
                <IconAction label="Cancel" onClick={() => void act(s.id, "cancel")}>
                  <X className="size-3.5" />
                </IconAction>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function IconAction({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon" variant="ghost" className="size-7" onClick={onClick} aria-label={label}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function EmptyHint({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-dashed px-3 py-4 text-xs leading-relaxed text-muted-foreground">{children}</p>;
}
