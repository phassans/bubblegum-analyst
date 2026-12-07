import { AlertTriangle, Inbox, Loader2, Mail } from "lucide-react";
import { TeamsGlyph } from "@/components/chat/send-menu";
import { cn } from "@/lib/utils";

interface DeliveryBadgeProps {
  delivery: { kind: "web" | "teams" | "email"; label: string; status?: "delivered" | "failed" | "sending" };
  muted?: boolean;
  /** "Sent to Teams" rather than "Teams": for things that already went out. */
  past?: boolean;
}

/** Where a message goes (or went): web inbox, Teams or an email address, plus failure state. */
export function DeliveryBadge({ delivery, muted = false, past = false }: DeliveryBadgeProps) {
  const failed = delivery.status === "failed";
  const sending = delivery.status === "sending";
  const icon = failed ? (
    <AlertTriangle className="size-3" />
  ) : sending ? (
    <Loader2 className="size-3 animate-spin" />
  ) : delivery.kind === "teams" ? (
    <TeamsGlyph />
  ) : delivery.kind === "email" ? (
    <Mail className="size-3" />
  ) : (
    <Inbox className="size-3" />
  );
  const text = failed
    ? `Failed to send to ${delivery.label}`
    : sending
      ? `Sending to ${delivery.label}…`
      : past && delivery.kind !== "web"
        ? `${delivery.kind === "email" ? "Emailed to" : "Sent to"} ${delivery.label}`
        : delivery.label;

  return (
    <span
      className={cn("flex min-w-0 items-center gap-1 text-xs", failed ? "text-destructive" : "text-muted-foreground", muted && "opacity-70")}
      title={text}
    >
      {icon}
      <span className="truncate">{text}</span>
    </span>
  );
}
