# BubbleGum Analyst Agent: original design

Written **before any code**, and kept as written except for trimming (embedded diagrams and duplicate JSON examples removed). The first section says what changed during the build and why; the rest is the plan as it stood.

## What changed from this design

**Built as designed:** one tool-loop chat agent with sandboxed DuckDB SQL; ingestion cleaning and reconciliation against the file's own totals; schedules and alerts compiled to fixed SQL and run on Temporal; patrol and tasks on one `goalWorkflow` (scanner in code, planner, parallel investigators, critic, publisher in code); YAML metrics and rules; fingerprints, materiality and novelty; Useful / Not useful / Snooze feedback; Teams through the Chat SDK adapter with Adaptive Card buttons; the `start_task` / `task_status` / `cancel_task` tools; the synthetic messy data with planted findings and an answer key.

**Changed, and why**

| Planned | Built | Why |
|---|---|---|
| Worker on Railway | Worker as a **Vercel Daemon** (second Vercel project) | Keeps everything on Vercel, which removed the "worker outside Vercel" risk below |
| Patrol as one endless workflow, sleeping between cycles (`continueAsNew`) | One `goalWorkflow` per run, started by a Temporal Schedule (daily) and by a debounced `newData` workflow (2 quiet minutes after uploads) | Simpler to observe and cancel; each run has its own log and cost on the Patrol page |
| Teams: "Working on it…" then a proactive answer | The Chat SDK streams the answer in the DM | The adapter supports native streaming, so no workaround was needed |
| Confirm schedules with a card button | Preview in chat, then the user's yes | Same safety (nothing is saved before the user agrees) with less Teams-specific work; cards remain a next step |
| Re-upload creates a dataset version | Rent rolls and T12s are versioned by property and as-of date in shared `rent_roll` / `t12` tables; other files replace a file of the same name | Questions span properties and months without picking versions |
| Spend cap $0.50 per cycle, 6 investigator steps | $1.50 per patrol, $1.00 per task, 8 investigator steps | Raised during testing; a typical run still costs $0.10–0.50 |

**Names in the plan vs the code.** The plan below uses working names; these are the ones in the code.

| In the plan | In the code |
|---|---|
| Chat tools `describe_dataset`, `run_sql`, `make_chart` | `find_tables` (new), `describe_data`, `run_sql`, `make_chart` |
| `draft_schedule` / `draft_alert`, `list_schedules` / `cancel_schedule` | `create_schedule` (after the user agrees), `list_schedules`, `cancel_schedule` |
| `investigate`, `remember` | Not built |
| `start_task`, `task_status`, `cancel_task` | Same names, plus `run_patrol`, `recent_findings`, `get_finding`, `finding_feedback`, `set_finding_status`, `preview_watch`, `save_watch`, `list_watches`, `remove_watch` |
| Patrol role tools (`profile_dataset`, `estimate_impact`, `check_materiality`, `rank_findings`, `send_teams_card`, …) | Plain code inside each stage; the planner, investigators and critic get `describe_data` and `run_sql` only |
| `GoalWorkflow`; activities `scan`, `hypothesize`, `investigate`, `critique`, `rankAndPush`, `recordFindings` | `goalWorkflow`; activities `scanStep`, `planStep`, `investigateStep`, `critiqueAndPublishStep`, `writeAndPublishStep` |
| `ReportWorkflow`, `AlertWorkflow`, `ConfirmScheduleWorkflow`, `confirm` update | `scheduledRunWorkflow` for every report, alert and reminder; confirmation happens in chat |
| `newData` signal waking patrol | `newData` signal to `patrolOnNewDataWorkflow`; the daily run is `patrolTickWorkflow` on the `patrol-daily` schedule |
| Teams endpoint `/api/teams/messages` | `/api/webhooks/teams` |
| Chat loop up to 8 steps | Up to 16 (finding tables, describing them and checking a query takes more steps with many files) |

**Added during the build**

- **Any spreadsheet, many files:** table search (`find_tables`) so the analyst finds the right tables itself and shows the files behind each answer; attaching a file in chat on the web or in Teams.
- **Watches:** patrol rules over any spreadsheet, written by the analyst from a chat request, previewed on today's data, and saved only after the user agrees (the design's "later: drafting a rule from chat").
- **A Rules tab** to turn rules on or off and change thresholds, with each rule's confirmed rate (the design's rule statistics).
- **Patrol closes the loop:** findings are resolved by patrol when their rules stop firing, each finding has its own page with a chat about it, and email delivery (a design non-goal) works.
- **Making it understandable:** a guided tour and a "What is Patrol?" view built from the user's own runs.

**Not built**

