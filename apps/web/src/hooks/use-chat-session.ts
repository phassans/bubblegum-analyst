"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { chatIdFromUrl, fetchChat, newChatId, writeChatIdToUrl, type ChatSnapshot } from "@/lib/chats";

export type ChatSession = { id: string; snapshot: ChatSnapshot | null };

/**
 * Which chat is open, and its saved messages. Starts from the URL; switching chats
 * loads from the server, which is the source of truth for history.
 */
export function useChatSession(onLoaded: (snapshot: ChatSnapshot) => void) {
  const [session, setSession] = useState<ChatSession | null>(null);

  const open = useCallback(
    async (id: string) => {
      writeChatIdToUrl(id);
      try {
        const snapshot = await fetchChat(id);
        setSession({ id, snapshot });
        onLoaded(snapshot);
      } catch {
        toast.error("Could not load that chat");
        setSession({ id: newChatId(), snapshot: null });
      }
    },
    [onLoaded],
  );

  const startNew = useCallback(() => {
    const id = newChatId();
    writeChatIdToUrl(id);
    setSession({ id, snapshot: null });
    return id;
  }, []);

  useEffect(() => {
    const fromUrl = chatIdFromUrl();
    const first = setTimeout(() => (fromUrl ? void open(fromUrl) : startNew()), 0);
    return () => clearTimeout(first);
    // Run once on mount: later navigation goes through open/startNew.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { session, open, startNew };
}
