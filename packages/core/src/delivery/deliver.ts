import { eq } from "drizzle-orm";
import { db, notifications, type Destination, type Notification } from "../db";
import { teamsBot } from "../teams";
import { sendEmail } from "./email";

export interface OutboundMessage {
  title: string;
  /** Markdown. */
  body: string;
  /** Interactive version for Teams, as Adaptive Card JSON; other channels use the markdown body. */
  card?: Record<string, unknown>;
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
    if (message.card) {
      // Raw Adaptive Card: straight to the Teams adapter, which accepts card JSON (the Chat SDK layer does not).
      await teamsBot().getAdapter("teams").postChannelMessage(destination.address, { adaptiveCard: message.card, fallbackText: message.title });
      return;
    }
    await teamsBot().channel(destination.address).post({ markdown: `**${message.title}**\n\n${message.body}` });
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
