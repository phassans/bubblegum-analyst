import { recordRunFailure, runSchedule, type RunContext } from "@bubblegum/core/schedules";

/** Thin adapters from Temporal to core. Retries are safe because delivery is idempotent. */
export async function runScheduleActivity(scheduleId: string, context: RunContext) {
  return runSchedule(scheduleId, context);
}

export async function recordRunFailureActivity(scheduleId: string, context: RunContext, reason: string) {
  await recordRunFailure(scheduleId, context, reason);
}

// Goal engine (patrol and tasks): one activity per stage.
export {
  beginGoal,
  completeGoal,
  critiqueAndPublishStep,
  failGoal,
  investigateStep,
  noSignalsStep,
  planStep,
  scanStep,
  writeAndPublishStep,
} from "@bubblegum/core/goal-runner";
