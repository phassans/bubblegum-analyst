import { cellText, type RawCell } from "./cells";
import { parseDateText } from "./dates";

/**
 * Reports put the property and date in free-text rows above the header.
 * These helpers read them, e.g. "Maple Court (mc01)" / "As Of = 11/30/2026".
 */

/** Report boilerplate and company banners that sit above the property line in real exports. */
const NOT_A_PROPERTY =
  /\b(llc|l\.l\.c|inc|corp|corporation|company|co\.|management|mgmt|holdings|partners|group|confidential|report|printed|run by|prepared|page \d|filters?|currency|as of|period|book\s*=|month year|tree\s*=|statement|rent roll|lease charges|all units|do not distribute)\b/i;
const REPORT_SUFFIX = /\s+[-–|]\s+.*\b(rent roll|roll|statement|t-?12|income|operating|p&l|financials?|report)\b.*$/i;

/**
 * The property name from the title rows above the header. Real exports often put a company banner or report
 * boilerplate first, so this picks the line that looks like a property, in order of confidence:
 * "Maple Court (mc01)" (a property code), "Pine Terrace - Rent Roll" (a report suffix), "Property: Oak Ridge",
 * then the first line that is not boilerplate.
 */
export function propertyNameFrom(titleRows: readonly RawCell[][]): string | null {
  const lines = titleRows.map(rowText).filter((text) => text !== "");
  const clean = (name: string) =>
    name
      .replace(/^property(?:\s+name)?\s*[:=]\s*/i, "")
      .replace(/\s+/g, " ")
      .trim() || null;
  for (const line of lines) {
    const coded = /^(.+?)\s*\(([a-z]{1,6}\d{0,4}|\d{1,6})\)\s*$/i.exec(line);
    if (coded?.[1] && !NOT_A_PROPERTY.test(coded[1])) return clean(coded[1]);
  }
  for (const line of lines) {
    if (REPORT_SUFFIX.test(line)) {
      const name = line.replace(REPORT_SUFFIX, "");
      if (!NOT_A_PROPERTY.test(name)) return clean(name);
    }
  }
  for (const line of lines) {
    const labelled = /^property(?:\s+name)?\s*[:=]\s*(.+)$/i.exec(line);
    if (labelled?.[1]) return clean(labelled[1].replace(/\s*\([^)]*\)\s*$/, ""));
  }
  const plain = lines.find((line) => !NOT_A_PROPERTY.test(line) && !/\d{1,2}\/\d{1,2}\/\d{2,4}/.test(line));
  return plain ? clean(plain.replace(/\s*\([^)]*\)\s*$/, "").replace(/\s+[-–]\s+.*$/, "")) : null;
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
