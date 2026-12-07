import { createAgentUIStreamResponse } from "ai";
import { z } from "zod";
import { createAnalystAgent } from "@bubblegum/core/agent";
import { webAgentContext } from "@/server/web-context";

export const maxDuration = 300;

const ChatRequest = z.object({
  messages: z.array(z.any()),
  timezone: z.string().optional(),
  /** Upload ids the user focused on; absent means all data. */
  uploadIds: z.array(z.string().uuid()).optional(),
});

export async function POST(request: Request) {
  const { messages, timezone, uploadIds } = ChatRequest.parse(await request.json());
  const context = await webAgentContext(timezone);
  const agent = createAnalystAgent({ ...context, scope: uploadIds ? { uploadIds } : undefined });
  return createAgentUIStreamResponse({ agent, uiMessages: messages, abortSignal: request.signal });
}
