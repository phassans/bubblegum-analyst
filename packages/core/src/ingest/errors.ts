/** Why a file could not be ingested; lets callers pick a user-facing message without parsing text. */
export type IngestErrorCode = "empty" | "unreadable" | "unsupported" | "no_table" | "missing_metadata";

/** Thrown for files we cannot turn into tables. The message is safe to show to the user. */
export class IngestError extends Error {
  readonly code: IngestErrorCode;

  constructor(code: IngestErrorCode, message: string) {
    super(message);
    this.name = "IngestError";
    this.code = code;
  }
}
