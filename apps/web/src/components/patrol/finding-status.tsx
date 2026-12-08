"use client";

import { CheckCircle2, CircleDot, Wrench } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { FindingJson } from "@/lib/types";
import { cn } from "@/lib/utils";

type Status = FindingJson["status"];

const STATUS = {
  open: { label: "Open", icon: CircleDot, style: "bg-muted text-muted-foreground" },
  in_progress: { label: "Working on it", icon: Wrench, style: "bg-amber-50 text-amber-800" },
  resolved: { label: "Resolved", icon: CheckCircle2, style: "bg-emerald-50 text-emerald-800" },
} as const;

/** Small badge for a finding that is not simply open. */
export function FindingStatusBadge({ status }: { status: Status }) {
  if (status === "open") return null;
  const { label, icon: Icon, style } = STATUS[status];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium", style)}>
      <Icon className="size-3" /> {label}
    </span>
  );
}

/** Open / Working on it / Resolved, as a segmented control. Patrol also resolves findings itself when their rule clears. */
export function StatusControl({ finding, onChange }: { finding: FindingJson; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  async function set(status: Status) {
    if (status === finding.status) return;
    setBusy(true);
    const response = await fetch(`/api/findings/${finding.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }) });
    setBusy(false);
    if (!response.ok) return toast.error((await response.json()).error ?? "Could not save");
    onChange();
  }
  return (
    <div className="inline-flex rounded-lg border bg-muted/40 p-0.5" role="radiogroup" aria-label="Status">
      {(Object.keys(STATUS) as Status[]).map((status) => {
        const { label, icon: Icon } = STATUS[status];
        const active = finding.status === status;
        return (
          <button
            key={status}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={busy}
            onClick={() => void set(status)}
            className={cn(
              "flex items-center gap-1 rounded-md px-2.5 py-1 text-xs transition-colors",
              active ? cn("bg-background font-medium shadow-sm", status === "resolved" && "text-emerald-700", status === "in_progress" && "text-amber-700") : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-3" /> {label}
          </button>
        );
      })}
    </div>
  );
}
