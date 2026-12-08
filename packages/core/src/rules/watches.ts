import { eq } from "drizzle-orm";
import { z } from "zod";
import { catalog, tablesReferencedBy } from "../catalog";
import { db, ruleSettings } from "../db";
import {
  computeMetric,
  evaluateRule,
  isWatchRule,
  referencedTables,
  RuleSchema,
  ThresholdSchema,
  WATCH_PREFIX,
  WatchSchema,
  type MetricPoint,
  type Rule,
  type Watch,
} from "./engine";
import { loadDefaultRuleSet } from "./defaults";
import { watchesIn } from "./service";

/**
 * Watches: patrol rules a user sets up in chat, over any table. The analyst writes the SQL; this module
 * checks it against the data before anything is saved (it runs, returns the right shape, is not too noisy),
 * and shows what it would flag today, so the user approves a rule they have seen work.
 */

export const WatchInputSchema = z.object({
  label: z.string().min(5).max(140).describe("The rule in plain English, as the user would say it, e.g. 'Any SKU below its reorder level'"),
  why: z.string().max(400).default("").describe("What the user asked for, in their words"),
  metricDescription: z.string().min(5).max(200).describe("What one value of the SQL is, e.g. 'Units on hand minus reorder level, per SKU'"),
  sql: z
    .string()
    .min(1)
    .describe(
      "DuckDB SELECT returning exactly these columns: property (the thing watched, e.g. a sales rep, SKU, region or property; one finding per value), subject (what is measured, a fixed label such as 'Weekly revenue'), period (a date or period label from the data, e.g. the week; use a constant like 'current' when the data has no dates), value (a number).",
    ),
  compare: z
    .enum(["threshold", "previous_version", "trailing_avg", "portfolio_peers"])
    .describe(
      "threshold: the latest value alone (needs when.value). previous_version: latest period vs the one before (needs history). trailing_avg: latest period vs the average of the previous `window` periods. portfolio_peers: each thing's latest value vs the average of the others (when.ratio).",
    ),
  window: z.number().int().min(1).max(24).default(3),
  when: z.object({
    change_points: ThresholdSchema.optional().describe("Change in the value's own units (points for percentages)"),
    change_pct: ThresholdSchema.optional().describe("Change in percent, e.g. { lt: -30 } for a drop of more than 30%"),
    ratio: ThresholdSchema.optional().describe("Peers only: value / average of the others"),
    value: ThresholdSchema.optional().describe("The latest value itself, e.g. { lt: 0 }"),
  }),
  severity: z.enum(["high", "medium"]).default("medium"),
});
export type WatchInput = z.input<typeof WatchInputSchema>;

/** More than this many hits at once is noise, not a watch: tighten the threshold or aggregate. */
const MAX_HITS_NOW = 15;
const MAX_WATCHES = 25;

export interface WatchPreview {
  rule: string;
  tables: string[];
  thingsWatched: number;
  latestPeriod: string;
  wouldFlagNow: number;
  examples: string[];
  warnings: string[];
}

/** Check a watch against the current data without saving it. Throws with a fixable message when it cannot work. */
export async function previewWatch(raw: WatchInput): Promise<WatchPreview> {
  const input = WatchInputSchema.parse(raw);
  const rule = toRule(input, "watch_preview");
  checkConditions(rule);

  const available = new Set((await catalog.listTables()).map((t) => t.name));
  // Matched against the real table names: a regex over FROM would also catch EXTRACT(month FROM date).
  const tables = tablesReferencedBy(input.sql, [...available]);
  if (tables.length === 0) throw new Error("The SQL must read from at least one uploaded table. Call describe_data for the exact table names.");

  let points: MetricPoint[];
  try {
    points = await computeMetric(input.sql);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const shape = /property|subject|period|value/i.test(message) ? " The SQL must return columns named property, subject, period and value." : "";
    throw new Error(`The watch's SQL failed: ${message}${shape}`);
  }
  if (points.length === 0) throw new Error("The SQL returned no rows, so there is nothing to watch. Check its filters.");
  // Periods are compared as text to find the latest, so they must sort in time order.
  const unsortable = points.find((p) => p.period !== "current" && !/^\d{4}(-\d{2}){0,2}([ T]\d{2}:\d{2}.*)?$/.test(p.period));
  if (unsortable) {
    throw new Error(
      `period "${unsortable.period}" does not sort in time order. Return a date (e.g. date_trunc('week', date)) or 'YYYY-MM', or 'current' when the data has no dates.`,
    );
  }

  const series = new Map<string, MetricPoint[]>();
  for (const p of points) series.set(`${p.property}\u0000${p.subject}`, [...(series.get(`${p.property}\u0000${p.subject}`) ?? []), p]);
  const warnings: string[] = [];
  if (rule.compare === "previous_version" || rule.compare === "trailing_avg") {
    const withHistory = [...series.values()].filter((s) => new Set(s.map((p) => p.period)).size > 1).length;
    if (withHistory === 0) {
      throw new Error(
        "Every series has a single period, so there is no history to compare with. Use a date column (e.g. the week) as period, or compare 'threshold' or 'portfolio_peers'.",
      );
    }
    if (withHistory < series.size)
      warnings.push(`${series.size - withHistory} of ${series.size} have only one period and are skipped until more data arrives.`);
  }
  if (rule.compare === "portfolio_peers" && series.size < 3) {
    warnings.push(`Only ${series.size} things to compare: a peer comparison needs a few to be meaningful.`);
  }

  const hits = evaluateRule(rule, points);
  if (hits.length > MAX_HITS_NOW) {
    throw new Error(
      `This would flag ${hits.length} things right now, which is noise rather than a watch. Tighten the threshold, or aggregate (e.g. one value per category) so each finding matters.`,
    );
  }
  return {
    rule: describeRule(rule),
    tables,
    thingsWatched: series.size,
    latestPeriod: points.reduce((a, b) => (b.period > a ? b.period : a), points[0]!.period),
    wouldFlagNow: hits.length,
    examples: hits.slice(0, 8).map(
      (s) =>
        `${s.property}: ${s.description
          .split(": ")
          .slice(1)
          .join(": ")
          .replace(/\s*Rule: .*$/, "")}`,
    ),
    warnings,
  };
}

