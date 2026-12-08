import { z } from "zod";
import { catalog, tablesReferencedBy } from "../catalog";
import { signalKey, type Signal } from "../goals/types";

/**
 * The rule engine: plain code, no AI. Metrics say how a number is computed (engineer-reviewed SQL);
 * rules say when that number is a problem, comparing it with its own past, its own trend, or its peers.
 */

export const ThresholdSchema = z.object({ gt: z.number().optional(), lt: z.number().optional() });

export const MetricSchema = z.object({ description: z.string(), sql: z.string().min(1) });

export const RuleSchema = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_]*$/, "lowercase letters, digits and _"),
  metric: z.string(),
  // threshold: the latest value alone is the problem (a SKU below its reorder level), no history needed.
  compare: z.enum(["previous_version", "trailing_avg", "portfolio_peers", "threshold"]),
  window: z.number().int().positive().default(3),
  when: z.object({
    change_points: ThresholdSchema.optional(),
    change_pct: ThresholdSchema.optional(),
    ratio: ThresholdSchema.optional(),
    value: ThresholdSchema.optional(),
  }),
  severity: z.enum(["high", "medium"]),
  label: z.string().min(1),
  enabled: z.boolean().default(true),
});

export type Threshold = z.infer<typeof ThresholdSchema>;
export type Metric = z.infer<typeof MetricSchema>;
export type Rule = z.infer<typeof RuleSchema>;

/** Rule names for watches set up from chat start with this; patrol treats them as the user's own ask. */
export const WATCH_PREFIX = "watch_";
export const isWatchRule = (name: string) => name.startsWith(WATCH_PREFIX);
/** True when a signal key (rule|property|subject) came from a watch. */
export const isWatchSignal = (key: string) => isWatchRule(key.split("|")[0] ?? "");
/** Watch treatment (no dollar threshold) only when every signal behind a finding is a watch's. */
export const allWatch = (keys: readonly string[]) => keys.length > 0 && keys.every(isWatchSignal);

/**
 * A watch: a rule set up from chat over any table, carrying its own metric SQL (reviewed by the user,
 * who saw what it flags before saving, instead of by an engineer). Stored as a custom rule's definition.
 */
export const WatchSchema = RuleSchema.extend({
  metricSql: z.string().min(1),
  metricDescription: z.string().min(1),
  /** What the user asked for, in their words. */
  why: z.string().default(""),
  createdBy: z.string().default(""),
  createdAt: z.string().default(""),
});
export type Watch = z.infer<typeof WatchSchema>;
export type RuleInput = z.input<typeof RuleSchema>;
export interface RuleSet {
  metrics: Record<string, Metric>;
  rules: Rule[];
}

export interface MetricPoint {
  property: string;
  subject: string;
  period: string;
  value: number;
}

/** What a scan checked: per signal key (rule|property|subject), the latest period it saw and the rule's label. */
export type ScanCoverage = Map<string, { period: string; label: string }>;

/** Compute each metric once (a metric whose tables are not loaded yields nothing), then apply every enabled rule. */
export async function scan(ruleSet: RuleSet): Promise<Signal[]> {
  return (await scanWithCoverage(ruleSet)).signals;
}

/**
 * The scan, plus everything it checked. A finding is only resolved when its rule was checked against
 * current data and did not fire: a disabled rule or a removed file is not a fix.
 */
