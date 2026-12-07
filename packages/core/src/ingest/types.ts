/**
 * Contract between ingestion (messy files in) and the catalog (clean tables out).
 * Parsers never touch storage or DuckDB: they turn bytes into typed rows.
 */

export type ColumnType = "VARCHAR" | "DOUBLE" | "BIGINT" | "DATE" | "BOOLEAN";

/** Cell values after normalisation. Dates are ISO strings (YYYY-MM-DD). */
export type CellValue = string | number | boolean | null;
export type Row = Record<string, CellValue>;

export interface ColumnSpec {
  name: string;
  type: ColumnType;
  description?: string;
}

export interface TableSchema {
  name: string;
  description: string;
  columns: readonly ColumnSpec[];
}

/**
 * A slice of a table produced by one file. Re-uploading a file with the same
 * partition key replaces the earlier slice instead of duplicating rows.
 */
export interface TablePartition {
  table: TableSchema;
  /** e.g. "Maple Court|2026-11-30" for a rent roll, or the file name for a generic sheet. */
  partitionKey: string;
  rows: Row[];
}

/** A check of our parsed numbers against totals printed in the source file. */
export interface ReconciliationCheck {
  check: string;
  expected: number;
  actual: number;
  ok: boolean;
}

export type SourceFormat = "yardi_rent_roll" | "grouped_rent_roll" | "t12" | "generic";

export interface IngestResult {
  fileName: string;
  format: SourceFormat;
  /** Human-readable one-liner, e.g. "Maple Court rent roll as of 2026-11-30: 120 units". */
  summary: string;
  partitions: TablePartition[];
  /** What the cleaner did or could not do, shown to the user (e.g. "dropped 3 subtotal rows"). */
  notes: string[];
  reconciliation: ReconciliationCheck[];
}

export interface SourceFile {
  fileName: string;
  bytes: Uint8Array;
}
