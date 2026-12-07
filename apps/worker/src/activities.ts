import { runSchedule, type RunContext } from "@bubblegum/core/schedules";

/** Thin adapters from Temporal to core. Retries are safe because delivery is idempotent. */
export async function runScheduleActivity(scheduleId: string, context: RunContext) {
  return runSchedule(scheduleId, context);
}
