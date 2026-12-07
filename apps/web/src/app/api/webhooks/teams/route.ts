import { after } from "next/server";
import { teamsBotWithHandlers } from "@/server/teams-bot";

export const maxDuration = 300;

/** Microsoft Teams messaging endpoint. Teams wants a fast 200; the agent keeps working in `after`. */
export async function POST(request: Request): Promise<Response> {
  return teamsBotWithHandlers().webhooks.teams(request, { waitUntil: (task) => after(() => task) });
}
