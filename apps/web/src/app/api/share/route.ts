import { z } from "zod";
import { shareMessage, shareTargets } from "@bubblegum/core/delivery";
import { jsonError } from "@/server/http";

/** Where answers can be sent (drives the Send menu). */
export async function GET() {
  try {
    return Response.json(await shareTargets());
  } catch (error) {
    return jsonError(error);
  }
}

const ShareRequest = z.object({
  messageId: z.string().min(1),
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(50_000),
  target: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("destination"), destinationId: z.string().uuid() }),
    z.object({ kind: z.literal("email"), to: z.string().min(3) }),
  ]),
});

/** Send one chat answer to Teams or email through the same outbox as scheduled messages. */
export async function POST(request: Request) {
  const parsed = ShareRequest.safeParse(await request.json());
  if (!parsed.success) return jsonError(new Error("Invalid share request"), 400);
  try {
    const notification = await shareMessage(parsed.data);
    return Response.json({ ok: true, deliveredAt: notification.deliveredAt });
  } catch (error) {
    return jsonError(error, 502);
  }
}
