"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Fetch JSON now and every `intervalMs` while the tab is visible.
 * Small on purpose: three sidebar panels need "fresh enough", not a cache library.
 */
export function usePolling<T>(url: string, intervalMs: number) {
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<string | undefined>();

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(url, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? response.statusText);
      setData(body as T);
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [url]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [refresh, intervalMs]);

  return { data, error, refresh };
}
