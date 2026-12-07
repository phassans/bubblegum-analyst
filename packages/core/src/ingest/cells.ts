import { isoFromDate, isoFromExcelSerial, parseDateText, parseMonthText } from "./dates";

/** A cell as SheetJS hands it to us. Dates arrive as `Date` (xlsx) or text (csv). */
export type RawCell = string | number | boolean | Date | null;
/** One sheet as rows of cells; rows may be ragged, so read cells with `cellAt`. */
export type Grid = RawCell[][];

/** Excel serials outside this range are not plausible dates (before 1900 or after 9999). */
const MAX_EXCEL_SERIAL = 2_958_465;

/** Accepts "1234", "1,234.50", "$1,234.00", "-$5", "($1,234.00)" (accounting negative). */
const NUMBER_BODY = /^(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?$/;

export function cellAt(row: readonly RawCell[] | undefined, column: number | null): RawCell {
  if (!row || column === null) return null;
  return row[column] ?? null;
}

export function isBlank(cell: RawCell): boolean {
  return cell === null || (typeof cell === "string" && cell.trim() === "");
}

export function isBlankRow(row: readonly RawCell[]): boolean {
  return row.every(isBlank);
}

/** Display text of a cell, trimmed; dates become ISO strings. */
export function cellText(cell: RawCell): string {
  if (cell === null) return "";
  if (cell instanceof Date) return isoFromDate(cell);
  return String(cell).trim();
}

/** Text of a cell, or null when blank: the shape canonical VARCHAR columns want. */
export function textOrNull(cell: RawCell): string | null {
  const text = cellText(cell);
  return text === "" ? null : text;
}

/** Numeric value of a number cell or a money/number string; null when it is not a number. */
export function toNumber(cell: RawCell): number | null {
  if (typeof cell === "number") return Number.isFinite(cell) ? cell : null;
  if (typeof cell !== "string") return null;

  let text = cell.trim().replace(/\s/g, "");
  let negative = false;
  if (text.startsWith("(") && text.endsWith(")")) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.startsWith("-")) {
    negative = !negative;
    text = text.slice(1);
  }
  text = text.replace(/^\$/, "");
  if (text === "" || !NUMBER_BODY.test(text)) return null;

  const value = Number(text.replace(/,/g, ""));
  return negative ? -value : value;
}

/**
 * ISO date for a date cell, a date string, or an Excel serial number.
 * Only call this on columns known to hold dates: a bare number is read as a serial.
 */
export function toIsoDate(cell: RawCell): string | null {
  if (cell instanceof Date) return isoFromDate(cell);
  if (typeof cell === "number") return cell > 0 && cell <= MAX_EXCEL_SERIAL ? isoFromExcelSerial(cell) : null;
  if (typeof cell === "string") return parseDateText(cell);
  return null;
}

/** First-of-month ISO date for a month column header (a date cell or text like "Dec 2025"). */
export function toMonthStart(cell: RawCell): string | null {
  if (cell instanceof Date) return `${isoFromDate(cell).slice(0, 7)}-01`;
  if (typeof cell === "string") return parseMonthText(cell);
  return null;
}
