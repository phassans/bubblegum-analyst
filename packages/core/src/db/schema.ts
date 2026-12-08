import { sql } from "drizzle-orm";
import { boolean, doublePrecision, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { UIMessage } from "ai";
import type { ColumnSpec, ReconciliationCheck, SourceFormat } from "../ingest/types";
import type { Cadence, ScheduleAction } from "../schedules/types";
import type { GoalEventDetail, GoalKind, GoalStatus, FindingVerdict, FindingFeedback, FindingStatus, Investigation, ResolvedBy } from "../goals/types";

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

/**
 * A goal for the long-running agent engine. "patrol": the standing goal (find risks and
 * inefficiencies and push what matters). "task": a one-time goal handed off from chat.
 */
export const goals = pgTable(
  "goals",
  {
    id: id(),
    kind: text("kind").$type<GoalKind>().notNull(),
    title: text("title").notNull(),
    /** What to achieve, in plain words. */
    goal: text("goal").notNull(),
    status: text("status").$type<GoalStatus>().notNull().default("queued"),
    destinationId: uuid("destination_id").references(() => destinations.id).notNull(),
    /** The conversation that asked for it (tasks). */
    ownerDestinationId: uuid("owner_destination_id").references(() => destinations.id),
    /** Final report (tasks) or digest (patrol), as delivered. */
    result: text("result"),
    error: text("error"),
    /** Model spend so far, from AI Gateway's per-call cost. */
    costUsd: doublePrecision("cost_usd").notNull().default(0),
    createdAt: createdAt(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /** Set by automatic triggers: a retried start finds the goal it already created instead of making another. */
    triggerKey: text("trigger_key"),
  },
  (t) => [
    uniqueIndex("goals_trigger_key").on(t.triggerKey),
    // One patrol at a time, enforced by the database: concurrent triggers cannot both insert.
    uniqueIndex("goals_one_active_patrol").on(t.kind).where(sql`kind = 'patrol' and status in ('queued', 'running')`),
  ],
);

/** Progress log for a goal: what each role did, shown live in the web UI. */
export const goalEvents = pgTable(
  "goal_events",
  {
    id: id(),
    goalId: uuid("goal_id").references(() => goals.id, { onDelete: "cascade" }).notNull(),
    detail: jsonb("detail").$type<GoalEventDetail>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("goal_events_by_goal").on(t.goalId, t.createdAt)],
);

/** A patrol finding after the critic: what was found, its dollar impact, and what users said about it. */
export const findings = pgTable(
  "findings",
  {
    id: id(),
    goalId: uuid("goal_id").references(() => goals.id, { onDelete: "cascade" }).notNull(),
    /** kind|property|subject: how "have we told them this already?" is answered. */
    fingerprint: text("fingerprint").notNull(),
    /** Every scanner signal the finding explains: a later finding overlapping any of them is not news. */
    signalKeys: jsonb("signal_keys").$type<string[]>().notNull().default([]),
    /** The investigation behind the finding (evidence, SQL, hypothesis), for the finding page. Null on findings saved before it was kept. */
    investigation: jsonb("investigation").$type<Investigation>(),
    kind: text("kind").notNull(),
    property: text("property").notNull(),
    headline: text("headline").notNull(),
    /** Markdown: evidence, numbers and what to do. */
    body: text("body").notNull(),
    impactUsdPerYear: doublePrecision("impact_usd_per_year").notNull(),
    confidence: text("confidence").$type<"high" | "medium" | "low">().notNull(),
    verdict: text("verdict").$type<FindingVerdict>().notNull(),
    /** Why the critic rejected or suppressed it. */
    verdictReason: text("verdict_reason"),
    feedback: text("feedback").$type<FindingFeedback>(),
    snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    status: text("status").$type<FindingStatus>().notNull().default("open"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: text("resolved_by").$type<ResolvedBy>(),
    /** One line: "Marked resolved by you", or what patrol saw ("Vacancy back within the rule as of 2026-12-31"). */
    resolution: text("resolution"),
    /** The patrol run that saw the rule stop firing: that run's message announces it, once. */
    resolvedInGoalId: uuid("resolved_in_goal_id"),
    createdAt: createdAt(),
  },
  (t) => [index("findings_by_fingerprint").on(t.fingerprint, t.createdAt), uniqueIndex("findings_goal_fingerprint").on(t.goalId, t.fingerprint)],
);

/**
 * Patrol rules changed in the web app, on top of the reviewed YAML defaults in packages/core/rules:
 * an override of a default rule (on/off, thresholds) or a whole custom rule built from an existing metric.
 */
export const ruleSettings = pgTable("rule_settings", {
  name: text("name").primaryKey(),
  custom: boolean("custom").notNull().default(false),
  /** Custom: the full rule. Default: only the fields that differ (enabled, when, severity). */
  definition: jsonb("definition").$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Every message we send, whatever the channel: the web inbox and an audit log. */
export const notifications = pgTable("notifications", {
  id: id(),
  destinationId: uuid("destination_id").references(() => destinations.id).notNull(),
  scheduleId: uuid("schedule_id").references(() => schedules.id),
  goalId: uuid("goal_id").references(() => goals.id, { onDelete: "set null" }),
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
export type Goal = typeof goals.$inferSelect;
export type GoalEvent = typeof goalEvents.$inferSelect;
export type Finding = typeof findings.$inferSelect;
export type RuleSetting = typeof ruleSettings.$inferSelect;
