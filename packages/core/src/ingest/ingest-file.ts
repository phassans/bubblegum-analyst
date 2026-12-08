import { toMonthStart, type RawCell } from "./cells";
import { headerLabels } from "./columns";
import { IngestError } from "./errors";
import { detectFormat } from "./detect";
import { parseGeneric } from "./parsers/generic";
import { parseGroupedRentRoll } from "./parsers/grouped-rent-roll";
import { parseT12 } from "./parsers/t12";
import { parseYardiRentRoll } from "./parsers/yardi-rent-roll";
import type { ParserInput, SheetResult } from "./sheet";
import type { IngestResult, SourceFile, SourceFormat } from "./types";
import { readWorkbook } from "./workbook";

const PARSERS: Record<SourceFormat, (input: ParserInput) => SheetResult> = {
  yardi_rent_roll: parseYardiRentRoll,
  grouped_rent_roll: parseGroupedRentRoll,
  t12: parseT12,
  generic: parseGeneric,
};

/**
 * Turns an uploaded spreadsheet into clean table partitions. Each sheet is detected
 * and parsed on its own; a recognised rent roll or T12 lands in the canonical tables.
 * Throws IngestError for empty or unreadable files.
 */
function nearMiss(header: readonly RawCell[]): string | null {
  const labels = headerLabels(header);
  const has = (pattern: RegExp) => labels.some((label) => pattern.test(label));
  if (has(/\bunit\b/) && has(/\brent\b/)) {
    return "This looks like a rent roll, but its columns don't match a layout we recognise (we need Unit, Market Rent and Charge Code, or Building, Unit, Status and Past Due). It was saved as a general table you can ask about; patrol's vacancy and delinquency rules don't scan it.";
  }
  const months = header.filter((cell) => toMonthStart(cell) !== null).length;
  if (has(/\b(account|gl)\b/) && months > 0) {
    return `This looks like a T12, but it has ${months} month column${months === 1 ? "" : "s"} (we need at least 6 next to an Account column). It was saved as a general table you can ask about; patrol's expense rules don't scan it.`;
  }
  return null;
}

export function ingestFile(file: SourceFile): IngestResult {
  const sheets = readWorkbook(file);
  const results = sheets.map((sheet) => {
    const { format, headerRow } = detectFormat(sheet.grid);
    const result = PARSERS[format]({
      fileName: file.fileName,
      sheetName: sheet.name,
      sheetCount: sheets.length,
      grid: sheet.grid,
      headerRow,
    });
    if (format !== "generic") return result;
    // Say so when a sheet looks like a rent roll or T12 but its columns are not a layout we know: it is
    // still queryable, but patrol's rules only scan the recognised tables.
    const near = nearMiss(sheet.grid[headerRow] ?? []);
    return near ? { ...result, notes: [...result.notes, `${sheets.length > 1 ? `Sheet "${sheet.name}": ` : ""}${near}`] } : result;
  });

  const partitions = results.flatMap((result) => result.partitions);
  if (partitions.every((p) => p.rows.length === 0)) {
    throw new IngestError("no_table", `${file.fileName}: no table found. Expected a header row followed by data rows.`);
  }

  return {
    fileName: file.fileName,
    // A workbook is described by its most specific content: a T12 with a notes sheet is still a T12.
    format: results.find((result) => result.format !== "generic")?.format ?? "generic",
    summary: results.map((result) => result.summary).join("; "),
    partitions,
    notes: results.flatMap((result) => result.notes),
    reconciliation: results.flatMap((result) => result.reconciliation),
  };
}
