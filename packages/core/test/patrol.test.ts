import { describe, expect, it } from "vitest";
import type { Finding } from "../src/db";
import { clearedResolution, codeChecks, dedupeWithinRun, fingerprintOf, rankFindings } from "../src/goal-runner";
import { evaluateRule, loadDefaultRuleSet, type MetricPoint } from "../src/rules";
import { composeFindingBody, namesProperty, parseFeedbackValue, parseFindingBody, patrolCard, type Investigation } from "../src/goals";

const rules = loadDefaultRuleSet();
const rule = (name: string) => rules.rules.find((r) => r.name === name)!;
const point = (property: string, period: string, value: number, subject = "Vacancy"): MetricPoint => ({ property, subject, period, value });

describe("scanner rules", () => {
  it("loads and validates every rule file", () => {
    expect(rules.rules.map((r) => r.name)).toEqual(["vacancy_increase", "delinquency_above_peers", "loss_to_lease_above_peers", "expense_spike"]);
  });

  it("fires when vacancy rises more than 2 points since the previous version", () => {
    const signals = evaluateRule(rule("vacancy_increase"), [
      point("Maple Court", "2026-10-31", 4.2),
      point("Maple Court", "2026-11-30", 9.2),
      point("Pine Terrace", "2026-10-31", 4.2),
      point("Pine Terrace", "2026-11-30", 4.2),
    ]);
    expect(signals.map((s) => s.property)).toEqual(["Maple Court"]);
    expect(signals[0]!.description).toContain("+5.0 pts");
  });

  it("compares a property with its peers' latest values", () => {
    const signals = evaluateRule(rule("delinquency_above_peers"), [
      point("Oak Ridge", "2026-11-30", 5.6, "Delinquency"),
      point("Maple Court", "2026-11-30", 1.9, "Delinquency"),
      point("Pine Terrace", "2026-11-30", 3.2, "Delinquency"),
    ]);
    expect(signals.map((s) => s.property)).toEqual(["Oak Ridge"]);
  });

  it("flags an expense line over its trailing average, ignoring small lines", () => {
    const months = ["2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01"];
    const signals = evaluateRule(rule("expense_spike"), [
      ...[18000, 18000, 18000, 24800].map((v, i) => point("Maple Court", months[i]!, v, "Repairs & Maintenance")),
      ...[100, 100, 100, 400].map((v, i) => point("Maple Court", months[i]!, v, "Pest control")),
    ]);
    expect(signals.map((s) => s.subject)).toEqual(["Repairs & Maintenance"]);
  });
});

const investigation = (impact: number): Investigation => ({
  workItemId: "H1",
  outcome: "confirmed",
  headline: "6 units vacant 46-61 days",
  evidence: "",
  kind: "vacancy",
  property: "Maple Court",
  subject: "2BR floor 1",
  impactUsdPerYear: impact,
  confidence: "high",
  sql: [],
});

const finding = (overrides: Partial<Finding>): Finding => ({
  id: "f",
  goalId: "g",
  fingerprint: fingerprintOf(investigation(0)),
  kind: "vacancy",
  property: "Maple Court",
  headline: "h",
  body: "b",
  impactUsdPerYear: 100_000,
  confidence: "high",
  verdict: "approved",
  verdictReason: null,
  signalKeys: [],
  feedback: null,
  snoozedUntil: null,
  publishedAt: null,
  investigation: null,
  status: "open",
  resolvedAt: null,
  resolvedBy: null,
  resolution: null,
  resolvedInGoalId: null,
  createdAt: new Date(),
  ...overrides,
});

