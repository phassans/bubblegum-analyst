import type { Destination } from "../db";

/** Who the agent is talking to, and where replies and scheduled messages go. */
export interface AgentContext {
  destination: Destination;
  channel: "web" | "teams";
  timezone: string;
  now: Date;
}
