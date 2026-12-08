"use client";

import { useSyncExternalStore } from "react";

/**
 * Phones and narrow windows (below Tailwind's `md`) get one pane at a time instead of side by side.
 * Decided once per page load, not on every resize: switching layouts rebuilds the chat, which would cut
 * off an answer mid-stream when a phone is turned sideways. `null` until known (the server cannot tell),
 * so a phone never mounts the desktop layout first.
 */
const QUERY = "(max-width: 767px)";
let decided: boolean | undefined;

const subscribe = () => () => undefined;

export function useIsMobile(): boolean | null {
  return useSyncExternalStore(
    subscribe,
    () => (decided ??= window.matchMedia(QUERY).matches),
    () => null,
  );
}
