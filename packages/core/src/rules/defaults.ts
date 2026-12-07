import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { MetricSchema, RuleSchema, type RuleSet } from "./engine";

/**
 * The reviewed defaults: packages/core/rules/*.yaml, contributed by pull request.
 * Found from the worker (source tree) and from the web app (traced into the function bundle).
 */
function rulesDir(): string {
  const candidates = [
    process.env.RULES_DIR,
    path.join(process.cwd(), "packages/core/rules"),
    path.join(process.cwd(), "../../packages/core/rules"),
    path.join(process.cwd(), "../packages/core/rules"),
    path.join(process.cwd(), "rules"),
  ].filter((p): p is string => Boolean(p));
  const found = candidates.find((dir) => existsSync(path.join(dir, "rules.yaml")));
  if (!found) throw new Error(`Patrol rules not found (looked in ${candidates.join(", ")})`);
  return found;
}

export function loadDefaultRuleSet(dir = rulesDir()): RuleSet {
  const metrics = z.record(z.string(), MetricSchema).parse(parse(readFileSync(path.join(dir, "metrics.yaml"), "utf8")));
  const rules = z.array(RuleSchema).parse(parse(readFileSync(path.join(dir, "rules.yaml"), "utf8")));
  for (const rule of rules) {
    if (!metrics[rule.metric]) throw new Error(`Rule ${rule.name} references unknown metric ${rule.metric}`);
  }
  return { metrics, rules };
}