describe("critic code checks", () => {
  const fp = fingerprintOf(investigation(0));
  const now = new Date("2026-12-07T12:00:00Z");

  it("suppresses findings below materiality, but sends unsized ones to the critic", () => {
    expect(codeChecks(investigation(2_000), fp, [], now)?.verdict).toBe("suppressed");
    expect(codeChecks(investigation(0), fp, [], now)).toBeNull();
    expect(codeChecks(investigation(0), fp, [], now, { requireSized: true })?.verdict).toBe("suppressed");
  });

  it("fingerprints by the scanner signal, ignoring the model's wording", () => {
    const signal = "vacancy_increase|maple court|vacancy";
    const a = fingerprintOf({ ...investigation(0), subject: "floor-1 2br vacancy after failed pre-leases", signal });
    const b = fingerprintOf({ ...investigation(0), subject: "2br floor 1 pre-leases that fell through", signal });
    expect(a).toBe(b);
    expect(a).toBe(`signal|${signal}`);
  });

  it("suppresses a repeat of a recently published finding unless the impact moved over 20%", () => {
    const published = finding({ publishedAt: new Date("2026-12-01"), impactUsdPerYear: 100_000 });
    expect(codeChecks(investigation(110_000), fp, [published], now)?.reason).toMatch(/Already reported/);
    expect(codeChecks(investigation(150_000), fp, [published], now)).toBeNull();
  });

  it("treats any shared scanner signal as the same problem, whichever signal the planner put first", () => {
    const rm = "expense_spike|maple court|repairs & maintenance";
    const turnover = "expense_spike|maple court|turnover / make ready";
    const published = finding({ fingerprint: `signal|${turnover}`, signalKeys: [turnover, rm], publishedAt: new Date("2026-12-07"), impactUsdPerYear: 28_337 });
    const now2 = new Date("2026-12-08");
    const again = { ...investigation(28_337), signal: rm, signals: [rm, turnover] };
    expect(codeChecks(again, `signal|${rm}`, [published], now2)?.reason).toMatch(/Already reported/);
  });

  it("respects Not useful and an active snooze", () => {
    expect(codeChecks(investigation(100_000), fp, [finding({ feedback: "not_useful" })], now)?.reason).toMatch(/not useful/);
    expect(codeChecks(investigation(100_000), fp, [finding({ feedback: "snoozed", snoozedUntil: new Date("2027-01-01") })], now)?.reason).toMatch(/Snoozed/);
    expect(codeChecks(investigation(100_000), fp, [finding({ feedback: "snoozed", snoozedUntil: new Date("2026-12-01") })], now)).toBeNull();
  });
});

describe("publisher ranking", () => {
  it("ranks approved findings by impact x confidence and drops the rest", () => {
    const ranked = rankFindings([
      finding({ id: "a", impactUsdPerYear: 100_000, confidence: "low" }),
      finding({ id: "b", impactUsdPerYear: 60_000, confidence: "high" }),
      finding({ id: "c", impactUsdPerYear: 900_000, verdict: "rejected" }),
    ]);
    expect(ranked.map((f) => f.id)).toEqual(["b", "a"]);
  });
});

describe("dedupeWithinRun", () => {
  const f = (id: string, fingerprint: string, signalKeys: string[]) => ({ id, fingerprint, signalKeys }) as unknown as Finding;
  it("keeps the higher-ranked of two findings sharing a signal", () => {
    const { kept, duplicates } = dedupeWithinRun([
      f("a", "signal|vacancy_increase|maple court|vacancy", ["vacancy_increase|maple court|vacancy", "expense_spike|maple court|turnover"]),
      f("b", "signal|vacancy_increase|maple court|vacancy", ["vacancy_increase|maple court|vacancy"]),
      f("c", "signal|delinquency_above_peers|oak ridge|delinquency", ["delinquency_above_peers|oak ridge|delinquency"]),
    ]);
    expect(kept.map((x) => x.id)).toEqual(["a", "c"]);
    expect(duplicates.map((x) => x.id)).toEqual(["b"]);
  });
});

