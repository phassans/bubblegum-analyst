import { Bell, FileBarChart, MessageSquare, type LucideIcon } from "lucide-react";
import type { ScheduleJson } from "./types";

type Kind = ScheduleJson["action"]["type"];

/** Icon and label per schedule kind, shared by the schedule list and the inbox. */
export const SCHEDULE_KINDS: Record<Kind, { icon: LucideIcon; label: string }> = {
  message: { icon: MessageSquare, label: "Reminder" },
  report: { icon: FileBarChart, label: "Report" },
  alert: { icon: Bell, label: "Alert" },
};
