import { clearWebInbox, listWebInbox } from "@bubblegum/core/delivery";
import { jsonError } from "@/server/http";

export async function GET() {
  try {
    return Response.json(await listWebInbox());
  } catch (error) {
    return jsonError(error);
  }
}

/** "Clear": hide every current message from the web inbox. */
export async function DELETE() {
  try {
    return Response.json({ cleared: await clearWebInbox() });
  } catch (error) {
    return jsonError(error);
  }
}
