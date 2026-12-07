/**
 * Shapes returned by our API routes, as the browser sees them (dates are strings).
 * Server types come from @bubblegum/core; these are their JSON forms.
 */
import type { TableInfo, UploadInfo, UploadPreview } from "@bubblegum/core/catalog";
import type { InboxItem } from "@bubblegum/core/delivery";
import type { Finding, GoalEvent } from "@bubblegum/core/db";
import type { GoalView } from "@bubblegum/core/goals";
import type { RuleView } from "@bubblegum/core/rules";
import type { ScheduleView } from "@bubblegum/core/schedules";

type Json<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K] };

export type UploadJson = Json<UploadInfo>;
export type TableJson = TableInfo;
export type ScheduleJson = Json<ScheduleView>;
export type NotificationJson = Json<InboxItem>;
export type GoalEventJson = Json<GoalEvent>;
export type FindingJson = Json<Finding>;
export interface RulesJson {
  rules: RuleView[];
  metrics: { name: string; description: string }[];
}
export type GoalJson = Omit<Json<GoalView>, "events" | "findings"> & { events: GoalEventJson[]; findings: FindingJson[] };

export interface UploadResult {
  fileName: string;
  summary?: string;
  notes?: string[];
  tables?: string[];
  checksPassed?: number;
  checksFailed?: string[];
  error?: string;
}

export interface FileError {
  fileName: string;
  error: string;
}

export type PreviewResult = UploadPreview | FileError;

export const isFileError = (r: PreviewResult | UploadResult): r is FileError => "error" in r && typeof r.error === "string";
