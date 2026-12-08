"use client";

import { CircleHelp, Compass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { TourStep } from "@/components/tour";

/** How a finding is made, in order: code finds symptoms, AI explains and checks them, only what survives reaches you. */
const PIPELINE = [
  [
    "Rules scan the data",
    'Plain code, no AI: vacancy, delinquency, rent and expense rules, plus your own watches. They flag symptoms, e.g. "vacancy at Oak Ridge jumped".',
  ],
  [
    "A planner forms hypotheses",
    "It connects symptoms that share a cause (vacancy up and repair costs up at one property suggests slow unit turns) and skips what you already heard or dismissed.",
  ],
  [
    "Investigators test them",
    "Several analysts work in parallel, each proving or disproving one hypothesis with SQL over your files, and putting a dollar figure on it.",
  ],
  ["A critic re-checks", "A separate agent re-runs the numbers and rejects anything unsupported, already reported, or too small to matter."],
  [
    "You get what's new and material",
    "Findings worth acting on reach the inbox or Teams, with the evidence. Useful, Not useful and Snooze teach the next run.",
  ],
] as const;

export function WhatIsPatrolButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" onClick={onClick}>
      <CircleHelp className="size-3.5" />
      What is Patrol?
    </Button>
  );
}

export function WhatIsPatrolDialog({ open, onOpenChange, onTour }: { open: boolean; onOpenChange: (open: boolean) => void; onTour: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>What is Patrol?</DialogTitle>
          <DialogDescription className="text-[13px] leading-relaxed">
            The analyst answers when you ask. Patrol is the same analyst working when you don&rsquo;t: it goes through your data looking for costly problems, works
            out why they happen, checks its own work, and tells you only what is new and worth acting on.
          </DialogDescription>
        </DialogHeader>

        <section className="space-y-1.5">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">When it runs</h3>
          <ul className="list-disc space-y-1 pl-5 text-[13px]">
            <li>After you upload data, once uploads have been quiet for 2 minutes (so a batch of files is one run).</li>
            <li>Every morning at 7:00.</li>
            <li>Whenever you press Run patrol now, or say &ldquo;run patrol&rdquo; in the chat.</li>
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">How a finding is made</h3>
          <ol className="space-y-2.5">
            {PIPELINE.map(([title, body], i) => (
              <li key={title} className="flex gap-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
                  {i + 1}
                </span>
                <div>
                  <p className="text-[13px] font-medium">{title}</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Not just rent rolls</h3>
          <p className="text-[13px]">
            Ask the analyst to watch anything in your own spreadsheets, e.g. &ldquo;tell me when an item drops below its reorder level&rdquo; or &ldquo;flag any
            rep whose weekly revenue falls 40% below their average&rdquo;. It shows what the rule would flag today, saves it when you agree, and Patrol checks
            it on every run.
          </p>
        </section>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button
            onClick={() => {
              onOpenChange(false);
              onTour();
            }}
          >
            <Compass className="size-3.5" />
            Take the Patrol tour
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Tab = "findings" | "runs" | "rules";

/** The Patrol page tour: each step outlines its part of the page and opens the tab it describes. */
export function patrolSteps(setTab: (tab: Tab) => void, runPatrol: () => void): TourStep[] {
  return [
    {
      target: "patrol-intro",
      title: "Patrol works while you don't",
      body: "After every upload and each morning, agents check your data for costly problems, work out why, and check their own work. Only what is new and worth acting on reaches you, here and in the inbox or Teams.",
    },
    {
      target: "patrol-metrics",
      title: "What's at stake",
      body: "At stake adds up the yearly dollar impact of open findings. Resolved counts what was fixed in the last 30 days; Last run shows when Patrol last looked, and what the AI cost.",
    },
    {
      target: "patrol-tabs",
      title: "Findings",
      body: "Each finding says what is wrong, why, and what it costs, with the evidence and SQL behind it. Mark it Useful, Not useful or Snooze to teach the next run, or open it to ask the analyst about it.",
      onEnter: () => setTab("findings"),
    },
    {
      target: "patrol-tabs",
      title: "Runs, step by step",
      body: "Open any run to follow it: which rules fired, the planner's hypotheses, each investigator's queries and conclusion, the critic's verdict, and the model cost.",
      onEnter: () => setTab("runs"),
    },
    {
      target: "patrol-tabs",
      title: "Rules and your watches",
      body: 'Built-in rules for rent rolls and T12s (switch them off or change thresholds), and the watches you set up by chatting, marked From chat. Add your own from the chat: "tell me when…".',
      onEnter: () => setTab("rules"),
    },
    {
      target: "patrol-run",
      title: "Run it now",
      body: "Patrol runs by itself, but you can start a run any time. It takes a few minutes; you can watch it in Runs.",
      action: { kind: "call", run: runPatrol },
      actionLabel: "Run patrol now",
    },
  ];
}
