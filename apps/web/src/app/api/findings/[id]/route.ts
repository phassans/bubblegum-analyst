import { z } from "zod";
import { goalService } from "@bubblegum/core/goals";
import { jsonError } from "@/server/http";

const Body = z.object({ feedback: z.enum(["useful", "not_useful", "snoozed"]) });

/** Useful / Not useful / Snooze on a patrol finding: read by the planner and critic next cycle. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { feedback } = Body.parse(await request.json());
    return Response.json(await goalService.feedback((await params).id, feedback));
  } catch (error) {
    return jsonError(error);
  }
}
