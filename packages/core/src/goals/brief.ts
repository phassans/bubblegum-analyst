import { z } from "zod";

/**
 * How a finding reads: three plain lines a busy manager gets at a glance (what is happening, why it
 * matters, what to do), then the evidence for whoever checks the work. Stored as markdown in `body`
 * so the inbox, Teams and email render it as is; the web parses it back to lay it out.
 */
export const FindingBriefSchema = z.object({
  happening: z
    .string()
    .describe(
      "One sentence, at most 25 words, said the way you would tell a colleague: everyday words ('apartments', 'tenants', 'past-due rent'), rounded time ('about two months'), no unit numbers, date ranges or abbreviations like 2BR, T12, R&M. E.g. 'Six apartments at Maple Court have been empty for about two months because tenants who signed never moved in.'",
    ),
  matters: z
    .string()
    .describe(
      "One plain sentence with the money, rounded: monthly and yearly where it recurs, e.g. 'That is about $8,700 a month in lost rent, roughly $104k a year.'",
    ),
  action: z
    .string()
    .describe(
      "One plain sentence, imperative: the single most useful next step and who should take it, e.g. 'Ask the Maple Court manager why those tenants didn't move in, and get the apartments back on the market.'",
    ),
  // No max in the schema (providers do not all enforce it, and a 6th bullet must not fail a run): sliced in code.
  evidence: z
    .array(z.string())
    .describe("2-5 short bullets for whoever checks the work: the exact figures (unit ids, dates, rents, rates), and one on what the data cannot show"),
});
export type FindingBrief = z.infer<typeof FindingBriefSchema>;

const LABELS = { happening: "What's happening", matters: "Why it matters", action: "What to do" } as const;

/** One line of text: a newline inside a field would end it early when parsed back. */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
/** A bullet marker, not a minus sign: "- 3 units" is a bullet, "-3.2% NOI" is a number. */
const BULLET = /^\s*[-•]\s+/;

/** Paragraphs (blank lines between), so the inbox and email show three lines, not one run-on paragraph. */
export function composeFindingBody(brief: FindingBrief): string {
  return [
    `**${LABELS.happening}:** ${oneLine(brief.happening)}`,
    `**${LABELS.matters}:** ${oneLine(brief.matters)}`,
    `**${LABELS.action}:** ${oneLine(brief.action)}`,
    ["**Evidence**", ...brief.evidence.slice(0, 5).map((e) => `- ${oneLine(e).replace(BULLET, "")}`)].join("\n"),
  ].join("\n\n");
}

/** Whether a headline already names its property (as whole words), so a title need not prefix it. */
export function namesProperty(headline: string, property: string): boolean {
  const escaped = property.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return escaped.length > 0 && new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "iu").test(headline);
}

/** A finding's title: plain words with the key number, for a list, a card or a phone notification. */
export const PLAIN_HEADLINE =
  "At most 12 words, plain English with the key number, claiming no more than the numbers prove; everyday words, no abbreviations (2BR, R&M, T12) or unit lists. E.g. 'Six Maple Court apartments empty about two months after pre-leases fell through'";

/** The brief back out of a body; null for bodies written before this format (shown as plain markdown). */
export function parseFindingBody(body: string): FindingBrief | null {
  const line = (label: string) => body.match(new RegExp(`\\*\\*${label}:\\*\\*\\s*(.+)`))?.[1]?.trim();
  const happening = line(LABELS.happening);
  const matters = line(LABELS.matters);
  const action = line(LABELS.action);
  if (!happening || !matters || !action) return null;
  const evidence = (body.split("**Evidence**")[1] ?? "")
    .split("\n")
    .filter((l) => BULLET.test(l))
    .map((l) => l.replace(BULLET, "").trim())
    .filter(Boolean);
  return { happening, matters, action, evidence };
}

/** A finding from a watch the user set up in chat (its rule name starts with watch_; see rules/engine.ts). */
/** Same rule as the critic's allWatch: every signal behind the finding is from a watch the user set up. */
export const isWatchFinding = (finding: { signalKeys: readonly string[] }) =>
  finding.signalKeys.length > 0 && finding.signalKeys.every((key) => key.startsWith("watch_"));
