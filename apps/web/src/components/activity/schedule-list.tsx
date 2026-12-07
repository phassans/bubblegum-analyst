"use client";

import { AlertTriangle, CalendarClock, CheckCircle2, ChevronRight, Inbox, Mail, Play, Repeat, X } from "lucide-react";
import { toast } from "sonner";
import { TeamsGlyph } from "@/components/chat/send-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDateTime, timeAgo } from "@/lib/format";
import { SCHEDULE_KINDS } from "@/lib/schedule-kinds";
import type { ScheduleJson } from "@/lib/types";
import { cn } from "@/lib/utils";

type Action = "run" | "cancel" | "remove";

/** Active schedules first; finished one-offs (sent or failed) below, greyed out, in a collapsible "Done" group. */
export function ScheduleList({ schedules, onChange }: { schedules: ScheduleJson[]; onChange: () => void }) {
  if (schedules.length === 0) {
    return (
      <EmptyHint>
        Nothing scheduled yet. Try “every Monday at 9am send me vacancy by property” or “alert me if delinquency goes above 5%”.
      </EmptyHint>
    );
  }

  const active = schedules.filter((s) => s.status === "active");
  const done = schedules.filter((s) => s.status === "completed" || s.status === "failed");

  async function act(id: string, action: Action) {
    const response = await fetch(action === "run" ? `/api/schedules/${id}/trigger` : `/api/schedules/${id}`, {
      method: action === "run" ? "POST" : "DELETE",
    });
    if (!response.ok) toast.error((await response.json()).error ?? "Request failed");
    else toast.success({ run: "Running now: it will arrive in a few seconds", cancel: "Schedule cancelled", remove: "Removed" }[action]);
    onChange();
  }

  return (
    <div className="space-y-4">
      {active.length > 0 ? (
        <ul className="space-y-2">
          {active.map((s) => (
            <ScheduleCard key={s.id} schedule={s} onAction={(a) => void act(s.id, a)} />
          ))}
        </ul>
      ) : (
        <EmptyHint>No active schedules. Ask in chat to create one.</EmptyHint>
      )}

      {done.length > 0 && (
        <Collapsible defaultOpen={active.length === 0}>
          <CollapsibleTrigger className="group flex w-full items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground hover:text-foreground">
            <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
            Done
            <span className="rounded-full bg-muted px-1.5 text-[10px] tabular-nums">{done.length}</span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-2 space-y-2">
              {done.map((s) => (
                <ScheduleCard key={s.id} schedule={s} onAction={(a) => void act(s.id, a)} />
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

function ScheduleCard({ schedule: s, onAction }: { schedule: ScheduleJson; onAction: (action: Action) => void }) {
  const kind = SCHEDULE_KINDS[s.action.type];
  const done = s.status === "completed" || s.status === "failed";
  const failed = s.status === "failed";
  const recurring = s.cadence.type === "cron";

  return (
    <li className={cn("rounded-lg border p-3", done ? "bg-muted/40" : "bg-background")}>
      <div className="flex items-start gap-2.5">
        <span className={cn("mt-0.5 rounded-md p-1.5", done ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary")}>
          <kind.icon className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className={cn("text-[13px] leading-snug font-medium", done && "text-muted-foreground line-through decoration-muted-foreground/40")}>
            {s.title}
          </p>
          {!done && (
            <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              {recurring ? <Repeat className="size-3 shrink-0" /> : <CalendarClock className="size-3 shrink-0" />}
              <span className="truncate">{recurring ? s.cadenceLabel : "One-time"}</span>
            </p>
          )}
          <p className="mt-0.5 text-xs text-muted-foreground">
            {done
              ? `${failed ? "Tried" : "Ran"} ${s.lastRunAt ? `${timeAgo(s.lastRunAt)} · ${formatDateTime(s.lastRunAt)}` : ""}`
              : s.nextRunAt
                ? `Next ${formatDateTime(s.nextRunAt)}`
                : "Not scheduled"}
          </p>
          {s.lastError && (
            <p className="mt-1 flex items-start gap-1 text-xs text-destructive" title={s.lastError}>
              <AlertTriangle className="mt-px size-3 shrink-0" />
              <span className="line-clamp-2">{failed ? "" : "Last run failed: "}{friendlyError(s.lastError)}</span>
            </p>
          )}
        </div>
        {failed ? (
          <Badge variant="destructive" className="gap-1 font-normal">
            <AlertTriangle className="size-3" />
            Failed
          </Badge>
        ) : done ? (
          <Badge variant="secondary" className="gap-1 font-normal text-emerald-700">
            <CheckCircle2 className="size-3" />
            Done
          </Badge>
        ) : (
          s.action.type === "alert" && s.alertState === "firing" && <Badge variant="destructive">Firing</Badge>
        )}
      </div>

      <div className="mt-2.5 flex items-center gap-1.5 pl-9">
        <Badge variant="secondary" className={cn("font-normal", done && "opacity-70")}>{kind.label}</Badge>
        <DeliveryBadge delivery={s.delivery} muted={done} />
        <div className="ml-auto flex gap-0.5">
          {done ? (
            <IconAction label="Remove from list" onClick={() => onAction("remove")}>
              <X className="size-3.5" />
            </IconAction>
          ) : (
            <>
              <IconAction label="Run now" onClick={() => onAction("run")}>
                <Play className="size-3.5" />
              </IconAction>
              <IconAction label="Cancel schedule" onClick={() => onAction("cancel")}>
                <X className="size-3.5" />
              </IconAction>
            </>
          )}
        </div>
      </div>
    </li>
  );
}

/** Delivery errors carry provider detail; the first sentence is enough for a card (full text in the tooltip). */
function friendlyError(error: string): string {
  const message = error.replace(/^[A-Za-z]*Error:\s*/, "");
  return message.split(/(?<=\.)\s|\n/)[0] ?? message;
}

function DeliveryBadge({ delivery, muted }: { delivery: ScheduleJson["delivery"]; muted: boolean }) {
  const icon =
    delivery.kind === "teams" ? <TeamsGlyph /> : delivery.kind === "email" ? <Mail className="size-3" /> : <Inbox className="size-3" />;
  return (
    <span className={cn("flex min-w-0 items-center gap-1 text-xs text-muted-foreground", muted && "opacity-70")} title={`Delivers to ${delivery.label}`}>
      {icon}
      <span className="truncate">{delivery.label}</span>
    </span>
  );
}

function IconAction({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon" variant="ghost" className="size-7" onClick={onClick} aria-label={label}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function EmptyHint({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-dashed px-3 py-4 text-xs leading-relaxed text-muted-foreground">{children}</p>;
}
