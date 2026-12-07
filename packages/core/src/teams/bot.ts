import { createTeamsAdapter } from "@chat-adapter/teams";
import { createMemoryState } from "@chat-adapter/state-memory";
import { createPostgresState } from "@chat-adapter/state-pg";
import { Chat } from "chat";
import { env } from "../config";

export type TeamsBot = Chat<{ teams: ReturnType<typeof createTeamsAdapter> }>;

/**
 * The Chat SDK instance that talks to Microsoft Teams. Event handlers are attached by
 * the web app; the worker uses the same instance only to send proactive messages.
 * State (dedupe, locks) lives in Postgres so serverless instances agree.
 */
export function createTeamsBot(): TeamsBot {
  return new Chat({
    userName: "Analyst",
    adapters: { teams: createTeamsAdapter({ appType: "SingleTenant" }) },
    state: process.env.NODE_ENV === "test" ? createMemoryState() : createPostgresState({ url: env().DATABASE_URL }),
    logger: "warn",
  });
}

const globalForBot = globalThis as unknown as { __teamsBot?: TeamsBot };

export function teamsBot(): TeamsBot {
  globalForBot.__teamsBot ??= createTeamsBot();
  return globalForBot.__teamsBot;
}