describe("parseFeedbackValue", () => {
  const id = "b429ce9f-0d52-4e63-92d1-f53847c58b2b";
  it("accepts our button values", () => {
    expect(parseFeedbackValue(`${id}|not_useful`)).toEqual({ findingId: id, feedback: "not_useful" });
    expect(parseFeedbackValue(`${id}|snoozed`)?.feedback).toBe("snoozed");
  });
  it("rejects anything else", () => {
    expect(parseFeedbackValue(undefined)).toBeNull();
    expect(parseFeedbackValue(`${id}|delete`)).toBeNull();
    expect(parseFeedbackValue(`not-a-uuid|useful`)).toBeNull();
  });
});

describe("patrolCard (Teams)", () => {
  process.env.DATABASE_URL ??= "postgres://test";
  const finding = (id: string, feedback: Finding["feedback"] = null) =>
    ({ id, property: "Maple Court", headline: "Maple Court: 6 units vacant", body: "Evidence", impactUsdPerYear: 104_400, confidence: "medium", feedback }) as unknown as Finding;
  type Block = { type: string; items?: { type: string; actions?: { title: string; data?: { value: string } }[] }[] };
  const blocks = (card: Record<string, unknown>) => (card.body as Block[]).filter((b) => b.type === "Container");
  const buttons = (block: Block) => block.items!.find((i) => i.type === "ActionSet")!.actions!.map((a) => a.title);

  it("puts each finding's buttons directly under it, not at the bottom of the card", () => {
    const card = patrolCard([finding("a"), finding("b")], 0);
    expect(card.actions).toBeUndefined();
    expect(blocks(card).map(buttons)).toEqual([
      ["Show me", "Ask", "Useful", "Not useful", "Snooze"],
      ["Show me", "Ask", "Useful", "Not useful", "Snooze"],
    ]);
  });

  it("after feedback shows the state and offers Undo", () => {
    const [block] = blocks(patrolCard([finding("a", "not_useful")], 0));
    expect(buttons(block!)).toEqual(["Show me", "Ask", "Undo"]);
    expect(JSON.stringify(block)).toContain("won't send this again");
    expect(parseFeedbackValue(block!.items!.find((i) => i.type === "ActionSet")!.actions![2]!.data!.value.replace("a|", "b429ce9f-0d52-4e63-92d1-f53847c58b2b|"))).toEqual({
      findingId: "b429ce9f-0d52-4e63-92d1-f53847c58b2b",
      feedback: null,
    });
  });
});

describe("resolution", () => {
  const key = "vacancy_increase|maple court|vacancy";
  const other = "vacancy_increase|pine terrace|vacancy";
  const checked = new Map([
    [key, { period: "2026-12-31", label: "Vacancy up more than 2 points" }],
    [other, { period: "2026-12-31", label: "Vacancy up more than 2 points" }],
  ]);

  it("resolves a finding when its rule was checked on current data and did not fire", () => {
    expect(clearedResolution({ signalKeys: [key] }, new Set([other]), checked)).toBe("Back within the rule (Vacancy up more than 2 points) as of 2026-12-31.");
  });

  it("keeps it open while the rule still fires", () => {
    expect(clearedResolution({ signalKeys: [key] }, new Set([key]), checked)).toBeNull();
  });

  it("never resolves on a rule the scan did not check (disabled, or its data not loaded)", () => {
    expect(clearedResolution({ signalKeys: [key] }, new Set(), new Map())).toBeNull();
    expect(clearedResolution({ signalKeys: [key, "expense_spike|maple court|r&m"] }, new Set(), checked)).toBeNull();
  });

  it("never resolves findings with no rule behind them", () => {
    expect(clearedResolution({ signalKeys: [] }, new Set(), checked)).toBeNull();
  });

  it("reports a problem again when it comes back after patrol saw it clear up", () => {
    const now = new Date("2026-12-07T12:00:00Z");
    const fp = fingerprintOf(investigation(0));
    const sent = { fingerprint: fp, publishedAt: new Date("2026-12-01T12:00:00Z") };
    expect(codeChecks(investigation(100_000), fp, [finding({ ...sent })], now)?.verdict).toBe("suppressed");
    expect(codeChecks(investigation(100_000), fp, [finding({ ...sent, status: "resolved", resolvedBy: "patrol" })], now)).toBeNull();
    // Resolved by the user while the data still shows it: not news yet.
    expect(codeChecks(investigation(100_000), fp, [finding({ ...sent, status: "resolved", resolvedBy: "user" })], now)?.verdict).toBe("suppressed");
  });

  it("announces resolutions on the card, with or without new findings", () => {
    const resolved = [finding({ id: "r", headline: "Maple Court vacancy up 5 points", status: "resolved", resolution: "Back within the rule as of 2026-12-31." })];
    const texts = (card: Record<string, unknown>) => JSON.stringify(card);
    const onlyResolved = patrolCard([], 0, resolved);
    expect(texts(onlyResolved)).toContain("Patrol: 1 problem resolved");
    expect(texts(onlyResolved)).toContain("Resolved since last time");
    expect(texts(onlyResolved)).not.toContain("found 0 issues");
    expect(texts(patrolCard([finding({ id: "a" })], 0, resolved))).toContain("Patrol: 1 finding to review, 1 resolved");
  });
});

