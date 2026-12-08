import { describe, expect, it } from "vitest";
import type { Finding } from "../src/db";
import { codeChecks, uncoveredWatches } from "../src/goal-runner";
import { isWatchFinding } from "../src/goals/brief";
import { signalKey, type Signal } from "../src/goals/types";
import { evaluateRule, isWatchSignal, referencedTables, RuleSchema, type MetricPoint } from "../src/rules";

/** Watches: patrol rules set up from chat over any table. The pure parts: engine, planner guarantee, critic exemption. */

const p = (property: string, period: string, value: number, subject = "Qty vs reorder"): MetricPoint => ({ property, subject, period, value });
const watch = (overrides: Record<string, unknown> = {}) =>
  RuleSchema.parse({
    name: "watch_low_stock",
    metric: "watch_low_stock",
    compare: "threshold",
    when: { value: { lt: 0 } },
    severity: "medium",
    label: "Any SKU below its reorder level",
    ...overrides,
  });

describe("threshold rules", () => {
  it("flag each series whose latest value crosses the threshold, with no history needed", () => {
    const signals = evaluateRule(watch(), [p("00006", "current", -21), p("00007", "current", 65), p("00004", "current", -16)]);
    expect(signals.map((s) => s.property).sort()).toEqual(["00004", "00006"]);
    expect(signals[0]!.description).toMatch(/-21 \(below 0\)/);
  });

  it("use only the latest period, and count every series as checked", () => {
    const checked: string[] = [];
    const signals = evaluateRule(watch(), [p("00006", "2026-11-01", -5), p("00006", "2026-12-01", 10), p("00009", "2026-12-01", 3)], (pt) =>
      checked.push(pt.property),
    );
    expect(signals).toEqual([]);
    expect(checked.sort()).toEqual(["00006", "00009"]);
  });

  it("trailing average works on periods inside the data (weekly revenue per rep)", () => {
    const rule = watch({ compare: "trailing_avg", window: 3, when: { change_pct: { lt: -30 } } });
    const weeks = (rep: string, values: number[]) => values.map((v, i) => p(rep, `2026-11-0${i + 1}`, v, "Weekly revenue"));
    const signals = evaluateRule(rule, [...weeks("Eve Kim", [1000, 1100, 900, 500]), ...weeks("Dan O'Neil", [1000, 1000, 1000, 950])]);
    expect(signals.map((s) => s.property)).toEqual(["Eve Kim"]);
  });
});

describe("referenced tables", () => {
  it("include joins and skip CTE names", () => {
    const sql = `WITH weekly AS (SELECT * FROM q4_sales_report) SELECT w.* FROM weekly w JOIN "inventory" i ON true LEFT JOIN orders_customers c ON true`;
    expect(referencedTables(sql).sort()).toEqual(["inventory", "orders_customers", "q4_sales_report"]);
  });
});

const signal = (rule: string, property: string): Signal => ({
  rule,
  property,
  subject: "Qty vs reorder",
  description: `${property} low`,
  value: -1,
  baseline: -1,
  severity: "medium",
});
const finding = (overrides: Partial<Finding>): Finding =>
  ({ signalKeys: [], feedback: null, snoozedUntil: null, publishedAt: null, status: "open", ...overrides }) as Finding;

describe("the planner never drops a watch hit", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const hits = [signal("watch_low_stock", "00006"), signal("watch_low_stock", "00004"), signal("vacancy_increase", "Maple Court")];

  it("adds one work item per watch the plan left uncovered, and none for built-in rules", () => {
    const items = uncoveredWatches(hits, [], [], 2, now);
    expect(items).toHaveLength(1);
    expect(items[0]!.id).toBe("H3");
    expect(items[0]!.signals).toEqual([signalKey(hits[0]!), signalKey(hits[1]!)]);
  });

  it("leaves covered, dismissed, snoozed and recently reported hits alone", () => {
    const covered = [{ id: "H1", question: "q", rationale: "r", signals: [signalKey(hits[0]!)] }];
    expect(uncoveredWatches(hits, covered, [], 1, now)[0]!.signals).toEqual([signalKey(hits[1]!)]);
    const dismissed = finding({ signalKeys: [signalKey(hits[1]!)], feedback: "not_useful" });
    expect(uncoveredWatches(hits, covered, [dismissed], 1, now)).toEqual([]);
    const reported = finding({ signalKeys: [signalKey(hits[1]!)], publishedAt: new Date("2026-12-01T00:00:00Z") });
    expect(uncoveredWatches(hits, covered, [reported], 1, now)).toEqual([]);
    // Like the critic: resolved by the user but still firing is not news; seen clear by patrol and back again is.
    const userResolved = finding({ signalKeys: [signalKey(hits[1]!)], publishedAt: new Date("2026-12-01T00:00:00Z"), status: "resolved", resolvedBy: "user" });
    expect(uncoveredWatches(hits, covered, [userResolved], 1, now)).toEqual([]);
    const patrolResolved = finding({
      signalKeys: [signalKey(hits[1]!)],
      publishedAt: new Date("2026-12-01T00:00:00Z"),
      status: "resolved",
      resolvedBy: "patrol",
    });
    expect(uncoveredWatches(hits, covered, [patrolResolved], 1, now)).toHaveLength(1);
  });

  it("take turns by when each watch was last planned, not only by findings", () => {
    const many = ["watch_a", "watch_b", "watch_c", "watch_d"].map((rule) => signal(rule, "x"));
    // a, b and c were planned recently (their hits were rejected, so no findings); d never was: d goes first.
    const lastPlanned = new Map([
      ["watch_a", now.getTime() - 3_600_000],
      ["watch_b", now.getTime() - 7_200_000],
      ["watch_c", now.getTime() - 10_800_000],
    ]);
    expect(uncoveredWatches(many, [], [], 0, now, lastPlanned)[0]!.signals![0]!.startsWith("watch_d|")).toBe(true);
  });
});

