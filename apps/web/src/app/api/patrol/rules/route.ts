import { ruleService } from "@bubblegum/core/rules";
import { jsonError } from "@/server/http";

/** Every patrol rule (defaults with overrides, plus custom) with 30-day stats, and the metrics rules can use. */
export async function GET() {
  try {
    return Response.json(await ruleService.list());
  } catch (error) {
    return jsonError(error);
  }
}

/** Add a custom rule over an existing metric. */
export async function POST(request: Request) {
  try {
    return Response.json(await ruleService.create(await request.json()), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
