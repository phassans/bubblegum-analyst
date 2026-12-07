import { goalService } from "@bubblegum/core/goals";
import { jsonError } from "@/server/http";

/** Open findings: the latest approved finding per problem from the last 30 days. */
export async function GET() {
  try {
    return Response.json(await goalService.openFindings());
  } catch (error) {
    return jsonError(error);
  }
}
