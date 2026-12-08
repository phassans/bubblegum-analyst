import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { env } from "../config";
import { db, findings, type Finding } from "../db";
import { isWatchFinding, namesProperty, parseFindingBody } from "./brief";
import type { FindingFeedback } from "./types";

/** Button action id for "Ask": the bot starts a conversation about the finding (value: finding id). */
export const FINDING_ASK_ACTION = "patrol_finding_ask";

/** Button action id for patrol finding feedback; the value is `<findingId>|<feedback or "clear">`. */
export const FINDING_FEEDBACK_ACTION = "patrol_finding_feedback";

const CONFIDENCE_WEIGHT = { high: 1, medium: 0.7, low: 0.4 } as const;

/** Approved findings by annual dollar impact x confidence, highest first. */
export function rankFindings(approved: Finding[]): Finding[] {
  const score = (f: Finding) => f.impactUsdPerYear * CONFIDENCE_WEIGHT[f.confidence];
  return approved.filter((f) => f.verdict === "approved").sort((a, b) => score(b) - score(a));
}

/** "~$12.5k/yr", or for a finding with no dollar figure, where it came from. */
export const impactText = (f: Pick<Finding, "impactUsdPerYear" | "signalKeys">) =>
  f.impactUsdPerYear > 0 ? `~${money(f.impactUsdPerYear)}/yr` : isWatchFinding(f) ? "From your watch" : "No dollar figure";

/**
 * What one push sends: the top findings by dollars, plus watch hits in their own slots (they often have no
 * dollar figure, so by rank alone they would always be held). The rest wait for the next digest.
 */
export function pushSelection(ranked: Finding[], perKind: number): Finding[] {
  return [...ranked.filter((f) => !isWatchFinding(f)).slice(0, perKind), ...ranked.filter(isWatchFinding).slice(0, perKind)];
}

export const money = (usd: number) => (usd >= 1000 ? `$${(usd / 1000).toFixed(usd >= 100_000 ? 0 : 1)}k` : `$${Math.round(usd)}`);

/** "Maple Court: 6 units vacant…", without repeating the property when the headline already names it. */
export const findingTitle = (f: Pick<Finding, "headline" | "property">) => (namesProperty(f.headline, f.property) ? f.headline : `${f.property}: ${f.headline}`);

export const patrolTitle = (sent: number, resolved: number) =>
  sent > 0
    ? `Patrol: ${sent} finding${sent === 1 ? "" : "s"} to review${resolved > 0 ? `, ${resolved} resolved` : ""}`
    : `Patrol: ${resolved} problem${resolved === 1 ? "" : "s"} resolved`;

export const patrolSummary = (sent: Finding[]) => {
  const total = sent.reduce((sum, f) => sum + f.impactUsdPerYear, 0);
  const worth = total > 0 ? ` worth about ${money(total)} a year if nothing changes` : " to look at";
  return `Patrol checked the latest data and found ${sent.length} issue${sent.length === 1 ? "" : "s"}${worth}.`;
};

const FEEDBACK_DONE: Record<FindingFeedback, string> = {
  useful: "✓ Marked useful.",
  not_useful: "✓ Marked not useful: patrol won't send this again.",
  snoozed: "✓ Snoozed for 30 days.",
};

/** A Teams Adaptive Card, as JSON. */
export type AdaptiveCard = Record<string, unknown>;

const appUrl = () => env().APP_URL.replace(/\/+$/, "");

/** The finding page: the case (evidence, SQL, how patrol found it) with a chat about it docked alongside. */
export const findingUrl = (findingId: string) => `${appUrl()}/patrol/findings/${findingId}`;

/**
 * The Teams card for one patrol push: each finding with its dollar figure, evidence and its own row of
 * buttons (Show me, Ask, Useful, Not useful, Snooze; Undo once marked), which feed the same memory as the
 * Patrol page. Raw Adaptive Card JSON rather than the Chat SDK card, because the SDK collects every
 * button at the bottom of the card, where they could not be told apart. Built from the database, so a
 * click can re-render the card with the finding's new state.
 */
