import { isStepCount, NoOutputGeneratedError, Output, ToolLoopAgent } from "ai";
import { z } from "zod";
import { env } from "../config";
import { db, findings, type Finding, type Goal } from "../db";
import { composeFindingBody, FindingBriefSchema, PLAIN_HEADLINE } from "../goals/brief";
import { fingerprintOf, type FindingVerdict, type Investigation } from "../goals/types";
import { isWatchSignal } from "../rules";
import { analysisTools, budgetStop, DEFINITIONS, overBudget, recordEvent, WATCH_GUIDANCE } from "./shared";

/** Below this annual impact a finding is not worth interrupting someone for. */
export const MATERIALITY_USD_PER_YEAR = 5_000;
/** A repeat is only news again if its impact moved by more than this. */
const UPDATE_THRESHOLD = 0.2;
const NOVELTY_DAYS = 30;

const VerdictSchema = z.object({
  verdict: z.enum(["approved", "rejected"]),
  reason: z.string().describe("One or two sentences: what you recalculated and what you found"),
  headline: z.string().describe(PLAIN_HEADLINE),
  brief: FindingBriefSchema.describe("How the finding reads for a busy manager: three plain lines first, evidence after"),
  impactUsdPerYear: z
    .number()
    .describe("The annual impact you can stand behind: annualise only what recurs (lost rent continues; a one-time spike counts once)"),
});

export { fingerprintOf };

/**
 * The critic: a separate agent told to find problems, because an agent checking its own work tends
 * to agree with itself. Cheap checks run first in code (materiality, novelty, user feedback); the
 * AI recalculates by a different path, looks for innocent explanations, and trims overclaiming.
 */
export async function critique(goal: Goal, investigations: Investigation[], memory: Finding[]): Promise<Finding[]> {
  const confirmed = investigations.filter((i) => i.outcome === "confirmed");
  return Promise.all(confirmed.map((investigation) => critiqueOne(goal, investigation, memory)));
}

/** A critic that cannot finish (step or spend cap) withholds the finding rather than failing the whole stage. */
async function critiqueOne(goal: Goal, investigation: Investigation, memory: Finding[]): Promise<Finding> {
  try {
    return await critiqueWithAgent(goal, investigation, memory);
  } catch (error) {
    if (!NoOutputGeneratedError.isInstance(error)) throw error;
    return save(goal, investigation, fingerprintOf(investigation), "suppressed", "The critic could not finish its checks within its step or spend limit, so this was not sent.", investigation.headline, investigation.evidence);
  }
}

