import { createScheduleService } from "@bubblegum/core/schedules";
import { jsonError } from "@/server/http";

/** All active schedules, across web and Teams, so the sidebar shows the whole picture. */
export async function GET() {
  try {
    return Response.json(await createScheduleService().list());
  } catch (error) {
    return jsonError(error);
  }
}
