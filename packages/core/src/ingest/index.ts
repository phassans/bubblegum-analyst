export { ingestFile } from "./ingest-file";
export { IngestError, type IngestErrorCode } from "./errors";
export { CANONICAL_TABLES, RENT_ROLL, T12 } from "./canonical";
export type {
  CellValue,
  ColumnSpec,
  ColumnType,
  IngestResult,
  ReconciliationCheck,
  Row,
  SourceFile,
  SourceFormat,
  TablePartition,
  TableSchema,
} from "./types";
