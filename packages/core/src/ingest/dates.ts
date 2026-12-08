/**
 * Date helpers. Everything is done in UTC on ISO "YYYY-MM-DD" strings so results
 * never shift by a day with the server's time zone.
 */

const MS_PER_DAY = 86_400_000;

/** Excel's day zero. Using 1899-12-30 absorbs Excel's fake 1900-02-29 for all modern dates. */
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Builds an ISO date, or null when the parts do not form a real calendar date (e.g. 02/30). */
export function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  const valid = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return valid ? date.toISOString().slice(0, 10) : null;
}

export function isoFromDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isoFromExcelSerial(serial: number): string {
  return isoFromDate(new Date(EXCEL_EPOCH_MS + Math.floor(serial) * MS_PER_DAY));
}

/** Parses "11/30/2026", "1/5/2026" (US order, as exported by US property systems) and "2026-11-30". */
export function parseDateText(text: string): string | null {
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim());
  if (us) return isoDate(Number(us[3]), Number(us[1]), Number(us[2]));
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ][\d:.]+Z?)?$/.exec(text.trim());
  if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  return null;
}

/** Parses month column headers such as "Dec 2025", "December 2025", "12/2025" or "2025-12" to the first of the month. */
export function parseMonthText(text: string): string | null {
  const trimmed = text.trim().toLowerCase();
  // "Dec 2025", "December-2025", and Excel's "Dec-25" / "Dec '25" (two-digit years are 20xx). A bare "Jan 05"
  // is a day of the month in a weekly sheet, not January 2005, so two digits need the - or '.
  const named = /^([a-z]{3,9})\.?(?:[\s-]+(\d{4})|\s*(?:-|['’])\s*(\d{2}))$/.exec(trimmed);
  const yearText = named?.[2] ?? named?.[3];
  if (named?.[1] && yearText) {
    const month = MONTHS.indexOf(named[1].slice(0, 3)) + 1;
    const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
    return month > 0 ? isoDate(year, month, 1) : null;
  }
  const numeric = /^(\d{1,2})\/(\d{4})$/.exec(trimmed) ?? /^(\d{4})-(\d{2})$/.exec(trimmed);
  if (!numeric?.[1] || !numeric[2]) return null;
  const [year, month] = numeric[1].length === 4 ? [numeric[1], numeric[2]] : [numeric[2], numeric[1]];
  return isoDate(Number(year), Number(month), 1);
}

/** Whole days from `fromIso` to `toIso` (positive when `toIso` is later). */
export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / MS_PER_DAY);
}
