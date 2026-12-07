/**
 * Workflow code runs in Temporal's deterministic sandbox: no I/O here, only
 * orchestration. Everything that touches the world is an activity.
 */
import { proxyActivities, workflowInfo } from "@temporalio/workflow";
import type * as activities from "./activities";

const { runScheduleActivity } = proxyActivities<typeof activities>({
  startToCloseTimeout: "2 minutes",
  retry: { maximumAttempts: 5, initialInterval: "5 seconds", backoffCoefficient: 2 },
});

export interface ScheduledRunOptions {
  manual?: boolean;
}

/** One firing of a user's schedule. The workflow id is unique per firing, so it doubles as the run id. */
export async function scheduledRunWorkflow(scheduleId: string, options: ScheduledRunOptions = {}): Promise<boolean> {
  const { workflowId, runId } = workflowInfo();
  const result = await runScheduleActivity(scheduleId, { runId: `${workflowId}:${runId}`, manual: options.manual });
  return result.delivered;
}
