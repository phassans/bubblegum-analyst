import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { Actions, Button, Card, Divider, LinkButton, CardText, type CardChild, type CardElement } from "chat";
import { env } from "../config";
import { db, findings, type Finding } from "../db";
import type { FindingFeedback } from "./types";

/** Button action id for patrol finding feedback; the value is `<findingId>|<feedback>`. */
export const FINDING_FEEDBACK_ACTION = "patrol_finding_feedback";

const CONFIDENCE_WEIGHT = { high: 1, medium: 0.7, low: 0.4 } as const;

/** Approved findings by annual dollar impact x confidence, highest first. */
export function rankFindings(approved: Finding[]): Finding[] {
  const score = (f: Finding) => f.impactUsdPerYear * CONFIDENCE_WEIGHT[f.confidence];
  return approved.filter((f) => f.verdict === "approved").sort((a, b) => score(b) - score(a));
}

export const money = (usd: number) => (usd >= 1000 ? `$${(usd / 1000).toFixed(usd >= 100_000 ? 0 : 1)}k` : `$${Math.round(usd)}`);

/** "Maple Court: 6 units vacant…", without repeating the property when the headline already starts with it. */
export const findingTitle = (f: Finding) => (f.headline.toLowerCase().startsWith(f.property.toLowerCase()) ? f.headline : `${f.property}: ${f.headline}`);

export const patrolSummary = (sent: Finding[]) => {
  const total = sent.reduce((sum, f) => sum + f.impactUsdPerYear, 0);
  return `Patrol checked the latest data and found ${sent.length} issue${sent.length === 1 ? "" : "s"} worth about ${money(total)} a year if nothing changes.`;
};

const FEEDBACK_DONE: Record<FindingFeedback, string> = {
  useful: "✓ Marked useful.",
  not_useful: "✓ Marked not useful: patrol won't send this again.",
  snoozed: "✓ Snoozed for 30 days.",
};

/**
 * The Teams card for one patrol push: each finding with its dollar figure and evidence, and buttons
 * (Show me, Useful, Not useful, Snooze) that feed the same memory as the Patrol page. Built from the
 * database, so a click can re-render the card with that finding's new state.
 */
export function patrolCard(sent: Finding[], held: number): CardElement {
  const children: CardChild[] = [CardText(patrolSummary(sent))];
  sent.forEach((f, i) => {
    children.push(Divider());
    children.push(CardText(`${i + 1}. ${findingTitle(f)}`, { style: "bold" }));
    children.push(CardText(`~${money(f.impactUsdPerYear)}/yr · ${f.confidence} confidence · checked by the critic`, { style: "muted" }));
    children.push(CardText(f.body));
    const showMe = LinkButton({ label: "Show me", url: `${env().APP_URL}/patrol?tab=findings&finding=${f.id}` });
    if (f.feedback) {
      children.push(CardText(FEEDBACK_DONE[f.feedback], { style: "muted" }));
      children.push(Actions([showMe]));
    } else {
      const button = (feedback: FindingFeedback, label: string) => Button({ id: FINDING_FEEDBACK_ACTION, label, value: `${f.id}|${feedback}` });
      children.push(Actions([showMe, button("useful", "Useful"), button("not_useful", "Not useful"), button("snoozed", "Snooze 30 days")]));
    }
  });
  children.push(Divider());
  children.push(
    CardText(`${held > 0 ? `${held} smaller finding${held === 1 ? "" : "s"} held for the next digest. ` : ""}Reply here to ask about any of these.`, { style: "muted" }),
  );
  return Card({ title: `Patrol: ${sent.length} finding${sent.length === 1 ? "" : "s"} to review`, width: "full", children });
}

/** The card for a run as it stands now (after feedback), for re-rendering on a button click. */
export async function patrolCardForGoal(goalId: string): Promise<CardElement | null> {
  const [sent, unsent] = await Promise.all([
    db().select().from(findings).where(and(eq(findings.goalId, goalId), eq(findings.verdict, "approved"), isNotNull(findings.publishedAt))),
    db().select().from(findings).where(and(eq(findings.goalId, goalId), eq(findings.verdict, "approved"), isNull(findings.publishedAt))),
  ]);
  return sent.length === 0 ? null : patrolCard(rankFindings(sent), unsent.length);
}

/** Parse a button value; null when it isn't one of ours. */
export function parseFeedbackValue(value: string | undefined): { findingId: string; feedback: FindingFeedback } | null {
  const [findingId, feedback] = (value ?? "").split("|");
  if (!findingId || !/^[0-9a-f-]{36}$/i.test(findingId)) return null;
  if (feedback !== "useful" && feedback !== "not_useful" && feedback !== "snoozed") return null;
  return { findingId, feedback };
}
