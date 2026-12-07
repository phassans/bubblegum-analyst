import { isBlank, toMonthStart, type Grid, type RawCell } from "./cells";
import { headerLabels } from "./columns";
import type { SourceFormat } from "./types";

export interface Detection {
  format: SourceFormat;
  headerRow: number;
}

/** Headers sit under a handful of title rows; looking further only invites false matches. */
const HEADER_SEARCH_ROWS = 40;
/** A T12 has 12 month columns; requiring half tolerates shorter trailing statements. */
const MIN_T12_MONTH_COLUMNS = 6;

/** Picks the parser for a sheet from its header row, never from the file name. */
export function detectFormat(grid: Grid): Detection {
  const candidates = grid.slice(0, HEADER_SEARCH_ROWS);
  for (const [headerRow, row] of candidates.entries()) {
    const format = recognisedFormat(row);
    if (format) return { format, headerRow };
  }
  return { format: "generic", headerRow: findGenericHeaderRow(grid) };
}

function recognisedFormat(row: readonly RawCell[]): SourceFormat | null {
  const labels = new Set(headerLabels(row));
  if (labels.has("unit") && labels.has("market rent") && labels.has("charge code")) return "yardi_rent_roll";
  if ((labels.has("bldg") || labels.has("building")) && labels.has("unit") && labels.has("status") && labels.has("past due")) {
    return "grouped_rent_roll";
  }
  const hasAccountColumn = [...labels].some((label) => /\b(account|gl)\b/.test(label));
  const monthColumns = row.filter((cell) => toMonthStart(cell) !== null).length;
  if (hasAccountColumn && monthColumns >= MIN_T12_MONTH_COLUMNS) return "t12";
  return null;
}

/**
 * The header of an arbitrary sheet: the first row whose filled cells are mostly text and
 * span at least half the sheet's width. Title rows fail the width test, data rows the text test.
 */
export function findGenericHeaderRow(grid: Grid): number {
  const candidates = grid.slice(0, HEADER_SEARCH_ROWS);
  const width = Math.max(...candidates.map(filledCount));
  const minFilled = Math.max(Math.min(2, width), Math.ceil(width / 2));
  const index = candidates.findIndex((row) => {
    const filled = filledCount(row);
    const textCells = row.filter((cell) => typeof cell === "string" && !isBlank(cell) && !isNumericText(cell)).length;
    return filled >= minFilled && textCells >= filled * 0.8;
  });
  return index === -1 ? firstFilledRow(grid) : index;
}

function filledCount(row: readonly RawCell[]): number {
  return row.filter((cell) => !isBlank(cell)).length;
}

function firstFilledRow(grid: Grid): number {
  return Math.max(0, grid.findIndex((row) => filledCount(row) > 0));
}

function isNumericText(text: string): boolean {
  return /^[-($]*[\d,.]+\)?%?$/.test(text.trim());
}
