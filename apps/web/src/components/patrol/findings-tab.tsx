"use client";

import {
  BellOff,
  CalendarX2,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  CircleDot,
  DoorOpen,
  MessagesSquare,
  MoreHorizontal,
  RotateCcw,
  Tag,
  ThumbsDown,
  ThumbsUp,
  Timer,
  TrendingUp,
  Undo2,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatDateTime } from "@/lib/format";
import { isWatchFinding, namesProperty } from "@bubblegum/core/goals/brief";
import { money } from "@/lib/goals";
import type { FindingJson, GoalJson } from "@/lib/types";
import { cn } from "@/lib/utils";

type View = "open" | "in_progress" | "resolved" | "dismissed";

const KIND: Record<FindingJson["kind"], { label: string; icon: LucideIcon }> = {
  vacancy: { label: "Vacancy", icon: DoorOpen },
  slow_turns: { label: "Slow turns", icon: Timer },
  delinquency: { label: "Delinquency", icon: Wallet },
  loss_to_lease: { label: "Loss to lease", icon: Tag },
  expense_spike: { label: "Expense spike", icon: TrendingUp },
  expirations: { label: "Expirations", icon: CalendarX2 },
  revenue: { label: "Revenue", icon: TrendingUp },
  other: { label: "Other", icon: CircleAlert },
};

const dismissed = (f: FindingJson) => f.status !== "resolved" && (f.feedback === "not_useful" || f.feedback === "snoozed");
const viewOf = (f: FindingJson): View => (f.status === "resolved" ? "resolved" : dismissed(f) ? "dismissed" : f.status === "in_progress" ? "in_progress" : "open");
const titleOf = (f: FindingJson) => (namesProperty(f.headline, f.property) ? f.headline : `${f.property}: ${f.headline}`);

