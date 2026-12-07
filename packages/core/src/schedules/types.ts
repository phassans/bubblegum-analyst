/** When a schedule fires. Cron expressions are evaluated in the given IANA time zone. */
export type Cadence =
  | { type: "once"; at: string }
  | { type: "cron"; cron: string; timezone: string };

/** Comparison an alert checks against the single number its SQL returns. */
export interface AlertCondition {
  op: ">" | ">=" | "<" | "<=";
  threshold: number;
}

/**
 * What a schedule does when it fires. Reports and alerts are compiled to fixed SQL
 * when the user confirms them, so every run is deterministic and auditable:
 * the model is never asked to re-interpret the request at 7am.
 */
export type ScheduleAction =
  | { type: "message"; text: string }
  | { type: "report"; question: string; sql: string }
  | { type: "alert"; question: string; sql: string; condition: AlertCondition };