export function patrolCard(sent: Finding[], held: number, resolved: Finding[] = []): AdaptiveCard {
  const submit = (findingId: string, action: FindingFeedback | "clear", title: string) => ({
    type: "Action.Submit",
    title,
    data: { actionId: FINDING_FEEDBACK_ACTION, value: `${findingId}|${action}` },
  });
  const findingBlock = (f: Finding, i: number) => {
    const showMe = { type: "Action.OpenUrl", title: "Show me", url: findingUrl(f.id) };
    const ask = { type: "Action.Submit", title: "Ask", data: { actionId: FINDING_ASK_ACTION, value: f.id } };
    const actions = f.feedback
      ? [showMe, ask, submit(f.id, "clear", "Undo")]
      : [showMe, ask, submit(f.id, "useful", "Useful"), submit(f.id, "not_useful", "Not useful"), submit(f.id, "snoozed", "Snooze")];
    return {
      type: "Container",
      separator: true,
      spacing: "Large",
      items: [
        { type: "TextBlock", text: `${i + 1}. ${findingTitle(f)}`, weight: "Bolder", wrap: true },
        {
          type: "TextBlock",
          text: `${impactText(f)} · ${f.confidence} confidence · checked by the critic`,
          isSubtle: true,
          spacing: "None",
          wrap: true,
        },
        ...briefBlocks(f.body),
        ...(f.feedback ? [{ type: "TextBlock", text: FEEDBACK_DONE[f.feedback], isSubtle: true, wrap: true }] : []),
        { type: "ActionSet", actions },
      ],
    };
  };
  const resolvedBlock = {
    type: "Container",
    separator: true,
    spacing: "Large",
    items: [
      { type: "TextBlock", text: "Resolved since last time", weight: "Bolder", wrap: true },
      ...resolved.flatMap((f) => [
        { type: "TextBlock", text: `✓ ${findingTitle(f)}`, wrap: true },
        { type: "TextBlock", text: f.resolution ?? "", isSubtle: true, spacing: "None", wrap: true },
      ]),
    ],
  };
  const footer =
    sent.length > 0
      ? `${held > 0 ? `${held} more finding${held === 1 ? "" : "s"} held for the next digest. ` : ""}Press Ask, or just reply here, to dig into any of these.`
      : "Reply here to ask about any of these.";
  return {
    type: "AdaptiveCard",
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
    version: "1.5",
    msteams: { width: "Full" },
    body: [
      { type: "TextBlock", text: patrolTitle(sent.length, resolved.length), size: "Large", weight: "Bolder", wrap: true },
      ...(sent.length > 0 ? [{ type: "TextBlock", text: patrolSummary(sent), wrap: true }] : []),
      ...sent.map(findingBlock),
      ...(resolved.length > 0 ? [resolvedBlock] : []),
      { type: "TextBlock", text: footer, isSubtle: true, separator: true, wrap: true },
    ],
  };
}

/** On the card, just the three plain lines (the evidence is one tap away on Show me); older findings show their body. */
function briefBlocks(body: string): Record<string, unknown>[] {
  const brief = parseFindingBody(body);
  if (!brief) return [{ type: "TextBlock", text: body, wrap: true }];
  return [
    { type: "TextBlock", text: brief.happening, wrap: true },
    { type: "TextBlock", text: brief.matters, wrap: true, spacing: "Small" },
    { type: "TextBlock", text: `**What to do:** ${brief.action}`, wrap: true, spacing: "Small" },
  ];
}

/** The card for a run as it stands now (after feedback), for re-rendering on a button click. */
export async function patrolCardForGoal(goalId: string): Promise<AdaptiveCard | null> {
  const [sent, unsent, resolved] = await Promise.all([
    db().select().from(findings).where(and(eq(findings.goalId, goalId), eq(findings.verdict, "approved"), isNotNull(findings.publishedAt))),
    db().select().from(findings).where(and(eq(findings.goalId, goalId), eq(findings.verdict, "approved"), isNull(findings.publishedAt))),
    db().select().from(findings).where(eq(findings.resolvedInGoalId, goalId)),
  ]);
  return sent.length === 0 && resolved.length === 0 ? null : patrolCard(rankFindings(sent), unsent.length, resolved);
}

/** Parse a button value; null when it isn't one of ours. */
export function parseFeedbackValue(value: string | undefined): { findingId: string; feedback: FindingFeedback | null } | null {
  const [findingId, action] = (value ?? "").split("|");
  if (!findingId || !/^[0-9a-f-]{36}$/i.test(findingId)) return null;
  if (action === "clear") return { findingId, feedback: null };
  if (action !== "useful" && action !== "not_useful" && action !== "snoozed") return null;
  return { findingId, feedback: action };
}