export async function scanWithCoverage(ruleSet: RuleSet): Promise<{ signals: Signal[]; checked: ScanCoverage; errors: string[] }> {
  const tables = new Set((await catalog.listTables()).map((t) => t.name));
  const enabled = ruleSet.rules.filter((r) => r.enabled);
  const points = new Map<string, MetricPoint[]>();
  const errors: string[] = [];
  for (const name of new Set(enabled.map((r) => r.metric))) {
    const metric = ruleSet.metrics[name];
    if (!metric) continue;
    if (isWatchRule(name)) {
      // Matched against the real table names (a regex over FROM would catch EXTRACT(month FROM date)).
      if (tablesReferencedBy(metric.sql, [...tables]).length === 0) {
        errors.push(`${name}: the table it reads is no longer uploaded`);
        continue;
      }
    } else if (!referencedTables(metric.sql).every((t) => tables.has(t))) continue;
    try {
      points.set(name, await computeMetric(metric.sql));
    } catch (error) {
      // A watch's SQL can stop working when its file is re-uploaded with different columns. Skip that
      // metric (its findings are then not "checked", so nothing is wrongly resolved) and say so.
      if (!isWatchRule(name)) throw error;
      errors.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  // Only what a rule actually compared counts as checked: a series with no history (a lone upload) or
  // no peers was not evaluated, so its silence says nothing.
  const checked: ScanCoverage = new Map();
  const signals = enabled.flatMap((rule) =>
    evaluateRule(rule, points.get(rule.metric) ?? [], (p) => checked.set(signalKey({ rule: rule.name, property: p.property, subject: p.subject }), { period: p.period, label: rule.label })),
  );
  return { signals, checked, errors };
}

export async function computeMetric(sql: string): Promise<MetricPoint[]> {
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

/** Tables named after FROM or JOIN (CTE names included, which callers filter against real tables). */
export function referencedTables(sql: string): string[] {
  const ctes = new Set([...sql.matchAll(/\b([a-z_][a-z0-9_]*)\s+AS\s*\(/gi)].map((m) => m[1]!.toLowerCase()));
  const named = [...sql.matchAll(/\b(?:FROM|JOIN)\s+"?([a-z_][a-z0-9_]*)"?/gi)].map((m) => m[1]!.toLowerCase());
  return [...new Set(named.filter((t) => !ctes.has(t)))];
}

/**
 * Pure: one rule over a metric's points. Exported for tests. `compared` is told of every point the rule
 * actually compared (it had history or peers), fired or not: only those count as checked.
 */
export function evaluateRule(rule: Rule, points: MetricPoint[], compared?: (point: MetricPoint) => void): Signal[] {
  const series = groupBy(points, (p) => `${p.property}\u0000${p.subject}`);
  const signals: Signal[] = [];
  // The multifamily metrics are $ or %; a watch's values are whatever its table holds (units, counts, hours).
  const show = isWatchRule(rule.name) ? fmtValue : fmt;

  if (rule.compare === "threshold") {
    // Each series' latest value against the rule's value condition alone.
    for (const s of series.values()) {
      const current = latestOf(s);
      compared?.(current);
      if (rule.when.value && matches(rule.when.value, current.value)) {
        signals.push(signal(rule, current, current.value, `${fmtValue(current.value)} (${describe(rule.when.value)})`));
      }
    }
    return signals;
  }

  if (rule.compare === "portfolio_peers") {
    // Each property's latest value against the average of the other properties' latest values.
    const latest = [...series.values()].map((s) => latestOf(s));
    for (const current of latest) {
      const peers = latest.filter((p) => p.subject === current.subject && p.property !== current.property);
      if (peers.length === 0) continue;
      compared?.(current);
      const baseline = average(peers.map((p) => p.value));
      const ratio = baseline === 0 ? Infinity : current.value / baseline;
      if (matches(rule.when.ratio, ratio) && matches(rule.when.value, current.value)) {
        signals.push(signal(rule, current, baseline, `${show(current.value)} vs ${show(baseline)} ${isWatchRule(rule.name) ? "average of the others" : "portfolio average"} (${ratio.toFixed(1)}x)`));
      }
    }
    return signals;
  }

  for (const s of series.values()) {
    const sorted = [...s].sort((a, b) => a.period.localeCompare(b.period));
    const current = sorted.at(-1)!;
    const history = sorted.slice(0, -1);
    if (history.length === 0) continue;
    compared?.(current);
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
    signals.push(signal(rule, current, baseline, `${show(baseline)} → ${show(current.value)} (${change} vs ${comparedWith})`));
  }
  return signals;
}

function signal(rule: Rule, point: MetricPoint, baseline: number, comparison: string): Signal {
  return {
    rule: rule.name,
    property: point.property,
    subject: point.subject,
    // "as of current" reads badly (and was misread as a negative quantity): undated data gets no date.
    description: `${point.property} · ${point.subject}${point.period === "current" ? "" : ` as of ${point.period}`}: ${comparison}. Rule: ${rule.label}.`,
    value: round(point.value),
    baseline: round(baseline),
    severity: rule.severity,
  };
}

function matches(threshold: Threshold | undefined, value: number): boolean {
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

const fmtValue = (value: number) => (Number.isInteger(value) ? value.toLocaleString("en-US") : value.toLocaleString("en-US", { maximumFractionDigits: 2 }));
const describe = (t: Threshold) => [t.gt !== undefined ? `above ${fmtValue(t.gt)}` : "", t.lt !== undefined ? `below ${fmtValue(t.lt)}` : ""].filter(Boolean).join(" and ");
const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const round = (value: number) => Math.round(value * 100) / 100;
const fmt = (value: number) => (Math.abs(value) >= 1000 ? `$${Math.round(value).toLocaleString("en-US")}` : `${value.toFixed(1)}${Math.abs(value) < 100 ? "%" : ""}`);
