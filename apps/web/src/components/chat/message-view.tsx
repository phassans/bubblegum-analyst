import { parseAttachmentNotes, type AttachmentNote } from "@bubblegum/core/catalog/attachment-note";
import type { UIMessage } from "ai";
import { FileSpreadsheet, FileWarning, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ShareTargets } from "@/lib/share";
import { Markdown } from "./markdown";
import { MessageActions } from "./message-actions";
import { ToolPart, type ToolPartLike } from "./tool-part";

interface MessageViewProps {
  message: UIMessage;
  /** The question this answer responds to (used as the title when sending). */
  question?: string;
  /** False while the answer is still streaming. */
  complete?: boolean;
  shareTargets?: ShareTargets;
}

export function MessageView({ message, question = "Analyst answer", complete = true, shareTargets }: MessageViewProps) {
  if (message.role === "user") {
    const { attachments, rest } = parseAttachmentNotes(message.parts.map((p) => (p.type === "text" ? p.text : "")).join(""));
    return (
      <div className="flex flex-col items-end gap-1.5">
        {attachments.map((a) => (
          <AttachmentCard key={a.fileName} attachment={a} />
        ))}
        {rest && <p className="max-w-[80%] rounded-2xl rounded-br-md bg-foreground px-4 py-2.5 text-sm whitespace-pre-wrap text-background">{rest}</p>}
      </div>
    );
  }

  return (
    <div className="flex gap-3">
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Sparkles className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1 space-y-2.5">
        {message.parts.map((part, i) => {
          if (part.type === "text") return <Markdown key={i}>{part.text}</Markdown>;
          if (part.type.startsWith("tool-")) return <ToolPart key={i} part={part as ToolPartLike} />;
          return null;
        })}
        {complete && <Sources message={message} />}
        {complete && answerText(message) && <MessageActions messageId={message.id} question={question} answer={answerText(message)} targets={shareTargets} />}
      </div>
    </div>
  );
}

/** The tables (and the files behind them) the answer's queries read: retrieval picked them, so show it. */
export function sourcesOf(message: UIMessage): { table: string; files: string[] }[] {
  const byTable = new Map<string, Set<string>>();
  for (const part of message.parts) {
    if (!part.type.startsWith("tool-")) continue;
    const output = (part as { output?: { sources?: { table: string; files: string[] }[] } }).output;
    for (const s of output?.sources ?? []) byTable.set(s.table, new Set([...(byTable.get(s.table) ?? []), ...s.files]));
  }
  return [...byTable].map(([table, files]) => ({ table, files: [...files] }));
}

function Sources({ message }: { message: UIMessage }) {
  // Labelled by file, which is what people know; a table built from many files (e.g. every rent roll) by table.
  const chips = new Map<string, { tables: string[]; files: string[] }>();
  for (const s of sourcesOf(message)) {
    const label = s.files.length === 1 ? s.files[0]! : s.files.length > 1 ? `${s.table} · ${s.files.length} files` : s.table;
    const chip = chips.get(label) ?? { tables: [], files: s.files };
    chip.tables.push(s.table);
    chips.set(label, chip);
  }
  if (chips.size === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <span>Answered from</span>
      {[...chips].map(([label, chip]) => (
        <span
          key={label}
          title={`Table${chip.tables.length > 1 ? "s" : ""} ${chip.tables.join(", ")}${chip.files.length > 0 ? `, from ${chip.files.join(", ")}` : ""}`}
          className="inline-flex max-w-80 items-center gap-1 rounded-full border bg-muted/40 px-2 py-0.5"
        >
          <FileSpreadsheet className="size-3 shrink-0" />
          <span className="truncate font-medium text-foreground">{label}</span>
          {chip.tables.length > 1 && <span className="shrink-0">· {chip.tables.length} sheets</span>}
        </span>
      ))}
    </div>
  );
}

/** A spreadsheet attached to the conversation: what was loaded, or why it could not be read. */
function AttachmentCard({ attachment }: { attachment: AttachmentNote }) {
  const [summary, note] = (attachment.summary ?? "").split(". Note: ");
  const kind = attachment.error ? "Not loaded" : attachment.kind === "rent roll" ? "Rent roll" : attachment.kind === "T12" ? "T12" : "Table";
  return (
    <div
      className={cn(
        "flex w-full max-w-[80%] items-start gap-3 rounded-xl border bg-card px-3.5 py-2.5 text-left shadow-xs",
        attachment.error && "border-destructive/30 bg-destructive/5",
      )}
    >
      <span
        className={cn(
          "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
          attachment.error ? "bg-destructive/10 text-destructive" : "bg-emerald-50 text-emerald-700",
        )}
      >
        {attachment.error ? <FileWarning className="size-4" /> : <FileSpreadsheet className="size-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-medium">
          <span className="truncate">{attachment.fileName}</span>
          <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">{kind}</span>
        </p>
        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{attachment.error ?? summary}</p>
        {note && <p className="mt-1 text-xs text-amber-700">{note}</p>}
      </div>
    </div>
  );
}

/** The prose of an answer (tool steps are working, not the answer). */
function answerText(message: UIMessage): string {
  return message.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .join("\n\n")
    .trim();
}
