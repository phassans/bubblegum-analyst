import type { ShareTargets } from "@bubblegum/core/delivery";

export type { ShareTargets };

export type ShareTargetJson = { kind: "destination"; destinationId: string } | { kind: "email"; to: string };

export async function shareAnswer(input: { messageId: string; title: string; body: string; target: ShareTargetJson }) {
  const response = await fetch("/api/share", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error((await response.json()).error ?? "Send failed");
}

const EMAIL_KEY = "analyst.lastEmail";
export const rememberedEmail = () => (typeof window === "undefined" ? "" : (localStorage.getItem(EMAIL_KEY) ?? ""));
export const rememberEmail = (email: string) => localStorage.setItem(EMAIL_KEY, email);
