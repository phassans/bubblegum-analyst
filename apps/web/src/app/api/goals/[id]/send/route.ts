import { goalService } from "@bubblegum/core/goals";
import { jsonError } from "@/server/http";

/** Send a patrol run's findings card to Teams again. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    return Response.json(await goalService.resendToTeams((await params).id));
  } catch (error) {
    return jsonError(error);
  }
}
