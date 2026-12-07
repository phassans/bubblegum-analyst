import { and, desc, eq, isNull } from "drizzle-orm";
import { env } from "../config";
import { db, notifications, schedules, type Notification } from "../db";
import { describeCadence } from "../schedules/cadence";
import type { ScheduleAction } from "../schedules/types";
import { webInbox } from "./destinations";

/** An inbox message plus the schedule that produced it, so the UI can say where it came from. */
export interface InboxItem extends Notification {
  source: {
    scheduleId: string;
    title: string;
    kind: ScheduleAction["type"];
    cadenceLabel: string;
    status: "active" | "cancelled" | "completed";
  } | null;
}

/** Latest messages delivered to the web inbox that the user has not cleared. */
export async function listWebInbox(limit = 30): Promise<InboxItem[]> {
  const inbox = await webInbox();
  const rows = await db()
    .select({ notification: notifications, schedule: schedules })
    .from(notifications)
    .leftJoin(schedules, eq(schedules.id, notifications.scheduleId))
    .where(and(eq(notifications.destinationId, inbox.id), isNull(notifications.dismissedAt)))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
  return rows.map(({ notification, schedule }) => ({
    ...notification,
    source: schedule
      ? {
          scheduleId: schedule.id,
          title: schedule.title,
          kind: schedule.action.type,
          cadenceLabel: describeCadence(schedule.cadence, env().DEFAULT_TIMEZONE),
          status: schedule.status,
        }
      : null,
  }));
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
