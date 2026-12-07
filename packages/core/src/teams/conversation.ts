import type { ModelMessage } from "ai";

/**
 * Rolling memory for a Teams conversation, kept in Chat SDK thread state.
 * Each turn keeps the model's full response (tool calls and their results), not just
 * the final text, so on the next message the agent can see which query produced each
 * number instead of doubting and re-running it.
 */
export type ConversationState = {
  turns: ConversationTurn[];
};

export type ConversationTurn = {
  user: string;
  response: ModelMessage[];
};

const MAX_TURNS = 12;

/** The messages to send the model before the new question. Turns are kept whole so tool calls never lose their results. */
export function historyOf(state: ConversationState | null): ModelMessage[] {
  return (state?.turns ?? []).flatMap((turn) => [{ role: "user", content: turn.user } as ModelMessage, ...turn.response]);
}

export function appendTurn(state: ConversationState | null, user: string, response: ModelMessage[]): ConversationState {
  return { turns: [...(state?.turns ?? []), { user, response }].slice(-MAX_TURNS) };
}
