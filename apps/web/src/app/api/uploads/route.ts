import { catalog, uploadSpreadsheet } from "@bubblegum/core/catalog";
import { jsonError } from "@/server/http";
import { eachFile, filesFromRequest } from "@/server/upload-files";

export const maxDuration = 60;

export async function GET() {
  try {
    return Response.json(await catalog.listUploads());
  } catch (error) {
    return jsonError(error);
  }
}

/** Save spreadsheets (after the user reviewed the preview). Each file is cleaned and stored independently. */
export async function POST(request: Request) {
  const files = await filesFromRequest(request);
  if (files.length === 0) return jsonError(new Error("No files uploaded"), 400);
  return Response.json({ results: await eachFile(files, uploadSpreadsheet) });
}
