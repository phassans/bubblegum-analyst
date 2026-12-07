import "server-only";
import type { AgentContext } from "@bubblegum/core/agent";
import { env } from "@bubblegum/core/config";
import { webInbox } from "@bubblegum/core/delivery";

/** The web chat delivers scheduled messages to the shared web inbox. */
export async function webAgentContext(timezone?: string): Promise<AgentContext> {
  return {
    destination: await webInbox(),
    channel: "web",
    timezone: timezone && isValidTimezone(timezone) ? timezone : env().DEFAULT_TIMEZONE,
    now: new Date(),
  };
}

function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
