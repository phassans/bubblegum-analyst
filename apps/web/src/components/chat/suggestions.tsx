import { BarChart3, Bell, CalendarClock, Clock, Search, TrendingUp } from "lucide-react";

const SUGGESTIONS = [
  { icon: Search, text: "What's vacancy by property on the latest rent roll?" },
  { icon: TrendingUp, text: "Which units have been vacant more than 45 days, and what is it costing us?" },
  { icon: BarChart3, text: "Chart R&M by month for Maple Court" },
  { icon: Search, text: "Which leases renew in the next 60 days more than $150 below market?" },
  { icon: CalendarClock, text: "Every Monday at 9am, send me vacancy and delinquency by property" },
  { icon: Bell, text: "Alert me if any property's delinquency goes above 5%" },
  { icon: Clock, text: "Remind me in 2 minutes to call the Maple Court manager" },
] as const;

export function Suggestions({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {SUGGESTIONS.map(({ icon: Icon, text }) => (
        <button
          key={text}
          type="button"
          onClick={() => onPick(text)}
          className="flex items-start gap-2.5 rounded-lg border bg-background p-3 text-left text-[13px] leading-snug transition-colors hover:border-primary/40 hover:bg-primary/5"
        >
          <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
          {text}
        </button>
      ))}
    </div>
  );
}
