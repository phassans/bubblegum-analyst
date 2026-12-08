/**
 * Workflow code runs in Temporal's deterministic sandbox: no I/O here, only
 * orchestration. Everything that touches the world is an activity.
 */
import { ActivityFailure, condition, defineQuery, defineSignal, proxyActivities, setHandler, sleep, workflowInfo } from "@temporalio/workflow";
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
    // One failed investigator must not lose the others' work: it is recorded as unfinished and the run goes on.
    // If every one failed (e.g. the model provider is down), the run fails, rather than reporting "nothing found".
    const settled = await Promise.allSettled(workItems.map((item) => agentSteps.investigateStep(goalId, item)));
    const failed = settled.flatMap((r) => (r.status === "rejected" ? [r.reason as unknown] : []));
    if (workItems.length > 0 && failed.length === workItems.length) throw failed[0];
    const investigations = await Promise.all(
      settled.map((r, i) => (r.status === "fulfilled" ? r.value : goalSteps.investigationFailedStep(goalId, workItems[i]!, failureReason(r.reason)))),
    );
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

function failureReason(error: unknown): string {
  return error instanceof ActivityFailure ? (error.cause?.message ?? error.message) : String(error);
}

/** Uploads signal this (see autoPatrol.newData in core); the name must match NEW_DATA_SIGNAL. */
export const newDataSignal = defineSignal<[string]>("newData");
/** The debounce workflow's current phase, for the Patrol page; the name must match NEW_DATA_PHASE_QUERY. */
export const phaseQuery = defineQuery<"settling" | "waiting_for_running_patrol" | "starting">("phase");

const AUTO_ATTEMPTS = 6;

/** Daily schedule entry point: one firing, keyed by its own workflow run. */
export async function patrolTickWorkflow(trigger: string): Promise<string> {
  const { workflowId, runId } = workflowInfo();
  return startPatrolWhenFree(trigger, `${workflowId}:${runId}`);
}

/**
 * Start an automatic patrol. If one is already running, wait and retry rather than skip: the data this
 * trigger should look at may be newer than what the running cycle scanned. The key makes retries idempotent.
 */
async function startPatrolWhenFree(trigger: string, key: string, onBusy?: () => void): Promise<string> {
  for (let attempt = 1; attempt <= AUTO_ATTEMPTS; attempt++) {
    const result = await goalSteps.startAutoPatrolActivity(trigger, key);
    if ("started" in result) return result.started;
    if (attempt === AUTO_ATTEMPTS) break;
    onBusy?.();
    await sleep("5 minutes");
  }
  return "skipped: a patrol was running the whole time";
}

/**
 * One instance at a time (fixed workflow id, started with signalWithStart on every upload). Waits until
 * uploads have been quiet for 2 minutes, so a batch of files leads to one patrol, then starts it. Uploads
 * that arrive meanwhile (including a corrected file under the same name) lead to another round.
 */
export async function patrolOnNewDataWorkflow(): Promise<string[]> {
  const { workflowId, runId } = workflowInfo();
  const names: string[] = [];
  let received = 0;
  let phase: "settling" | "waiting_for_running_patrol" | "starting" = "settling";
  setHandler(newDataSignal, (fileName) => {
    names.push(fileName);
    received++;
  });
  setHandler(phaseQuery, () => phase);

  const outcomes: string[] = [];
  let handled = 0;
  for (let round = 1; received > handled; round++) {
    phase = "settling";
    let seen = -1;
    while (seen !== received) {
      seen = received;
      await condition(() => received !== seen, "2 minutes");
    }
    const batch = [...new Set(names.slice(handled, received))];
    handled = received;
    const title = `new data: ${batch.length === 1 ? batch[0] : `${batch[0]} and ${batch.length - 1} more`}`;
    phase = "starting";
    try {
      outcomes.push(await startPatrolWhenFree(title, `${workflowId}:${runId}:${round}`, () => (phase = "waiting_for_running_patrol")));
    } catch (error) {
      // One failed start (database or Temporal briefly down) must not drop later uploads: note it and go on.
      outcomes.push(`failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return outcomes;
}
