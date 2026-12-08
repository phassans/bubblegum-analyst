import * as XLSX from "xlsx";
import type { SourceFile } from "./types";
import { isBlank, isBlankRow, type Grid, type RawCell } from "./cells";
import { IngestError } from "./errors";
import { detectSpreadsheetKind } from "./file-type";

export interface Sheet {
  name: string;
  grid: Grid;
}

/** Reads xlsx/xls/csv bytes into one raw grid per sheet, dropping sheets with no data. */
export function readWorkbook(file: SourceFile): Sheet[] {
  if (file.bytes.length === 0) {
    throw new IngestError("empty", `${file.fileName} is empty.`);
  }

  const kind = detectSpreadsheetKind(file);
  const workbook = parseWorkbook(file, kind === "csv" || kind === "tsv");
  const sheets = workbook.SheetNames.map((name) => ({ name, grid: readGrid(workbook.Sheets[name]) }));
  const withData = sheets.filter((sheet) => sheet.grid.length > 0);
  if (withData.length === 0) {
    throw new IngestError("empty", `${file.fileName} has no data in any sheet.`);
  }
  return withData;
}

/** Text formats are decoded by us and parsed with `raw` so SheetJS does not guess types; our cell helpers do. */
function parseWorkbook(file: SourceFile, isText: boolean): XLSX.WorkBook {
  try {
    if (isText) {
      const text = new TextDecoder("utf-8").decode(file.bytes).replace(/^﻿/, "");
      return XLSX.read(text, { type: "string", raw: true });
    }
    // UTC keeps date cells at midnight UTC so ISO conversion never shifts a day.
    return XLSX.read(file.bytes, { type: "array", cellDates: true, UTC: true });
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new IngestError("unreadable", `${file.fileName} could not be read as a spreadsheet (${reason}).`);
  }
}

function readGrid(worksheet: XLSX.WorkSheet | undefined): Grid {
  if (!worksheet) return [];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    raw: true,
    defval: null,
    blankrows: true,
  });
  const grid = rows.map((row) => row.map(toRawCell));
  while (grid.length > 0 && isBlankRow(grid[grid.length - 1] ?? [])) grid.pop();
  return withoutLeadingBlankColumns(grid);
}

/**
 * Drops columns that are empty in every row at the left of a sheet, so a report indented by a column or two
 * still has its section headings ("Future Residents", "Summary Groups") and totals labels in the first column.
 */
export function withoutLeadingBlankColumns(grid: Grid): Grid {
  // A loop, not Math.min(...): spreading hundreds of thousands of rows overflows the stack.
  let skip = Infinity;
  for (const row of grid) {
    const first = row.findIndex((cell) => !isBlank(cell));
    if (first >= 0 && first < skip) skip = first;
    if (skip === 0) return grid;
  }
  return Number.isFinite(skip) && skip > 0 ? grid.map((row) => row.slice(skip)) : grid;
}

function toRawCell(value: unknown): RawCell {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value;
  return null;
}
