import { ruleService } from "@bubblegum/core/rules";
import { jsonError } from "@/server/http";

type Params = { params: Promise<{ name: string }> };

/** Turn a rule on or off, or change its thresholds or severity. */
export async function PATCH(request: Request, { params }: Params) {
  try {
    await ruleService.update((await params).name, await request.json());
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

/** Delete a custom rule, or reset a default rule to its reviewed definition. */
export async function DELETE(_request: Request, { params }: Params) {
  try {
    await ruleService.remove((await params).name);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
