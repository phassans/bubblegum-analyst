import type { ModelMessage } from "ai";

/** Rolling text memory for a Teams conversation, kept in Chat SDK thread state. */
export type ConversationState = {
  history: ModelMessage[];
};

const MAX_TURNS = 12;

export function appendTurn(state: ConversationState | null, user: string, assistant: string): ConversationState {
  const history: ModelMessage[] = [
    ...(state?.history ?? []),
    { role: "user", content: user },
    { role: "assistant", content: assistant },
  ];
  return { history: history.slice(-MAX_TURNS * 2) };
}
