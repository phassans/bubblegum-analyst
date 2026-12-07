import { z } from "zod";
import { chatStore } from "@bubblegum/core/chats";
import { jsonError } from "@/server/http";

type Params = { params: Promise<{ id: string }> };

/** A chat's messages and saved file focus; an unknown id is simply an empty new chat. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const found = await chatStore.get((await params).id);
    return Response.json({ messages: found?.messages ?? [], uploadIds: found?.chat.uploadIds ?? null, title: found?.chat.title ?? null });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, { params }: Params) {
  const body = z.object({ title: z.string().min(1).max(120) }).safeParse(await request.json());
  if (!body.success) return jsonError(new Error("Title required"), 400);
  try {
    await chatStore.rename((await params).id, body.data.title);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    await chatStore.remove((await params).id);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
