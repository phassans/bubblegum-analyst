import { cellText, isBlank, toNumber, type RawCell } from "../cells";
import { isoFromDate, parseDateText } from "../dates";
import type { CellValue, ColumnType } from "../types";

/**
 * Type inference for arbitrary uploaded columns. A column gets a typed SQL type only
 * when every non-blank value agrees; anything mixed stays VARCHAR so nothing is lost.
 */

const BOOLEAN_TEXT: Record<string, boolean> = { true: true, false: false };

export function inferColumnType(cells: readonly RawCell[]): ColumnType {
  const values = cells.filter((cell) => !isBlank(cell));
  if (values.length === 0) return "VARCHAR";
  if (values.every((cell) => toBoolean(cell) !== null)) return "BOOLEAN";
  if (values.every((cell) => toGenericNumber(cell) !== null)) {
    return values.every((cell) => Number.isSafeInteger(toGenericNumber(cell))) ? "BIGINT" : "DOUBLE";
  }
  if (values.every((cell) => toGenericDate(cell) !== null)) return "DATE";
  return "VARCHAR";
}

export function convertCell(cell: RawCell, type: ColumnType): CellValue {
  if (isBlank(cell)) return null;
  switch (type) {
    case "BOOLEAN":
      return toBoolean(cell);
    case "BIGINT":
    case "DOUBLE":
      return toGenericNumber(cell);
    case "DATE":
      return toGenericDate(cell);
    case "VARCHAR":
      return cellText(cell);
  }
}

function toBoolean(cell: RawCell): boolean | null {
  if (typeof cell === "boolean") return cell;
  return typeof cell === "string" ? (BOOLEAN_TEXT[cell.trim().toLowerCase()] ?? null) : null;
}

/** Like toNumber, but codes with leading zeros ("02134" zip codes, IDs) stay text. */
function toGenericNumber(cell: RawCell): number | null {
  if (typeof cell === "string" && /^0\d/.test(cell.trim())) return null;
  return toNumber(cell);
}

/** Bare numbers are never treated as dates here: in an unknown sheet they are just numbers. */
function toGenericDate(cell: RawCell): string | null {
  if (cell instanceof Date) return isoFromDate(cell);
  return typeof cell === "string" ? parseDateText(cell) : null;
}
