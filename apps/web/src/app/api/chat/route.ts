import { createAgentUIStreamResponse } from "ai";
import { createAnalystAgent } from "@bubblegum/core/agent";
import { webAgentContext } from "@/server/web-context";

export const maxDuration = 300;

export async function POST(request: Request) {
  const { messages, timezone } = await request.json();
  const agent = createAnalystAgent(await webAgentContext(timezone));
  return createAgentUIStreamResponse({ agent, uiMessages: messages, abortSignal: request.signal });
}
