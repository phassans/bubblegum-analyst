import type { ModelMessage } from "ai";

/**
 * Rolling memory for a Teams conversation, kept in Chat SDK thread state.
 * Each turn keeps the model's full response (tool calls and their results), not just
 * the final text, so on the next message the agent can see which query produced each
 * number instead of doubting and re-running it.
 */
export type ConversationState = {
  turns?: ConversationTurn[];
  /** Before tool steps were kept: text-only messages. Read once, then replaced by turns. */
  history?: ModelMessage[];
};

export type ConversationTurn = {
  user: string;
  response: ModelMessage[];
};

const MAX_TURNS = 12;
/**
 * Tool results (query rows, schemas) make turns large. Keep the stored history well inside
 * the model's context so a long conversation can never wedge itself: oldest turns go first.
 */
const MAX_HISTORY_CHARS = 120_000;

/** The messages to send the model before the new question. Turns are kept whole so tool calls never lose their results. */
export function historyOf(state: ConversationState | null): ModelMessage[] {
  if (!state?.turns) return state?.history ?? [];
  return state.turns.flatMap((turn) => [{ role: "user", content: turn.user } as ModelMessage, ...turn.response]);
}

export function appendTurn(state: ConversationState | null, user: string, response: ModelMessage[]): ConversationState {
  const turns = [...(state?.turns ?? []), { user, response }].slice(-MAX_TURNS);
  while (turns.length > 1 && JSON.stringify(turns).length > MAX_HISTORY_CHARS) turns.shift();
  return { turns };
}
