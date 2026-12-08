import type { ReactNode } from "react";
import { AppNav } from "@/components/app-nav";
import { TourButton } from "@/components/tour";

/**
 * The same header on every page: brand and the two places (Analyst, Patrol), anything page-specific
 * (`children` beside the nav, `actions` on the right), and the one Tour button, which tours the whole app.
 */
export function AppHeader({ children, actions }: { children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background px-3 sm:gap-4 sm:px-4">
      <AppNav />
      {children}
      <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-3">
        {actions}
        <TourButton />
      </div>
    </header>
  );
}
