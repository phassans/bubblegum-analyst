import { tool } from "ai";
import { z } from "zod";
import { catalog, profileTables } from "../catalog";
import { formatInZone, nextRun, type Cadence, type ScheduleAction, type ScheduleService } from "../schedules";
import type { QueryResult } from "../query";
import type { AgentContext } from "./context";

const SqlSchema = z.string().min(1).describe("A single DuckDB SELECT statement");

const CadenceSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("once"), at: z.string().describe("ISO 8601 date-time with offset") }),
  z.object({
    type: z.literal("cron"),
    cron: z.string().describe("5-field cron, e.g. '0 9 * * 1' for Mondays 9:00"),
    timezone: z.string().describe("IANA time zone, e.g. America/Los_Angeles"),
  }),
]);

const ActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("message"), text: z.string().describe("The message to send") }),
  z.object({
    type: z.literal("report"),
    question: z.string().describe("What the report answers, in plain words"),
    sql: SqlSchema,
  }),
  z.object({
    type: z.literal("alert"),
    question: z.string().describe("What the alert watches, in plain words"),
    sql: SqlSchema.describe("SELECT returning one row with one numeric column"),
    condition: z.object({ op: z.enum([">", ">=", "<", "<="]), threshold: z.number() }),
  }),
]);

/** Errors go back to the model as data so it can correct itself instead of failing the turn. */
async function safely<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn();
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

export function buildTools(context: AgentContext, scheduleService: ScheduleService) {
  const runQuery = (sql: string, maxRows = 50, scope = context.scope): Promise<QueryResult> =>
    catalog.withDatabase((database) => database.query(sql, { maxRows }), { scope, forSql: sql });

  return {
    describe_data: tool({
      description:
        "List the tables available to SQL with their columns, types, descriptions and the distinct values of low-cardinality columns. Also lists uploaded files and cleaning notes.",
      inputSchema: z.object({}),
      execute: () =>
        safely(async () => {
          const scope = context.scope;
          const [tables, allUploads] = await Promise.all([catalog.listTables(scope), catalog.listUploads()]);
          const uploads = scope?.uploadIds ? allUploads.filter((u) => scope.uploadIds!.includes(u.id)) : allUploads;
          if (tables.length === 0) return { tables: [], uploads: [], hint: "No data in scope. Ask the user to upload or select a spreadsheet." };
          const profiles = await catalog.withDatabase((database) => profileTables(database, tables), { scope });
          return {
            scope: scope?.uploadIds ? `Only ${uploads.length} selected file(s)` : "All uploaded data",
            tables: profiles,
            uploads: uploads.map((u) => ({ file: u.fileName, summary: u.summary, notes: u.notes })),
          };
        }),
    }),

    run_sql: tool({
      description: "Run one read-only DuckDB SELECT over the uploaded data. Returns at most 50 rows.",
      inputSchema: z.object({
        purpose: z.string().describe("One line: what this query computes"),
        sql: SqlSchema,
      }),
      execute: ({ sql }) => safely(() => runQuery(sql)),
    }),

    make_chart: tool({
      description: "Draw a bar or line chart from a SELECT. The first selected column is the x axis; each other numeric column is a series.",
      inputSchema: z.object({
        title: z.string(),
        kind: z.enum(["bar", "line"]),
        sql: SqlSchema,
      }),
      execute: ({ title, kind, sql }) =>
        safely(async () => {
          const result = await runQuery(sql, 200);
          const [x, ...series] = result.columns;
          if (!x || series.length === 0) throw new Error("Select an x column and at least one numeric column.");
          return { title, kind, x, series, rows: result.rows };
        }),
    }),

    create_schedule: tool({
      description:
        "Create a scheduled message, report or alert delivered to the current conversation. For reports and alerts, only call after the user confirmed the preview.",
      inputSchema: z.object({ title: z.string().describe("Short name, e.g. 'Monday vacancy report'"), cadence: CadenceSchema, action: ActionSchema }),
      execute: ({ title, cadence, action }) =>
        safely(async () => {
          nextRun(cadence as Cadence);
          // Compile check against all data: schedules always run on the latest full dataset.
          if (action.type !== "message") await runQuery(action.sql, 1, undefined);
          const created = await scheduleService.create({
            destinationId: context.destination.id,
            title,
            cadence: cadence as Cadence,
            action: action as ScheduleAction,
          });
          const timezone = cadence.type === "cron" ? cadence.timezone : context.timezone;
          return {
            id: created.id,
            title: created.title,
            nextRun: created.nextRunAt ? formatInZone(new Date(created.nextRunAt), timezone) : null,
            deliversTo: context.channel === "teams" ? "this Teams chat" : "the web inbox",
          };
        }),
    }),

    list_schedules: tool({
      description: "List active schedules for this conversation.",
      inputSchema: z.object({}),
      execute: () =>
        safely(async () =>
          (await scheduleService.list(context.destination.id)).map((s) => ({
            id: s.id,
            title: s.title,
            action: s.action,
            status: s.status,
            cadence: s.cadence,
            nextRun: s.nextRunAt ? formatInZone(new Date(s.nextRunAt), context.timezone) : null,
          })),
        ),
    }),

    cancel_schedule: tool({
      description: "Cancel a schedule by id.",
      inputSchema: z.object({ id: z.string().uuid() }),
      execute: ({ id }) => safely(async () => ({ cancelled: (await scheduleService.cancel(id)).title })),
    }),
  };
}

export type AnalystTools = ReturnType<typeof buildTools>;
