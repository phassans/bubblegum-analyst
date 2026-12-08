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
  /** This conversation is about one patrol finding: its brief (evidence, SQL, verdict) is in the instructions. */
  finding?: { id: string; brief: string; property?: string };
}
