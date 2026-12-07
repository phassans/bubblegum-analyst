"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { RulesJson } from "@/lib/types";

type Compare = "previous_version" | "trailing_avg" | "portfolio_peers";
type ChangeKind = "change_points" | "change_pct";

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "r_$1").slice(0, 48);

/** A new rule over an existing metric: what to compare with and when it is a problem. */
export function AddRuleDialog({ open, metrics, onClose, onCreated }: { open: boolean; metrics: RulesJson["metrics"]; onClose: () => void; onCreated: () => void }) {
  const [label, setLabel] = useState("");
  const [metric, setMetric] = useState(metrics[0]?.name ?? "");
  const [compare, setCompare] = useState<Compare>("previous_version");
  const [changeKind, setChangeKind] = useState<ChangeKind>("change_points");
  const [threshold, setThreshold] = useState("2");
  const [minimum, setMinimum] = useState("");
  const [window, setWindow] = useState("3");
  const [severity, setSeverity] = useState<"high" | "medium">("medium");
  const [saving, setSaving] = useState(false);

  async function save() {
    const value = Number(threshold);
    if (!label.trim() || !Number.isFinite(value)) return toast.error("Give the rule a name and a numeric threshold");
    if (!/^[a-z]/.test(slug(label))) return toast.error("Start the name with a letter");
    const when: Record<string, { gt: number }> = compare === "portfolio_peers" ? { ratio: { gt: value } } : { [changeKind]: { gt: value } };
    if (minimum.trim() !== "" && Number.isFinite(Number(minimum))) when.value = { gt: Number(minimum) };
    setSaving(true);
    const response = await fetch("/api/patrol/rules", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: slug(label), label: label.trim(), metric, compare, window: Number(window) || 3, when, severity }),
    });
    setSaving(false);
    if (!response.ok) return toast.error((await response.json()).error ?? "Could not add the rule");
    toast.success("Rule added: patrol uses it from the next run");
    setLabel("");
    onCreated();
    onClose();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a rule</DialogTitle>
          <DialogDescription>Fire a signal when a metric moves against its past, its trend or its peers. Patrol&apos;s agents investigate every signal.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Field label="Name">
            <Input placeholder="e.g. Loss to lease up more than 1 point" value={label} onChange={(e) => setLabel(e.target.value)} />
            {label && <p className="mt-1 text-[11px] text-muted-foreground">id: <code>{slug(label)}</code></p>}
          </Field>

          <Field label="Metric">
            <Select value={metric} onValueChange={setMetric}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {metrics.map((m) => (
                  <SelectItem key={m.name} value={m.name}>{m.description}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Compare with">
              <Select value={compare} onValueChange={(v) => { setCompare(v as Compare); setThreshold(v === "portfolio_peers" ? "1.5" : "2"); }}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="previous_version">Its previous version</SelectItem>
                  <SelectItem value="trailing_avg">Its trailing average</SelectItem>
                  <SelectItem value="portfolio_peers">Its peers</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {compare === "trailing_avg" && (
              <Field label="Average over (periods)">
                <Input inputMode="numeric" value={window} onChange={(e) => setWindow(e.target.value)} />
              </Field>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            {compare === "portfolio_peers" ? (
              <Field label="Fires above (× peers)">
                <Input inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
              </Field>
            ) : (
              <>
                <Field label="Measure the change in">
                  <Select value={changeKind} onValueChange={(v) => setChangeKind(v as ChangeKind)}>
                    <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="change_points">Points (for % metrics)</SelectItem>
                      <SelectItem value="change_pct">Percent</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label={`Fires above (${changeKind === "change_points" ? "pts" : "%"})`}>
                  <Input inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
                </Field>
              </>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Only if the value is over (optional)">
              <Input inputMode="decimal" placeholder="e.g. 1000" value={minimum} onChange={(e) => setMinimum(e.target.value)} />
            </Field>
            <Field label="Severity">
              <Select value={severity} onValueChange={(v) => setSeverity(v as "high" | "medium")}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void save()} disabled={saving}>Add rule</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}