- Microsoft sign-in, user linking and multi-tenancy (one shared workspace behind a site password; see the README's production next steps).
- The `investigate` (GROUPING SETS root cause) and `remember` tools; the analyst does root cause with ordinary SQL.
- Re-planning mid-task and asking the user a question mid-task; quiet hours, per-user caps and routing to several recipients in the publisher.
- Truncating spreadsheet cells as a prompt-injection guard, and the automatic "every number appears in a query result" check.
- SMS and per-client rules (future sections below).

**How the risks played out:** the Teams tenant allowed the custom app and proactive sends (schedules, patrol cards) work; Temporal Cloud and the worker worked, so the Vercel Workflow fallback was not needed; DuckDB ran inside Vercel functions; the subtotal trap (Pine Terrace delinquency 6.4% vs 3.2%) is caught at ingestion, as planned.

---

## Overview

We build an AI asset-management analyst for multifamily portfolios with three modes: a fast chat agent that answers questions with exact SQL, long-running tasks a user hands off from chat, and a patrol agent that mines the data on its own and pushes inefficiencies and risks to users in Teams.

**The exam brief.** Build a chatbot on Vercel, usable on the web and in Microsoft Teams, that (1) answers questions about a spreadsheet and (2) sends a message on a schedule when asked. Extra features are encouraged.

**What BubbleGum wants.** BubbleGum builds AI, reporting and automation software for multifamily asset managers and operators. A founder described the direction: agents that keep mining the data, and push to users when they find an inefficiency or risk. This design demonstrates that directly.

**Three modes, two engines**

|  | Chat | Task | Patrol |
| --- | --- | --- | --- |
| Started by | The user's question | The user, handing off a long request | A schedule, or new data arriving |
| Runs for | Seconds | Minutes, once | Minutes per cycle, repeating indefinitely |
| Engine | One tool-loop agent on Vercel, streamed | `GoalWorkflow` on Temporal: planner, parallel executors, critic | `GoalWorkflow` on Temporal, with a standing goal |
| Output | An answer with its SQL | A report delivered to Teams and the web | A pushed finding in Teams, with a dollar impact |

The second exam requirement, scheduled messages, is met twice: scheduled reports and alerts run on Temporal Schedules, and every patrol push is itself a scheduled message.

**Demo data.** A multifamily rent roll and a T12 income statement, not generic sales data.

## Goals and non-goals

Success means both required features work live on the web and in Teams, every number reconciles with Excel, and one patrol cycle finds and pushes a real finding — within one day and $20 of model usage.

**Goals**

- Web chat and a Teams bot (one-to-one), both backed by the same chat agent.
- Upload a rent roll or T12 (.xlsx or .csv), cleaned at ingestion and reconciled against the sheet's own totals.
- Exact answers via AI-written, sandboxed, read-only SQL on DuckDB, with the query shown.
- Scheduled reports and condition alerts, compiled to fixed SQL at creation and delivered to Teams.
- A long-running patrol agent that finds inefficiencies and risks, verifies them, and pushes the material ones.
- Feedback on pushed findings (Useful, Not useful, Snooze) that shapes later cycles.

**Non-goals for the one-day build**

- Multiple clients and tenant isolation (described as the production path, not built).
- Live connections to property management systems; uploads stand in for the daily refresh.
- Email delivery and Excel attachments in Teams (stretch goals).
- SMS (a future channel; see below).

**Success criteria**

| Criterion | Target |
| --- | --- |
| Known-answer questions on a deliberately messy workbook | All pass, 3 runs each |
| Totals match Excel `SUM()` | Exact match, shown live |
| Simple chat question, web | Under 5 seconds to first answer |
| Scheduled report in Teams | Within 1 minute of its time |
| Patrol cycle on the demo data | At least 3 verified findings, no repeats on re-run |
| Model spend during build and demo | Under $20 |

## Architecture

Chat runs entirely on Vercel; Temporal and a worker on Railway handle only long-running and timed work: patrol, tasks, reports, alerts and confirmation waits.

The chat agent also reads Blob and calls the AI Gateway directly; Teams messages arrive at the webhook, and every push leaves through the worker's Messenger.

## Chat mode

Chat is one tool-loop agent (AI SDK `ToolLoopAgent`, up to 8 steps) running in a Vercel route and streaming its answer; everything that does not need judgment is plain code.

The AI decides which tools to use and in what order; the tools do the work. For "Which property has the most loss-to-lease?" the agent calls `describe_dataset` (finds `rent` and `market_rent`), then `run_sql` (sums the gap by property: Oak Ridge $84k, Maple Court $51k), then `make_chart`, and answers with the chart and the SQL.

| Tool | What it does | AI or code |
| --- | --- | --- |
| `describe_dataset` | Tables, columns, types, null %, min/max, distinct values for low-cardinality columns | Code |
| `run_sql` | Sandboxed, read-only DuckDB query; returns up to 50 rows plus a row count | Code |
| `investigate` | "Why did X change?" as one `GROUPING SETS` query; ranks dimensions by how concentrated the change is | Code |
| `make_chart` | Chooses a chart from the shape of the result (category + measure → bar; date + measure → line) | Code |
| `draft_schedule` / `draft_alert` | Compiles a request into fixed SQL and a cron spec, shown to the user to confirm | AI drafts, user confirms |
| `list_schedules` / `cancel_schedule` | Manage what already exists | Code |
| `remember` | Stores a business definition ("occupancy excludes down units") from the user's own turn | Code |

**Model.** One mid-tier model (Claude Sonnet 5.5, about $0.05 per question) for the whole loop, because writing correct SQL on messy data is where accuracy matters.

**Self-repair.** The agent retries up to 2 times on a SQL error, an empty result, an all-null result or an implausible magnitude, with the error and the relevant schema slice.

**Why not orchestrator–executor here.** A chat question is short and sequential. Handoffs would add 3–4 serial model calls, lose conversation context ("compare it to the month before"), and put AI in charge of fixed-rule work like choosing a chart. The parallel part, breaking a change down by dimension, is one SQL query.

## Patrol mode

Patrol is a long-running Temporal workflow that works like an asset manager: notice something, suspect a cause, check it, and tell the team only if it matters.

The scan finds symptoms in code; the orchestrator turns them into checkable suspicions, connecting signals (rising vacancy plus an R&M spike suggests slow unit turns); investigators confirm and put a dollar figure on each; the critic re-checks before anything is pushed.

**Roles and tools.** The scanner and publisher are plain code steps; the planner, investigators and critic are AI agents, each with only the tools its job needs.

| Role | Kind | Tools | Example |
| --- | --- | --- | --- |
| Scanner | Code | `profile_dataset`, `compare_versions`, `flag_anomalies` | "Maple Court vacancy went from 4% to 9%" |
| Planner (orchestrator) | AI agent | `get_past_findings`, `get_feedback`, `describe_dataset` | Proposes 3 hypotheses, skips last week's Oak Ridge finding |
| Investigator (one per hypothesis, in parallel) | AI agent | `run_sql`, `investigate`, `estimate_impact` | 6 floor-1 two-bedrooms vacant 45+ days, about $17k a year |
| Critic | AI agent | `run_sql`, `check_materiality`, `check_novelty` | Recounts independently; drops a finding under the $5k threshold |
| Publisher | Code | `rank_findings`, `send_teams_card`, `record_finding` | One Teams card with Show me / Not useful / Snooze |

**How the scanner works.** It computes each property's key metrics (vacancy, loss-to-lease, delinquency, days vacant, expirations by month, each T12 expense line), compares each one with three kinds of normal, and writes a signal for every rule that fires. Rules are simple and explainable, and thresholds are settings that feedback can tune.

| Compare with | Question | Example rule |
| --- | --- | --- |
| Its own past | Is this getting worse? | Vacancy up more than 2 points since the previous version |
| Its own trend | Is this month unusual? | Expense line more than 25% above its 3-month average |
| Its peers | Is this property out of line? | Value more than 1.5× the portfolio average |

**Example: Maple Court (120 units), November data uploaded as a new version**

| Property | Vacancy, October | Vacancy, November |
| --- | --- | --- |
| Maple Court | 4.2% (5 units) | 9.2% (11 units) |
| Oak Ridge | 5.0% | 5.6% (10 units) |
| Pine Terrace | 4.2% (4 units) | 4.2% (4 units) |

Maple Court's T12 repairs and maintenance is $24.8k in November against a 3-month average of $18.0k (+38%). Two rules fire, and the scanner writes two signals:

```json
[
  {
    "type": "vacancy_increase",
    "property": "Maple Court",
    "value": 9.2, "previous": 4.2, "portfolio_avg": 6.3,
    "rule": "vacancy up > 2 pts vs previous version",
    "rough_impact_usd_per_month": 8700
  },
  {
    "type": "expense_spike",
    "property": "Maple Court",
    "line_item": "Repairs & Maintenance",
    "value": 24800, "avg_3m": 18000, "change_pct": 38,
    "rule": "expense line > 25% above 3-month average"
  }
]
```

The scanner stops there. The planner connects the two signals (vacancy and repairs both up at one property suggests slow unit turns), an investigator confirms 6 floor-1 two-bedrooms vacant 45+ days, and that becomes the pushed finding. Figures are illustrative.

**Why code, not AI:** free, checks every property and metric every cycle, and every signal names the rule that fired. The one-day build covers 4 rules: vacancy, loss-to-lease, delinquency and expense spikes.

**Scanner rules as data.** Rules are YAML files, not code, so anyone can read and contribute them; the scanner is a small engine that loads and runs them. Metrics define how a number is computed (engineer-reviewed SQL); rules say when that number is a problem and only reference a metric by name.

```yaml
# metrics/vacancy_pct.yaml
id: vacancy_pct
source: rent_roll
grain: [property]
sql: COUNT(*) FILTER (WHERE status = 'Vacant') * 100.0 / COUNT(*)
unit: percent

# rules/vacancy_increase.yaml
id: vacancy_increase
metric: vacancy_pct
compare: { against: previous_version, change_gt: 2 }
severity: high
impact: { usd_per_month: "(value - previous) / 100 * units * avg_rent" }
message: "{property} vacancy rose from {previous}% to {value}%"
owner: asset-mgmt-team
enabled: true
```

- **Engine:** validates every file with a Zod schema, computes each metric once in sandboxed DuckDB, applies the comparison (`previous_version`, `trailing_avg`, `portfolio_peers`) in code, and writes a signal per rule that fires.
- **Contributing:** a pull request adding a YAML file; CI validates it and dry-runs it on sample data to show what it would have flagged. Later: a Rules page for asset managers, and drafting a rule from chat.
- **One format for alerts and rules:** a user's alert is a personal rule; a scanner rule is a shared one.
- **Guardrails:** metric SQL is engineer-reviewed; every rule has an owner, can be disabled, and is versioned in git; repeated Not useful feedback suggests raising a threshold.
- **One-day scope:** `metrics/` and `rules/` folders with 4 rules, the loader and engine, and `npm run rules:test`.

**How an investigator works.** It is an AI agent with one assignment: prove or disprove one hypothesis with SQL and put a dollar figure on it. Each query depends on the last result, and it stops when the evidence is enough or the budget (6 steps, $0.10) runs out.

**Example: hypothesis H2 at Maple Court.** The planner hands it: "Units are taking longer to turn, which explains both the vacancy jump (4.2% → 9.2%) and the R&M spike (+38%)."

| Step | Tool | Result | Reasoning |
| --- | --- | --- | --- |
| 1. How long have vacant units been empty? | `run_sql` | 6 units vacant 46–61 days; the other 5 under 3 weeks; all six were pre-leased on 31 October but the applicants cancelled | A distinct group, all floor-1 two-bedrooms |
| 2. Is it specific to that segment? | `investigate` | Floor-1 2BR vacancy 37.5% (6 of 16) vs 4.8% elsewhere; 100% of the increase | The whole increase is one segment |
| 3. Does the R&M timing match? | `run_sql` | R&M $16.4k (Sep) → $23.1k (Oct) → $24.8k (Nov); move-outs Sep 30 to Oct 15 | Spending rose the month the units emptied |
| Dead end | — | T12 has R&M as a monthly total only | Notes the limit rather than guessing a cause |
| 4. What is it costing? | `estimate_impact` | 6 × $1,450 × (53.5 − 21 normal turn days) / 30 | About $9.4k so far, $8.7k a month if it continues |

```json
{
  "hypothesis_id": "H2",
  "verdict": "confirmed",
  "finding": "6 floor-1 two-bedrooms at Maple Court vacant 46–61 days vs a ~21-day normal turn; 100% of the vacancy increase; R&M rose the same month.",
  "impact_usd": { "to_date": 9400, "per_month_if_continues": 8700 },
  "evidence": [ { "sql": "...", "rows": 11 }, { "sql": "...", "rows": 2 }, { "sql": "...", "rows": 4 } ],
  "confidence": "high",
  "limitations": "Cannot tie R&M spend to units; cause of delay needs work-order data.",
  "suggested_next_step": "Check work orders for floor-1 2BR units"
}
```

In parallel, another investigator tests H1 ("vacancy is concentrated in one building"), finds it spread evenly across buildings A and B, and returns rejected; nothing is pushed for it. The critic then recounts the six units independently, confirms the impact clears the materiality threshold and that the finding is new, and the publisher sends the Teams card. Figures are illustrative.

**How the critic works.** The critic is an AI agent set up as a skeptic: it does not trust the investigator's SQL and runs five checks on every confirmed finding before anything reaches a user.

| Check | Question |
| --- | --- |
| Recalculate independently | Does a different query give the same number? |
| Innocent explanations | Is there a normal reason: renovation, model unit, a data quirk? |
| Materiality | Is it big enough to bother someone? |
| Novelty | Have we already told them this? |
| Claims vs evidence | Does the wording claim more than the numbers prove? |

**Example: three findings from the Maple Court cycle; one goes out**

| Finding | What the critic checked | Verdict |
| --- | --- | --- |
| H2: Maple Court slow turns | Recounted from move-out and next-lease dates instead of the status column (6 = 6); no Down, Model or Renovation codes; $8.7k a month clears the threshold; no matching fingerprint. "Slow turns explain the R&M spike" rewritten to "R&M rose the same month these units emptied" | Approved with edits |
| H4: Pine Terrace delinquency 4.4% → 6.4% | Summed past-due balances unit by unit: 3.2%. Building subtotal rows ("Building A Total", "Building B Total") with no unit had slipped through ingestion and were counted twice | Rejected; data-quality issue logged as a new ingestion cleaning rule |
| H3: Oak Ridge loss-to-lease about $30k a year | Numbers correct, but the same finding was pushed on 28 November and changed only from $30.1k to $30.4k, under the 20% update threshold | Suppressed |

**Why a separate agent.** The investigator wants to confirm its hypothesis; the critic is told to find problems, and an agent checking its own work tends to agree with itself. Recalculating by a different path catches errors that re-running the same SQL would repeat, and rejected findings show where ingestion or rules need fixing. Figures are illustrative.

**How the publisher works.** The publisher is plain code: the critic decides what is true and worth saying; the publisher decides who gets it, when, where and in what form, sends it once, and records it.

| Step | What it does |
| --- | --- |
| 1. Rank | Sort approved findings by annual dollar impact × confidence × severity |
| 2. Route | Pick recipients: the property's asset manager, plus anyone subscribed (such as the regional manager) |
| 3. Apply push rules | Daily cap, quiet hours, snoozes, each user's severity setting |
| 4. Group | Several findings for one person and property become one card |
| 5. Render | Fill an Adaptive Card template with the critic's approved wording and numbers; no AI |
| 6. Send once | Send through the Messenger with an idempotency key, so a retry never sends twice |
| 7. Record | Save the fingerprint and deliveries, so the finding is never repeated |
| 8. Handle clicks | Show me opens the evidence; Not useful and Snooze feed back into later cycles |

**Example: end of the Maple Court cycle at 10:40 pm.** The critic approved two findings, and the asset manager has already had 2 of 3 pushes today.

| Finding | Annual impact if unaddressed | Confidence | What the publisher does |
| --- | --- | --- | --- |
| H2: Maple Court slow turns | About $104k ($8.7k × 12) | High | Ranked first; uses the last slot; held for quiet hours and sent at 8:00 am to the asset manager and, with operational wording listing the six units, to the regional manager |
| H5: Oak Ridge June expirations (22%, 40 leases) | About $14k (turnover risk) | Medium | Over the daily cap; goes into the next morning's digest |

The send uses idempotency key `f_8c21:user_am:2026-12-06`, and the record saves fingerprint `slow_turn|Maple Court|2BR-floor1|2026-11` with both deliveries. Show me opens a page with the six units, the SQL and an R&M chart; three Not useful clicks on one finding type suggest raising that rule's threshold; Snooze suppresses the property and finding type for 30 days.

**Why code, not AI.** Every step is a fixed rule, delivery must be reliable (no duplicates, no night messages, never over the cap), and AI could reword the critic's approved numbers. Figures are illustrative.

**How learn and sleep works.** The last step of each cycle is plain code: it records what the cycle taught the system, makes the next cycle use it, and waits for a reason to run again. Learning here means memory, statistics and suggested settings, not retraining a model.

| What it records | Used by |
| --- | --- |
| Baseline snapshot of this cycle's metrics | Scanner, as "previous" next cycle |
| Finding fingerprints and deliveries | Critic's novelty check |
| Feedback: Show me, Not useful with a reason, Snooze, replies | Planner and publisher |
| Rule hit rates: signals confirmed vs rejected by the critic | Threshold suggestions |
| Hypothesis yield by type | Planner's next guesses |
| Data-quality issues found by the critic | Ingestion rule suggestions |
| Cost and time per cycle | Budget monitoring |

**Example: after the Maple Court cycle.** On 6 December the asset manager opens Show me on the Maple Court card and the regional manager replies "flooring contractor delayed, fixed next week"; on 7 December the asset manager marks the Oak Ridge expirations digest item Not useful ("renewal plan in place").

| Rule (last 30 days) | Signals | Confirmed | Precision | Action |
| --- | --- | --- | --- | --- |
| `vacancy_increase` | 3 | 3 | 100% | None |
| `expense_spike` | 4 | 1 | 25% | Suggest raising the threshold from 25% to 35% |
| `delinquency_increase` | 1 | 0 | — | None: the miss was a data issue |

- The Oak Ridge expirations finding is suppressed until 1 July, after the June expirations.
- The critic's rejected delinquency finding becomes a suggested ingestion rule: drop rows with no unit whose label ends in "Total".
- The planner's memory for the next cycle: Maple Court slow turns already reported (contractor delay, fix expected the week of 14 December); Oak Ridge expirations not wanted; lone expense-spike signals are often false.
- Threshold changes and ingestion rules are suggestions that a person approves; snoozes and suppressions apply at once.

```ts
// GoalWorkflow (patrol), end of cycle
await recordLearning(cycleResult);                                     // activity
const woke = await condition(() => newDataArrived, msUntil(nextRun));  // e.g. Monday 6:00 am
await continueAsNew(nextState);                                        // fresh history, same patrol
```

**Sleep.** Patrol wakes on its schedule or early when a `newData` signal arrives. The timer is durable, so a worker restart does not lose it, and `continueAsNew` keeps each cycle's history small so patrol can run for months.

**Next cycle (8 December, December data uploaded).** The scanner compares against the November baseline: Maple Court vacancy is down to 6.7%. The planner skips Oak Ridge expirations and lone expense spikes. The critic sees the Maple Court fingerprint with a large, positive change and allows a short update: "3 of the 6 slow-turn units are now leased; vacancy back to 6.7%." Figures are illustrative.

**Why orchestrator–executor fits here and not in chat.** Patrol subtasks need real reasoning, are independent, run in parallel and take minutes; a separate critic reduces false positives. The workflow runs indefinitely, so it needs durable state, retries and crash recovery, which is what Temporal provides.

**What patrol looks for**

| Finding | Example push |
| --- | --- |
| Loss-to-lease | 14 Oak Ridge renewals in the next 60 days are $180 below market: about $30k a year |
| Long-vacant units | 6 units vacant over 45 days at Maple Court, all floor-1 two-bedrooms |
| Rising delinquency | Oak Ridge delinquency rose from 3.1% to 5.6% in two months, concentrated in 2 buildings |
| Expense spike | T12 repairs and maintenance up 38% on the 3-month average |
| Expiration cluster | 22% of leases expire in June: turnover risk |
| Concession creep | Average concession per new lease doubled since Q2 |

The figures above are illustrative; the demo data will produce its own.

**Push rules**

- Push only findings above a materiality threshold (default $5k a year or a 2-point rate change).
- At most 3 pushes per user per day; findings over the cap go into the next morning's digest. No pushes during quiet hours (default 9 pm to 8 am in the user's time zone).
- Never repeat a finding: each has a fingerprint (type, property, segment, period).
- Every number in a push must appear in the critic's verified query results.
- Not useful and Snooze responses suppress that finding type or property in later cycles.
- Each cycle has a hard model-spend cap (default $0.50).

