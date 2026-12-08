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
  // Something to set up: a reminder, an alert or a watch, asked for as such.
  if (/\b(remind me|tell me when|alert me|notify me|let me know when|keep an eye on)\b/.test(t)) return "pin";
  // A question gets its answer, not a reaction ("what's the perfect reorder level?", "ok but why…?").
  if (t.endsWith("?")) return null;
  if (/\bno,? thanks?\b/.test(t)) return null;
  if (/\b(thanks?|thank you|thx|ty|appreciate it|love it|awesome|amazing|great (work|job)|nice (work|one)|perfect|brilliant)\b/.test(t)) return "heart";
  if (/\b(lol|haha+|lmao)\b|😂|🤣/u.test(t)) return "laugh";
  if (/^(?:(?:yes|yep|yeah|yup|sure|ok(?:ay)?|go ahead|do it|sounds good|confirm(?:ed)?|approved?|save it)\b|👍)/u.test(t)) return "like";
  return null;
}
