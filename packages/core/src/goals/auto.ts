import { ScheduleAlreadyRunning, ScheduleNotFoundError, ScheduleOverlapPolicy, WorkflowNotFoundError } from "@temporalio/client";
import { env } from "../config";
import { describeCadence } from "../schedules/cadence";
import { temporalClient, WORKFLOWS } from "../temporal";
import { goalService, PatrolAlreadyRunningError } from "./service";

/** Temporal ids for patrol's two automatic triggers. Fixed, so there is only ever one of each. */
export const AUTO_PATROL_IDS = {
  daily: "patrol-daily",
  newData: "patrol-new-data",
} as const;

/** Signal name the upload hook sends; the debounce workflow listens for it. */
export const NEW_DATA_SIGNAL = "newData";

/** Query the debounce workflow answers, so the UI can say what it is doing. */
export const NEW_DATA_PHASE_QUERY = "phase";
export type NewDataPhase = "settling" | "waiting_for_running_patrol" | "starting";

/** Uploads usually arrive in a batch (rent roll + T12 for several properties): wait this long for quiet. */
export const NEW_DATA_QUIET_PERIOD = "2 minutes";

export interface AutoPatrolStatus {
  /** PATROL_AUTO: upload triggers and the daily schedule are wanted. */
  enabled: boolean;
  /** The daily schedule exists in Temporal (missing until the worker has started, or if it failed to create it). */
  scheduled: boolean;
  /** "Daily at 7:00 AM PST" */
  daily: string;
  nextRunAt: string | null;
  /** What the after-upload trigger is doing, if anything. */
  afterUpload: NewDataPhase | null;
}

/**
 * Patrol runs by itself, as the design asks: a durable Temporal Schedule fires it daily, and every upload
 * sends a newData signal to one debounce workflow, which starts a single patrol once uploads go quiet.
 */
export const autoPatrol = {
  /** Called by the worker at startup: create the daily schedule, bring it in line with config, or remove it when off. */
  async ensureDailySchedule(): Promise<void> {
    const client = await temporalClient();
    const { PATROL_AUTO, PATROL_DAILY_CRON, DEFAULT_TIMEZONE, TEMPORAL_TASK_QUEUE } = env();
    const handle = client.schedule.getHandle(AUTO_PATROL_IDS.daily);
    if (PATROL_AUTO === "off") {
      try {
        await handle.delete();
      } catch (error) {
        if (!(error instanceof ScheduleNotFoundError)) throw error;
      }
      return;
    }
    const spec = {
      cronExpressions: [PATROL_DAILY_CRON],
      timezone: DEFAULT_TIMEZONE,
    };
    const action = {
      type: "startWorkflow" as const,
      workflowType: WORKFLOWS.patrolTick,
      taskQueue: TEMPORAL_TASK_QUEUE,
      args: ["daily"],
    };
    try {
      await client.schedule.create({
        scheduleId: AUTO_PATROL_IDS.daily,
        spec,
        action,
        policies: { overlap: ScheduleOverlapPolicy.SKIP },
        memo: { title: "Patrol (daily)" },
      });
    } catch (error) {
      if (!(error instanceof ScheduleAlreadyRunning)) throw error;
      await handle.update((previous) => ({ ...previous, spec, action }));
    }
  },

  /** After an upload: start (or extend) the debounce window. Never throws: an upload must not fail because of patrol. */
  async newData(fileName: string): Promise<void> {
    if (env().PATROL_AUTO === "off" || process.env.NODE_ENV === "test") return;
    try {
      const client = await temporalClient();
      await client.workflow.signalWithStart(WORKFLOWS.patrolOnNewData, {
        workflowId: AUTO_PATROL_IDS.newData,
        taskQueue: env().TEMPORAL_TASK_QUEUE,
        args: [],
        signal: NEW_DATA_SIGNAL,
        signalArgs: [fileName],
      });
    } catch (error) {
      console.error("Could not schedule patrol after upload", error);
    }
  },

  /** Activity body: start a patrol for an automatic trigger, or report that one is already running. */
  async startFromTrigger(trigger: string, key: string): Promise<{ started: string } | { busy: true }> {
    try {
      // The key makes a retried activity return the patrol its first attempt started, not report it as busy.
      return { started: (await goalService.startPatrol(trigger, key)).id };
    } catch (error) {
      if (error instanceof PatrolAlreadyRunningError) return { busy: true };
      throw error;
    }
  },

  async status(): Promise<AutoPatrolStatus> {
    const { PATROL_AUTO, PATROL_DAILY_CRON, DEFAULT_TIMEZONE } = env();
    const daily = describeCadence({ type: "cron", cron: PATROL_DAILY_CRON, timezone: DEFAULT_TIMEZONE }, DEFAULT_TIMEZONE);
    if (PATROL_AUTO === "off")
      return {
        enabled: false,
        scheduled: false,
        daily,
        nextRunAt: null,
        afterUpload: null,
      };
    const client = await temporalClient();
    const [schedule, debounce] = await Promise.all([
      client.schedule
        .getHandle(AUTO_PATROL_IDS.daily)
        .describe()
        .catch((error) => {
          if (error instanceof ScheduleNotFoundError) return null;
          throw error;
        }),
      client.workflow
        .getHandle(AUTO_PATROL_IDS.newData)
        .describe()
        .catch((error) => {
          if (error instanceof WorkflowNotFoundError) return null;
          throw error;
        }),
    ]);
    let afterUpload: NewDataPhase | null = null;
    if (debounce?.status.name === "RUNNING") {
      afterUpload = await client.workflow
        .getHandle(AUTO_PATROL_IDS.newData)
        .query<NewDataPhase>(NEW_DATA_PHASE_QUERY)
        .catch(() => "settling" as const);
    }
    return {
      enabled: true,
      scheduled: Boolean(schedule),
      daily,
      nextRunAt: schedule?.info.nextActionTimes[0]?.toISOString() ?? null,
      afterUpload,
    };
  },
};
