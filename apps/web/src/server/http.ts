import "server-only";

/** Consistent JSON errors for route handlers; logs the cause server-side. */
export function jsonError(error: unknown, status = 500): Response {
  const message = error instanceof Error ? error.message : String(error);
  if (status >= 500) console.error(error);
  return Response.json({ error: message }, { status });
}
