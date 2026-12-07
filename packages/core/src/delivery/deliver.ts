import { eq } from "drizzle-orm";
import type { CardElement } from "chat";
import { db, notifications, type Destination, type Notification } from "../db";
import { teamsBot } from "../teams";
import { sendEmail } from "./email";

export interface OutboundMessage {
  title: string;
  /** Markdown. */
  body: string;
  /** Interactive version for Teams (buttons); other channels use the markdown body. */
  card?: CardElement;
  scheduleId?: string;
  goalId?: string;
  /** Same key, same message: retries never double-send. */
  idempotencyKey: string;
}

/** Sends to one kind of destination. The web inbox needs no push: the row is the message. */
type ChannelSender = (destination: Destination, message: OutboundMessage) => Promise<void>;

const senders: Record<Destination["kind"], ChannelSender> = {
  web: async () => {},
  teams: async (destination, message) => {
    await teamsBot()
      .channel(destination.address)
      .post(message.card ?? { markdown: `**${message.title}**\n\n${message.body}` });
  },
  email: async (destination, message) => {
    await sendEmail(destination.address, message.title, message.body);
  },
};

/**
 * Outbox-style delivery: record first, then push, then mark delivered.
 * A retry after a crash finds the row and only re-attempts the push if it never landed.
 */
export async function deliver(destination: Destination, message: OutboundMessage): Promise<Notification> {
  const [inserted] = await db()
    .insert(notifications)
    .values({
      destinationId: destination.id,
      scheduleId: message.scheduleId,
      goalId: message.goalId,
      idempotencyKey: message.idempotencyKey,
      title: message.title,
      body: message.body,
    })
    .onConflictDoNothing({ target: notifications.idempotencyKey })
    .returning();

  const row =
    inserted ?? (await db().query.notifications.findFirst({ where: eq(notifications.idempotencyKey, message.idempotencyKey) }));
  if (!row) throw new Error("Notification row missing after insert");
  if (row.deliveredAt) return row;

  try {
    await senders[destination.kind](destination, message);
  } catch (error) {
    await db().update(notifications).set({ error: String(error) }).where(eq(notifications.id, row.id));
    throw error;
  }
  const [delivered] = await db()
    .update(notifications)
    .set({ deliveredAt: new Date(), error: null })
    .where(eq(notifications.id, row.id))
    .returning();
  return delivered ?? row;
}
