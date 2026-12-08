"use client";

import { ArrowLeft, ArrowRight, Compass, Play, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * One tour of the whole app, across pages: the analyst workspace, then Patrol. Each step outlines the part
 * of the screen it is about, moves to that page if needed, and may have a "Try it" that does the real thing
 * (asks a real question, opens the file picker, starts a patrol run). Pages react to the tour through window
 * events, so the tour needs no wiring into them beyond `data-tour` attributes. It opens by itself on the
 * first visit; the Tour button in the header starts it again.
 */

/** Ask the workspace chat something, or open its file picker; the chat panel listens for these. */
export const TOUR_ASK = "bubblegum:ask";
export const TOUR_ATTACH = "bubblegum:attach";
/** Switch the Patrol page's tab (detail: "findings" | "runs" | "rules"), or start a patrol run. */
export const TOUR_PATROL_TAB = "bubblegum:patrol-tab";
export const TOUR_RUN_PATROL = "bubblegum:run-patrol";
/** Sent with each step's target, so a page that hides parts of itself (the workspace on a phone) can show it. */
export const TOUR_TARGET = "bubblegum:tour-target";

type Section = "Analyst" | "Patrol";

interface TourStep {
  section: Section;
  page: "/" | "/patrol";
  /** The `data-tour` element to outline. */
  target: string;
  title: string;
  body: string;
  /** A "Try it" button: sends this event (with detail). */
  action?: { label: string; event: string; detail?: string };
  /** An event sent when the step is shown, e.g. to switch to the tab it describes. */
  enter?: { event: string; detail?: string };
}

const STEPS: TourStep[] = [
  {
    section: "Analyst",
    page: "/",
    target: "data",
    title: "Your data",
    body: "Every spreadsheet you load is listed here: rent rolls and T12s grouped by property, anything else under Other files. Ticking files is optional. The analyst finds the right tables by itself and shows which files each answer came from.",
    action: { label: "Ask what's loaded", event: TOUR_ASK, detail: "What data do I have, and what kinds of questions can you answer about it?" },
  },
  {
    section: "Analyst",
    page: "/",
    target: "chat",
    title: "Ask anything",
    body: "Ask in plain English. Every number is computed with SQL over the full data, never guessed: open a Query step to see the SQL, and the chips under the answer show which files it read.",
    action: { label: "Ask about vacancy", event: TOUR_ASK, detail: "What's vacancy by property, and which property should I worry about?" },
  },
  {
    section: "Analyst",
    page: "/",
    target: "composer",
    title: "Attach a spreadsheet",
    body: "Click the paperclip or drop a file on the chat: Excel, CSV or OpenDocument, messy is fine. It is added to your data and the analyst gives you a first look. In Teams, attach it in the bot chat.",
    action: { label: "Choose a file", event: TOUR_ATTACH },
  },
  {
    section: "Analyst",
    page: "/",
    target: "activity",
    title: "Messages on a schedule",
    body: "Ask for a reminder, a recurring report or an alert: the analyst previews it and asks before saving. Deliveries arrive in the inbox here, in Teams or by email.",
    action: { label: "Set a 2-minute reminder", event: TOUR_ASK, detail: "Remind me in 2 minutes to check Maple Court's vacancy." },
  },
  {
    section: "Patrol",
    page: "/patrol",
    target: "patrol-intro",
    title: "The questions you didn't ask",
    body: "The Analyst answers the questions you ask; Patrol is the same analyst working when you aren't. After every upload and each morning it looks for costly problems, works out why, checks its own work, and tells you only what is new and worth acting on.",
  },
  {
    section: "Patrol",
    page: "/patrol",
    target: "patrol-metrics",
    title: "What's at stake",
    body: "At stake adds up the yearly dollar impact of open findings. Resolved counts what was fixed in the last 30 days; Last run shows when Patrol last looked and what the AI cost.",
  },
  {
    section: "Patrol",
    page: "/patrol",
    target: "patrol-tabs",
    title: "Findings",
    body: "Each finding says what is wrong, why, and what it costs, with the evidence and SQL behind it. Mark it Useful, Not useful or Snooze to teach the next run, or open it to ask the analyst about it.",
    enter: { event: TOUR_PATROL_TAB, detail: "findings" },
  },
  {
    section: "Patrol",
    page: "/patrol",
    target: "patrol-tabs",
    title: "Runs, step by step",
    body: "Open any run to follow it: which rules fired, the planner's hypotheses, each investigator's queries and conclusion, the critic's verdict, and the model cost.",
    enter: { event: TOUR_PATROL_TAB, detail: "runs" },
  },
  {
    section: "Patrol",
    page: "/patrol",
    target: "patrol-tabs",
    title: "Rules and your watches",
    body: 'Built-in rules for rent rolls and T12s (switch them off or change thresholds), and watches you set up by chatting, marked From chat. Ask the analyst "tell me when an item drops below its reorder level" to add one.',
    enter: { event: TOUR_PATROL_TAB, detail: "rules" },
  },
  {
    section: "Patrol",
    page: "/patrol",
    target: "patrol-run",
    title: "Run it now",
    body: "Patrol runs by itself, but you can start a run any time. It takes a few minutes; follow it in Runs. What is Patrol? explains it all on one screen.",
    action: { label: "Run patrol now", event: TOUR_RUN_PATROL },
  },
];

const SEEN_KEY = "bubblegum-tour-seen";

type Start = (section?: Section) => void;
const TourContext = createContext<Start>(() => undefined);

/** Start the tour at the first step of a section (default: the current page's). */
export const useTourStart = () => useContext(TourContext);

const sectionOf = (pathname: string): Section | undefined => (pathname === "/" ? "Analyst" : pathname === "/patrol" ? "Patrol" : undefined);
const firstOf = (section: Section) => STEPS.findIndex((s) => s.section === section);

export function TourProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [index, setIndex] = useState<number | null>(null);

  const start = useCallback<Start>((section) => setIndex(firstOf(section ?? sectionOf(window.location.pathname) ?? "Analyst")), []);

  // First visit: open by itself on a page the tour covers.
  useEffect(() => {
    if (window.localStorage.getItem(SEEN_KEY)) return;
    const section = sectionOf(window.location.pathname);
    if (!section) return;
    const timer = window.setTimeout(() => setIndex(firstOf(section)), 700);
    return () => window.clearTimeout(timer);
  }, []);

  const close = useCallback(() => {
    window.localStorage.setItem(SEEN_KEY, "1");
    setIndex(null);
  }, []);

  return (
    <TourContext.Provider value={start}>
      {children}
      {index !== null && <TourPanel index={index} onIndex={setIndex} onClose={close} pathname={pathname} />}
    </TourContext.Provider>
  );
}

