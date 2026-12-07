import { goalService } from "@bubblegum/core/goals";
import { jsonError } from "@/server/http";

/** Cancel a running patrol or task. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    return Response.json(await goalService.cancel((await params).id));
  } catch (error) {
    return jsonError(error);
  }
}
