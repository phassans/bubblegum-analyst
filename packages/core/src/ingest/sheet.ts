import type { Grid } from "./cells";
import type { ReconciliationCheck, SourceFormat, TablePartition } from "./types";

/** What every format parser receives: one sheet plus where detection found its header. */
export interface ParserInput {
  fileName: string;
  sheetName: string;
  /** Generic tables are named after the file alone when it has a single sheet. */
  sheetCount: number;
  grid: Grid;
  headerRow: number;
}

/** What every format parser returns; `ingestFile` merges these across sheets. */
export interface SheetResult {
  format: SourceFormat;
  summary: string;
  partitions: TablePartition[];
  notes: string[];
  reconciliation: ReconciliationCheck[];
}
