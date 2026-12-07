import { createScheduleService } from "@bubblegum/core/schedules";
import { jsonError } from "@/server/http";

/** "Run now": fires the schedule through Temporal exactly like a timed run. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await createScheduleService().triggerNow(id);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
