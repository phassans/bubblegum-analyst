import { ALL_DATA, catalog } from "@bubblegum/core/catalog";
import { findingDetail } from "@bubblegum/core/goals";
import { jsonError } from "@/server/http";

export const maxDuration = 60;

/**
 * One finding with everything behind it. With ?evidence=1, the investigator's queries are also re-run on
 * the current data (read-only, same sandbox as chat): only when someone opens the evidence, so the page
 * itself loads without running SQL.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const detail = await findingDetail((await params).id);
    if (!detail) return Response.json({ error: "Finding not found" }, { status: 404 });
    if (new URL(request.url).searchParams.get("evidence") !== "1") return Response.json({ ...detail, queries: [] });
    const queries = await Promise.all(
      (detail.investigation?.sql ?? []).slice(0, 8).map(async (sql) => {
        try {
          const result = await catalog.withDatabase((database) => database.query(sql, { maxRows: 50 }), { scope: ALL_DATA, forSql: sql });
          return { sql, result };
        } catch (error) {
          return { sql, error: error instanceof Error ? error.message : String(error) };
        }
      }),
    );
    return Response.json({ ...detail, queries });
  } catch (error) {
    return jsonError(error);
  }
}
