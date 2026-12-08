"use client";

import { MessageSquare, Radar } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/", label: "Analyst", icon: MessageSquare },
  { href: "/patrol", label: "Patrol", icon: Radar },
] as const;

/** Brand plus the two places in the app: the analyst workspace (chat) and patrol (agents that look for problems). */
export function AppNav({ className }: { className?: string }) {
  const pathname = usePathname();
  return (
    <div className={cn("flex min-w-0 items-center gap-3", className)}>
      <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary text-[11px] font-bold text-primary-foreground">B</span>
      <nav className="flex items-center gap-0.5 rounded-lg bg-muted p-0.5">
        {LINKS.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              data-tour={label === "Patrol" ? "patrol" : undefined}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-3.5" />
              {label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
