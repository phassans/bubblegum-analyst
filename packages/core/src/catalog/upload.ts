import { and, inArray } from "drizzle-orm";
import { db, tablePartitions } from "../db";
import { autoPatrol } from "../goals/auto";
import { ingestFile } from "../ingest";
import type { CellValue, ColumnSpec, IngestResult, SourceFile } from "../ingest/types";
import { catalog } from "./catalog";

export interface UploadOutcome {
  /** The stored upload: chat attachments focus the conversation on it. */
  uploadId: string;
  format: IngestResult["format"];
  fileName: string;
  summary: string;
  notes: string[];
  tables: string[];
  checksPassed: number;
  checksFailed: string[];
}

export interface TablePreview {
  table: string;
  partitionKey: string;
  rowCount: number;
  columns: ColumnSpec[];
  sampleRows: Record<string, CellValue>[];
  /** True when saving would replace a slice that is already loaded (same table and key). */
  replacesExisting: boolean;
}

export interface UploadPreview extends Omit<UploadOutcome, "tables" | "uploadId"> {
  tables: TablePreview[];
}

const SAMPLE_ROWS = 8;

/** Clean a spreadsheet and show what would be stored, without storing anything. */
export async function previewSpreadsheet(file: SourceFile): Promise<UploadPreview> {
  const result = ingestFile(file);
  const existing = await existingPartitions(result);
  return {
    ...checks(result),
    fileName: result.fileName,
    format: result.format,
    summary: result.summary,
    notes: result.notes,
    tables: result.partitions.map((p) => ({
      table: p.table.name,
      partitionKey: p.partitionKey,
      rowCount: p.rows.length,
      columns: [...p.table.columns],
      sampleRows: p.rows.slice(0, SAMPLE_ROWS),
      replacesExisting: existing.has(`${p.table.name}\u0000${p.partitionKey}`),
    })),
  };
}

/** Clean a spreadsheet, store its tables, and report what we understood (shared by web and Teams uploads). */
export async function uploadSpreadsheet(file: SourceFile): Promise<UploadOutcome> {
  const result = ingestFile(file);
  const upload = await catalog.save(file, result);
  // New data is patrol's cue: it runs once this batch of uploads settles (never fails the upload).
  await autoPatrol.newData(result.fileName);
  return {
    ...checks(result),
    uploadId: upload.id,
    format: result.format,
    fileName: result.fileName,
    summary: result.summary,
    notes: result.notes,
    tables: [...new Set(result.partitions.map((p) => p.table.name))],
  };
}

function checks(result: IngestResult) {
  const failed = result.reconciliation.filter((c) => !c.ok);
  return {
    checksPassed: result.reconciliation.length - failed.length,
    checksFailed: failed.map((c) => `${c.check}: expected ${c.expected}, got ${c.actual}`),
  };
}

async function existingPartitions(result: IngestResult): Promise<Set<string>> {
  const tables = [...new Set(result.partitions.map((p) => p.table.name))];
  const keys = [...new Set(result.partitions.map((p) => p.partitionKey))];
  if (tables.length === 0) return new Set();
  const rows = await db()
    .select({ table: tablePartitions.tableName, key: tablePartitions.partitionKey })
    .from(tablePartitions)
    .where(and(inArray(tablePartitions.tableName, tables), inArray(tablePartitions.partitionKey, keys)));
  return new Set(rows.map((r) => `${r.table}\u0000${r.key}`));
}

