"use client";

import dynamic from "next/dynamic";

/**
 * The workspace is fully interactive and restores column widths from localStorage,
 * so it renders on the client only. This avoids a server/client layout mismatch.
 */
export const WorkspaceLoader = dynamic(() => import("./workspace").then((m) => m.Workspace), {
  ssr: false,
  loading: () => <div className="h-full bg-background" />,
});