## Task mode

A long request from chat ("prepare a portfolio health report for Oak Ridge and send it to me") runs as a one-time goal on the same `GoalWorkflow` engine as patrol, and the result is delivered later to Teams or the web.

**Flow**

1. The chat agent recognises a long or multi-step request and calls `start_task(goal)` instead of answering inline.
2. It replies at once with a plan, an estimated time and cost, and Start / Edit buttons.
3. On Start, `GoalWorkflow` runs: the planner splits the goal into steps and marks which can run in parallel; executors (Analyst, Investigator, Critic, Writer) carry them out.
4. The planner may re-plan after each step, for example adding a drill-down when a step finds something large.
5. If it needs a decision ("asking rent or market survey for loss-to-lease?"), it sends a Teams card and waits for the answer.
6. The Writer assembles a markdown report; the critic checks every number against query results.
7. Delivery: a Teams card with the headline findings and a link to the full report on the web. Follow-up questions in chat can refer to the report.

**Chat tools added:** `start_task`, `task_status` ("how's my report going?") and `cancel_task`.

**Guardrails:** the plan is confirmed before it runs, each task has a model-spend cap (default $1) and a step cap (default 12), and progress events are written to Postgres for the web UI.

**Data limits.** Tasks use portfolio data only. Market analysis needs market rents, comparables and submarket trends that uploads do not contain; it would come from a `market_data` tool backed by BubbleGum's Market Intelligence product or web research, added later as another executor.

