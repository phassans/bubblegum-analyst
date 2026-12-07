import { and, desc, eq, isNull } from "drizzle-orm";
import { db, notifications, type Notification } from "../db";
import { webInbox } from "./destinations";

/** Latest messages delivered to the web inbox that the user has not cleared. */
export async function listWebInbox(limit = 30): Promise<Notification[]> {
  const inbox = await webInbox();
  return db()
    .select()
    .from(notifications)
    .where(and(eq(notifications.destinationId, inbox.id), isNull(notifications.dismissedAt)))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
}

/**
 * Clear the web inbox. Rows are marked dismissed, not deleted: they are also the
 * delivery log and the idempotency guard that stops a retried run from re-sending.
 */
export async function clearWebInbox(): Promise<number> {
  const inbox = await webInbox();
  const cleared = await db()
    .update(notifications)
    .set({ dismissedAt: new Date() })
    .where(and(eq(notifications.destinationId, inbox.id), isNull(notifications.dismissedAt)))
    .returning({ id: notifications.id });
  return cleared.length;
}
