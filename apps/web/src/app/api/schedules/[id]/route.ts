import { createScheduleService } from "@bubblegum/core/schedules";
import { jsonError } from "@/server/http";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return Response.json(await createScheduleService().cancel(id));
  } catch (error) {
    return jsonError(error);
  }
}
