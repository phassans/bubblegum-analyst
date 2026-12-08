"use client";

import { ArrowLeft, ArrowRight, Compass, Play, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * A five-step tour of the workspace. Each step outlines the part of the screen it is about and has a
 * "Try it" that does the real thing (sends a real question, opens the file picker, opens Patrol), so
 * the tour shows the working app rather than a mock-up. Opens by itself on the first visit.
 */

/** Ask the workspace chat something, or open its file picker; the chat panel listens for these. */
export const TOUR_ASK = "bubblegum:ask";
export const TOUR_ATTACH = "bubblegum:attach";

type Action = { kind: "ask"; prompt: string } | { kind: "attach" } | { kind: "open"; href: string } | { kind: "call"; run: () => void };

export interface TourStep {
  /** The `data-tour` element to outline. */
  target: string;
  title: string;
  body: string;
  action?: Action;
  actionLabel?: string;
  /** Runs when the step is shown, e.g. to switch to the tab it describes. */
  onEnter?: () => void;
}

export const WORKSPACE_STEPS: TourStep[] = [
  {
    target: "data",
    title: "Your data",
    body: "Every spreadsheet you load is listed here: rent rolls and T12s are grouped by property, anything else under Other files. Ticking files is optional. The analyst finds the right tables by itself and shows which files each answer came from.",
    action: { kind: "ask", prompt: "What data do I have, and what kinds of questions can you answer about it?" },
    actionLabel: "Ask what's loaded",
  },
  {
    target: "chat",
    title: "Ask anything",
    body: "Ask in plain English. Every number is computed with SQL over the full data, never guessed: open a Query step to see the SQL, and the chips under the answer show which files it read.",
    action: { kind: "ask", prompt: "What's vacancy by property, and which property should I worry about?" },
    actionLabel: "Ask about vacancy",
  },
  {
    target: "composer",
    title: "Attach a spreadsheet",
    body: "Click the paperclip or drop a file on the chat: Excel, CSV or OpenDocument, messy is fine. It is added to your data, and the analyst gives you a first look. In Teams, attach it in the bot chat.",
    action: { kind: "attach" },
    actionLabel: "Choose a file",
  },
  {
    target: "activity",
    title: "Messages on a schedule",
    body: "Ask for a reminder, a recurring report or an alert: the analyst previews it and asks before saving. Deliveries go to the inbox here, to Teams or to email.",
    action: { kind: "ask", prompt: "Remind me in 2 minutes to check Maple Court's vacancy." },
    actionLabel: "Set a 2-minute reminder",
  },
  {
    target: "patrol",
    title: "Patrol and watches",
    body: 'Agents check your data on every upload and each morning: rules flag symptoms, analysts investigate, a critic re-checks every number, and only real findings reach you. Ask the analyst to watch anything in your own spreadsheets, e.g. "tell me when an item drops below its reorder level".',
    action: { kind: "open", href: "/patrol" },
    actionLabel: "Open Patrol",
  },
];

export function TourButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs text-muted-foreground" onClick={onClick}>
      <Compass className="size-3.5" />
      Tour
    </Button>
  );
}

/** Whether to show a tour, opening it by itself the first time this browser sees the page. */
export function useTour(name = "workspace") {
  const key = name === "workspace" ? "bubblegum-tour-seen" : `bubblegum-tour-${name}-seen`;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (window.localStorage.getItem(key)) return;
    const timer = window.setTimeout(() => setOpen(true), 600);
    return () => window.clearTimeout(timer);
  }, [key]);
  const close = () => {
    window.localStorage.setItem(key, "1");
    setOpen(false);
  };
  return { open, show: () => setOpen(true), close };
}

export function TourPanel({ onClose, steps = WORKSPACE_STEPS }: { onClose: () => void; steps?: TourStep[] }) {
  const [index, setIndex] = useState(0);
  const router = useRouter();
  const step = steps[index]!;
  const last = index === steps.length - 1;

  // Once per step shown (not on every re-render, so the user can still click around meanwhile).
  const onEnter = useRef(step.onEnter);
  useEffect(() => {
    onEnter.current = step.onEnter;
  });
  useEffect(() => {
    onEnter.current?.();
  }, [index]);

  // Outline the part of the screen this step is about.
  useEffect(() => {
    const element = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    if (!element) return;
    element.classList.add("tour-highlight");
    return () => element.classList.remove("tour-highlight");
  }, [step.target]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function tryIt() {
    const action = step.action;
    if (!action) return;
    if (action.kind === "call") action.run();
    else if (action.kind === "ask") window.dispatchEvent(new CustomEvent(TOUR_ASK, { detail: action.prompt }));
    else if (action.kind === "attach") window.dispatchEvent(new CustomEvent(TOUR_ATTACH));
    else {
      onClose();
      router.push(action.href);
      return;
    }
    if (!last) setIndex(index + 1);
  }

  return (
    <div
      role="dialog"
      aria-label="Tour"
      className="fixed bottom-24 left-1/2 z-50 w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 rounded-xl border bg-card p-4 shadow-xl"
    >
      <div className="flex items-center gap-2">
        <span className="flex size-6 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">{index + 1}</span>
        <p className="text-sm font-semibold">{step.title}</p>
        <span className="ml-auto text-xs text-muted-foreground">
          {index + 1} of {steps.length}
        </span>
        <button type="button" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close tour">
          <X className="size-3.5" />
        </button>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{step.body}</p>
      <div className="mt-3 flex items-center gap-2">
        {step.action && (
          <Button size="sm" className="h-8 gap-1.5" onClick={tryIt}>
            <Play className="size-3" />
            {step.actionLabel}
          </Button>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => setIndex(index - 1)} disabled={index === 0} aria-label="Previous step">
            <ArrowLeft className="size-3.5" />
          </Button>
          {last ? (
            <Button variant="outline" size="sm" className="h-8" onClick={onClose}>
              Done
            </Button>
          ) : (
            <Button variant="outline" size="sm" className="h-8 gap-1" onClick={() => setIndex(index + 1)}>
              Next
              <ArrowRight className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
      <div className="mt-3 flex gap-1">
        {steps.map((s, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setIndex(i)}
            className={cn(
              "h-1 flex-1 rounded-full transition-colors",
              i === index ? "bg-primary" : i < index ? "bg-primary/35" : "bg-muted hover:bg-muted-foreground/30",
            )}
            aria-label={`Step ${i + 1}: ${s.title}`}
          />
        ))}
      </div>
    </div>
  );
}
