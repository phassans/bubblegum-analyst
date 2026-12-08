import { eq, gte } from "drizzle-orm";
import { z } from "zod";
import { db, findings, goalEvents, ruleSettings, type RuleSetting } from "../db";
import { signalKey, type GoalEventDetail } from "../goals/types";
import { isWatchRule, RuleSchema, WATCH_PREFIX, ThresholdSchema, WatchSchema, type Rule, type RuleInput, type RuleSet, type Watch } from "./engine";
import { loadDefaultRuleSet } from "./defaults";

/** What the web app may change on a default rule. Metric and comparison stay as reviewed. */
export const RulePatchSchema = z.object({
  enabled: z.boolean().optional(),
  severity: z.enum(["high", "medium"]).optional(),
  when: z
    .object({
      change_points: ThresholdSchema.optional(),
      change_pct: ThresholdSchema.optional(),
      ratio: ThresholdSchema.optional(),
      value: ThresholdSchema.optional(),
    })
    .optional(),
});
export type RulePatch = z.infer<typeof RulePatchSchema>;

export interface RuleView extends Rule {
  source: "default" | "custom" | "watch";
  /** Watches only: the SQL, the user's ask, and who set it up from chat. */
  watch?: Pick<Watch, "metricSql" | "why" | "createdBy" | "createdAt">;
  /** A default rule changed in the web app (Reset restores the YAML). */
  overridden: boolean;
  metricDescription: string;
  stats: { signals: number; confirmed: number; days: number };
}

const STATS_DAYS = 30;

/** Defaults from YAML with the web app's overrides applied, plus custom rules. What patrol scans with. */
export async function effectiveRuleSet(): Promise<RuleSet> {
  const defaults = loadDefaultRuleSet();
  const settings = await db().select().from(ruleSettings);
  // A watch brings its own metric (named after the watch, so it never collides with a reviewed one).
  const watchMetrics = Object.fromEntries(watchesIn(settings).map((w) => [w.metric, { description: w.metricDescription, sql: w.metricSql }]));
  return { metrics: { ...defaults.metrics, ...watchMetrics }, rules: merge(defaults.rules, settings) };
}

/** Watches stored among the rule settings (custom rules that carry their own SQL). */
export function watchesIn(settings: RuleSetting[]): Watch[] {
  return settings.filter((s) => s.custom && isWatchRule(s.name)).flatMap((s) => {
    const parsed = WatchSchema.safeParse(s.definition);
    return parsed.success ? [parsed.data] : [];
  });
}

function merge(defaults: Rule[], settings: RuleSetting[]): Rule[] {
  const byName = new Map(settings.map((s) => [s.name, s]));
  const merged = defaults.map((rule) => {
    const setting = byName.get(rule.name);
    if (!setting || setting.custom) return rule;
    const patch = RulePatchSchema.parse(setting.definition);
    return RuleSchema.parse({ ...rule, ...patch, when: { ...rule.when, ...patch.when } });
  });
  const custom = settings.filter((s) => s.custom).map((s) => RuleSchema.parse(s.definition));
  return [...merged, ...custom];
}

