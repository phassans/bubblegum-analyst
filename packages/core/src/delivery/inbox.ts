import { desc, eq } from "drizzle-orm";
import { db, notifications, type Notification } from "../db";
import { webInbox } from "./destinations";

/** Latest messages delivered to the web inbox. */
export async function listWebInbox(limit = 30): Promise<Notification[]> {
  const inbox = await webInbox();
  return db()
    .select()
    .from(notifications)
    .where(eq(notifications.destinationId, inbox.id))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
}
