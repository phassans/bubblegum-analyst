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
export function ingestFile(file: SourceFile): IngestResult {
  const sheets = readWorkbook(file);
  const results = sheets.map((sheet) => {
    const { format, headerRow } = detectFormat(sheet.grid);
    return PARSERS[format]({
      fileName: file.fileName,
      sheetName: sheet.name,
      sheetCount: sheets.length,
      grid: sheet.grid,
      headerRow,
    });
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
