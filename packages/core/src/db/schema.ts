import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { UIMessage } from "ai";
import type { ColumnSpec, ReconciliationCheck, SourceFormat } from "../ingest/types";
import type { Cadence, ScheduleAction } from "../schedules/types";

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/** One row per uploaded file: what we understood and how we checked it. */
export const uploads = pgTable("uploads", {
  id: id(),
  fileName: text("file_name").notNull(),
  format: text("format").$type<SourceFormat>().notNull(),
  summary: text("summary").notNull(),
  notes: jsonb("notes").$type<string[]>().notNull(),
  reconciliation: jsonb("reconciliation").$type<ReconciliationCheck[]>().notNull(),
  sourceKey: text("source_key").notNull(),
  createdAt: createdAt(),
});

/** A slice of a queryable table, stored as one Parquet file. */
export const tablePartitions = pgTable(
  "table_partitions",
  {
    id: id(),
    tableName: text("table_name").notNull(),
    tableDescription: text("table_description").notNull(),
    columns: jsonb("columns").$type<ColumnSpec[]>().notNull(),
    partitionKey: text("partition_key").notNull(),
    storageKey: text("storage_key").notNull(),
    rowCount: integer("row_count").notNull(),
    uploadId: uuid("upload_id").references(() => uploads.id, { onDelete: "cascade" }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("table_partition_unique").on(t.tableName, t.partitionKey)],
);

/** Where a message can be delivered: the web inbox, a Teams conversation, or an email address. */
export const destinations = pgTable(
  "destinations",
  {
    id: id(),
    kind: text("kind").$type<"web" | "teams" | "email">().notNull(),
    /** "default" for the web inbox; the Chat SDK channel id for Teams; the address for email. */
    address: text("address").notNull(),
    label: text("label").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("destination_unique").on(t.kind, t.address)],
);

/** "failed": a one-off whose run failed after every retry. Recurring schedules stay active and record lastError. */
export type ScheduleStatus = "active" | "cancelled" | "completed" | "failed";

export const schedules = pgTable("schedules", {
  id: id(),
  destinationId: uuid("destination_id").references(() => destinations.id).notNull(),
  /** The conversation that created it (may differ from where it delivers, e.g. "email me"). Null: created outside chat. */
  ownerDestinationId: uuid("owner_destination_id").references(() => destinations.id),
  title: text("title").notNull(),
  cadence: jsonb("cadence").$type<Cadence>().notNull(),
  action: jsonb("action").$type<ScheduleAction>().notNull(),
  status: text("status").$type<ScheduleStatus>().notNull().default("active"),
  /** Why the last run failed after all retries (one-offs end up "failed"). Cleared by a successful run. */
  lastError: text("last_error"),
  /** Alert state machine: only notify on ok -> firing transitions. */
  alertState: text("alert_state").$type<"ok" | "firing">().notNull().default("ok"),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** Every message we send, whatever the channel: the web inbox and an audit log. */
export const notifications = pgTable("notifications", {
  id: id(),
  destinationId: uuid("destination_id").references(() => destinations.id).notNull(),
  scheduleId: uuid("schedule_id").references(() => schedules.id),
  /** Makes delivery idempotent when Temporal retries an activity. */
  idempotencyKey: text("idempotency_key").notNull().unique(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  error: text("error"),
  /** Hidden from the web inbox ("Clear"); the row stays as the delivery record. */
  dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** A web conversation. Teams conversations keep their memory in Chat SDK thread state. */
export const chats = pgTable("chats", {
  /** Client-generated, so a new chat has a stable id (and URL) before its first answer. */
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  /** File focus to restore when the chat is reopened; null = all data. */
  uploadIds: jsonb("upload_ids").$type<string[] | null>(),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One row per UI message, so long chats append instead of rewriting a blob. */
export const chatMessages = pgTable(
  "chat_messages",
  {
    id: text("id").primaryKey(),
    chatId: text("chat_id").references(() => chats.id, { onDelete: "cascade" }).notNull(),
    position: integer("position").notNull(),
    role: text("role").$type<UIMessage["role"]>().notNull(),
    message: jsonb("message").$type<UIMessage>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("chat_messages_by_chat").on(t.chatId, t.position)],
);

export type Upload = typeof uploads.$inferSelect;
export type TablePartitionRow = typeof tablePartitions.$inferSelect;
export type Destination = typeof destinations.$inferSelect;
export type Schedule = typeof schedules.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type Chat = typeof chats.$inferSelect;
