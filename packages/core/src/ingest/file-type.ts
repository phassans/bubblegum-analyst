import { IngestError } from "./errors";
import type { SourceFile } from "./types";

export type SpreadsheetKind = "xlsx" | "xls" | "ods" | "csv" | "tsv";

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]; // xlsx and ods are zip archives
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]; // legacy .xls

/**
 * Decide what a file really is from its extension *and* its bytes. SheetJS will happily
 * read random bytes as a one-column CSV, so we refuse anything that is not plausibly
 * the spreadsheet it claims to be before parsing.
 */
export function detectSpreadsheetKind(file: SourceFile): SpreadsheetKind {
  const ext = file.fileName.toLowerCase().split(".").pop() ?? "";
  switch (ext) {
    case "xlsx":
    case "xlsm":
      if (!startsWith(file.bytes, ZIP_MAGIC)) throw notA(file, "Excel workbook");
      return "xlsx";
    case "xls":
      if (!startsWith(file.bytes, OLE_MAGIC) && !startsWith(file.bytes, ZIP_MAGIC)) throw notA(file, "Excel workbook");
      return "xls";
    case "ods":
      // OpenDocument: LibreOffice, and Google Sheets' "Download as .ods".
      if (!startsWith(file.bytes, ZIP_MAGIC)) throw notA(file, "OpenDocument spreadsheet");
      return "ods";
    case "csv":
    case "tsv":
      if (!looksLikeText(file.bytes)) throw notA(file, "text file");
      return ext;
    default:
      throw new IngestError(
        "unsupported",
        `${file.fileName}: .${ext || "?"} files are not supported. Upload .xlsx, .xls, .ods, .csv or .tsv.`,
      );
  }
}

function startsWith(bytes: Uint8Array, magic: number[]): boolean {
  return magic.every((byte, i) => bytes[i] === byte);
}

/** Valid UTF-8 (or Latin-1 style) text without NUL bytes or many control characters. */
function looksLikeText(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, 64 * 1024);
  let control = 0;
  for (const byte of sample) {
    if (byte === 0) return false;
    if (byte < 0x09 || (byte > 0x0d && byte < 0x20)) control++;
  }
  return control / Math.max(sample.length, 1) < 0.01;
}

function notA(file: SourceFile, what: string): IngestError {
  return new IngestError("unreadable", `${file.fileName} is not a valid ${what}. Is the file corrupted or renamed?`);
}