describe("scan coverage", () => {
  it("counts a series as checked only when the rule actually compared it", () => {
    const compared: string[] = [];
    evaluateRule(rule("vacancy_increase"), [point("Maple Court", "2026-11-30", 9.2), point("Pine Terrace", "2026-10-31", 4.2), point("Pine Terrace", "2026-11-30", 4.3)], (p) =>
      compared.push(p.property),
    );
    // Maple Court has a single period (no history): not evaluated, so its silence is not a resolution.
    expect(compared).toEqual(["Pine Terrace"]);
  });

  it("a card that only reports resolutions does not tell the user to press Ask", () => {
    const card = JSON.stringify(patrolCard([], 0, [finding({ id: "r", status: "resolved", resolution: "Back within the rule." })]));
    expect(card).not.toContain("Press Ask");
  });
});

describe("finding brief", () => {
  const brief = {
    happening: "Six Maple Court apartments have been empty for about two months.",
    matters: "That is about $8,700 a month in lost rent.",
    action: "Ask the manager why the tenants didn't move in.",
    evidence: ["Units 101, 104, 108, 110, 112, 115 vacant 46-61 days.", "The data can't show why."],
  };

  it("round-trips through the stored markdown body", () => {
    expect(parseFindingBody(composeFindingBody(brief))).toEqual(brief);
  });

  it("leaves bodies written before the format alone", () => {
    expect(parseFindingBody("- Vacancy was 5 of 120 units.\n\nNext step: ask the manager.")).toBeNull();
  });

  it("puts only the three plain lines on the Teams card", () => {
    const card = JSON.stringify(patrolCard([finding({ id: "a", body: composeFindingBody(brief) })], 0));
    expect(card).toContain("about two months");
    expect(card).toContain("What to do:");
    expect(card).not.toContain("46-61 days");
  });
});

describe("finding brief: review fixes", () => {
  it("keeps negative numbers, joins lines, slices to 5, and keeps fields on one line", () => {
    const body = composeFindingBody({
      happening: "Line one.\nLine two.",
      matters: "m",
      action: "a",
      evidence: ["-3.2% NOI vs budget", "- a bullet already", "3", "4", "5", "6"],
    });
    expect(body).toContain("**What's happening:** Line one. Line two.\n\n**Why it matters:**");
    const parsed = parseFindingBody(body)!;
    expect(parsed.happening).toBe("Line one. Line two.");
    expect(parsed.evidence).toEqual(["-3.2% NOI vs budget", "a bullet already", "3", "4", "5"]);
  });

  it("names the property only as whole words", () => {
    expect(namesProperty("Six Maple Court apartments empty", "Maple Court")).toBe(true);
    expect(namesProperty("Parking income down about $9k a year", "Park")).toBe(false);
    expect(namesProperty("Oak Ridge (Phase 2) rent down", "Oak Ridge (Phase 2)")).toBe(true);
  });
});
