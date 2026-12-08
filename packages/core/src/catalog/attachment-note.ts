/**
 * How an attached spreadsheet appears in a conversation, on the web and in Teams: one line per file
 * that the analyst reads and the web renders as a file card. Client-safe.
 *
 *   [Uploaded file "Q4 Sales.xlsx" (table): 240 rows × 7 columns as table q4_sales]
 *   [Could not read file "notes.txt": .txt files are not supported.]
 *
 * The quoted name and the word "file" make the line distinctive (a pasted log line is not taken for one),
 * and let names contain ": ".
 */

export type AttachmentKind = "rent roll" | "T12" | "table";

export interface AttachmentNote {
  fileName: string;
  kind?: AttachmentKind;
  /** What was loaded, e.g. "240 rows × 7 columns as table q4_sales_report". */
  summary?: string;
  /** Why it could not be read. */
  error?: string;
  /** Warnings worth seeing in the chat, e.g. "looks like a rent roll, but…". */
  notes?: string[];
}

/** The ingest format as a card label. */
export function attachmentKind(format: string | undefined): AttachmentKind {
  if (format === "yardi_rent_roll" || format === "grouped_rent_roll") return "rent roll";
  if (format === "t12") return "T12";
  return "table";
}

const LINE = /^\[(Uploaded|Could not read) file "([^"]+)"(?: \((rent roll|T12|table)\))?: (.*)\]$/;

const oneLine = (text: string) => text.replace(/\s+/g, " ").replace(/\[/g, "(").replace(/\]/g, ")").trim();

export function formatAttachmentNote(note: AttachmentNote & { format?: string }): string {
  const name = note.fileName.replace(/"/g, "'");
  if (note.error) return `[Could not read file "${name}": ${oneLine(note.error)}]`;
  // Generic summaries start with the file name; the card shows the name already.
  const summary = oneLine((note.summary ?? "").replace(new RegExp(`^${escapeRegExp(note.fileName)}(?: \\([^)]*\\))?: `), ""));
  const warnings = (note.notes ?? []).filter((n) => n.includes("looks like"));
  return `[Uploaded file "${name}" (${note.kind ?? attachmentKind(note.format)}): ${summary}${warnings.length ? `. Note: ${oneLine(warnings.join(" "))}` : ""}]`;
}

/** Split a message into its attachment lines and the rest of its text. */
export function parseAttachmentNotes(text: string): { attachments: AttachmentNote[]; rest: string } {
  const attachments: AttachmentNote[] = [];
  const rest: string[] = [];
  for (const line of text.split("\n")) {
    const match = LINE.exec(line.trim());
    if (!match) rest.push(line);
    else if (match[1] === "Uploaded") attachments.push({ fileName: match[2]!, kind: (match[3] as AttachmentKind | undefined) ?? "table", summary: match[4]! });
    else attachments.push({ fileName: match[2]!, error: match[4]! });
  }
  return { attachments, rest: rest.join("\n").trim() };
}

/** The question in a user message, or the attached file names when it only attached files. */
export function questionText(text: string): string {
  const { attachments, rest } = parseAttachmentNotes(text);
  return rest || attachments.map((a) => a.fileName).join(", ");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
