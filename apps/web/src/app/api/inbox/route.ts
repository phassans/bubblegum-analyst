import { listWebInbox } from "@bubblegum/core/delivery";
import { jsonError } from "@/server/http";

export async function GET() {
  try {
    return Response.json(await listWebInbox());
  } catch (error) {
    return jsonError(error);
  }
}
