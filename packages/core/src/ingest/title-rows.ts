import { cellText, type RawCell } from "./cells";
import { parseDateText } from "./dates";

/**
 * Reports put the property and date in free-text rows above the header.
 * These helpers read them, e.g. "Maple Court (mc01)" / "As Of = 11/30/2026".
 */

/** Property name from the first title row: drops a trailing "(mc01)" code or " - Rent Roll" report name. */
export function propertyNameFrom(titleRows: readonly RawCell[][]): string | null {
  const firstLine = titleRows.map(rowText).find((text) => text !== "");
  if (!firstLine) return null;
  const name = firstLine
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/\s+[-–]\s+.*$/, "")
    .trim();
  return name === "" ? null : name;
}

/** Report date from a line like "As Of = 11/30/2026" or "As of 11/30/2026". */
export function asOfDateFrom(titleRows: readonly RawCell[][]): string | null {
  for (const text of titleRows.map(rowText)) {
    const match = /\bas\s+of\s*[=:]?\s*(\S+)/i.exec(text);
    const date = match?.[1] ? parseDateText(match[1]) : null;
    if (date) return date;
  }
  return null;
}

function rowText(row: readonly RawCell[]): string {
  return row.map(cellText).filter((text) => text !== "").join(" ");
}
