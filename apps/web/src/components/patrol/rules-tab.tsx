"use client";

import { MessageSquareText, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { RulesJson } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AddRuleDialog } from "./add-rule-dialog";

type RuleJson = RulesJson["rules"][number];
type When = RuleJson["when"];
type Condition = keyof When;

export const COMPARES: Record<RuleJson["compare"], string> = {
  previous_version: "Its previous version",
  trailing_avg: "Its trailing average",
  portfolio_peers: "Its peers",
  threshold: "A fixed threshold",
};

const CONDITIONS: Record<Condition, { label: string; unit: string }> = {
  change_points: { label: "Change more than", unit: "pts" },
  change_pct: { label: "Change more than", unit: "%" },
  ratio: { label: "More than", unit: "× peers" },
  value: { label: "And the value is over", unit: "" },
};

/** Rules: reviewed defaults from YAML, adjustable here (saved on top), plus custom rules over existing metrics. */
export function RulesTab({ data, onChange }: { data: RulesJson | undefined; onChange: () => void }) {
  const [adding, setAdding] = useState(false);
  if (!data) return null;

  async function patch(rule: RuleJson, body: Record<string, unknown>, message: string) {
    const response = await fetch(`/api/patrol/rules/${rule.name}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!response.ok) toast.error((await response.json()).error ?? "Could not save");
    else toast.success(message);
    onChange();
  }

  async function remove(rule: RuleJson) {
    const own = rule.source !== "default";
    if (own && !window.confirm(`Delete the ${rule.source === "watch" ? "watch" : "rule"} “${rule.label}”?`)) return;
    const response = await fetch(`/api/patrol/rules/${rule.name}`, { method: "DELETE" });
    if (!response.ok) toast.error((await response.json()).error ?? "Could not change the rule");
    else toast.success(own ? (rule.source === "watch" ? "Watch deleted" : "Rule deleted") : "Reset to the reviewed default");
    onChange();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl space-y-1.5 text-xs leading-relaxed text-muted-foreground">
          <p>
            Each rule watches one metric and fires when it crosses a threshold or moves against its past, its trend or its peers. The multifamily rules are reviewed
            YAML in the repo; changes here are saved on top and used from the next run.
          </p>
          <p className="flex items-start gap-1.5">
            <MessageSquareText className="mt-0.5 size-3.5 shrink-0 text-primary" />
            <span>
              <span className="font-medium text-foreground">Watch any spreadsheet:</span> in chat, ask “keep an eye on…” about any table you uploaded. The analyst
              writes the rule, shows what it would flag today, and adds it here once you confirm.
            </span>
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
          <Plus className="size-3.5" /> Add rule
        </Button>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[56rem] table-fixed text-sm">
          <colgroup>
            <col className="w-[30%]" />
            <col className="w-[14%]" />
            <col className="w-[22%]" />
            <col className="w-[12%]" />
            <col className="w-[13%]" />
            <col className="w-[5%]" />
            <col className="w-[4%]" />
          </colgroup>
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 font-medium">Rule</th>
              <th className="px-3 py-2.5 font-medium">Compares with</th>
              <th className="px-3 py-2.5 font-medium">Fires when</th>
              <th className="px-3 py-2.5 font-medium">Severity</th>
              <th className="px-3 py-2.5 font-medium" title={`Distinct problems flagged in the last ${data.rules[0]?.stats.days ?? 30} days, and how many the critic confirmed`}>
                Last {data.rules[0]?.stats.days ?? 30} days
              </th>
              <th className="px-3 py-2.5 font-medium">On</th>
              <th className="px-1 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {[...data.rules].sort((a, b) => Number(b.source === "watch") - Number(a.source === "watch")).map((rule) => (
              <tr key={rule.name} className={cn("align-top", !rule.enabled && "bg-muted/30 text-muted-foreground")}>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-foreground">{rule.label}</span>
                    {rule.source === "custom" && <Badge variant="secondary" className="font-normal">Custom</Badge>}
                    {rule.source === "watch" && (
                      <Badge variant="secondary" className="gap-1 bg-primary/10 font-normal text-primary">
                        <MessageSquareText className="size-3" /> From chat
                      </Badge>
                    )}
                    {rule.overridden && <Badge variant="outline" className="font-normal">Edited</Badge>}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {rule.source === "watch" ? rule.metricDescription : <><code className="text-[11px]">{rule.name}</code> · {rule.metricDescription}</>}
                  </p>
                  {rule.watch && <WatchDetails watch={rule.watch} />}
                </td>
                <td className="px-3 py-3 text-xs">
                  {COMPARES[rule.compare]}
                  {rule.compare === "trailing_avg" && <span className="text-muted-foreground"> ({rule.window} periods)</span>}
                </td>
                <td className="px-3 py-3">
                  <div className="space-y-1.5">
                    {(Object.keys(rule.when) as Condition[])
                      .filter((key) => rule.when[key])
                      .map((key) => (
                        <ThresholdInput
                          key={`${rule.name}-${key}-${rule.when[key]?.gt ?? rule.when[key]?.lt}`}
                          condition={key}
                          value={rule.when[key]?.gt ?? rule.when[key]?.lt ?? 0}
                          direction={rule.when[key]?.lt !== undefined && rule.when[key]?.gt === undefined ? "lt" : "gt"}
                          onSave={(n, direction) => void patch(rule, { when: { [key]: { ...rule.when[key], [direction]: n } } }, "Threshold saved")}
                        />
                      ))}
                  </div>
                </td>
                <td className="px-3 py-3">
                  <Select value={rule.severity} onValueChange={(severity) => void patch(rule, { severity }, "Severity saved")}>
                    <SelectTrigger size="sm" className="w-full max-w-28">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="high">High</SelectItem>
                      <SelectItem value="medium">Medium</SelectItem>
                    </SelectContent>
                  </Select>
                </td>
                <td className="px-3 py-3 text-xs">
                  <Stats stats={rule.stats} />
                </td>
                <td className="px-3 py-3">
                  <Switch checked={rule.enabled} onCheckedChange={(enabled) => void patch(rule, { enabled }, enabled ? "Rule on" : "Rule off")} />
                </td>
                <td className="px-1 py-3">
                  {rule.source !== "default" ? (
                    <Button variant="ghost" size="icon" className="size-7" title={rule.source === "watch" ? "Delete watch" : "Delete rule"} onClick={() => void remove(rule)}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  ) : (
                    rule.overridden && (
                      <Button variant="ghost" size="icon" className="size-7" title="Reset to the reviewed default" onClick={() => void remove(rule)}>
                        <RotateCcw className="size-3.5" />
                      </Button>
                    )
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <AddRuleDialog open={adding} metrics={data.metrics} onClose={() => setAdding(false)} onCreated={onChange} />
    </div>
  );
}

function ThresholdInput({ condition, value, direction, onSave }: { condition: Condition; value: number; direction: "gt" | "lt"; onSave: (n: number, direction: "gt" | "lt") => void }) {
  const [draft, setDraft] = useState(String(value));
  const { label, unit } = CONDITIONS[condition];
  const shortLabel = condition === "value" ? (direction === "lt" ? "Value under" : "Value over") : direction === "lt" ? "Less than" : condition === "ratio" ? "Over" : "Change over";
  function commit() {
    const n = Number(draft);
    if (draft.trim() === "" || !Number.isFinite(n)) return setDraft(String(value));
    if (n !== value) onSave(n, direction);
  }
  return (
    <label className="flex items-center gap-1.5 text-xs whitespace-nowrap">
      <span className="w-20 shrink-0 text-muted-foreground" title={label}>{shortLabel}</span>
      <Input
        value={draft}
        inputMode="decimal"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
        className="h-7 w-14 px-2 text-right text-xs tabular-nums"
      />
      {unit && <span className="text-muted-foreground">{unit}</span>}
    </label>
  );
}

/** Where a watch came from: the user's words, who set it up and when, and the SQL behind it (folded). */
function WatchDetails({ watch }: { watch: NonNullable<RuleJson["watch"]> }) {
  const when = watch.createdAt ? new Date(watch.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
  return (
    <div className="mt-1.5 space-y-1 text-xs">
      {watch.why && <p className="border-l-2 border-primary/30 pl-2 text-muted-foreground italic">“{watch.why}”</p>}
      <details className="group text-muted-foreground">
        <summary className="cursor-pointer select-none hover:text-foreground">
          Set up in chat{watch.createdBy ? ` by ${watch.createdBy}` : ""}
          {when ? ` · ${when}` : ""} · <span className="underline-offset-2 group-open:underline">SQL</span>
        </summary>
        <pre className="mt-1.5 max-h-48 overflow-auto rounded-md bg-muted/60 p-2 text-[11px] leading-relaxed whitespace-pre-wrap">{watch.metricSql}</pre>
      </details>
    </div>
  );
}

function Stats({ stats }: { stats: RuleJson["stats"] }) {
  if (stats.signals === 0) return <span className="text-muted-foreground">Not fired</span>;
  const precision = Math.round((100 * stats.confirmed) / stats.signals);
  const noisy = stats.signals >= 3 && precision < 25;
  return (
    <div title={noisy ? "Most problems this rule flags are not confirmed: consider raising its threshold." : undefined}>
      <p>
        <span className="font-medium tabular-nums">{stats.confirmed}</span> of <span className="tabular-nums">{stats.signals}</span> confirmed
      </p>
      <p className={cn("mt-0.5 text-muted-foreground", noisy && "text-amber-700")}>{noisy ? "Noisy: raise threshold?" : `${precision}% precision`}</p>
    </div>
  );
}
