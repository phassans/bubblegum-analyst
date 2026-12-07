import { catalog, uploadSpreadsheet } from "@bubblegum/core/catalog";
import { IngestError } from "@bubblegum/core/ingest";
import { jsonError } from "@/server/http";

export const maxDuration = 60;

const MAX_BYTES = 4 * 1024 * 1024; // Vercel request body limit is 4.5 MB

export async function GET() {
  try {
    return Response.json(await catalog.listUploads());
  } catch (error) {
    return jsonError(error);
  }
}

/** Multipart upload of one or more spreadsheets. Each file is cleaned and reported separately. */
export async function POST(request: Request) {
  const form = await request.formData();
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (files.length === 0) return jsonError(new Error("No files uploaded"), 400);

  const results = await Promise.all(
    files.map(async (file) => {
      if (file.size > MAX_BYTES) return { fileName: file.name, error: "File is larger than 4 MB." };
      try {
        return await uploadSpreadsheet({ fileName: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
      } catch (error) {
        if (!(error instanceof IngestError)) console.error(error);
        return { fileName: file.name, error: error instanceof Error ? error.message : String(error) };
      }
    }),
  );
  return Response.json({ results });
}
