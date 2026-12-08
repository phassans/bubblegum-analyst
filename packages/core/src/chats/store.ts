import type { UIMessage } from "ai";
import { parseAttachmentNotes } from "../catalog/attachment-note";
import { asc, desc, eq, sql } from "drizzle-orm";
import { chatMessages, chats, db, type Chat } from "../db";

const TITLE_LENGTH = 60;

export interface ChatSummary {
  id: string;
  title: string;
  updatedAt: Date;
}

/**
 * Persistence for web conversations. The server is the source of truth: the browser
 * sends only the newest message, and the full history is loaded from here.
 */
export const chatStore = {
  async list(limit = 50): Promise<ChatSummary[]> {
    return db()
      .select({ id: chats.id, title: chats.title, updatedAt: chats.updatedAt })
      .from(chats)
      .orderBy(desc(chats.updatedAt))
      .limit(limit);
  },

  async get(id: string): Promise<{ chat: Chat; messages: UIMessage[] } | undefined> {
    const chat = await db().query.chats.findFirst({ where: eq(chats.id, id) });
    if (!chat) return undefined;
    const rows = await db().select().from(chatMessages).where(eq(chatMessages.chatId, id)).orderBy(asc(chatMessages.position));
    return { chat, messages: rows.map((r) => r.message) };
  },

  async messages(id: string): Promise<UIMessage[]> {
    return (await this.get(id))?.messages ?? [];
  },

  /**
   * Upsert the chat and every message by id. Positions follow array order, so an
   * edited or regenerated tail simply overwrites; nothing is duplicated.
   */
  async save(id: string, messages: UIMessage[], uploadIds: string[] | null): Promise<void> {
    await db().transaction(async (tx) => {
      await tx
        .insert(chats)
        .values({ id, title: titleFrom(messages), uploadIds })
        .onConflictDoUpdate({ target: chats.id, set: { uploadIds, updatedAt: new Date() } });
      if (messages.length === 0) return;
      await tx
        .insert(chatMessages)
        .values(messages.map((message, position) => ({ id: message.id, chatId: id, position, role: message.role, message })))
        .onConflictDoUpdate({
          target: chatMessages.id,
          set: { position: sql`excluded.position`, message: sql`excluded.message` },
        });
    });
  },

  async rename(id: string, title: string): Promise<void> {
    await db().update(chats).set({ title: title.slice(0, TITLE_LENGTH) }).where(eq(chats.id, id));
  },

  async remove(id: string): Promise<void> {
    await db().delete(chats).where(eq(chats.id, id));
  },
};

/** The first question, trimmed: instant and free, unlike asking a model for a title. */
function titleFrom(messages: UIMessage[]): string {
  const first = messages.find((m) => m.role === "user");
  // Attachment lines are not the question: title by the question, else by the attached file names.
  const { attachments, rest } = parseAttachmentNotes(first?.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n") ?? "");
  const text = (rest || attachments.map((a) => a.fileName).join(", ")).replace(/\s+/g, " ").trim();
  if (!text) return "New chat";
  return text.length > TITLE_LENGTH ? `${text.slice(0, TITLE_LENGTH - 1)}…` : text;
}