/** Findings as a scannable list: one row each, largest first; the row opens the finding page, ⋯ acts on it. */
export function FindingsTab({
  highlight,
  findings,
  onChange,
}: {
  /** A finding opened from an old Teams link: its row is outlined. */
  highlight?: string | null;
  findings: FindingJson[] | undefined;
  goals?: GoalJson[] | undefined;
  onChange: () => void;
  onShowRun?: (goalId: string) => void;
}) {
  const counts = useMemo(() => {
    const c: Record<View, number> = { open: 0, in_progress: 0, resolved: 0, dismissed: 0 };
    for (const f of findings ?? []) c[viewOf(f)]++;
    return c;
  }, [findings]);
  // Until the user picks a filter, show the one holding a highlighted finding (an old Teams link), else Open.
  const [chosen, setView] = useState<View | null>(null);
  const highlighted = findings?.find((f) => f.id === highlight);
  const view: View = chosen ?? (highlighted ? viewOf(highlighted) : "open");
  const loaded = Boolean(findings);
  useEffect(() => {
    if (loaded && highlight) document.getElementById(`finding-${highlight}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [loaded, highlight]);

  if (!findings) return <ListSkeleton />;
  // "Open" includes the ones being worked on; every view is largest first.
  const rows = findings
    .filter((f) => (view === "open" ? viewOf(f) === "open" || viewOf(f) === "in_progress" : viewOf(f) === view))
    .sort((a, b) => b.impactUsdPerYear - a.impactUsdPerYear);
  const max = Math.max(1, ...rows.map((f) => f.impactUsdPerYear));
  const tabs: { id: View; label: string; n: number }[] = [
    { id: "open", label: "Open", n: counts.open + counts.in_progress },
    { id: "in_progress", label: "Working on it", n: counts.in_progress },
    { id: "resolved", label: "Resolved", n: counts.resolved },
    { id: "dismissed", label: "Dismissed", n: counts.dismissed },
  ];

  return (
    <div className="space-y-3">
      {highlight && !highlighted && (
        <p className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          The finding you opened is no longer in this list: a later run re-checked it, or it is more than 30 days old. Its history is on the Runs tab.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border bg-muted/40 p-0.5" role="tablist" aria-label="Filter findings">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={view === t.id}
              onClick={() => setView(t.id)}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-3 py-1 text-xs transition-colors",
                view === t.id ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
              <span className="tabular-nums text-muted-foreground">{t.n}</span>
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Largest first · last 30 days</p>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="hidden grid-cols-[minmax(0,1fr)_9rem_6.5rem_8rem_4.5rem] items-center gap-4 border-b bg-muted/30 px-4 py-2 text-[11px] font-medium text-muted-foreground md:grid">
          <span>Finding</span>
          <span className="text-right">Impact / year</span>
          <span>Confidence</span>
          <span>Status</span>
          <span />
        </div>
        {rows.length === 0 ? (
          <Empty view={view} />
        ) : (
          <ul className="divide-y">
            {rows.map((f) => (
              <Row key={f.id} finding={f} share={f.impactUsdPerYear / max} highlighted={f.id === highlight} onChange={onChange} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Row({ finding: f, share, highlighted, onChange }: { finding: FindingJson; share: number; highlighted: boolean; onChange: () => void }) {
  const router = useRouter();
  const href = `/patrol/findings/${f.id}`;
  const { label, icon: Icon } = KIND[f.kind] ?? KIND.other;
  const muted = f.status === "resolved" || dismissed(f);
  return (
    <li
      id={`finding-${f.id}`}
      className={cn(
        "group relative grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-4 py-3 transition-colors hover:bg-muted/40 md:grid-cols-[minmax(0,1fr)_9rem_6.5rem_8rem_4.5rem]",
        highlighted && "bg-primary/5 ring-1 ring-inset ring-primary/40",
      )}
      onClick={() => router.push(href)}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border bg-background", muted ? "text-muted-foreground" : "text-primary")}>
          <Icon className="size-4" />
        </span>
        <div className="min-w-0">
          <Link href={href} onClick={(e) => e.stopPropagation()} className={cn("line-clamp-2 text-sm font-medium leading-snug hover:underline", muted && "text-muted-foreground")}>
            {titleOf(f)}
          </Link>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {f.property} · {label} · found {formatDateTime(f.createdAt)}
            {f.feedback === "useful" && " · marked useful"}
          </p>
        </div>
      </div>

      <div className="text-right md:block">
        {f.impactUsdPerYear > 0 ? (
          <p className={cn("text-sm font-semibold tabular-nums", muted && "text-muted-foreground")}>{money(f.impactUsdPerYear)}</p>
        ) : (
          <p className="text-xs font-medium text-muted-foreground">{isWatchFinding(f) ? "Your watch" : "No $ figure"}</p>
        )}
        <div className="ml-auto mt-1 hidden h-1 w-24 overflow-hidden rounded-full bg-muted md:block">
          <div className={cn("h-full rounded-full", muted ? "bg-muted-foreground/30" : "bg-primary/70")} style={{ width: `${Math.max(6, share * 100)}%` }} />
        </div>
      </div>

      <div className="hidden md:block">
        <Confidence level={f.confidence} />
      </div>

      <div className="hidden md:block">
        <Status finding={f} />
      </div>

      <div className="col-start-2 row-start-1 flex items-center justify-end gap-1 md:col-start-auto md:row-start-auto" onClick={(e) => e.stopPropagation()}>
        <Actions finding={f} onChange={onChange} />
        <ChevronRight className="size-4 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-muted-foreground" />
      </div>
    </li>
  );
}

function Confidence({ level }: { level: FindingJson["confidence"] }) {
  const bars = { high: 3, medium: 2, low: 1 }[level];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs capitalize text-muted-foreground" title={`${level} confidence`}>
      <span className="flex items-end gap-0.5" aria-hidden>
        {[1, 2, 3].map((i) => (
          <span key={i} className={cn("w-1 rounded-sm", i <= bars ? "bg-foreground/60" : "bg-muted", ["h-1.5", "h-2.5", "h-3.5"][i - 1])} />
        ))}
      </span>
      {level}
    </span>
  );
}

function Status({ finding: f }: { finding: FindingJson }) {
  const [label, Icon, style] =
    f.status === "resolved"
      ? (["Resolved", CheckCircle2, "bg-emerald-50 text-emerald-700 border-emerald-200"] as const)
      : f.feedback === "not_useful"
        ? (["Not useful", ThumbsDown, "bg-muted text-muted-foreground"] as const)
        : f.feedback === "snoozed"
          ? (["Snoozed", BellOff, "bg-muted text-muted-foreground"] as const)
          : f.status === "in_progress"
            ? (["Working on it", Wrench, "bg-amber-50 text-amber-800 border-amber-200"] as const)
            : (["Open", CircleDot, "bg-primary/5 text-primary border-primary/20"] as const);
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium", style)}>
      <Icon className="size-3" /> {label}
    </span>
  );
}

/** Everything you can do to a finding without opening it. Not useful is the reject: patrol stops sending it. */
function Actions({ finding: f, onChange }: { finding: FindingJson; onChange: () => void }) {
  const router = useRouter();
  async function post(body: object, done: string) {
    const response = await fetch(`/api/findings/${f.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!response.ok) return toast.error((await response.json()).error ?? "Could not save");
    toast.success(done);
    onChange();
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" aria-label="Actions">
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onSelect={() => router.push(`/patrol/findings/${f.id}`)}>
          <MessagesSquare /> Open and ask about it
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">Status</DropdownMenuLabel>
        {f.status !== "in_progress" && f.status !== "resolved" && (
          <DropdownMenuItem onSelect={() => void post({ status: "in_progress" }, "Marked as working on it")}>
            <Wrench /> Working on it
          </DropdownMenuItem>
        )}
        {f.status !== "resolved" ? (
          <DropdownMenuItem onSelect={() => void post({ status: "resolved" }, "Marked resolved")}>
            <CheckCircle2 /> Mark resolved
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={() => void post({ status: "open" }, "Reopened")}>
            <RotateCcw /> Reopen
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">Feedback to patrol</DropdownMenuLabel>
        {f.feedback ? (
          <DropdownMenuItem onSelect={() => void post({ feedback: "clear" }, "Feedback cleared")}>
            <Undo2 /> Undo “{{ useful: "Useful", not_useful: "Not useful", snoozed: "Snoozed" }[f.feedback]}”
          </DropdownMenuItem>
        ) : (
          <>
            <DropdownMenuItem onSelect={() => void post({ feedback: "useful" }, "Thanks: patrol will keep looking for this")}>
              <ThumbsUp /> Useful
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void post({ feedback: "not_useful" }, "Dismissed: patrol won't send this again")}>
              <ThumbsDown /> Not useful (dismiss)
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void post({ feedback: "snoozed" }, "Snoozed for 30 days")}>
              <BellOff /> Snooze 30 days
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Empty({ view }: { view: View }) {
  const text = {
    open: ["Nothing needs attention", "Patrol scans the latest data daily and after each upload; only new, material problems appear here."],
    in_progress: ["Nothing in progress", "Mark a finding “Working on it” from its ⋯ menu or its page."],
    resolved: ["Nothing resolved yet", "Findings move here when you resolve them, or when patrol sees their rule stop firing."],
    dismissed: ["Nothing dismissed", "Findings you mark Not useful or snooze move here."],
  }[view];
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
        <CheckCircle2 className="size-5" />
      </span>
      <p className="mt-3 text-sm font-medium">{text[0]}</p>
      <p className="mt-1 max-w-sm text-xs text-muted-foreground">{text[1]}</p>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3 border-b px-4 py-4 last:border-0">
          <div className="size-8 animate-pulse rounded-lg bg-muted" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-2/3 animate-pulse rounded bg-muted" />
            <div className="h-2.5 w-1/3 animate-pulse rounded bg-muted" />
          </div>
          <div className="h-3 w-14 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}
