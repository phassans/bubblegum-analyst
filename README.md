# BubbleGum Analyst

An AI analyst for multifamily asset managers. Upload rent rolls, T12s or any spreadsheet, ask questions in plain English on the **web** or in **Microsoft Teams**, and get answers computed with SQL you can inspect. Ask for a reminder, a recurring report or an alert, and it is delivered on schedule to the web inbox, Teams or email.

> Built for the BubbleGum engineering exam: a chatbot on Vercel that (1) answers questions about a spreadsheet and (2) sends a message on a schedule, usable on the web and in Teams.

## What it does

| | |
|---|---|
| **Messy spreadsheets in, clean tables out** | Yardi-style rent rolls (one row per charge, future residents, summary blocks), grouped CSV exports with subtotal rows, T12 income statements, and any other sheet. Title rows, subtotals, Excel serial dates and `($1,234.00)` strings are handled. Parsed totals are **reconciled** against the totals printed in the file. |
| **Preview before saving** | Each upload shows what it was understood as, reconciliation results, cleaning notes, sample rows, and whether it replaces data already loaded. |
| **Questions answered with SQL** | One agent with tools (`describe_data`, `run_sql`, `make_chart`, schedules). Every number comes from a query; every query is one click away in the UI. Multifamily metrics (vacancy vs physical vacancy, delinquency, loss-to-lease, expirations) are defined once in the agent instructions. |
| **Focus** | Tick files (or search, then "Focus chat on these") to restrict a conversation to them. |
| **Schedules** | Reminders, reports (fixed SQL plus a short AI summary) and alerts (notify on the transition into firing). Preview and confirm before anything is scheduled. Durable timers on **Temporal**. Deliver to the web inbox, Teams, or email. |
| **Send anywhere** | Any answer or inbox message can be sent to Teams or email from the web. |
| **One inbox for everything sent** | The web inbox lists every delivery, whether it went to the web, Teams or email (e.g. a reminder set in Teams), with failures and their reasons. |
| **Persistent chats** | Server-owned history, reopen by URL, file focus restored. |
| **Patrol: agents that look for problems and push them** | Rules scan the data, a planner agent turns symptoms into hypotheses, investigator agents test them in parallel with SQL, a critic agent re-checks every number, and only new, material findings are pushed with a dollar figure. Useful / Not useful / Snooze feed the next cycle. |
| **Watches: patrol any spreadsheet, set up by chatting** | "Keep an eye on my inventory: tell me when an item drops below its reorder level." The analyst writes the rule over your table, shows what it would flag today, and saves it once you confirm. Patrol then checks it on every upload and daily, investigates each hit, has the critic verify it, and pushes it as a finding. See [docs/PATROL.md](docs/PATROL.md#watches-rules-from-chat-over-any-spreadsheet). |
| **Long tasks from chat** | "Prepare a health report on Maple Court" is handed off (after you confirm the plan) to the same engine: parallel analysts, a writer, delivery to the inbox or Teams. Ask "how's my report going?" any time. |

## Architecture

```mermaid
flowchart LR
  subgraph Vercel["Vercel (Next.js)"]
    UI["Web UI<br/>shadcn + AI SDK useChat"]
    API["Route handlers<br/>/api/chat · uploads · schedules · share"]
    TW["/api/webhooks/teams<br/>Chat SDK Teams adapter"]
  end
  Teams["Microsoft Teams"] --> TW
  UI --> API
  API --> Agent
  TW --> Agent
  subgraph Core["packages/core"]
    Agent["Analyst agent<br/>AI SDK ToolLoopAgent"]
    Ingest["ingest<br/>parsers + reconciliation"]
    Catalog["catalog"]
    Query["query<br/>sealed DuckDB"]
    Sched["schedules"]
    Deliver["delivery outbox"]
  end
  Agent --> Query
  Agent --> Sched
  API --> Ingest --> Catalog
  Catalog --> Query
  Catalog --- PG[("Postgres<br/>catalog · chats · schedules · notifications")]
  Catalog --- Blob[("Vercel Blob (private)<br/>source files + Parquet")]
  Sched --> Temporal["Temporal Cloud<br/>Schedules + timers"]
  Temporal --> Worker["Worker (Vercel Daemon)<br/>apps/worker"]
  Worker --> Sched
  Deliver --> Teams
  Deliver --> Email["Email (Resend)"]
  Deliver --> PG
  Agent -. "AI Gateway" .-> LLM["Claude Sonnet (chat)<br/>Claude Haiku (report summaries)"]
```

### Where data lives

| What | Where | Why |
|---|---|---|
| Original uploaded file | Vercel Blob (private) | Source of truth, re-processable |
| Cleaned tables | Parquet in Blob, one file per slice (e.g. `rent_roll` / `Maple Court|2026-11-30`) | Columnar, typed, cheap; re-uploading the same slice replaces it |
| Catalog of slices, chats, schedules, deliveries | Postgres | Small structured records |
| Query execution | A fresh in-memory DuckDB per question | Fast analytics and a sandbox the model cannot escape |

## Decisions and trade-offs

- **One agent, not an orchestrator of five.** A single tool loop is easier to evaluate, cheaper, and good enough for interactive Q&A. Multi-agent orchestration is reserved for long-running work (see Patrol below).
- **SQL over a sealed DuckDB, not "LLM reads the spreadsheet".** Numbers are computed, not guessed. Each question opens an in-memory DuckDB with views over only the needed Parquet files, then disables external access (except that folder) and locks configuration. Only a single `SELECT` is accepted (checked by DuckDB's own parser), with a timeout and row cap. Model SQL never touches Postgres.
- **Canonical tables for known formats.** Every rent roll lands in one `rent_roll` table and every T12 in one `t12` table, whatever system exported them, so questions span properties and months. Unknown sheets become their own tables.
- **Reconciliation at ingestion.** The double-counted subtotal trap (Pine Terrace delinquency 6.4% vs the true 3.2%) is caught when the file is loaded, not after an alert has gone out.
- **Schedules compile to fixed SQL.** The agent writes and test-runs the query when the user confirms; every run is deterministic and auditable. Alerts notify on the OK→FIRING transition, not every tick.
- **Temporal for timers.** Vercel Hobby cron is daily only; Temporal Schedules give minute precision, time zones, overlap policy, retries and "run now". Postgres is the source of truth; Temporal only holds timers. The worker is a small always-on process, run as a Vercel Daemon.
- **Outbox-style delivery.** Every message (scheduled, alert, "Send to Teams", email) is recorded before it is pushed, keyed by an idempotency key, then marked delivered. Retries never double-send, and the table is the audit log.
- **Chat SDK for Teams.** The Bot Framework SDK is archived; Vercel's Chat SDK Teams adapter handles webhook auth, native DM streaming and proactive posts. The same agent serves web and Teams.
- **Server-owned chat history.** The browser sends only the new message; history is loaded from Postgres and validated against current tool schemas.

## Goal engine: patrol and tasks

Full write-up: **[docs/PATROL.md](docs/PATROL.md)**.

Patrol runs by itself daily (7:00 am by default, `PATROL_DAILY_CRON`) and 2 minutes after new data is uploaded; `PATROL_AUTO=off` turns both off.

Chat is for quick answers. Anything long-running is a **goal** on one durable engine, `goalWorkflow` (apps/worker), with one Temporal activity per stage:

| Stage | Kind | Patrol (standing goal) | Task (one-time goal from chat) |
|---|---|---|---|
| Scanner | Code | YAML rules in `packages/core/rules/` compare each metric with its own past, its trend, or its peers | — |
| Planner | AI | Connects signals into at most 4 checkable hypotheses, skipping what users already heard or dismissed | Splits the goal into parallel sub-questions |
| Investigators | AI, in parallel | Each proves or disproves one hypothesis with SQL and sizes it in dollars | Each answers one sub-question |
| Critic / Writer | AI | Critic recalculates by a different path, looks for innocent explanations, corrects overclaimed dollars; materiality, novelty and feedback are checked in code first | Writer combines the answers using only their numbers |
| Publisher | Code | Ranks by impact × confidence, sends at most 3, once, records fingerprints | Delivers the report |

The **Patrol** page (`/patrol`) has three tabs: **Findings** (open findings across runs, with Useful / Not useful / Snooze), **Runs** (every patrol cycle and task, role by role), and **Rules**. Rules are reviewed YAML defaults in `packages/core/rules/`; the Rules tab can turn them on or off, change thresholds and severity, and add rules over the existing metrics. Those changes are stored in Postgres on top of the defaults (`rule_settings`) and used from the next run; new metrics (SQL) still go through code review. Each rule shows how many distinct problems it flagged in the last 30 days and how many the critic confirmed.

Guardrails: a model-spend cap per goal from AI Gateway's reported cost (patrol $1.50, task $1.00), step caps per agent, idempotent delivery, and a progress log in Postgres that the **Patrol** page shows live. A typical patrol cycle takes about a minute and costs $0.20–0.50.

## Production next steps

### 1. Multi-tenancy: org first, then user (first priority)

Today the deployment is **one shared workspace** protected by an optional site password. Files, web chats, schedules and the web inbox are shared; Teams conversations each keep their own memory and receive their own schedules.

Plan:

- **Org (tenant) owns data.** Add `org_id` to every table (uploads, partitions, chats, schedules, destinations, notifications) and store Parquet under `orgs/<org_id>/…`. The catalog loads only the caller's org's files, so the sealed DuckDB physically cannot see another org's data, even with a bad query.
- **User owns conversations.** Chats, focus, inbox and personal schedules get `user_id`; sharing a chat or report becomes an explicit action.
- **Sign-in with Microsoft Entra ID.** Customers already live in Microsoft 365: Entra tenant ID → org, Entra object ID → user. The Teams bot already receives both on every activity, so web and Teams become one identity, and "send to my Teams" targets the signed-in user instead of the most recent Teams conversation.
- **Roles.** Admins manage data and org-wide rules; analysts ask questions and create their own schedules.

Data access already goes through `catalog`, `chatStore` and `delivery/destinations`, so this is a change to those modules and one middleware, not every route.

### 2. Patrol and tasks: next steps

Built: one `goalWorkflow` on Temporal runs both (see "Goal engine" below). Next: start patrol automatically when new data is uploaded (a `newData` signal) and on a daily schedule; quiet hours and a per-user daily cap in the publisher; Teams cards with Show me / Not useful / Snooze buttons; a critic pass over task reports; rule-hit statistics that suggest threshold changes.

### 3. Other

- Direct-to-Blob uploads for files over 4 MB.
- Email through Microsoft Graph (`Mail.Send`) instead of Resend once admin consent is available.
- Teams confirm cards for uploads and schedules.
- Compaction of small Parquet slices and a long-lived query service per org at scale (see below).

### Scaling the query layer

Load only the tables a query names (done), read Parquet lazily via views (done), compact small slices into larger files on a schedule, then move to a long-running per-org query service and a table catalog such as DuckLake or Iceberg. Agent and tools do not change.

## Evaluation

`sample-data/` contains a generator for **synthetic, deliberately messy** files (three properties, two rent-roll dates, three T12s; all fictional) with planted findings and an answer key.

- `pnpm --filter @bubblegum/core test`: 87 tests: ingestion against the answer key (unit counts, vacancy, delinquency with the subtotal trap, June expirations, T12 amounts, reconciliation, rejection of non-spreadsheets), schedule labels, Teams memory, and patrol's deterministic parts (rules, materiality and novelty checks, ranking).
- `pnpm --filter @bubblegum/core eval`: asks the agent the 12 answer-key questions. Current result: 11/12 exact; the 12th is a follow-up question that is ambiguous when asked alone.
- `pnpm --filter @bubblegum/core smoke`: end to end without the model: query the catalog, prove the sandbox blocks file access, multi-statement SQL and settings changes, and deliver a one-off scheduled message through Temporal.

## Project layout

```
apps/
  web/        Next.js app (Vercel): UI, route handlers, Teams webhook
  worker/     Temporal worker (Vercel Daemon): runs scheduled jobs
packages/
  core/       Shared domain logic
    ingest/     file type check, workbook reader, format detection, parsers, reconciliation
    catalog/    persist Parquet slices, list tables and uploads, previews, data scope
    query/      sealed DuckDB, SQL guard, Parquet writer
    agent/      analyst agent, tools, instructions
    schedules/  cadence, service, Temporal engine, runner
    goals/      goal service and types (web-safe): start, list, cancel, feedback
    goal-runner/ planner, investigator, critic, writer, publisher (worker only)
    rules/      patrol rule engine, YAML defaults loader, rule settings and stats
    delivery/   outbox, destinations, email, share, web inbox
    chats/      web chat persistence
    teams/      Chat SDK bot, conversation memory
    db/         Drizzle schema and client
sample-data/  synthetic test data generator and answer key
```

## Running locally

Requirements: Node 22+, pnpm, Docker, the Temporal CLI.

```sh
pnpm install
cp .env.example .env.local      # add AI_GATEWAY_API_KEY; set LOCAL_DATA_DIR to an absolute path
pnpm db:up && pnpm db:push      # Postgres in Docker + schema
pnpm temporal                   # terminal 1: Temporal dev server
pnpm worker                     # terminal 2: worker
pnpm dev                        # terminal 3: http://localhost:3100
```

Upload the files in `sample-data/out/` and try the suggested questions.

## Deploying

Two Vercel projects deploy from the repo root:

```sh
pnpm deploy:web      # Next.js app (project root apps/web, uses apps/web/vercel.json)
pnpm deploy:worker   # Temporal worker as a Vercel Daemon (root vercel.json + Dockerfile.worker)
```

Schema changes are applied with `pnpm db:push` (Drizzle) against the production `DATABASE_URL` **before** deploying, since both the web app and the worker read the new columns.

The web deploy passes `--local-config apps/web/vercel.json` explicitly: the root `vercel.json` belongs to the worker project, and the CLI otherwise applies it to whichever project is deploying.

- **Vercel:** project root `apps/web`. Add Neon Postgres and a private Blob store from the Marketplace; set the variables from `.env.example`.
- **Temporal Cloud:** a namespace and API key (`TEMPORAL_ADDRESS`, `TEMPORAL_NAMESPACE`, `TEMPORAL_API_KEY`).
- **Worker:** a second Vercel project (`bubblegum-worker`, root `.`) runs `apps/worker` as a **Vercel Daemon** (public beta) from `Dockerfile.worker`, declared in the root `vercel.json`. A separate project because daemons cannot yet live in a project whose root is a subfolder (`apps/web`).
- **Teams:** `teams app create --endpoint https://<app>/api/webhooks/teams`, then set `TEAMS_APP_ID`, `TEAMS_APP_PASSWORD`, `TEAMS_APP_TENANT_ID` and install the app for personal chat.
