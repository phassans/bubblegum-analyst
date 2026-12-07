import { Button } from "@/components/ui/button";

const SUGGESTIONS = [
  "What's vacancy by property on the latest rent roll?",
  "Which units have been vacant more than 45 days, and why might that be?",
  "Chart R&M by month for Maple Court",
  "Every Monday at 9am, send me vacancy and delinquency by property",
  "Remind me in 2 minutes to call the Maple Court manager",
];

export function Suggestions({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {SUGGESTIONS.map((s) => (
        <Button key={s} variant="outline" size="sm" className="h-auto whitespace-normal py-1.5 text-left text-xs font-normal" onClick={() => onPick(s)}>
          {s}
        </Button>
      ))}
    </div>
  );
}
