/**
 * How an attached spreadsheet appears in a conversation, on the web and in Teams: one line per file
 * that the analyst reads ("[Uploaded X: summary]") and the web renders as a file card. Client-safe.
 */

export interface AttachmentNote {
  fileName: string;
  /** What was loaded, e.g. "240 rows × 7 columns as table q4_sales_report". */
  summary?: string;
  /** Why it could not be read. */
  error?: string;
  /** Warnings worth seeing in the chat, e.g. "looks like a rent roll, but…". */
  notes?: string[];
}

const LINE = /^\[(Uploaded|Could not read) (.+?): (.*)\]$/;

export function formatAttachmentNote(note: AttachmentNote): string {
  const oneLine = (text: string) => text.replace(/\s+/g, " ").replace(/\[/g, "(").replace(/\]/g, ")").trim();
  if (note.error) return `[Could not read ${note.fileName}: ${oneLine(note.error)}]`;
  const warnings = (note.notes ?? []).filter((n) => n.includes("looks like"));
  return `[Uploaded ${note.fileName}: ${oneLine(note.summary ?? "")}${warnings.length ? `. Note: ${oneLine(warnings.join(" "))}` : ""}]`;
}

/** Split a message into its attachment lines and the rest of its text. */
export function parseAttachmentNotes(text: string): { attachments: AttachmentNote[]; rest: string } {
  const attachments: AttachmentNote[] = [];
  const rest: string[] = [];
  for (const line of text.split("\n")) {
    const match = LINE.exec(line.trim());
    if (!match) rest.push(line);
    else if (match[1] === "Uploaded") attachments.push({ fileName: match[2]!, summary: match[3]! });
    else attachments.push({ fileName: match[2]!, error: match[3]! });
  }
  return { attachments, rest: rest.join("\n").trim() };
}
