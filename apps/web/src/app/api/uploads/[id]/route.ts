import { catalog } from "@bubblegum/core/catalog";
import { jsonError } from "@/server/http";

/** Remove a file and the table slices it provided. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await catalog.removeUpload(id);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
