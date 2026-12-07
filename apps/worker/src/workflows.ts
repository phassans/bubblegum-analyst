/**
 * Workflow code runs in Temporal's deterministic sandbox: no I/O here, only
 * orchestration. Everything that touches the world is an activity.
 */
import { ActivityFailure, condition, defineSignal, proxyActivities, setHandler, sleep, workflowInfo } from "@temporalio/workflow";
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

/** Uploads signal this (see autoPatrol.newData in core); the name must match NEW_DATA_SIGNAL. */
export const newDataSignal = defineSignal<[string]>("newData");

/**
 * An automatic patrol (daily schedule or after uploads). If a patrol is already running, wait and retry
 * rather than skip: the data it should look at may be newer than what the running cycle scanned.
 */
export async function patrolTickWorkflow(trigger: string): Promise<string> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const result = await goalSteps.startAutoPatrolActivity(trigger);
    if ("started" in result) return result.started;
    await sleep("5 minutes");
  }
  return "skipped: a patrol was running the whole time";
}

/**
 * One instance at a time (fixed workflow id, started with signalWithStart on every upload). Waits until
 * uploads have been quiet for 2 minutes, so a batch of files leads to one patrol, then starts it.
 * Files uploaded while that patrol is being started are picked up by another round.
 */
export async function patrolOnNewDataWorkflow(): Promise<string[]> {
  const files: string[] = [];
  setHandler(newDataSignal, (fileName) => {
    if (!files.includes(fileName)) files.push(fileName);
  });
  const started: string[] = [];
  let handled = 0;
  while (files.length > handled || handled === 0) {
    let seen = -1;
    while (seen !== files.length) {
      seen = files.length;
      await condition(() => files.length !== seen, "2 minutes");
    }
    const batch = files.slice(handled);
    handled = files.length;
    if (batch.length === 0) break;
    started.push(await patrolTickWorkflow(`new data: ${batch.length === 1 ? batch[0] : `${batch[0]} and ${batch.length - 1} more`}`));
  }
  return started;
}
