"use client";

import { MessageSquare, Radar } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/", label: "Analyst", icon: MessageSquare, tagline: "Answers the questions you ask" },
  { href: "/patrol", label: "Patrol", icon: Radar, tagline: "Asks the questions you didn't" },
] as const;

/** Brand plus the two places in the app: the analyst workspace (chat) and patrol (agents that look for problems). */
export function AppNav({ className }: { className?: string }) {
  const pathname = usePathname();
  return (
    <div className={cn("flex min-w-0 items-center gap-2 sm:gap-3", className)}>
      <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary text-[11px] font-bold text-primary-foreground">B</span>
      <nav className="flex items-center gap-0.5 rounded-lg bg-muted p-0.5">
        {LINKS.map(({ href, label, icon: Icon, tagline }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              title={`${label}: ${tagline}`}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors sm:px-2.5",
                active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-3.5" />
              {label}
              <span className={cn("hidden font-normal xl:inline", active ? "text-muted-foreground" : "text-muted-foreground/70")}>· {tagline}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
