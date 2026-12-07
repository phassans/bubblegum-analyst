import { previewSpreadsheet } from "@bubblegum/core/catalog";
import { jsonError } from "@/server/http";
import { eachFile, filesFromRequest } from "@/server/upload-files";

export const maxDuration = 60;

/** Clean the files and return what would be stored. Nothing is saved. */
export async function POST(request: Request) {
  const files = await filesFromRequest(request);
  if (files.length === 0) return jsonError(new Error("No files uploaded"), 400);
  return Response.json({ results: await eachFile(files, previewSpreadsheet) });
}
