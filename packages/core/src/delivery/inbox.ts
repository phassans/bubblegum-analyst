import { desc, eq, isNull } from "drizzle-orm";
import { env } from "../config";
import { db, destinations, notifications, schedules, type Destination, type Notification, type ScheduleStatus } from "../db";
import { describeCadence } from "../schedules/cadence";
import type { ScheduleAction } from "../schedules/types";

/**
 * One entry in the inbox: every message the app sent, wherever it went (web, Teams, email),
 * so the web shows a complete record even for schedules created in Teams.
 */
export interface InboxItem extends Notification {
  delivery: {
    kind: Destination["kind"];
    /** "Web inbox", "Teams", or the email address. */
    label: string;
    status: "delivered" | "failed" | "sending";
  };
  /** "schedule": a reminder, report or alert. "shared": an answer sent with Send from chat or the inbox. */
  origin: "schedule" | "shared";
  source: {
    scheduleId: string;
    title: string;
    kind: ScheduleAction["type"];
    cadenceLabel: string;
    status: ScheduleStatus;
  } | null;
}

/** Latest deliveries to any destination that the user has not cleared, newest first. */
export async function listInbox(limit = 50): Promise<InboxItem[]> {
  const rows = await db()
    .select({ notification: notifications, destination: destinations, schedule: schedules })
    .from(notifications)
    .innerJoin(destinations, eq(destinations.id, notifications.destinationId))
    .leftJoin(schedules, eq(schedules.id, notifications.scheduleId))
    .where(isNull(notifications.dismissedAt))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);

  return rows.map(({ notification, destination, schedule }) => ({
    ...notification,
    delivery: {
      kind: destination.kind,
      label: destination.kind === "web" ? "Web inbox" : destination.kind === "teams" ? "Teams" : destination.address,
      status: notification.deliveredAt ? "delivered" : notification.error ? "failed" : "sending",
    },
    origin: schedule ? "schedule" : "shared",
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
 * Clear the inbox. Rows are marked dismissed, not deleted: they are also the delivery
 * log and the idempotency guard that stops a retried run from re-sending.
 */
export async function clearInbox(): Promise<number> {
  const cleared = await db()
    .update(notifications)
    .set({ dismissedAt: new Date() })
    .where(isNull(notifications.dismissedAt))
    .returning({ id: notifications.id });
  return cleared.length;
}
