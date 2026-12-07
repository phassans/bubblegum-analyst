import { clearInbox, listInbox } from "@bubblegum/core/delivery";
import { jsonError } from "@/server/http";

export async function GET() {
  try {
    return Response.json(await listInbox());
  } catch (error) {
    return jsonError(error);
  }
}

/** "Clear all": hide every current entry from the inbox (the delivery log is kept). */
export async function DELETE() {
  try {
    return Response.json({ cleared: await clearInbox() });
  } catch (error) {
    return jsonError(error);
  }
}
