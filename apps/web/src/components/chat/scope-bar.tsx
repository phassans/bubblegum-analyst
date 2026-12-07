import { Database, Filter, X } from "lucide-react";
import { scopeLabel, type Scope } from "@/lib/scope";
import { cn } from "@/lib/utils";

/** Shows which files the next question will use; one click returns to all data. */
export function ScopeBar({ scope, total, onReset }: { scope: Scope; total: number; onReset: () => void }) {
  const focused = scope !== "all";
  const Icon = focused ? Filter : Database;
  return (
    <div
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs",
        focused ? "border-primary/30 bg-primary/5 text-primary" : "text-muted-foreground",
      )}
    >
      <Icon className="size-3" />
      {scopeLabel(scope, total)}
      {focused && (
        <button type="button" onClick={onReset} className="-mr-1 rounded-full p-0.5 hover:bg-primary/10" aria-label="Use all data">
          <X className="size-3" />
        </button>
      )}
    </div>
  );
}
