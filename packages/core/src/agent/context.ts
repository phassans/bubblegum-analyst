import type { DataScope } from "../catalog";
import type { Destination } from "../db";

/** Who the agent is talking to, and where replies and scheduled messages go. */
export interface AgentContext {
  destination: Destination;
  channel: "web" | "teams";
  timezone: string;
  now: Date;
  /** Restricts questions to selected uploads; schedules always use all current data. */
  scope?: DataScope;
}
