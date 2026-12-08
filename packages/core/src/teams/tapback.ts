/**
 * The reaction the Teams bot puts on the user's message before it answers, picked from the message
 * itself (no model call): a quick sign it was read, in the tone of what was said. Returns null when
 * no reaction fits; most questions get none, since the answer itself follows.
 */
export type Tapback = "heart" | "like" | "laugh" | "eyes" | "pin";

/** Teams reaction ids for each tapback. */
export const TEAMS_REACTION: Record<Tapback, string> = {
  heart: "heart",
  like: "like",
  laugh: "laugh",
  eyes: "1f440_eyes",
  pin: "1f4cc_pushpin",
};

export function tapbackFor(text: string, options: { hasFile?: boolean } = {}): Tapback | null {
  const t = text.toLowerCase().trim();
  if (options.hasFile) return "eyes";
  if (/\b(thanks?|thank you|thx|ty|appreciate|love it|awesome|amazing|great (work|job)|nice( work| one)?|perfect|brilliant)\b/.test(t)) return "heart";
  if (/\b(lol|haha+|lmao)\b|😂|🤣/.test(t)) return "laugh";
  if (/\b(remind me|tell me when|alert me|notify me|let me know when|every (day|week|month|monday|morning)|watch\b)/.test(t)) return "pin";
  if (/^(yes|yep|yeah|yup|sure|ok(ay)?|go ahead|do it|sounds good|confirm(ed)?|approved?|save it|👍)\b/.test(t)) return "like";
  return null;
}
