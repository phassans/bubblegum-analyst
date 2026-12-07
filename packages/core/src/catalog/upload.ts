import { ingestFile } from "../ingest";
import type { SourceFile } from "../ingest/types";
import { catalog } from "./catalog";

export interface UploadOutcome {
  fileName: string;
  summary: string;
  notes: string[];
  tables: string[];
  checksPassed: number;
  checksFailed: string[];
}

/** Clean a spreadsheet, store its tables, and report what we understood (shared by web and Teams uploads). */
export async function uploadSpreadsheet(file: SourceFile): Promise<UploadOutcome> {
  const result = ingestFile(file);
  await catalog.save(file, result);
  const failed = result.reconciliation.filter((c) => !c.ok);
  return {
    fileName: result.fileName,
    summary: result.summary,
    notes: result.notes,
    tables: [...new Set(result.partitions.map((p) => p.table.name))],
    checksPassed: result.reconciliation.length - failed.length,
    checksFailed: failed.map((c) => `${c.check}: expected ${c.expected}, got ${c.actual}`),
  };
}
