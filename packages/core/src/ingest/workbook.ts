import * as XLSX from "xlsx";
import type { SourceFile } from "./types";
import { isBlankRow, type Grid, type RawCell } from "./cells";
import { IngestError } from "./errors";

export interface Sheet {
  name: string;
  grid: Grid;
}

/** Text formats are decoded by us and parsed with `raw` so SheetJS does not guess types; our cell helpers do. */
const TEXT_EXTENSIONS = new Set(["csv", "tsv", "txt"]);

/** Reads xlsx/xls/csv bytes into one raw grid per sheet, dropping sheets with no data. */
export function readWorkbook(file: SourceFile): Sheet[] {
  if (file.bytes.length === 0) {
    throw new IngestError("empty", `${file.fileName} is empty.`);
  }

  const workbook = parseWorkbook(file);
  const sheets = workbook.SheetNames.map((name) => ({ name, grid: readGrid(workbook.Sheets[name]) }));
  const withData = sheets.filter((sheet) => sheet.grid.length > 0);
  if (withData.length === 0) {
    throw new IngestError("empty", `${file.fileName} has no data in any sheet.`);
  }
  return withData;
}

function parseWorkbook(file: SourceFile): XLSX.WorkBook {
  try {
    if (TEXT_EXTENSIONS.has(extensionOf(file.fileName))) {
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
  return grid;
}

function toRawCell(value: unknown): RawCell {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value;
  return null;
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot === -1 ? "" : fileName.slice(dot + 1).toLowerCase();
}
