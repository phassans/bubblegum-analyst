import "server-only";
import { IngestError } from "@bubblegum/core/ingest";

const MAX_BYTES = 4 * 1024 * 1024; // Vercel request body limit is 4.5 MB

export interface FileFailure {
  fileName: string;
  error: string;
}

/** Read the multipart `files` field. */
export async function filesFromRequest(request: Request): Promise<File[]> {
  const form = await request.formData();
  return form.getAll("files").filter((f): f is File => f instanceof File);
}

/**
 * Run `fn` on each file independently: one bad file never sinks the batch.
 * Ingest errors are user-facing; anything else is logged and summarised.
 */
export function eachFile<T>(files: File[], fn: (file: { fileName: string; bytes: Uint8Array }) => Promise<T>) {
  return Promise.all(
    files.map(async (file): Promise<T | FileFailure> => {
      if (file.size > MAX_BYTES) return { fileName: file.name, error: "File is larger than 4 MB." };
      try {
        return await fn({ fileName: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
      } catch (error) {
        if (!(error instanceof IngestError)) console.error(error);
        return { fileName: file.name, error: error instanceof Error ? error.message : String(error) };
      }
    }),
  );
}
