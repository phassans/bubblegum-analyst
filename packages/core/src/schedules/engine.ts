import { ScheduleNotFoundError, ScheduleOverlapPolicy, WorkflowNotFoundError } from "@temporalio/client";
import { env } from "../config";
import type { Schedule } from "../db";
import { temporalClient, WORKFLOWS } from "../temporal";

/**
 * Turns a schedule row into timers that survive deploys and restarts.
 * Recurring: a Temporal Schedule (time zone aware, skips overlapping runs).
 * One-off: a workflow started with a delay. Either way the run is `scheduledRunWorkflow(id)`.
 */
export interface ScheduleEngine {
  register(schedule: Schedule): Promise<void>;
  unregister(schedule: Schedule): Promise<void>;
  /** Fire now, for demos and "send me a test". */
  trigger(schedule: Schedule): Promise<void>;
}

const temporalIds = (id: string) => ({ schedule: `schedule-${id}`, once: `once-${id}`, manual: `manual-${id}` });

export const temporalScheduleEngine: ScheduleEngine = {
  async register(schedule) {
    const client = await temporalClient();
    const taskQueue = env().TEMPORAL_TASK_QUEUE;
    const ids = temporalIds(schedule.id);
    const { cadence } = schedule;

    if (cadence.type === "once") {
      const delayMs = Math.max(0, new Date(cadence.at).getTime() - Date.now());
      await client.workflow.start(WORKFLOWS.scheduledRun, {
        workflowId: ids.once,
        taskQueue,
        args: [schedule.id],
        startDelay: delayMs,
      });
      return;
    }

    await client.schedule.create({
      scheduleId: ids.schedule,
      spec: { cronExpressions: [cadence.cron], timezone: cadence.timezone },
      action: { type: "startWorkflow", workflowType: WORKFLOWS.scheduledRun, taskQueue, args: [schedule.id] },
      policies: { overlap: ScheduleOverlapPolicy.SKIP },
      memo: { title: schedule.title },
    });
  },

  async unregister(schedule) {
    const client = await temporalClient();
    const ids = temporalIds(schedule.id);
    try {
      if (schedule.cadence.type === "once") {
        await client.workflow.getHandle(ids.once).terminate("cancelled by user");
      } else {
        await client.schedule.getHandle(ids.schedule).delete();
      }
    } catch (error) {
      // Already gone (fired, or deleted elsewhere): nothing to undo.
      if (!(error instanceof ScheduleNotFoundError || error instanceof WorkflowNotFoundError)) throw error;
    }
  },

  async trigger(schedule) {
    const client = await temporalClient();
    await client.workflow.start(WORKFLOWS.scheduledRun, {
      workflowId: `${temporalIds(schedule.id).manual}-${Date.now()}`,
      taskQueue: env().TEMPORAL_TASK_QUEUE,
      args: [schedule.id, { manual: true }],
    });
  },
};
