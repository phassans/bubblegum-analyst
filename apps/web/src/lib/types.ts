/**
 * Shapes returned by our API routes, as the browser sees them (dates are strings).
 * Server types come from @bubblegum/core; these are their JSON forms.
 */
import type { TableInfo, UploadInfo, UploadPreview } from "@bubblegum/core/catalog";
import type { Notification, Schedule } from "@bubblegum/core/db";

type Json<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K] };

export type UploadJson = Json<UploadInfo>;
export type TableJson = TableInfo;
export type ScheduleJson = Json<Schedule> & { nextRunAt: string | null };
export type NotificationJson = Json<Notification>;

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
