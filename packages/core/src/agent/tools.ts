import { tool } from "ai";
import { z } from "zod";
import { ALL_DATA, catalog, profileTables, searchTables, tablesReferencedBy, type DataScope } from "../catalog";
import { isEmailConfigured } from "../config";
import type { Destination } from "../db";
import { isValidEmail, teamsDestinations, upsertDestination } from "../delivery";
import { findingBrief, findingDetail, findingTitle, goalService } from "../goals";
import { effectiveRuleSet, listWatches, previewWatch, removeWatch, saveWatch, watchedTables, WatchInputSchema } from "../rules";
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

const DeliverToSchema = z
  .enum(["here", "teams", "email"])
  .default("here")
  .describe("'here' = this conversation; 'teams' = the user's Teams chat with the bot; 'email' = needs `email`");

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
    find_tables: tool({
      description:
        "Search the tables in scope for the ones a question is about, by table and file names, columns, descriptions and property names. Use when describe_data says there are too many tables to describe at once. Returns the best matches with their columns; then call describe_data with those table names.",
      inputSchema: z.object({
        query: z.string().describe("The question's key terms plus likely synonyms, e.g. 'revenue sales amount region rep'"),
        allData: z
          .boolean()
          .optional()
          .describe("Search all data, ignoring the chat's file focus. Only for a schedule's query, since schedules run on all data."),
      }),
      execute: ({ query, allData }) =>
        safely(async () => {
          const scope = allData ? ALL_DATA : context.scope;
          const [tables, uploads] = await Promise.all([catalog.listTables(scope), uploadsInScope(scope)]);
          const found = searchTables(query, tables, uploads, 6);
          return found.length > 0
            ? { tableCount: tables.length, matches: found }
            : {
                tableCount: tables.length,
                matches: [],
                hint: "Nothing matched. Try other words (synonyms, the file name, a column you expect), or ask the user which file holds it.",
              };
        }),
    }),

    describe_data: tool({
      description: `List the tables available to SQL with their columns, types, descriptions and the distinct values of low-cardinality columns, plus uploaded files and cleaning notes. Pass \`tables\` to describe only those; with more than ${DESCRIBE_ALL_LIMIT} tables in scope it lists names only and you should use find_tables first.`,
      inputSchema: z.object({
        tables: z.array(z.string()).max(8).optional().describe("Describe only these tables (names from find_tables)"),
        allData: z
          .boolean()
          .optional()
          .describe("Describe tables outside the focus too, ignoring the chat's file focus. Only for a schedule's query, since schedules run on all data."),
      }),
      execute: ({ tables: only, allData }) =>
        safely(async () => {
          const scope = allData ? ALL_DATA : context.scope;
          const outsideFocus = async () =>
            context.scope?.uploadIds && !allData ? { tablesOutsideFocus: await tablesOutside(await catalog.listTables(scope)) } : {};
          const [all, allUploads] = await Promise.all([catalog.listTables(scope), uploadsInScope(scope)]);
          if (all.length === 0) return { tables: [], uploads: [], hint: "No data in scope. Ask the user to upload or select a spreadsheet." };
          const unknown = (only ?? []).filter((name) => !all.some((t) => t.name === name));
          const tables = only?.length ? all.filter((t) => only.includes(t.name)) : all;
          if (only?.length && tables.length === 0) {
            // Never fall through to loading everything for zero tables.
            return {
              tables: [],
              notFound: unknown,
              hint: "None of those tables exist here. Use find_tables, or the exact names it returns.",
              ...(await outsideFocus()),
            };
          }
          if (!only?.length && all.length > DESCRIBE_ALL_LIMIT) {
            // Describing every table would flood the context: list them and let the analyst search.
            const ruleSet = await effectiveRuleSet();
            const covered = watchedTables(
              ruleSet.rules,
              ruleSet.metrics,
              all.map((t) => t.name),
            );
            return {
              tableCount: all.length,
              scope: scope?.uploadIds ? `Only ${allUploads.length} selected file(s)` : "All uploaded data",
              tables: all.slice(0, 60).map((t) => ({ name: t.name, rows: t.rowCount })),
              patrol: {
                notWatched: all
                  .filter((t) => !covered.has(t.name))
                  .map((t) => t.name)
                  .slice(0, 60),
              },
              hint: `${all.length} tables: too many to describe at once. Call find_tables with the question's key terms and synonyms, then describe_data with the tables you need.`,
              ...(await outsideFocus()),
            };
          }
          const uploads = allUploads.filter((u) => u.tables.some((name) => tables.some((t) => t.name === name)));
          const [profiles, ruleSet] = await Promise.all([
            catalog.withDatabase((database) => profileTables(database, tables), {
              scope,
              // Load only the tables being described, not every file in scope.
              forSql: tables.map((t) => t.name).join(" "),
            }),
            effectiveRuleSet(),
          ]);
          const covered = watchedTables(
            ruleSet.rules,
            ruleSet.metrics,
            tables.map((t) => t.name),
          );
          return {
            patrol: {
              watchedTables: tables.filter((t) => covered.has(t.name)).map((t) => t.name),
              notWatched: tables.filter((t) => !covered.has(t.name)).map((t) => t.name),
            },
            scope: scope?.uploadIds ? `Only ${allUploads.length} selected file(s)` : "All uploaded data",
            tables: profiles,
            uploads: uploads.map((u) => ({ file: u.fileName, summary: u.summary, notes: u.notes })),
            ...(unknown.length > 0 ? { notFound: unknown } : {}),
            ...(!only?.length ? await outsideFocus() : {}),
          };
        }),
    }),

    run_sql: tool({
      description: "Run one read-only DuckDB SELECT over the uploaded data. Returns at most 50 rows.",
      inputSchema: z.object({
        purpose: z.string().describe("One line: what this query computes"),
        sql: SqlSchema,
        allData: z.boolean().optional().describe("Ignore the chat's file focus. Only to preview a schedule's query, since schedules run on all data."),
      }),
      execute: ({ sql, allData }) =>
        safely(async () => {
          const scope = allData ? ALL_DATA : context.scope;
          const result = await runQuery(sql, 50, scope);
          return { ...result, sources: await sourcesOf(sql, scope) };
        }),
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
          return { title, kind, x, series, rows: result.rows, sources: await sourcesOf(sql, context.scope) };
        }),
    }),

    create_schedule: tool({
      description:
        "Create a scheduled message, report or alert delivered to the current conversation. For reports and alerts, only call after the user confirmed the preview.",
      inputSchema: z.object({
        title: z.string().describe("Short name, e.g. 'Monday vacancy report'"),
        cadence: CadenceSchema,
        action: ActionSchema,
        deliverTo: DeliverToSchema,
        email: z.string().optional().describe("Recipient when deliverTo is 'email'"),
      }),
      execute: ({ title, cadence, action, deliverTo, email }) =>
        safely(async () => {
          const destination = await resolveDestination(context, deliverTo, email);
          nextRun(cadence as Cadence);
          // Compile check against all data: schedules always run on the latest full dataset.
          if (action.type !== "message") await runQuery(action.sql, 1, ALL_DATA);
          const created = await scheduleService.create({
            destinationId: destination.id,
            ownerDestinationId: context.destination.id,
            title,
            cadence: cadence as Cadence,
            action: action as ScheduleAction,
          });
          const timezone = cadence.type === "cron" ? cadence.timezone : context.timezone;
          return {
            id: created.id,
            title: created.title,
            nextRun: created.nextRunAt ? formatInZone(new Date(created.nextRunAt), timezone) : null,
            deliversTo: describeDestination(destination, context),
          };
        }),
    }),

    list_schedules: tool({
      description: "List active schedules created in this conversation, wherever they deliver.",
      inputSchema: z.object({}),
      execute: () =>
        safely(async () =>
          (await scheduleService.list({ owner: context.destination.id })).map((s) => ({
            id: s.id,
            title: s.title,
            action: s.action,
            status: s.status,
            cadence: s.cadence,
            deliversTo: s.destinationId === context.destination.id ? "here" : "elsewhere (Teams or email)",
            nextRun: s.nextRunAt ? formatInZone(new Date(s.nextRunAt), context.timezone) : null,
          })),
        ),
    }),

    start_task: tool({
      description:
        "Hand off a long or multi-step analysis (a property health report, a deep dive, a renewal-risk review) to background analysts. Runs in parallel in a few minutes and delivers a report. Only call after the user confirmed your plan.",
      inputSchema: z.object({
        title: z.string().describe("Short report title, e.g. 'Maple Court health report'"),
        goal: z.string().describe("What the report must cover, in two or three sentences"),
        deliverTo: DeliverToSchema,
        email: z.string().optional(),
      }),
      execute: ({ title, goal, deliverTo, email }) =>
        safely(async () => {
          const destination = await resolveDestination(context, deliverTo, email);
          const started = await goalService.start({ kind: "task", title, goal, destinationId: destination.id, ownerDestinationId: context.destination.id });
          return { id: started.id, title: started.title, deliversTo: describeDestination(destination, context), expected: "about 1-3 minutes" };
        }),
    }),

    task_status: tool({
      description: "Status of background tasks and patrol runs started from this conversation (most recent first).",
      inputSchema: z.object({}),
      execute: () =>
        safely(async () =>
          (await goalService.list({ owner: context.destination.id, limit: 5 })).map((g) => ({
            id: g.id,
            kind: g.kind,
            title: g.title,
            status: g.status,
            steps: g.events.length,
            costUsd: Math.round(g.costUsd * 100) / 100,
            started: formatInZone(g.createdAt, context.timezone),
            result: g.status === "completed" ? g.result?.slice(0, 1500) : undefined,
            error: g.error ?? undefined,
          })),
        ),
    }),

    cancel_task: tool({
      description: "Cancel a running background task started from this conversation, by id.",
      inputSchema: z.object({ id: z.string().uuid() }),
      execute: ({ id }) => safely(async () => ({ cancelled: (await goalService.cancel(id, { owner: context.destination.id })).title })),
    }),

    recent_findings: tool({
      description:
        "Patrol findings from the last 30 days that were sent to the user (newest problems first by impact), with ids, titles, dollar impact and any feedback. Use to identify a finding the user refers to.",
      inputSchema: z.object({}),
      execute: () =>
        safely(async () =>
          (await goalService.openFindings()).map((f) => ({
            id: f.id,
            title: findingTitle(f),
            property: f.property,
            impactUsdPerYear: Math.round(f.impactUsdPerYear),
            confidence: f.confidence,
            found: f.createdAt.toISOString().slice(0, 10),
            status: f.status,
            feedback: f.feedback,
          })),
        ),
    }),

    get_finding: tool({
      description:
        "Everything behind one patrol finding: the rules that fired, the hypothesis, the investigator's evidence and SQL, the critic's verdict and earlier runs.",
      inputSchema: z.object({ id: z.string().uuid() }),
      execute: ({ id }) =>
        safely(async () => {
          const detail = await findingDetail(id);
          if (!detail) throw new Error(`No finding with id ${id}`);
          return {
            brief: findingBrief(detail),
            history: detail.history.map((h) => ({
              found: h.createdAt.toISOString().slice(0, 10),
              impactUsdPerYear: Math.round(h.impactUsdPerYear),
              verdict: h.verdict,
              reason: h.verdictReason,
            })),
          };
        }),
    }),

    finding_feedback: tool({
      description:
        "Record the user's feedback on a patrol finding: useful, not_useful (patrol stops sending it), snoozed (30 days), or clear. Only when the user asks.",
      inputSchema: z.object({ id: z.string().uuid(), feedback: z.enum(["useful", "not_useful", "snoozed", "clear"]) }),
      execute: ({ id, feedback }) =>
        safely(async () => {
          const f = await goalService.feedback(id, feedback === "clear" ? null : feedback);
          return { recorded: feedback, finding: findingTitle(f) };
        }),
    }),

    set_finding_status: tool({
      description:
        "Set where a patrol finding stands: open, in_progress (the user is working on it) or resolved (the user says it is fixed). Only when the user says so. Patrol also resolves findings by itself when their rule stops firing.",
      inputSchema: z.object({ id: z.string().uuid(), status: z.enum(["open", "in_progress", "resolved"]) }),
      execute: ({ id, status }) =>
        safely(async () => {
          const f = await goalService.setStatus(id, status);
          return { status: f.status, finding: findingTitle(f) };
        }),
    }),

    run_patrol: tool({
      description:
        "Start a patrol cycle now: rules scan the latest data, analysts investigate what fired, a critic checks, and only new findings are pushed (material ones for the built-in rules; every confirmed hit for the user's watches), to Teams if connected, else the web inbox.",
      inputSchema: z.object({}),
      execute: () =>
        safely(async () => {
          const started = await goalService.start({
            ...(await goalService.patrolInput("asked in chat")),
            ownerDestinationId: context.destination.id,
          });
          return { id: started.id, expected: "about 1-2 minutes; new findings are pushed (watch hits whatever their dollar value)" };
        }),
    }),

    preview_watch: tool({
      description:
        "Check a proposed watch (a patrol rule over any table, set up from chat) against the current data without saving it: validates the SQL and the conditions, and returns what it would flag today. Errors explain what to fix.",
      inputSchema: WatchInputSchema,
      execute: (input) => safely(() => previewWatch(input)),
    }),

    save_watch: tool({
      description:
        "Save a watch the user approved (after preview_watch and their yes). Patrol checks it on every upload and daily run; each hit is investigated, verified by the critic, and pushed as a finding.",
      inputSchema: WatchInputSchema,
      execute: (input) =>
        safely(async () => {
          const { name, preview } = await saveWatch(input, context.destination.label);
          return {
            saved: name,
            flagsNow: preview.wouldFlagNow,
            next: "Offer to run patrol now (run_patrol) to see it work, or it runs on the next upload / daily patrol.",
          };
        }),
    }),

    list_watches: tool({
      description: "List the watches set up from chat (patrol rules over the user's own tables).",
      inputSchema: z.object({}),
      execute: () => safely(async () => ({ watches: await listWatches() })),
    }),

    remove_watch: tool({
      description: "Delete a watch by its name (from list_watches), when the user asks to stop watching something.",
      inputSchema: z.object({ name: z.string() }),
      execute: ({ name }) => safely(async () => (await removeWatch(name), { removed: name })),
    }),

    cancel_schedule: tool({
      description: "Cancel a schedule created in this conversation, by id.",
      inputSchema: z.object({ id: z.string().uuid() }),
      execute: ({ id }) => safely(async () => ({ cancelled: (await scheduleService.cancel(id, { owner: context.destination.id })).title })),
    }),
  };
}

