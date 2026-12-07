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

type GoalKind = "patrol" | "task";

/** Code steps: quick, safe to retry. */
const goalSteps = proxyActivities<typeof activities>({
  startToCloseTimeout: "2 minutes",
  retry: { maximumAttempts: 3, initialInterval: "3 seconds" },
});

/** AI steps: a full tool loop each, so longer, and retried once at most (they cost money). */
const agentSteps = proxyActivities<typeof activities>({
  startToCloseTimeout: "8 minutes",
  retry: { maximumAttempts: 2, initialInterval: "10 seconds" },
});

/**
 * The goal engine. Patrol (a standing goal): scan with rules → planner forms hypotheses →
 * investigators test them in parallel → critic checks → publisher pushes what matters.
 * Task (a one-time goal from chat): planner splits it → investigators in parallel → writer → deliver.
 */
export async function goalWorkflow(goalId: string, kind: GoalKind): Promise<void> {
  try {
    await goalSteps.beginGoal(goalId);
    let signals: Awaited<ReturnType<typeof activities.scanStep>> = [];
    if (kind === "patrol") {
      signals = await goalSteps.scanStep(goalId);
      if (signals.length === 0) {
        await goalSteps.noSignalsStep(goalId);
        await goalSteps.completeGoal(goalId);
        return;
      }
    }
    const workItems = await agentSteps.planStep(goalId, signals);
    const investigations = await Promise.all(workItems.map((item) => agentSteps.investigateStep(goalId, item)));
    if (kind === "patrol") await agentSteps.critiqueAndPublishStep(goalId, investigations);
    else await agentSteps.writeAndPublishStep(goalId, investigations);
    await goalSteps.completeGoal(goalId);
  } catch (error) {
    const reason = error instanceof ActivityFailure ? (error.cause?.message ?? error.message) : String(error);
    try {
      await goalSteps.failGoal(goalId, reason);
    } catch {
      // Best effort; the workflow's own failure is what matters.
    }
    throw error;
  }
}
