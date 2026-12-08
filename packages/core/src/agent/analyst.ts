import { isStepCount, ToolLoopAgent, type InferAgentUIMessage } from "ai";
import { env } from "../config";
import { createScheduleService, type ScheduleService } from "../schedules";
import type { AgentContext } from "./context";
import { buildInstructions } from "./instructions";
import { buildTools } from "./tools";

/**
 * One agent, one tool loop, used by both the web chat and Teams. The channel only
 * changes how replies are rendered and where schedules deliver.
 */
export function createAnalystAgent(context: AgentContext, scheduleService: ScheduleService = createScheduleService()) {
  return new ToolLoopAgent({
    model: env().CHAT_MODEL,
    instructions: buildInstructions(context),
    tools: buildTools(context, scheduleService),
    // Room for the search steps with many tables (describe, find, describe) before the queries.
    stopWhen: isStepCount(16),
  });
}

export type AnalystAgent = ReturnType<typeof createAnalystAgent>;
export type AnalystUIMessage = InferAgentUIMessage<AnalystAgent>;
