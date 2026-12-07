import type { UIMessage } from "ai";

export interface ChatSummaryJson {
  id: string;
  title: string;
  updatedAt: string;
}

export interface ChatSnapshot {
  messages: UIMessage[];
  uploadIds: string[] | null;
  title: string | null;
}

export function newChatId(): string {
  return crypto.randomUUID();
}

/** The open chat lives in the URL (?c=<id>) so a refresh or a shared link reopens it. */
export function chatIdFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get("c");
}

export function writeChatIdToUrl(id: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set("c", id);
  window.history.replaceState(null, "", url);
}

export async function fetchChat(id: string): Promise<ChatSnapshot> {
  const response = await fetch(`/api/chats/${id}`, { cache: "no-store" });
  if (!response.ok) throw new Error("Could not load chat");
  return response.json();
}

export async function deleteChat(id: string): Promise<void> {
  const response = await fetch(`/api/chats/${id}`, { method: "DELETE" });
  if (!response.ok) throw new Error("Could not delete chat");
}
