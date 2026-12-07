import { chatStore } from "@bubblegum/core/chats";
import { jsonError } from "@/server/http";

export async function GET() {
  try {
    return Response.json(await chatStore.list());
  } catch (error) {
    return jsonError(error);
  }
}