export const ruleService = {
  /** Every rule with where it came from and how it performed: signals fired vs findings the critic approved. */
  async list(): Promise<{ rules: RuleView[]; metrics: { name: string; description: string }[] }> {
    const defaults = loadDefaultRuleSet();
    const settings = await db().select().from(ruleSettings);
    const rules = merge(defaults.rules, settings);
    const stats = await ruleStats();
    const overridden = new Set(settings.filter((s) => !s.custom).map((s) => s.name));
    const customNames = new Set(settings.filter((s) => s.custom).map((s) => s.name));
    const watches = new Map(watchesIn(settings).map((w) => [w.name, w]));
    return {
      rules: rules.map((rule) => {
        const watch = watches.get(rule.name);
        return {
          ...rule,
          source: watch ? ("watch" as const) : customNames.has(rule.name) ? ("custom" as const) : ("default" as const),
          ...(watch ? { watch: { metricSql: watch.metricSql, why: watch.why, createdBy: watch.createdBy, createdAt: watch.createdAt } } : {}),
          overridden: overridden.has(rule.name),
          metricDescription: watch?.metricDescription ?? defaults.metrics[rule.metric]?.description ?? rule.metric,
          stats: { ...(stats.get(rule.name) ?? { signals: 0, confirmed: 0 }), days: STATS_DAYS },
        };
      }),
      metrics: Object.entries(defaults.metrics).map(([name, m]) => ({ name, description: m.description })),
    };
  },

  /** Change a rule: a default gets an override; a custom rule is updated in place. */
  async update(name: string, patch: RulePatch): Promise<void> {
    const parsed = RulePatchSchema.parse(patch);
    const defaults = loadDefaultRuleSet();
    const existing = await db().query.ruleSettings.findFirst({ where: eq(ruleSettings.name, name) });
    if (existing?.custom) {
      // A watch keeps its SQL and the user's ask: parse with the schema that knows them.
      const schema = isWatchRule(name) ? WatchSchema : RuleSchema;
      const rule = schema.parse({ ...existing.definition, ...parsed, when: { ...(existing.definition as Rule).when, ...parsed.when } });
      await db().update(ruleSettings).set({ definition: rule, updatedAt: new Date() }).where(eq(ruleSettings.name, name));
      return;
    }
    if (!defaults.rules.some((r) => r.name === name)) throw new Error(`No rule named ${name}`);
    // Only what changed is stored, condition by condition, so later reviewed YAML edits to the rest still apply.
    const previous = (existing?.definition as RulePatch | undefined) ?? {};
    const definition = { ...previous, ...parsed, ...(parsed.when || previous.when ? { when: { ...previous.when, ...parsed.when } } : {}) };
    await db()
      .insert(ruleSettings)
      .values({ name, custom: false, definition })
      .onConflictDoUpdate({ target: ruleSettings.name, set: { definition, updatedAt: new Date() } });
  },

  /** A new rule over an existing metric. Metrics (SQL) are engineer-reviewed and cannot be added here. */
  async create(input: RuleInput): Promise<Rule> {
    const rule = RuleSchema.parse(input);
    // The prefix marks watches (rules from chat with their own SQL), which skip the dollar threshold.
    if (isWatchRule(rule.name)) throw new Error(`Rule names starting with "${WATCH_PREFIX}" are reserved for watches set up in chat. Choose another name.`);
    const defaults = loadDefaultRuleSet();
    if (!defaults.metrics[rule.metric]) throw new Error(`Unknown metric ${rule.metric}`);
    if (!Object.values(rule.when).some(Boolean)) throw new Error("Set at least one threshold");
    const taken = defaults.rules.some((r) => r.name === rule.name) || (await db().query.ruleSettings.findFirst({ where: eq(ruleSettings.name, rule.name) }));
    if (taken) throw new Error(`A rule named ${rule.name} already exists`);
    await db().insert(ruleSettings).values({ name: rule.name, custom: true, definition: rule });
    return rule;
  },

  /** Delete a custom rule, or reset a default rule to its YAML definition. */
  async remove(name: string): Promise<void> {
    await db().delete(ruleSettings).where(eq(ruleSettings.name, name));
  },
};

/**
 * Per rule over the last 30 days: distinct problems it flagged (rule|property|subject, however many runs
 * saw them) and how many of those the critic confirmed. Precision is what threshold tuning should look at.
 */
async function ruleStats(): Promise<Map<string, { signals: number; confirmed: number }>> {
  const since = new Date(Date.now() - STATS_DAYS * 86_400_000);
  const [events, approved] = await Promise.all([
    db().select({ detail: goalEvents.detail }).from(goalEvents).where(gte(goalEvents.createdAt, since)),
    db().select({ signalKeys: findings.signalKeys, verdict: findings.verdict }).from(findings).where(gte(findings.createdAt, since)),
  ]);
  const flagged = new Set<string>();
  for (const { detail } of events) {
    const d = detail as GoalEventDetail;
    if (d.role === "scanner") for (const s of d.signals) flagged.add(signalKey(s));
  }
  const confirmed = new Set(approved.filter((f) => f.verdict === "approved").flatMap((f) => f.signalKeys));
  const stats = new Map<string, { signals: number; confirmed: number }>();
  for (const key of flagged) {
    const rule = key.split("|")[0]!;
    const entry = stats.get(rule) ?? { signals: 0, confirmed: 0 };
    entry.signals += 1;
    if (confirmed.has(key)) entry.confirmed += 1;
    stats.set(rule, entry);
  }
  return stats;
}