async function critiqueWithAgent(goal: Goal, investigation: Investigation, memory: Finding[]): Promise<Finding> {
  const fingerprint = fingerprintOf(investigation);
  const precheck = codeChecks(investigation, fingerprint, memory);
  if (precheck) return save(goal, investigation, fingerprint, precheck.verdict, precheck.reason, investigation.headline, investigation.evidence);
  if (await overBudget(goal)) {
    return save(goal, investigation, fingerprint, "suppressed", "Not checked: the spend cap for this run was reached.", investigation.headline, investigation.evidence);
  }

  const sql: string[] = [];
  const agent = new ToolLoopAgent({
    model: env().CHAT_MODEL,
    instructions: `You are the critic in a portfolio patrol. Do not trust the investigator's SQL or wording. Before anything reaches a busy asset manager:
1. Recalculate the key number independently with a different query path (e.g. from dates instead of a status column).
2. Look for innocent explanations: renovation or down units, model units, an annual true-up or one-off invoice, a data quirk such as subtotal rows counted as units.
3. Check the claims match the evidence; rewrite the headline so it claims no more than the numbers prove.
4. Check the dollar figure follows the sizing method for its kind (below); recompute it with that method if not, or if it is 0.
Reject if the number does not reproduce, an innocent explanation accounts for it, or the evidence is too thin. Otherwise approve.
${isWatch(investigation) ? `${WATCH_GUIDANCE}\nThis finding is a watch hit: approve it when the user's condition really holds in the data, even with no dollar figure.` : ""}
${DEFINITIONS}`,
    tools: analysisTools(sql),
    output: Output.object({ schema: VerdictSchema }),
    stopWhen: [isStepCount(6), budgetStop(goal)],
    maxRetries: 1,
  });
  const result = await agent.generate({
    prompt: `Finding to check (${investigation.property}, ${investigation.kind}, ~$${Math.round(investigation.impactUsdPerYear).toLocaleString("en-US")}/yr, confidence ${investigation.confidence}):
${investigation.headline}

Investigator's evidence:
${investigation.evidence}

Investigator's SQL:
${investigation.sql.slice(-4).join("\n---\n")}`,
  });
  const { verdict, reason, headline, brief, impactUsdPerYear } = result.output;
  const body = composeFindingBody(brief);
  const corrected = { ...investigation, impactUsdPerYear };
  // Materiality and novelty again on the critic's figure: the investigator's may have been missing or overclaimed,
  // and an overclaim must not make a repeat look like news.
  const recheck = verdict === "approved" ? codeChecks(corrected, fingerprint, memory, new Date(), { requireSized: true }) : null;
  if (recheck) return save(goal, corrected, fingerprint, recheck.verdict, `${reason} ${recheck.reason}`, headline, body);
  return save(goal, corrected, fingerprint, verdict, reason, headline, body);
}

/** Materiality, novelty and user feedback: rules, not judgement, so they run in code. Exported for tests. */
export function codeChecks(
  investigation: Pick<Investigation, "impactUsdPerYear" | "signal" | "signals">,
  fingerprint: string,
  memory: Finding[],
  now = new Date(),
  options: { requireSized?: boolean } = {},
): { verdict: FindingVerdict; reason: string } | null {
  // Before the critic, an unsized finding (0) passes so the critic can size it; after it, 0 is immaterial.
  // A watch hit is exempt: the user asked to hear about that condition, whatever it is worth.
  const sized = options.requireSized || investigation.impactUsdPerYear > 0;
  if (!isWatch(investigation) && sized && investigation.impactUsdPerYear < MATERIALITY_USD_PER_YEAR) {
    return { verdict: "suppressed", reason: `Below the $${MATERIALITY_USD_PER_YEAR.toLocaleString("en-US")}/yr materiality threshold.` };
  }
  // The same problem, however it was worded or framed: same fingerprint, or any scanner signal in common.
  const signals = new Set(investigation.signals ?? (investigation.signal ? [investigation.signal] : []));
  const previous = memory.filter((f) => f.fingerprint === fingerprint || f.signalKeys.some((key) => signals.has(key)));
  const dismissed = previous.find((f) => f.feedback === "not_useful" || (f.feedback === "snoozed" && f.snoozedUntil && f.snoozedUntil > now));
  if (dismissed) {
    return { verdict: "suppressed", reason: dismissed.feedback === "snoozed" ? "Snoozed by the user." : "Marked not useful by the user." };
  }
  // A problem patrol saw clear up and come back is news again; one the user resolved but still fires is not (data lags).
  const recent = previous.find((f) => f.publishedAt && f.resolvedBy !== "patrol" && now.getTime() - f.publishedAt.getTime() < NOVELTY_DAYS * 86_400_000);
  if (recent) {
    const change = Math.abs(investigation.impactUsdPerYear - recent.impactUsdPerYear) / Math.max(recent.impactUsdPerYear, 1);
    if (change <= UPDATE_THRESHOLD) {
      return { verdict: "suppressed", reason: `Already reported on ${recent.publishedAt!.toISOString().slice(0, 10)}; impact changed only ${Math.round(change * 100)}%.` };
    }
  }
  return null;
}

/** True when the finding explains a signal from a watch the user set up in chat. */
function isWatch(investigation: Pick<Investigation, "signal" | "signals">): boolean {
  return (investigation.signals ?? (investigation.signal ? [investigation.signal] : [])).some(isWatchSignal);
}

async function save(
  goal: Goal,
  investigation: Investigation,
  fingerprint: string,
  verdict: FindingVerdict,
  reason: string,
  headline: string,
  body: string,
): Promise<Finding> {
  const values = {
    goalId: goal.id,
    fingerprint,
    signalKeys: investigation.signals ?? (investigation.signal ? [investigation.signal] : []),
    kind: investigation.kind,
    property: investigation.property,
    headline,
    body,
    impactUsdPerYear: investigation.impactUsdPerYear,
    confidence: investigation.confidence,
    verdict,
    verdictReason: reason,
    // The investigation behind it (evidence, SQL, the hypothesis it tested): the finding page shows it.
    investigation,
  };
  // One row per goal and problem: a retried stage replaces its earlier attempt instead of duplicating it.
  const [row] = await db()
    .insert(findings)
    .values(values)
    .onConflictDoUpdate({ target: [findings.goalId, findings.fingerprint], set: { ...values, publishedAt: null } })
    .returning();
  await recordEvent(goal.id, { role: "critic", findingHeadline: headline, verdict, reason });
  return row!;
}
