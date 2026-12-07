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

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * Plain-English cadence for people: "Every Monday at 9:00 AM PST", "Weekdays at 8:30 AM PST",
 * "One-time · Mon, Dec 7, 12:52 PM PST". Unusual cron expressions fall back to the expression.
 */
export function describeCadence(cadence: Cadence, fallbackTimezone = "UTC"): string {
  if (cadence.type === "once") {
    const at = new Date(cadence.at);
    return Number.isNaN(at.getTime()) ? "One-time" : `One-time · ${formatInZone(at, fallbackTimezone)}`;
  }
  const zone = zoneAbbreviation(cadence.timezone);
  const fields = cadence.cron.trim().split(/\s+/);
  // Only standard five-field crons are put into words; seconds or year fields fall back to the expression.
  if (fields.length !== 5) return `Cron ${cadence.cron} (${zone})`;
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields;
  const everyMinutes = minute?.match(/^\*\/(\d+)$/);
  if (everyMinutes && hour === "*" && dayOfMonth === "*" && month === "*" && dayOfWeek === "*") {
    return `Every ${everyMinutes[1]} minutes`;
  }
  if (!minute || !/^\d+$/.test(minute) || month !== "*") return `Cron ${cadence.cron} (${zone})`;
  if (hour === "*" && dayOfMonth === "*" && dayOfWeek === "*") return `Hourly at :${minute.padStart(2, "0")}`;
  if (!hour || !/^\d+$/.test(hour)) return `Cron ${cadence.cron} (${zone})`;

  const time = `${clock(Number(hour), Number(minute))} ${zone}`;
  if (dayOfMonth === "*" && dayOfWeek === "*") return `Daily at ${time}`;
  if (dayOfMonth === "*" && dayOfWeek === "1-5") return `Weekdays at ${time}`;
  if (dayOfMonth === "*" && dayOfWeek && /^[0-7]$/.test(dayOfWeek)) return `Every ${DAYS[Number(dayOfWeek) % 7]} at ${time}`;
  if (dayOfWeek === "*" && dayOfMonth && /^\d+$/.test(dayOfMonth)) return `Monthly on day ${dayOfMonth} at ${time}`;
  return `Cron ${cadence.cron} (${zone})`;
}

function clock(hour: number, minute: number): string {
  const suffix = hour < 12 ? "AM" : "PM";
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")} ${suffix}`;
}

function zoneAbbreviation(timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "short" }).formatToParts(new Date());
    return parts.find((p) => p.type === "timeZoneName")?.value ?? timezone;
  } catch {
    return timezone;
  }
}
