import { z } from "zod";
import { goalService } from "@bubblegum/core/goals";
import { jsonError } from "@/server/http";

const Body = z.union([
  z.object({ feedback: z.enum(["useful", "not_useful", "snoozed", "clear"]) }),
  z.object({ status: z.enum(["open", "in_progress", "resolved"]) }),
]);

/** Useful / Not useful / Snooze (or clear: Undo) on a patrol finding, read by the planner and critic next cycle; or its status (open, working on it, resolved). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const body = Body.parse(await request.json());
    const id = (await params).id;
    if ("status" in body) return Response.json(await goalService.setStatus(id, body.status));
    return Response.json(await goalService.feedback(id, body.feedback === "clear" ? null : body.feedback));
  } catch (error) {
    return jsonError(error);
  }
}
