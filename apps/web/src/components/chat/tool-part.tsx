"use client";

import { CalendarCheck, ChevronRight, Database, Loader2, TriangleAlert } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ChartView, type ChartSpec } from "./chart-view";
import { ResultTable } from "./result-table";

/** The subset of an AI SDK tool UI part we render. */
export interface ToolPartLike {
  type: string;
  state: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
}

type Output = Record<string, unknown> & { error?: string };

/**
 * Every tool call is visible: analysts trust numbers they can audit,
 * so the SQL behind each answer is one click away.
 */
export function ToolPart({ part }: { part: ToolPartLike }) {
  const name = part.type.replace(/^tool-/, "");
  const input = (part.input ?? {}) as Record<string, unknown>;
  const output = part.output as Output | undefined;
  const running = part.state === "input-streaming" || part.state === "input-available";
  const failed = part.state === "output-error" || Boolean(output?.error);

  if (name === "make_chart" && output && !output.error) return <ChartView spec={output as unknown as ChartSpec} />;
  if (name === "create_schedule" && output && !output.error) return <ScheduleCreated output={output} />;

  const label = TOOL_LABELS[name] ?? name;
  const detail = typeof input.purpose === "string" ? input.purpose : typeof input.query === "string" ? `“${input.query}”` : undefined;

  return (
    <Collapsible className="rounded-md border bg-background text-xs">
      <CollapsibleTrigger className="group flex w-full items-center gap-2 px-3 py-2 text-left">
        {running ? (
          <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
        ) : failed ? (
          <TriangleAlert className="size-3.5 text-amber-600" />
        ) : (
          <Database className="size-3.5 text-muted-foreground" />
        )}
        <span className="font-medium">{label}</span>
        {detail && <span className="truncate text-muted-foreground">· {detail}</span>}
        <ChevronRight className="ml-auto size-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-2 border-t px-3 py-2">
        {typeof input.sql === "string" && (
          <pre className="overflow-x-auto rounded bg-muted p-2 font-mono text-[11px] leading-relaxed">{input.sql}</pre>
        )}
        {failed && <p className="text-amber-700">{output?.error ?? part.errorText}</p>}
        {name === "run_sql" && output && !output.error && (
          <ResultTable
            columns={output.columns as string[]}
            rows={output.rows as Record<string, unknown>[]}
            rowCount={output.rowCount as number}
          />
        )}
        {name !== "run_sql" && output && !output.error && (
          <pre className="max-h-48 overflow-auto font-mono text-[11px] text-muted-foreground">{JSON.stringify(output, null, 2)}</pre>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function ScheduleCreated({ output }: { output: Output }) {
  return (
    <div className="flex items-start gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs">
      <CalendarCheck className="mt-0.5 size-4 text-emerald-700" />
      <div>
        <p className="font-medium text-emerald-900">Scheduled: {String(output.title)}</p>
        <p className="text-emerald-800">
          Next run {String(output.nextRun ?? "soon")} · delivers to {String(output.deliversTo)}
        </p>
      </div>
    </div>
  );
}

const TOOL_LABELS: Record<string, string> = {
  describe_data: "Reading the data catalog",
  find_tables: "Finding the right tables",
  run_sql: "Query",
  make_chart: "Chart",
  create_schedule: "Creating schedule",
  list_schedules: "Listing schedules",
  cancel_schedule: "Cancelling schedule",
  start_task: "Handing off to background analysts",
  task_status: "Checking background tasks",
  cancel_task: "Cancelling task",
  run_patrol: "Starting patrol",
};