describe("watch findings skip the dollar threshold", () => {
  const key = signalKey(signal("watch_low_stock", "00006"));
  it("a watch hit with no dollar figure still reaches the user; a built-in one does not", () => {
    expect(codeChecks({ impactUsdPerYear: 0, signal: key, signals: [key] }, `signal|${key}`, [], new Date(), { requireSized: true })).toBeNull();
    const builtIn = signalKey(signal("vacancy_increase", "Maple Court"));
    expect(codeChecks({ impactUsdPerYear: 0, signal: builtIn, signals: [builtIn] }, `signal|${builtIn}`, [], new Date(), { requireSized: true })?.verdict).toBe(
      "suppressed",
    );
  });

  it("are recognised from their signal keys", () => {
    expect(isWatchSignal(key)).toBe(true);
    expect(isWatchFinding({ signalKeys: [key] })).toBe(true);
    expect(isWatchFinding({ signalKeys: ["vacancy_increase|maple court|vacancy"] })).toBe(false);
    // Same rule as the critic: a finding mixing a watch hit with a built-in signal is held to the dollar threshold.
    expect(isWatchFinding({ signalKeys: [key, "vacancy_increase|maple court|vacancy"] })).toBe(false);
    expect(isWatchFinding({ signalKeys: [] })).toBe(false);
  });
});

describe("review fixes", () => {
  it("push watch hits in their own slots, so a $0 hit is never held behind dollar findings", async () => {
    const { pushSelection } = await import("../src/goals/card");
    const f = (id: string, impact: number, keys: string[] = []) => ({ id, impactUsdPerYear: impact, signalKeys: keys }) as unknown as Finding;
    const ranked = [f("a", 90_000), f("b", 50_000), f("c", 20_000), f("d", 10_000), f("w", 0, ["watch_low_stock|00006|qty"])];
    expect(pushSelection(ranked, 3).map((x) => x.id)).toEqual(["a", "b", "c", "w"]);
  });

  it("show watch values without $ or % units", () => {
    const rule = watch({ compare: "trailing_avg", window: 2, when: { change_pct: { lt: -50 } } });
    const [hit] = evaluateRule(rule, [p("SKU-9", "2026-11-01", 45), p("SKU-9", "2026-11-08", 45), p("SKU-9", "2026-11-15", 20)]);
    expect(hit!.description).toMatch(/45 → 20 /);
  });

  it("treat a finding as a watch only when all its signals are a watch's", async () => {
    const { allWatch } = await import("../src/rules");
    expect(allWatch(["watch_x|a|b"])).toBe(true);
    expect(allWatch(["watch_x|a|b", "expense_spike|oak ridge|r&m"])).toBe(false);
    expect(allWatch([])).toBe(false);
  });

  it("take turns when more watches fire than one run checks", () => {
    const now = new Date("2026-12-07T12:00:00Z");
    const hits = ["watch_a", "watch_b", "watch_c", "watch_d"].map((r) => signal(r, "x"));
    const checkedA = finding({ signalKeys: [signalKey(hits[0]!)], createdAt: new Date("2026-12-06T00:00:00Z") });
    expect(uncoveredWatches(hits, [], [checkedA], 0, now).map((w) => w.signal!.split("|")[0])).toEqual(["watch_b", "watch_c", "watch_d"]);
  });
});

describe("attachment lines", () => {
  it("round-trip between the chat message and the file card", async () => {
    const { formatAttachmentNote, parseAttachmentNotes, questionText } = await import("../src/catalog/attachment-note");
    const ok = formatAttachmentNote({
      fileName: "Q4: Sales.xlsx",
      format: "generic",
      summary: "Q4: Sales.xlsx: 240 rows [draft]",
      notes: ["Skipped 2 title rows."],
    });
    const rr = formatAttachmentNote({ fileName: "mc.xlsx", format: "yardi_rent_roll", summary: "Maple Court rent roll as of 2026-11-30: 120 units" });
    const bad = formatAttachmentNote({ fileName: "notes.txt", error: "notes.txt: .txt files are not supported." });
    const { attachments, rest } = parseAttachmentNotes(`${ok}\n${rr}\n${bad}\n[Could not read config: timeout]\nWhat's total revenue?`);
    expect(attachments).toEqual([
      { fileName: "Q4: Sales.xlsx", kind: "table", summary: "240 rows (draft)" },
      { fileName: "mc.xlsx", kind: "rent roll", summary: "Maple Court rent roll as of 2026-11-30: 120 units" },
      { fileName: "notes.txt", error: "notes.txt: .txt files are not supported." },
    ]);
    expect(rest).toBe("[Could not read config: timeout]\nWhat's total revenue?");
    expect(questionText(`${ok}\n${rr}`)).toBe("Q4: Sales.xlsx, mc.xlsx");
  });
});
