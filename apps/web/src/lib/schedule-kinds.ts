import { Bell, FileBarChart, FileText, MessageSquare, Radar, Send, type LucideIcon } from "lucide-react";
import type { NotificationJson, ScheduleJson } from "./types";

type Kind = ScheduleJson["action"]["type"];

/** Icon and label per schedule kind, shared by the schedule list and the inbox. */
export const SCHEDULE_KINDS: Record<Kind, { icon: LucideIcon; label: string }> = {
  message: { icon: MessageSquare, label: "Reminder" },
  report: { icon: FileBarChart, label: "Report" },
  alert: { icon: Bell, label: "Alert" },
};

/** Icon and label for an inbox entry: its schedule's kind, or "Shared answer" for Send from chat. */
export function inboxKind(item: NotificationJson): { icon: LucideIcon; label: string } {
  if (item.source) return SCHEDULE_KINDS[item.source.kind];
  if (item.goal) return GOAL_KINDS[item.goal.kind];
  return item.origin === "shared" ? { icon: Send, label: "Shared answer" } : SCHEDULE_KINDS.message;
}

export const GOAL_KINDS: Record<"patrol" | "task", { icon: LucideIcon; label: string }> = {
  patrol: { icon: Radar, label: "Patrol" },
  task: { icon: FileText, label: "Task report" },
};
