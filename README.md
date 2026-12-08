# BubbleGum Analyst

An AI analyst for multifamily asset managers. Upload rent rolls, T12s or any spreadsheet, ask questions in plain English on the **web** or in **Microsoft Teams**, and get answers computed with SQL you can inspect. Ask for a reminder, a recurring report or an alert, and it is delivered on schedule to the web inbox, Teams or email.

> Built for the BubbleGum engineering exam: a chatbot on Vercel that (1) answers questions about a spreadsheet and (2) sends a message on a schedule, usable on the web and in Teams.

**Live:** https://bubblegum-analyst.vercel.app · press **Tour** in the header for a guided walk-through. Design: [docs/DESIGN.md](docs/DESIGN.md) (written before building) · Patrol: [docs/PATROL.md](docs/PATROL.md).

It has two halves:

- **Analyst**, *answers the questions you ask*: chat about your data, set reminders, reports and alerts.
- **Patrol**, *asks the questions you didn't*: after every upload and each morning, AI agents look for costly problems, check their own work, and tell you only what is new and worth money. **What is Patrol?** on the Patrol page shows it on your own data: what it looked at, what it threw away, and one finding traced from the rule that fired to what reached you.

## What it does

| | |
|---|---|
| **Messy spreadsheets in, clean tables out** | Yardi-style rent rolls (one row per charge, future residents, summary blocks), grouped CSV exports with subtotal rows, T12 income statements, and any other sheet. Title rows, subtotals, Excel serial dates and `($1,234.00)` strings are handled. Parsed totals are **reconciled** against the totals printed in the file. |
| **Preview before saving** | Each upload shows what it was understood as, reconciliation results, cleaning notes, sample rows, and whether it replaces data already loaded. |
| **Questions answered with SQL** | One agent with tools (`find_tables`, `describe_data`, `run_sql`, `make_chart`, schedules, watches, findings). Every number comes from a query; every query is one click away in the UI, and every answer ends with **Answered from** and the files it read. Multifamily metrics (vacancy vs physical vacancy, delinquency, loss-to-lease, expirations) are defined once in the agent instructions. |
| **Attach in the chat, on the web or in Teams** | Paperclip or drag a file onto the chat, or attach it in the Teams bot chat. It is loaded exactly like a side-bar upload, listed in the data panel ("Just attached"), shown as a file card, and the analyst gives a first look: what loaded, anything odd, questions worth asking, a watch it could set up. |
| **No need to pick files** | With many files the analyst searches for the tables a question is about (see [From spreadsheet to answer](#from-spreadsheet-to-answer)). Ticking files is an optional filter, e.g. "only this budget, not the revised one". |
| **Schedules** | Reminders, reports (fixed SQL plus a short AI summary) and alerts (notify on the transition into firing). Preview and confirm before anything is scheduled. Durable timers on **Temporal**. Deliver to the web inbox, Teams, or email. |
| **Send anywhere** | Any answer or inbox message can be sent to Teams or email from the web. |
| **One inbox for everything sent** | The web inbox lists every delivery, whether it went to the web, Teams or email (e.g. a reminder set in Teams), with failures and their reasons. |
| **Persistent chats** | Server-owned history, reopen by URL, file focus restored. |
| **Patrol: agents that look for problems and push them** | Rules scan the data, a planner agent turns symptoms into hypotheses, investigator agents test them in parallel with SQL, a critic agent re-checks every number, and only new, material findings are pushed with a dollar figure. Useful / Not useful / Snooze feed the next cycle. |
| **Watches: patrol any spreadsheet, set up by chatting** | "Keep an eye on my inventory: tell me when an item drops below its reorder level." The analyst writes the rule over your table, shows what it would flag today, and saves it once you confirm. Patrol then checks it on every upload and daily, investigates each hit, has the critic verify it, and pushes it as a finding. See [docs/PATROL.md](docs/PATROL.md#watches-rules-from-chat-over-any-spreadsheet). |
| **Guided tour** | One tour across both pages (4 Analyst steps, 6 Patrol steps) that outlines each part of the screen and can try it for you: ask a question, open the file picker, start a patrol run. It opens by itself on the first visit. |
| **Teams tapbacks** | The bot reacts to your message before it answers, in its tone: ❤️ for thanks, 👍 for a yes, 📌 for a reminder or alert to set up, 👀 for a file. Chosen from the words, with no AI call. |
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
  Agent -. "AI Gateway" .-> LLM["Claude Sonnet 5.5 (CHAT_MODEL)<br/>Claude Haiku 5.5 (FAST_MODEL)"]
```

### Where data lives

| What | Where | Why |
|---|---|---|
| Original uploaded file | Vercel Blob (private) | Source of truth, re-processable |
| Cleaned tables | Parquet in Blob, one file per slice (e.g. `rent_roll` / `Maple Court|2026-11-30`) | Columnar, typed, cheap; re-uploading the same slice replaces it |
| Catalog of slices, chats, schedules, deliveries | Postgres | Small structured records |
| Query execution | A fresh in-memory DuckDB per question | Fast analytics and a sandbox the model cannot escape |

## From spreadsheet to answer

```mermaid
flowchart LR
  subgraph In["Three ways in"]
    Side["Data panel<br/>upload + preview"]
    Clip["Chat paperclip<br/>or drop"]
    TeamsA["Teams attachment"]
  end
  Side --> Up["/api/uploads<br/>one file per request"]
  Clip --> Up
  TeamsA --> Up
  Up --> Read["ingest: detect format,<br/>clean headers, skip titles and totals,<br/>reconcile with printed totals"]
  Read --> Store["catalog: Parquet in Blob<br/>+ table metadata in Postgres"]
  Q["Question"] --> Agent["Analyst agent"]
  Agent -- "names, columns,<br/>descriptions only" --> Find["find_tables<br/>(> 8 tables)"]
  Find --> Desc["describe_data<br/>1-4 tables in detail"]
  Desc --> SQL["run_sql<br/>sealed DuckDB, full data"]
  Store --> Find
  Store --> SQL
  SQL --> A["Answer + Answered from"]
```

1. **Getting a file in.** The data panel, the chat paperclip and a Teams attachment all go through `/api/uploads`, one file per request (Vercel caps a request body at 4.5 MB), so a file is handled the same way wherever it came from. Excel (`.xlsx`, `.xlsm`, `.xls`), OpenDocument (`.ods`), CSV and TSV are accepted; anything else is refused with the reason.
2. **Reading it.** `packages/core/src/ingest` finds the header under title rows and banners, normalises header names (`Unit #`, `Mkt. Rent ($)`), drops blank columns, total and subtotal rows, reads Excel serial dates and `($1,234.00)` amounts, and decides what the sheet is: a rent roll or T12 (into the shared `rent_roll` / `t12` tables, reconciled against the totals printed in the file) or any other table (its own table). A sheet that looks like a rent roll but doesn't match a known layout is loaded as a table, with a note saying so.
3. **Storing it.** Cleaned rows go to Parquet in private Blob, one file per slice (a property and date, or a file and sheet); Postgres keeps the table names, columns, row counts and the file they came from. Re-uploading the same slice replaces it.
4. **Attached in chat.** The message carries one line per file (`[Uploaded file "X" (table): 240 rows × 7 columns…]`), which the web renders as a file card and the analyst reads. The chat keeps its scope (all data, or the ticked files plus the new one), the file is marked in the data panel, and the analyst answers from it by default while other tables stay reachable ("compare this with Q4 sales").
5. **Answering.** The model never sees rows, only a schema:
   - **8 tables or fewer:** `describe_data` returns every table with its columns and the distinct values of short text columns, so filters are spelled exactly (`'Billing'`, `'Maple Court'`).
   - **More than 8:** `describe_data` lists names only. The analyst calls `find_tables` with the question's key terms and synonyms ("NPS net promoter score survey"), which ranks tables by table and file names, columns, descriptions and property names (stemmed, rare words weigh more), then `describe_data` for the few it needs (up to 8). With 24 tables this cut the schema sent to the model from about 3,800 tokens to about 350.
   - `run_sql` runs one read-only `SELECT` over the **full** data in a fresh, sealed DuckDB that loads only the tables the query names. The model gets the result (at most 50 rows), not the data.
   - Each query reports the tables it read and their files; the web shows them under the answer as **Answered from** chips, and Teams adds the same line.

## Decisions and trade-offs

- **One agent, not an orchestrator of five.** A single tool loop is easier to evaluate, cheaper, and good enough for interactive Q&A. Multi-agent orchestration is reserved for long-running work (see Patrol below).
- **SQL over a sealed DuckDB, not "LLM reads the spreadsheet".** Numbers are computed, not guessed. Each question opens an in-memory DuckDB with views over only the needed Parquet files, then disables external access (except that folder) and locks configuration. Only a single `SELECT` is accepted (checked by DuckDB's own parser), with a timeout and row cap. Model SQL never touches Postgres.
- **Table search, not classic RAG.** RAG retrieves the few chunks of text most similar to a question. That works for contracts and emails, but "total revenue" needs every row added up, not the five rows that look most like the question, so chunk retrieval would give confident wrong answers. Retrieval here only decides *where to look* (which tables, from their metadata); SQL computes the answer over all rows. It is lexical (no embedding calls, no index to keep in sync), and the analyst supplies synonyms in its query.
- **Choosing files is optional.** With table search the analyst finds the data itself and shows what it used, so the file checkboxes became a filter rather than a step. Attaching a file in chat *prefers* it instead of hiding everything else.
- **Canonical tables for known formats.** Every rent roll lands in one `rent_roll` table and every T12 in one `t12` table, whatever system exported them, so questions span properties and months. Unknown sheets become their own tables.
- **Reconciliation at ingestion.** The double-counted subtotal trap (Pine Terrace delinquency 6.4% vs the true 3.2%) is caught when the file is loaded, not after an alert has gone out.
- **Schedules compile to fixed SQL.** The agent writes and test-runs the query when the user confirms; every run is deterministic and auditable. Alerts notify on the OK→FIRING transition, not every tick.
- **Temporal for timers.** Vercel Hobby cron is daily only; Temporal Schedules give minute precision, time zones, overlap policy, retries and "run now". Postgres is the source of truth; Temporal only holds timers. The worker is a small always-on process, run as a Vercel Daemon.
- **Outbox-style delivery.** Every message (scheduled, alert, "Send to Teams", email) is recorded before it is pushed, keyed by an idempotency key, then marked delivered. Retries never double-send, and the table is the audit log.
- **Chat SDK for Teams.** The Bot Framework SDK is archived; Vercel's Chat SDK Teams adapter handles webhook auth, native DM streaming and proactive posts. The same agent serves web and Teams.
- **Server-owned chat history.** The browser sends only the new message; history is loaded from Postgres and validated against current tool schemas.

## Goal engine: patrol and tasks

Full write-up: **[docs/PATROL.md](docs/PATROL.md)**. The original design, written before building, with what changed and why: **[docs/DESIGN.md](docs/DESIGN.md)**.

Patrol runs by itself daily (7:00 am in `DEFAULT_TIMEZONE` by default, `PATROL_DAILY_CRON`) and once uploads have been quiet for 2 minutes; `PATROL_AUTO=off` turns both off.

Chat is for quick answers. Anything long-running is a **goal** on one durable engine, `goalWorkflow` (apps/worker), with one Temporal activity per stage:

| Stage | Kind | Patrol (standing goal) | Task (one-time goal from chat) |
|---|---|---|---|
| Scanner | Code | YAML rules in `packages/core/rules/` compare each metric with its own past, its trend, or its peers | — |
| Planner | AI | Connects signals into at most 4 checkable hypotheses, skipping what users already heard or dismissed; up to 3 watch hits it left out are added in code | Splits the goal into parallel sub-questions |
| Investigators | AI, in parallel | Each proves or disproves one hypothesis with SQL and sizes it in dollars | Each answers one sub-question |
| Critic / Writer | AI | Critic recalculates by a different path, looks for innocent explanations, corrects overclaimed dollars; materiality, novelty and feedback are checked in code first | Writer combines the answers using only their numbers |
| Publisher | Code | Ranks by impact × confidence and sends at most 3 (watch hits get their own slots), once; the rest go out with the next run | Delivers the report |

The **Patrol** page (`/patrol`) has three tabs: **Findings** (open findings across runs, with Useful / Not useful / Snooze), **Runs** (every patrol cycle and task, role by role), and **Rules**. Rules are reviewed YAML defaults in `packages/core/rules/`; the Rules tab can turn them on or off, change thresholds and severity, and add rules over the existing metrics. Those changes are stored in Postgres on top of the defaults (`rule_settings`) and used from the next run; new metrics (SQL) still go through code review. Each rule shows how many distinct problems it flagged in the last 30 days and how many the critic confirmed.

Guardrails: a model-spend cap per goal from AI Gateway's reported cost (patrol $1.50, task $1.00), step caps per agent, idempotent delivery, and a progress log in Postgres that the **Patrol** page shows live. If one investigator fails (say the model provider errors), its hypothesis is recorded as unfinished and the run goes on; if all fail, the run is marked failed with the reason rather than reporting "nothing found". A typical patrol cycle takes about a minute and costs $0.10–0.50.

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

Built (see [Goal engine](#goal-engine-patrol-and-tasks) above): one `goalWorkflow` on Temporal runs both, patrol starts by itself daily and after uploads, Teams cards have Show me / Useful / Not useful / Snooze buttons, and each rule shows how often the critic confirmed it. Next: quiet hours and a per-user daily cap in the publisher; a critic pass over task reports; applying threshold suggestions from those rule statistics; re-planning mid-run after a large finding.

### 3. Other

- Direct-to-Blob uploads (client uploads) for files over 4 MB; today a request body is capped at 4.5 MB.
- Email through Microsoft Graph (`Mail.Send`) instead of Resend once admin consent is available.
- Teams confirm cards for uploads and schedules.
- Compaction of small Parquet slices and a long-lived query service per org at scale (see below).

### Scaling the query layer

Load only the tables a query names (done), read Parquet lazily via views (done), describe only the tables a question needs, found with `find_tables` (done), compact small slices into larger files on a schedule, then move to a long-running per-org query service and a table catalog such as DuckLake or Iceberg. Agent and tools do not change.

The context grows with the number of tables, not rows. Next steps there: store a few sample values per column at upload so `find_tables` can match values ("Plant 1", "Billing") without opening the data; add embeddings of each table's description if word matching misses too often; and group a property's monthly files into one table (already done for rent rolls and T12s) so a year of uploads is still one table.

## Evaluation

`sample-data/` contains a generator for **synthetic, deliberately messy** files (three properties, two rent-roll dates, three T12s; all fictional) with planted findings and an answer key.

- `sample-data/test-pack/`: files for testing by hand, on the web and in Teams, with the expected answer to each question: messy and legacy formats, `.ods`, two broken files, a rent roll in an unknown layout, files for watches, and 15 extra business spreadsheets to test table search at scale. See its [README](sample-data/test-pack/README.md).
- `pnpm --filter @bubblegum/core test`: 193 tests: ingestion against the answer key (unit counts, vacancy, delinquency with the subtotal trap, June expirations, T12 amounts, reconciliation, rejection of non-spreadsheets), messy files (banners, renamed headers, blank columns, two-digit years, `.ods`), schedule labels, Teams memory, attachment lines, table search, watches (including how they take turns), Teams tapbacks, and patrol's deterministic parts (rules, materiality and novelty checks, ranking).
- The web app and the worker have no automated tests; they were tested end to end by hand: headless-browser scripts for the tour and Patrol pages, live chat runs, and live patrol runs including a simulated model outage.
- `pnpm --filter @bubblegum/core eval`: asks the agent the 12 answer-key questions. Last result: 11/12 exact; the 12th is a follow-up question that is ambiguous when asked alone.
- `pnpm --filter @bubblegum/core smoke`: end to end without the model: query the catalog, prove the sandbox blocks file access, multi-statement SQL and settings changes, and deliver a one-off scheduled message through Temporal.

## Known limitations and what I'd do differently

**Limitations today**

- **One shared workspace, no sign-in.** Files, web chats, schedules and the inbox are shared by everyone who has the site password. Multi-tenancy is the first production step (see [Production next steps](#production-next-steps)).
- **The web app and worker have no automated tests.** The domain logic in `packages/core` is covered by 193 tests; the UI, the Teams bot and the Temporal workflows were tested by hand.
- **Two minor patrol issues are known and not fixed:**
  - Editing a watch's threshold in the Rules tab skips the noise check that runs when the watch is created in chat, so an over-broad edit can flag too much.
  - If a run is cancelled just after it sent "Resolved since last time", the next run can announce those resolutions again.
- **Uploads replace a file of the same name** rather than keeping versions, so watches over generic data compare periods inside the data, not across uploads.

**What I'd do differently**

- **Small pull requests with CI.** This was built quickly, committing straight to a branch. On a team I'd work in small PRs, each with the core tests, typecheck and lint running in CI and a preview deployment to try it on.
- **Browser and workflow tests early.** Playwright tests for the main flows (upload, ask, attach, set a schedule, run patrol) and Temporal's test environment for `goalWorkflow` (a failed stage, a retry, a cancel), so the hand testing becomes repeatable.
- **Sign-in from day one.** Adding `org_id` later touches every table; starting with Microsoft Entra sign-in and an org on every row is cheaper than retrofitting it.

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
    teams/      Chat SDK bot, conversation memory, tapbacks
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

- **Web project** (`bubblegum-analyst`): root directory `apps/web`. Add Neon Postgres and a private Blob store from the Marketplace; set the variables from `.env.example`.
- **Temporal Cloud:** a namespace and API key (`TEMPORAL_ADDRESS`, `TEMPORAL_NAMESPACE`, `TEMPORAL_API_KEY`).
- **Worker:** a second Vercel project (`bubblegum-worker`, root `.`) runs `apps/worker` as a **Vercel Daemon** (public beta) from `Dockerfile.worker`, declared in the root `vercel.json`. A separate project because daemons cannot yet live in a project whose root is a subfolder (`apps/web`).
- **AI key:** both projects need `AI_GATEWAY_API_KEY` (the web app runs the chat, the worker runs patrol and schedules). A changed variable only takes effect after both are redeployed.
- **Teams:** `teams app create --endpoint https://<app>/api/webhooks/teams`, then set `TEAMS_APP_ID`, `TEAMS_APP_PASSWORD`, `TEAMS_APP_TENANT_ID` and install the app for personal chat.
