import { goalService } from "@bubblegum/core/goals";
import { jsonError } from "@/server/http";

/** Patrol runs and tasks, newest first, with their progress log and findings. */
export async function GET() {
  try {
    return Response.json(await goalService.list({ limit: 15 }));
  } catch (error) {
    return jsonError(error);
  }
}

/** "Run patrol now" from the web. */
export async function POST() {
  try {
    return Response.json(await goalService.startPatrol("run from the web"), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
