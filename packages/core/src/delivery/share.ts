import { isEmailConfigured, isTeamsConfigured } from "../config";
import type { Notification } from "../db";
import { deliver } from "./deliver";
import { getDestination, teamsDestinations, upsertDestination } from "./destinations";
import { EmailNotConfiguredError, isValidEmail } from "./email";

/** Where an answer can be sent right now; drives the "Send" menu. */
export interface ShareTargets {
  teams: { id: string; label: string }[];
  /** True when Teams is configured but nobody has messaged the bot yet. */
  teamsNeedsHello: boolean;
  email: boolean;
}

export type ShareTarget = { kind: "destination"; destinationId: string } | { kind: "email"; to: string };

export async function shareTargets(): Promise<ShareTargets> {
  const teams = isTeamsConfigured() ? await teamsDestinations() : [];
  return {
    teams: teams.map((d) => ({ id: d.id, label: d.label })),
    teamsNeedsHello: isTeamsConfigured() && teams.length === 0,
    email: isEmailConfigured(),
  };
}

/** Send one chat answer somewhere else. Keyed by message and target, so a double click sends once. */
export async function shareMessage(input: {
  messageId: string;
  title: string;
  body: string;
  target: ShareTarget;
}): Promise<Notification> {
  const destination =
    input.target.kind === "email" ? await emailDestination(input.target.to) : await getDestination(input.target.destinationId);
  return deliver(destination, {
    title: input.title,
    body: input.body,
    idempotencyKey: `share:${input.messageId}:${destination.id}`,
  });
}

async function emailDestination(to: string) {
  if (!isEmailConfigured()) throw new EmailNotConfiguredError("Email is not set up.");
  const address = to.trim().toLowerCase();
  if (!isValidEmail(address)) throw new Error(`"${to}" is not a valid email address.`);
  return upsertDestination("email", address, address);
}
