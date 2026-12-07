import { CronExpressionParser } from "cron-parser";
import type { Cadence } from "./types";

export class InvalidCadenceError extends Error {
  override name = "InvalidCadenceError";
}

/** Validate a cadence and return its next fire time, so the user sees exactly when it will run. */
export function nextRun(cadence: Cadence, from = new Date()): Date {
  if (cadence.type === "once") {
    const at = new Date(cadence.at);
    if (Number.isNaN(at.getTime())) throw new InvalidCadenceError(`Invalid date: ${cadence.at}`);
    if (at.getTime() < from.getTime() - 60_000) throw new InvalidCadenceError("That time is in the past.");
    return at;
  }
  try {
    Intl.DateTimeFormat(undefined, { timeZone: cadence.timezone });
    return CronExpressionParser.parse(cadence.cron, { tz: cadence.timezone, currentDate: from }).next().toDate();
  } catch (error) {
    throw new InvalidCadenceError(`Invalid schedule "${cadence.cron}" (${cadence.timezone}): ${String(error)}`);
  }
}

/** "Mon 8 Dec, 9:00 AM PST" in the schedule's own time zone. */
export function formatInZone(date: Date, timezone: string): string {
  return date.toLocaleString("en-US", {
    timeZone: timezone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}
