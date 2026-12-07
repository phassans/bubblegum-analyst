import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { z } from "zod";
import { catalog } from "../catalog";
import type { Signal } from "../goals/types";

/**
 * The scanner: plain code, no AI. Rules are data (rules/*.yaml) so they can be read and
 * contributed without touching the engine. Metrics say how a number is computed; rules say
 * when that number is a problem, comparing it with its own past, its own trend, or its peers.
 */

const Threshold = z.object({ gt: z.number().optional(), lt: z.number().optional() });

const MetricSchema = z.object({ description: z.string(), sql: z.string().min(1) });
const RuleSchema = z.object({
  name: z.string().regex(/^[a-z_]+$/),
  metric: z.string(),
  compare: z.enum(["previous_version", "trailing_avg", "portfolio_peers"]),
  window: z.number().int().positive().default(3),
  when: z.object({
    change_points: Threshold.optional(),
    change_pct: Threshold.optional(),
    ratio: Threshold.optional(),
    value: Threshold.optional(),
  }),
  severity: z.enum(["high", "medium"]),
  label: z.string(),
});

export type Metric = z.infer<typeof MetricSchema>;
export type Rule = z.infer<typeof RuleSchema>;
export interface RuleSet {
  metrics: Record<string, Metric>;
  rules: Rule[];
}

const RULES_DIR = new URL("../../rules/", import.meta.url);

/** Load and validate the rule files; a bad file fails loudly with the field that is wrong. */
export function loadRuleSet(dir: URL = RULES_DIR): RuleSet {
  const metrics = z.record(z.string(), MetricSchema).parse(parse(readFileSync(new URL("metrics.yaml", dir), "utf8")));
  const rules = z.array(RuleSchema).parse(parse(readFileSync(new URL("rules.yaml", dir), "utf8")));
  for (const rule of rules) {
    if (!metrics[rule.metric]) throw new Error(`Rule ${rule.name} references unknown metric ${rule.metric}`);
  }
  return { metrics, rules };
}

export interface MetricPoint {
  property: string;
  subject: string;
  period: string;
  value: number;
}

/** Compute each metric once (a metric whose tables are not loaded yields nothing), then apply every rule. */
export async function scan(ruleSet: RuleSet = loadRuleSet()): Promise<Signal[]> {
  const tables = new Set((await catalog.listTables()).map((t) => t.name));
  const points = new Map<string, MetricPoint[]>();
  for (const name of new Set(ruleSet.rules.map((r) => r.metric))) {
    const metric = ruleSet.metrics[name]!;
    if (!referencedTables(metric.sql).every((t) => tables.has(t))) continue;
    points.set(name, await computeMetric(metric.sql));
  }
  return ruleSet.rules.flatMap((rule) => evaluateRule(rule, points.get(rule.metric) ?? []));
}

async function computeMetric(sql: string): Promise<MetricPoint[]> {
  const wrapped = `SELECT CAST(property AS VARCHAR) AS property, CAST(subject AS VARCHAR) AS subject,
    CAST(period AS VARCHAR) AS period, CAST(value AS DOUBLE) AS value FROM (${sql}) WHERE value IS NOT NULL`;
  const result = await catalog.withDatabase((database) => database.query(wrapped, { maxRows: 100_000 }), { forSql: wrapped });
  return result.rows.map((row) => ({
    property: String(row.property),
    subject: String(row.subject),
    period: String(row.period),
    value: Number(row.value),
  }));
}

function referencedTables(sql: string): string[] {
  return [...sql.matchAll(/\bFROM\s+([a-z_][a-z0-9_]*)/gi)].map((m) => m[1]!.toLowerCase());
}

/** Pure: one rule over a metric's points. Exported for tests. */
export function evaluateRule(rule: Rule, points: MetricPoint[]): Signal[] {
  const series = groupBy(points, (p) => `${p.property}\u0000${p.subject}`);
  const signals: Signal[] = [];

  if (rule.compare === "portfolio_peers") {
    // Each property's latest value against the average of the other properties' latest values.
    const latest = [...series.values()].map((s) => latestOf(s));
    for (const current of latest) {
      const peers = latest.filter((p) => p.subject === current.subject && p.property !== current.property);
      if (peers.length === 0) continue;
      const baseline = average(peers.map((p) => p.value));
      const ratio = baseline === 0 ? Infinity : current.value / baseline;
      if (matches(rule.when.ratio, ratio) && matches(rule.when.value, current.value)) {
        signals.push(signal(rule, current, baseline, `${fmt(current.value)} vs ${fmt(baseline)} portfolio average (${ratio.toFixed(1)}x)`));
      }
    }
    return signals;
  }

  for (const s of series.values()) {
    const sorted = [...s].sort((a, b) => a.period.localeCompare(b.period));
    const current = sorted.at(-1)!;
    const history = sorted.slice(0, -1);
    if (history.length === 0) continue;
    const baseline = rule.compare === "previous_version" ? history.at(-1)!.value : average(history.slice(-rule.window).map((p) => p.value));
    const changePoints = current.value - baseline;
    const changePct = baseline === 0 ? Infinity : (100 * changePoints) / Math.abs(baseline);
    const ok =
      matches(rule.when.change_points, changePoints) &&
      matches(rule.when.change_pct, changePct) &&
      matches(rule.when.value, current.value) &&
      (rule.when.change_points || rule.when.change_pct);
    if (!ok) continue;
    const comparedWith = rule.compare === "previous_version" ? `previous (${history.at(-1)!.period})` : `${rule.window}-period average`;
    const change = rule.when.change_points ? `${changePoints >= 0 ? "+" : ""}${changePoints.toFixed(1)} pts` : `${changePct >= 0 ? "+" : ""}${changePct.toFixed(0)}%`;
    signals.push(signal(rule, current, baseline, `${fmt(baseline)} → ${fmt(current.value)} (${change} vs ${comparedWith})`));
  }
  return signals;
}

function signal(rule: Rule, point: MetricPoint, baseline: number, comparison: string): Signal {
  return {
    rule: rule.name,
    property: point.property,
    subject: point.subject,
    description: `${point.property} · ${point.subject} as of ${point.period}: ${comparison}. Rule: ${rule.label}.`,
    value: round(point.value),
    baseline: round(baseline),
    severity: rule.severity,
  };
}

function matches(threshold: z.infer<typeof Threshold> | undefined, value: number): boolean {
  if (!threshold) return true;
  if (threshold.gt !== undefined && !(value > threshold.gt)) return false;
  if (threshold.lt !== undefined && !(value < threshold.lt)) return false;
  return true;
}

function latestOf(points: MetricPoint[]): MetricPoint {
  return points.reduce((a, b) => (b.period > a.period ? b : a));
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const round = (value: number) => Math.round(value * 100) / 100;
const fmt = (value: number) => (Math.abs(value) >= 1000 ? `$${Math.round(value).toLocaleString("en-US")}` : `${value.toFixed(1)}${Math.abs(value) < 100 ? "%" : ""}`);
