import "server-only";

/**
 * JSON error response. Bad input is a 400 with a readable message (not Zod's raw issue list),
 * a conflict is a 409, and only unexpected failures are a logged 500.
 */
export function jsonError(error: unknown, status = 500): Response {
  if (isZodError(error)) {
    const message = error.issues.map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message)).join("; ");
    return Response.json({ error: message }, { status: 400 });
  }
  if (error instanceof Error && error.name === "ResendError") return Response.json({ error: error.message }, { status: 400 });
  if (error instanceof Error && error.name === "PatrolAlreadyRunningError") return Response.json({ error: error.message }, { status: 409 });
  // Postgres "invalid input syntax" (a malformed uuid in the URL): the thing asked for cannot exist.
  if (pgCode(error) === "22P02") return Response.json({ error: "Not found" }, { status: 404 });
  const message = error instanceof Error ? error.message : String(error);
  if (status >= 500) console.error(error);
  return Response.json({ error: message }, { status });
}

function isZodError(error: unknown): error is { issues: { path: PropertyKey[]; message: string }[] } {
  return error instanceof Error && error.name === "ZodError" && Array.isArray((error as { issues?: unknown }).issues);
}

function pgCode(error: unknown): string | undefined {
  for (let e: unknown = error; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return undefined;
}
