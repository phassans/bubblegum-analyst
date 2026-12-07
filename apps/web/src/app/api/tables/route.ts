import { catalog } from "@bubblegum/core/catalog";
import { jsonError } from "@/server/http";

export async function GET() {
  try {
    return Response.json(await catalog.listTables());
  } catch (error) {
    return jsonError(error);
  }
}