**Example tasks for the demo:** portfolio health report, property deep dive, renewal-risk report for the next 90 days.

## Scheduled reports and alerts

Schedules and alerts are compiled into fixed SQL when they are created, so every run measures the same thing the same way; AI only writes the message.

**Creating one**

1. The user asks: "Every Monday at 9, send me occupancy by property" or "Tell me if any property's delinquency goes above 5%".
2. The chat agent drafts a spec: SQL, cron expression, time zone (from the Teams activity's `localTimezone`), and for alerts the metric, operator and threshold.
3. A confirmation card shows the spec in plain words and the next three run times. Only a button click confirms; text the model writes never counts as confirmation.
4. On confirm, a Temporal Schedule is created on the worker.

**Each run**

- **Report:** run the stored SQL, have Claude Haiku 5.5 write a short summary of the fresh numbers, send to Teams.
- **Alert:** run the stored SQL and evaluate the condition in code. State moves OK → FIRING → OK, and a message is sent only on a change of state. A condition must hold for 2 consecutive runs before firing, to avoid flapping.
- Each run carries an idempotency key, so a retry never sends twice.

**Managing them.** "Show my schedules" and "cancel the Monday report" work in chat on the web and in Teams.

**Demo note.** An uploaded file never changes, so alerts and patrol are demonstrated by uploading a "next month" version of the dataset. In production this would be BubbleGum's daily data refresh.

## Data layer

Accuracy is decided at ingestion: files are cleaned, converted to Parquet and reconciled against their own totals before any question is answered.

| Data | Store |
| --- | --- |
| Original upload | Vercel Blob, private access |
| Cleaned tables, one Parquet file per sheet and dataset version | Vercel Blob, private access |
| Schema profile, business definitions, Teams conversation references, finding fingerprints, feedback, alert state | Postgres (Neon) |
| Schedules, patrol workflow state and history | Temporal Cloud |

**Ingestion cleaning** (multifamily exports from systems such as Yardi or RealPage are messy)

- Detect the header row; drop title rows above it and handle merged header cells.
- Drop total and subtotal rows, and report how many were removed.
- Unpivot T12 months-as-columns into one row per line item and month.
- Convert Excel serial dates, "$1,234" strings and "(1,234)" accounting negatives.
- Normalise column names to snake_case and keep a map back to the original labels.
- Load each sheet as its own table and flag candidate join keys (such as unit or property ID). Collapse rent rolls with one row per charge into one row per unit, dropping per-unit Total charge rows, and link the Future Residents section to its units so pre-leased vacancies are not counted as vacant.

**Reconciliation panel.** After upload, show row counts and column sums next to the sheet's own total rows. In the demo, open the file in Excel and show `SUM()` matches.

**Dataset versions.** Re-uploading a file creates a new version. Patrol and alerts compare versions, which is how "next month's data" is simulated.

**Sandboxed queries**

1. Copy the dataset's Parquet files to local disk and load them as in-memory tables.
2. `SET enable_external_access=false; SET lock_configuration=true;` so queries cannot read URLs, other files or other datasets.
3. Check the statement is a single `SELECT` using DuckDB's own parser (`json_serialize_sql`), not a regex.
4. 20-second timeout; return at most 50 rows plus a row count to the model.

**Where DuckDB runs.** In the Vercel function for chat, verified in hour 1 (bundle size, native library). If it fails there, `run_sql` calls the worker over HTTP instead.

## Temporal design

Temporal runs only the work that is long-running or timed — patrol, tasks, schedules, alerts and confirmation waits; chat never touches it.

| Element | Kind | Purpose |
| --- | --- | --- |
| `GoalWorkflow` | Workflow: patrol (one per dataset, on a schedule) and tasks (one per request) | Plans, runs executors in parallel, re-plans, waits for user answers; patrol uses continue-as-new after each cycle to keep history small |
| `scan`, `rankAndPush`, `recordFindings` | Activities | Code steps of the cycle |
| `hypothesize`, `investigate`, `critique` | Activities | Each is a full AI SDK tool loop inside one activity, with a heartbeat per step |
| `ReportWorkflow`, `AlertWorkflow` | Workflows started by Temporal Schedules | Run stored SQL, write the message, send |
| `ConfirmScheduleWorkflow` | Workflow | Waits up to 24 hours for the confirm click, then creates the Schedule |
| `confirm` | Update | Returns the schedule ID or an error ("expired", "already confirmed") straight to the card |
| `newData` | Signal | Wakes patrol early when a new dataset version is uploaded |
| `sendTeams` | Activity | Proactive send with the bot's credentials, from the worker |

**Deployment**

- **Vercel:** web app, Teams webhook and chat agent; uses the Temporal client (Node runtime, connection cached on `globalThis`, API-key auth) only to start workflows, send updates and signals.
- **Temporal Cloud:** server, Schedules, history and UI.
- **Worker on Railway:** a long-running Node process; Vercel functions cannot host it.

**Rules**

- No model calls, network calls, `Date.now()` or randomness in workflow code.
- AI SDK `maxRetries: 0`, so only Temporal retries. Retry 429 and 5xx; Zod validation failures and 4xx are non-retryable.
- Activities pass dataset IDs and small result sets (at most 50 rows); larger results go to Blob by reference. Temporal Cloud caps a payload at 2 MB.
- Schedules set `timeZoneName`, overlap policy SKIP and a catch-up window. The demo uses `trigger()` rather than waiting for the cron.
- Progress events are written to Postgres for the web UI to poll; Temporal queries are for debugging only.

**Kill switch.** If Temporal and the worker are not working end to end by hour 1.5, switch to Vercel Workflow. Chat does not change.

## Teams integration

Teams is the riskiest dependency, so it is proven in hour 1: an echo reply and one proactive message, before any feature work.

**Registration (no Azure subscription)**

1. Check whether the tenant allows custom app upload: `teams login` reports "Sideloading: enabled/disabled".
2. Register with `teams app create --endpoint https://<app>.vercel.app/api/teams/messages`. This creates a single-tenant Entra app and secret; new multi-tenant bots are no longer allowed.
3. Install the app for the BubbleGum user and send a test message.
4. If upload is blocked, ask the BubbleGum team immediately; meanwhile demo in Microsoft 365 Agents Playground with web chat as the main surface.

**SDK.** Vercel's Chat SDK Teams adapter (`@chat-adapter/teams`), built for Next.js route handlers, with its Postgres state adapter. The Bot Framework SDK is archived and unsupported since 31 December 2025, so it is not used. The route verifies the Bot Framework JWT itself.

**Fast acknowledgement.** Teams expects a response within about 15 seconds. The route stores the conversation reference, sends "Working on it…", starts the work inside `after()` and returns 200 at once. The answer follows as a proactive message.

**Proactive messages.** Need the app installed in the user's personal scope, plus the stored `serviceUrl`, conversation ID, tenant ID and the user's Entra object ID, refreshed on every incoming message. Tokens come from the tenant-specific authority, not botframework.com.

**Cards.** Adaptive Cards with native Teams charts (`Chart.VerticalBar`, `Chart.Line`) and a `Table` of up to 10 rows, under the 40 KB message cap. Buttons (Confirm, Show me, Not useful, Snooze) use `Action.Execute` with schema 1.5 and update the card in place, so a button cannot be clicked twice.

**User linking.** The web app signs in with Microsoft (same tenant); the Entra object ID links a web user to their Teams user and datasets.

## Guardrails, cost and evaluation

The system acts on its own and pushes to people, so every action with side effects is confirmed by a person or bounded by code, and every number is checked against a query result.

**Guardrails**

- SQL is sandboxed and read-only (see Data layer).
- Spreadsheet content is treated as untrusted: wrapped in marked data blocks and truncated to 100 characters per cell, so a cell cannot instruct the agent.
- Schedules and alerts are created only by a confirm button rendered from the compiled spec.
- The Teams recipient is always the requesting user's stored conversation; the model cannot choose it.
- `remember` stores definitions only from user turns, never from tool output.
- Numbers check: after each answer or push, every number must appear in a query result from that turn (allowing for rounding, percentages and K/M formatting); otherwise the answer is regenerated or flagged.
- Web app requires Microsoft sign-in; requests are rate-limited.
- Secrets (AI Gateway key, bot secret, Temporal API key) live in Vercel and Railway environment variables.

**Cost (budget: $20)**

| Use | Model | Approximate cost |
| --- | --- | --- |
| Chat question | Claude Sonnet 5.5 | $0.05 |
| Patrol cycle (hypotheses, investigators, critic) | Claude Sonnet 5.5 | $0.20–$0.50, capped |
| Report or alert message | Claude Haiku 5.5 | Under $0.01 |
| Scan, charts, alert evaluation | None | $0 |

Per-request spend is tracked from AI Gateway usage data and shown in the web UI; each chat turn and patrol cycle has a hard cap.

**Evaluation**

- Known-answer set on a deliberately messy workbook: header offset, total rows, serial dates, currency strings, T12 months as columns, two sheets that need a join.
- Scored by comparing result sets (order-insensitive, numeric tolerance), each question run 3 times.
- Extra cases: an unanswerable question (should decline or ask), an ambiguous definition (should ask, then `remember`), a prompt-injection cell, alert compilation, and a patrol run with planted issues it must find.
- Run on demand and live in the demo, not on every push. Test data comes from `sample-data/generate.py`: synthetic Yardi-style and other-system rent rolls and T12s for three properties at two month-ends, with the planted findings used in this document and an answer key.

## Design decisions

Each major choice below has a rejected alternative and a stated reason, to explain in the walkthrough.

| Decision | Chosen | Rejected | Why |
| --- | --- | --- | --- |
| Chat architecture | One tool-loop agent | Orchestrator with 5 executors | Short sequential task; handoffs add latency, cost and lost context; most "agents" were fixed-rule code |
| Patrol and task architecture | Orchestrator, parallel investigators, critic | One agent | Independent hypotheses that need reasoning, run in parallel for minutes; a critic cuts false alarms |
| Durable runtime | Temporal, for patrol and schedules only | Temporal for everything; Vercel Cron | Patrol runs indefinitely and must survive crashes; free-plan Vercel Cron runs once a day and Vercel Schedules can be 15 minutes late |
| Numbers | AI writes SQL, DuckDB computes | Model reads the sheet | Exact, verifiable, works on large files |
| Schedules and alerts | Compiled to fixed SQL at creation | Re-run a plain-English instruction | Consistent results across runs, no flapping, auditable |
| Root cause | One `GROUPING SETS` query, ranked by concentration | An AI agent per dimension | Deterministic, fast and nearly free |
| Teams SDK | Chat SDK Teams adapter | Bot Framework SDK | Bot Framework is archived; the adapter is built for Next.js routes |
| Model tiering | Sonnet for reasoning, Haiku for narration | Strong planner, cheap SQL writer | SQL correctness is where accuracy is won |

**Where this goes beyond a chat analyst.** It extends an AI analyst in two directions BubbleGum described: into Teams, where people already work, and from answering questions to finding and pushing issues on its own.

## Risks and open questions

The two risks that could sink the demo are tenant permissions in Teams and wiring three services; both are checked in hour 1 with a fallback ready.

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Tenant blocks custom app upload | No Teams bot | Check in the first 15 minutes; ask the BubbleGum team; Agents Playground plus web chat as fallback |
| Proactive send fails (401) on a Teams-registered bot | No scheduled messages or pushes | Prove one proactive send in hour 1; use the tenant-specific token authority |
| Temporal and Railway not working by hour 1.5 | Patrol and schedules blocked | Switch to Vercel Workflow; chat unaffected |
| Worker outside Vercel seen as off-brief | Reviewer concern | Ask the BubbleGum team on day one; chat and the core product stay on Vercel |
| DuckDB fails in Vercel functions | Chat cannot query | Test in hour 1; route `run_sql` to the worker |
| Messy files parsed wrong | Confidently wrong numbers | Ingestion cleaning, reconciliation panel, messy-workbook evals |
| Patrol pushes noise | Users ignore it | Materiality threshold, critic, no-repeat fingerprints, 3 pushes a day |
| Model spend | Budget exhausted | Per-turn and per-cycle caps; spend shown in the UI |
| Live demo failure | Bad impression | Record a backup video of the Teams flow |

**Open questions for the BubbleGum team**

- Is running the Temporal worker outside Vercel acceptable?
- Does the BubbleGum account allow custom app upload in Teams?
- Is there a sample rent roll or T12 you would like used?
- Which findings matter most to your users: revenue (loss-to-lease, vacancy) or risk (delinquency, expenses)?

## Future channels: SMS

SMS is the next channel, aimed at on-site and regional property managers who are not at a desk in Teams; it is a third adapter on the same agent, not a new system.

- **Inbound:** a text to a Twilio number reaches a Vercel route `/api/sms`; the phone number identifies the user and their datasets.
- **Outbound:** replies, reports, alerts and patrol pushes go through the Messenger, which picks each user's preferred channel.
- **Format:** a short summary and a link to the full answer on the web, since SMS cannot show charts or cards.
- **Audience:** property and asset management staff, not residents; resident messaging is a different product that property management systems already offer.
- **Not in the one-day build:** US business texting needs 10DLC or toll-free registration, which takes days to weeks, plus opt-in, STOP handling and consent records.
- **Optional demo:** if time allows, an alert texts a verified phone through a Twilio trial account (outbound only, about 30 minutes).

## Future: per-client and per-operator rules

When the product serves many asset managers, the same rule library is configured in layers, with the most specific level winning, so each client and operator gets its own checks and thresholds without code changes.

In multifamily the asset manager works for the owner, and the operator is the property management company running the buildings; one asset manager often oversees several operators.

| Level | Decides | Example |
| --- | --- | --- |
| Library | Which rules exist, default thresholds | BubbleGum's standard checks |
| Asset manager (client) | Which rules apply, client thresholds | Acme flags vacancy at +1.5 points, not +2 |
| Operator | Rules matching the management agreement and data | Turn time under 10 days for one operator's properties |
| Property | Exceptions, optionally time-limited | Vacancy rules off during a lease-up until a set date |
| User | Who gets what, and where | Asset manager: high severity only; regional manager: all findings for their properties |

```yaml
# overrides/acme-capital.yaml
tenant: acme-capital
rules:
  vacancy_increase: { compare: { change_gt: 1.5 } }
  expense_spike: { enabled: false }
scopes:
  - operator: greystar
    rules:
      turn_time_slow: { enabled: true, compare: { days_gt: 10 } }
  - property: maple-court
    until: 2027-06-30
    rules:
      vacancy_increase: { enabled: false }
```

- **Routing:** one finding can go to the asset manager and to the operator's regional manager, worded for each; SMS fits on-site staff.
- **Operator comparison:** the same rules across operators show which one breaks turn-time or delinquency rules most often, useful at management-contract renewal.
- **Prerequisites:** data and overrides isolated per client with every query scoped to it, edit permissions by role, and an audit trail of threshold changes.

## Build plan and demo

Risky setup comes first, both required features are done and the links emailed by the end of hour 4, and the goal engine (patrol and tasks) gets hours 5 to 7.

If anything slips, patrol shrinks to fewer finding types; Teams, accuracy and the rehearsal hour are never cut.

**Demo script (about 12 minutes)**

1. Upload a messy rent roll and T12 on the web; the reconciliation panel shows totals matching the sheet. Open Excel and compare `SUM()`.
2. Ask "What's occupancy by property?"; show the answer, chart and SQL.
3. Ask "Why did Maple Court's revenue drop?"; show the breakdown by unit type and floor.
4. Say "Every Monday at 9, send me occupancy by property"; confirm on the card. Switch to Teams, trigger it, and show the report arrive.
5. Ask a question in Teams to show chat works there too.
6. In Teams, ask for a health report on Maple Court and confirm the plan; it arrives about 2 minutes later. Then start patrol. Open the Temporal UI to show the hypotheses and the parallel investigator branches. Findings arrive in Teams with dollar figures.
7. Click Not useful on one finding. Upload "next month's" data: patrol pushes only the new issue and skips the one already reported.
8. Close on the design decisions table and SMS as the next channel.