/** More tables than this and describe_data lists names only: the analyst searches with find_tables instead. */
const DESCRIBE_ALL_LIMIT = 8;

async function uploadsInScope(scope: DataScope | undefined) {
  const uploads = await catalog.listUploads();
  return scope?.uploadIds ? uploads.filter((u) => scope.uploadIds!.includes(u.id)) : uploads;
}

/** The tables a query read and the files they came from: shown under the answer as its sources. */
async function sourcesOf(sql: string, scope: DataScope | undefined): Promise<{ table: string; files: string[] }[]> {
  const [tables, uploads] = await Promise.all([catalog.listTables(scope), uploadsInScope(scope)]);
  return tablesReferencedBy(
    sql,
    tables.map((t) => t.name),
  ).map((table) => ({ table, files: [...new Set(uploads.filter((u) => u.tables.includes(table)).map((u) => u.fileName))].slice(0, 6) }));
}

/** Tables the focus hides, by name and columns: enough to write a schedule's query, which runs on all data. */
async function tablesOutside(inFocus: { name: string }[]) {
  const focused = new Set(inFocus.map((t) => t.name));
  const outside = (await catalog.listTables(ALL_DATA)).filter((t) => !focused.has(t.name));
  if (outside.length > DESCRIBE_ALL_LIMIT) {
    return {
      names: outside.slice(0, 60).map((t) => t.name),
      usableFor: "schedules only: find_tables / describe_data / run_sql with allData: true",
    };
  }
  return outside.map((t) => ({ name: t.name, columns: t.columns.map((c) => `${c.name} ${c.type}`), usableFor: "schedules only (run_sql with allData: true)" }));
}

export type AnalystTools = ReturnType<typeof buildTools>;

/** Turn "here / teams / email" into a stored destination, with errors the model can relay. */
async function resolveDestination(context: AgentContext, deliverTo: "here" | "teams" | "email", email?: string): Promise<Destination> {
  if (deliverTo === "here" || (deliverTo === "teams" && context.channel === "teams")) return context.destination;
  if (deliverTo === "teams") {
    const [latest] = await teamsDestinations();
    if (!latest) throw new Error("No Teams chat is connected yet. Ask the user to send the bot a message in Teams once, then try again.");
    return latest;
  }
  if (!isEmailConfigured()) throw new Error("Email delivery is not set up on this server.");
  if (!email || !isValidEmail(email)) throw new Error("Ask the user for the email address to send to.");
  return upsertDestination("email", email.trim().toLowerCase(), email.trim().toLowerCase());
}

function describeDestination(destination: Destination, context: AgentContext): string {
  if (destination.id === context.destination.id) return context.channel === "teams" ? "this Teams chat" : "the web inbox";
  if (destination.kind === "teams") return `Teams (${destination.label})`;
  if (destination.kind === "email") return `email to ${destination.address}`;
  return "the web inbox";
}
