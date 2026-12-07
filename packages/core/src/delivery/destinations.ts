import { eq } from "drizzle-orm";
import { db, destinations, type Destination } from "../db";

export const WEB_INBOX_ADDRESS = "default";

/** Find or create a destination. Idempotent: Teams sends every message through here. */
export async function upsertDestination(kind: Destination["kind"], address: string, label: string): Promise<Destination> {
  const [row] = await db()
    .insert(destinations)
    .values({ kind, address, label })
    .onConflictDoUpdate({ target: [destinations.kind, destinations.address], set: { label } })
    .returning();
  if (!row) throw new Error("Failed to upsert destination");
  return row;
}

export function webInbox(): Promise<Destination> {
  return upsertDestination("web", WEB_INBOX_ADDRESS, "Web inbox");
}

export async function getDestination(id: string): Promise<Destination> {
  const row = await db().query.destinations.findFirst({ where: eq(destinations.id, id) });
  if (!row) throw new Error(`Unknown destination ${id}`);
  return row;
}

/** Teams conversations that have talked to the bot, most recently registered first. */
export async function teamsDestinations(): Promise<Destination[]> {
  return db().query.destinations.findMany({
    where: eq(destinations.kind, "teams"),
    orderBy: (d, { desc }) => [desc(d.createdAt)],
  });
}
