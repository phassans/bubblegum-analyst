/**
 * Workflow code runs in Temporal's deterministic sandbox: no I/O here, only
 * orchestration. Everything that touches the world is an activity.
 */
import { ActivityFailure, proxyActivities, workflowInfo } from "@temporalio/workflow";
import type * as activities from "./activities";

const { runScheduleActivity } = proxyActivities<typeof activities>({
  startToCloseTimeout: "2 minutes",
  retry: { maximumAttempts: 5, initialInterval: "5 seconds", backoffCoefficient: 2 },
});

const { recordRunFailureActivity } = proxyActivities<typeof activities>({
  startToCloseTimeout: "30 seconds",
  retry: { maximumAttempts: 10, initialInterval: "2 seconds" },
});

export interface ScheduledRunOptions {
  manual?: boolean;
}

/** One firing of a user's schedule. The workflow id is unique per firing, so it doubles as the run id. */
export async function scheduledRunWorkflow(scheduleId: string, options: ScheduledRunOptions = {}): Promise<boolean> {
  const { workflowId, runId } = workflowInfo();
  const context = { runId: `${workflowId}:${runId}`, manual: options.manual };
  try {
    const result = await runScheduleActivity(scheduleId, context);
    return result.delivered;
  } catch (error) {
    // Every retry failed: record it on the schedule so the UI stops showing it as pending, then fail the run.
    if (error instanceof ActivityFailure) {
      try {
        await recordRunFailureActivity(scheduleId, context, error.cause?.message ?? error.message);
      } catch {
        // Recording is best effort; the run's own error is what the workflow should fail with.
      }
    }
    throw error;
  }
}
