import { autoPatrol } from "@bubblegum/core/goals";
import { jsonError } from "@/server/http";

/** When patrol runs by itself: daily schedule, next run, and whether it is waiting for uploads to settle. */
export async function GET() {
  try {
    return Response.json(await autoPatrol.status());
  } catch (error) {
    return jsonError(error);
  }
}