/** Save a watch after the user approved its preview. It is checked by the next patrol run and every one after. */
export async function saveWatch(raw: WatchInput, createdBy: string): Promise<{ name: string; preview: WatchPreview }> {
  const input = WatchInputSchema.parse(raw);
  const preview = await previewWatch(input);
  const settings = await db().select().from(ruleSettings);
  if (watchesIn(settings).length >= MAX_WATCHES) throw new Error(`There are already ${MAX_WATCHES} watches. Remove one first.`);
  const name = uniqueName(input.label, new Set([...settings.map((s) => s.name), ...loadDefaultRuleSet().rules.map((r) => r.name)]));
  const watch: Watch = WatchSchema.parse({
    ...toRule(input, name),
    metricSql: input.sql,
    metricDescription: input.metricDescription,
    why: input.why,
    createdBy,
    createdAt: new Date().toISOString(),
  });
  await db().insert(ruleSettings).values({ name, custom: true, definition: watch });
  return { name, preview };
}

export async function listWatches(): Promise<Pick<Watch, "name" | "label" | "why" | "enabled" | "compare" | "when" | "createdAt" | "createdBy">[]> {
  return watchesIn(await db().select().from(ruleSettings)).map(({ name, label, why, enabled, compare, when, createdAt, createdBy }) => ({
    name,
    label,
    why,
    enabled,
    compare,
    when,
    createdAt,
    createdBy,
  }));
}

export async function removeWatch(name: string): Promise<void> {
  if (!isWatchRule(name)) throw new Error(`${name} is not a watch. Built-in rules are changed on the Patrol page.`);
  const deleted = await db().delete(ruleSettings).where(eq(ruleSettings.name, name)).returning();
  if (deleted.length === 0) throw new Error(`No watch named ${name}.`);
}

/** Of the given tables, those at least one enabled rule or watch reads: what patrol covers. */
export function watchedTables(rules: Rule[], metrics: Record<string, { sql: string }>, tables: string[]): Set<string> {
  return new Set(rules.filter((r) => r.enabled).flatMap((r) => (metrics[r.metric] ? tablesReferencedBy(metrics[r.metric]!.sql, tables) : [])));
}

function toRule(input: z.infer<typeof WatchInputSchema>, name: string): Rule {
  return RuleSchema.parse({ name, metric: name, compare: input.compare, window: input.window, when: input.when, severity: input.severity, label: input.label });
}

function checkConditions(rule: Rule): void {
  const w = rule.when;
  const set = (t?: { gt?: number; lt?: number }) => Boolean(t && (t.gt !== undefined || t.lt !== undefined));
  if (rule.compare === "threshold" && !set(w.value)) throw new Error("A threshold watch needs when.value, e.g. { lt: 0 }.");
  if ((rule.compare === "previous_version" || rule.compare === "trailing_avg") && !set(w.change_pct) && !set(w.change_points)) {
    throw new Error("A change watch needs when.change_pct or when.change_points, e.g. change_pct { lt: -30 }.");
  }
  if (rule.compare === "portfolio_peers" && !set(w.ratio) && !set(w.value)) throw new Error("A peer watch needs when.ratio, e.g. { gt: 1.5 }.");
}

function describeRule(rule: Rule): string {
  const t = (x?: { gt?: number; lt?: number }, unit = "") =>
    x ? [x.gt !== undefined ? `above ${x.gt}${unit}` : "", x.lt !== undefined ? `below ${x.lt}${unit}` : ""].filter(Boolean).join(" and ") : "";
  switch (rule.compare) {
    case "threshold":
      return `Flags each one whose latest value is ${t(rule.when.value)}.`;
    case "previous_version":
      return `Flags each one whose latest period changed ${t(rule.when.change_pct, "%") || t(rule.when.change_points)} vs the period before.`;
    case "trailing_avg":
      return `Flags each one whose latest period is ${t(rule.when.change_pct, "%") || t(rule.when.change_points)} vs its previous ${rule.window}-period average.`;
    case "portfolio_peers":
      return `Flags each one whose latest value is ${t(rule.when.ratio, "x")} the average of the others.`;
  }
}

function uniqueName(label: string, taken: Set<string>): string {
  const slug =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .replace(/^(\d)/, "n$1")
      .slice(0, 40)
      .replace(/_+$/, "") || "rule";
  let name = `${WATCH_PREFIX}${slug}`;
  for (let i = 2; taken.has(name); i++) name = `${WATCH_PREFIX}${slug}_${i}`;
  return name;
}