export function TourButton() {
  const start = useTourStart();
  return (
    <Button variant="ghost" size="sm" className="gap-1.5 px-2 text-muted-foreground sm:px-3" onClick={() => start()} aria-label="Tour">
      <Compass className="size-3.5" />
      <span className="hidden sm:inline">Tour</span>
    </Button>
  );
}

function TourPanel({ index, onIndex, onClose, pathname }: { index: number; onIndex: (index: number) => void; onClose: () => void; pathname: string }) {
  const router = useRouter();
  const step = STEPS[index]!;
  const last = index === STEPS.length - 1;
  const onPage = pathname === step.page;

  // Go to the step's page if needed.
  useEffect(() => {
    if (!onPage) router.push(step.page);
  }, [onPage, router, step.page]);

  // Once on the page: send the step's enter event and outline its element (the page may still be loading).
  useEffect(() => {
    if (!onPage) return;
    window.dispatchEvent(new CustomEvent(TOUR_TARGET, { detail: step.target }));
    let element: HTMLElement | null = null;
    let tries = 0;
    const timer = window.setInterval(() => {
      element = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
      if (element || ++tries > 40) {
        window.clearInterval(timer);
        if (step.enter) window.dispatchEvent(new CustomEvent(step.enter.event, { detail: step.enter.detail }));
        element?.classList.add("tour-highlight");
      }
    }, 100);
    return () => {
      window.clearInterval(timer);
      element?.classList.remove("tour-highlight");
    };
  }, [onPage, step]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function tryIt() {
    if (!step.action) return;
    window.dispatchEvent(new CustomEvent(step.action.event, { detail: step.action.detail }));
    if (!last && step.action.event !== TOUR_ATTACH) onIndex(index + 1);
  }

  const next = STEPS[index + 1];
  return (
    <div
      role="dialog"
      aria-label="Tour"
      className="fixed bottom-24 left-1/2 z-50 w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 rounded-xl border bg-card p-4 shadow-xl"
    >
      <div className="flex items-center gap-2">
        <span className="flex size-6 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">{index + 1}</span>
        <p className="text-sm font-semibold">{step.title}</p>
        <span className="ml-auto shrink-0 text-xs whitespace-nowrap text-muted-foreground">
          {step.section} · {index + 1} of {STEPS.length}
        </span>
        <button type="button" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close tour">
          <X className="size-3.5" />
        </button>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{step.body}</p>
      <div className="mt-3 flex items-center gap-2">
        {step.action && (
          <Button size="sm" className="h-8 gap-1.5" onClick={tryIt} disabled={!onPage}>
            <Play className="size-3" />
            {step.action.label}
          </Button>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => onIndex(index - 1)} disabled={index === 0} aria-label="Previous step">
            <ArrowLeft className="size-3.5" />
          </Button>
          {last || !next ? (
            <Button variant="outline" size="sm" className="h-8" onClick={onClose}>
              Done
            </Button>
          ) : (
            <Button variant="outline" size="sm" className="h-8 gap-1" onClick={() => onIndex(index + 1)}>
              {next.section !== step.section ? `On to ${next.section}` : "Next"}
              <ArrowRight className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
      <div className="mt-3 flex gap-1">
        {STEPS.map((s, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onIndex(i)}
            className={cn(
              "h-1 flex-1 rounded-full transition-colors",
              i === index ? "bg-primary" : i < index ? "bg-primary/35" : "bg-muted hover:bg-muted-foreground/30",
              i > 0 && STEPS[i - 1]!.section !== s.section && "ml-1.5",
            )}
            aria-label={`Step ${i + 1}: ${s.title}`}
          />
        ))}
      </div>
    </div>
  );
}
