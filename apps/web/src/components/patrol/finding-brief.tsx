"use client";

import { parseFindingBody } from "@bubblegum/core/goals/brief";
import { ArrowRight, ChevronRight, CircleDollarSign, Eye } from "lucide-react";
import { Markdown } from "@/components/chat/markdown";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

/**
 * A finding as a manager reads it: what is happening, why it matters, what to do, each on its own line;
 * the evidence folded underneath. Findings written before this format show as plain markdown.
 */
export function FindingBriefView({ body, compact = false }: { body: string; compact?: boolean }) {
  const brief = parseFindingBody(body);
  if (!brief) {
    return (
      <div className="text-sm">
        <Markdown>{body}</Markdown>
      </div>
    );
  }
  const rows = [
    { icon: Eye, label: "What's happening", text: brief.happening, strong: true },
    { icon: CircleDollarSign, label: "Why it matters", text: brief.matters, strong: false },
  ];
  return (
    <div className={cn("space-y-3", compact && "space-y-2")}>
      {rows.map(({ icon: Icon, label, text, strong }) => (
        <div key={label} className="flex gap-3">
          <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
            <p className={cn("leading-relaxed", compact ? "text-sm" : strong ? "text-[15px] font-medium" : "text-sm")}>{text}</p>
          </div>
        </div>
      ))}
      <div className={cn("flex gap-3 rounded-lg border border-primary/20 bg-primary/5", compact ? "px-3 py-2" : "px-3.5 py-3")}>
        <ArrowRight className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wide text-primary">What to do</p>
          <p className="text-sm leading-relaxed">{brief.action}</p>
        </div>
      </div>
      {brief.evidence.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger className="group flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
            The numbers behind it ({brief.evidence.length})
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-2 space-y-1.5 border-l pl-4 text-xs leading-relaxed text-muted-foreground">
              {brief.evidence.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
