# Patrol and tasks: the goal engine

Chat answers quick questions. Anything long-running is a **goal** on one durable engine:

- **Patrol** has a standing goal: *find risks and inefficiencies that cost money, check each one, and push only material, new findings with a dollar figure.* It runs by itself every day and after new data is uploaded (see [When patrol runs](#when-patrol-runs)), and on demand from the Patrol page (**Run patrol now**) or chat ("run patrol").
- **A task** is a one-time goal handed off from chat, e.g. "prepare a health report on Maple Court". The agent proposes a plan, you confirm, and the report is delivered a few minutes later to the web inbox or Teams. Ask "how's my report going?" any time.

In the app, **What is Patrol?** (Patrol page header) explains it with your own data: the last runs as a funnel (symptoms flagged by rules → hypotheses → confirmed with SQL → passed the critic → sent to you) and one real finding traced stage by stage. The **Tour** walks through the page.

Both run the same Temporal workflow, `goalWorkflow` (`apps/worker/src/workflows.ts`), one activity per stage, so a deploy or crash mid-run resumes instead of starting over.

```
          ┌──────────── patrol ────────────┐      ┌──────── task ────────┐
Goal  →   Scanner (code) → Planner (AI) → Investigators (AI, parallel) → Critic (AI)   → Publisher (code)
                                         └─────────────────────────────→ Writer (AI)  → Publisher (code)
```

## When patrol runs

| Trigger | How | Code |
|---|---|---|
| **Daily** (default 7:00 am, `DEFAULT_TIMEZONE`) | A Temporal Schedule `patrol-daily`, created or updated by the worker at startup from `PATROL_DAILY_CRON`. Durable: a restart or deploy never loses it. | `goals/auto.ts`, `patrolTickWorkflow` |
| **After an upload** (web or a Teams attachment) | Every saved file sends a `newData` signal to one workflow, `patrol-new-data` (signal-with-start). It waits until uploads have been quiet for 2 minutes, so a batch of files leads to one patrol titled with what arrived. | `catalog/upload.ts`, `patrolOnNewDataWorkflow` |
| **On demand** | Run patrol now, or "run patrol" in chat. | `goalService.startPatrol` |

Only one patrol runs at a time; a second **Run patrol now** is refused with "Patrol is already running". An automatic trigger that finds one running does not skip, because its data may be newer than what the running cycle scanned: it tries again every 5 minutes, up to 6 tries (about 25 minutes), and only then gives up. `PATROL_AUTO=off` removes the daily schedule and stops upload triggers. The Patrol page shows the schedule, the next run, and when it is waiting for uploads to settle.

## The stages

| Stage | Kind | What it does | Code |
|---|---|---|---|
| **Scanner** | Code, no AI | Computes metrics over all uploaded rent rolls and T12s (and any table a watch covers) and applies the rules. Each rule compares a metric with a threshold, its own previous version, its trailing average, or its peers, and emits a *signal* (a symptom, not a conclusion). | `packages/core/src/rules/engine.ts` |
| **Planner** | AI (orchestrator) | Reads the signals plus memory (what was already reported, what users dismissed) and proposes at most 4 hypotheses, connecting related symptoms ("vacancy up and make-ready costs up at one property → slow unit turns"). Watch hits it leaves out are added in code (see [Watches](#watches-rules-from-chat-over-any-spreadsheet)). For a task, splits the goal into parallel sub-questions. | `goal-runner/planner.ts` |
| **Investigators** | AI (executors), in parallel | Each gets one hypothesis and read-only SQL tools over the sealed DuckDB. It queries step by step, answers *did the hypothesis hold?* and *is something costing money here?* separately, and sizes the problem with a fixed method per finding kind. | `goal-runner/investigator.ts` |
| **Critic** | Code checks, then AI | Code first: below materiality ($5k/yr), already reported (same scanner signal within 30 days, impact moved under 20%), or dismissed by a user. Then an AI skeptic recalculates by a different query path, looks for innocent explanations (true-ups, model or down units, data quirks), trims overclaiming and corrects the dollar figure. Code checks run again on the corrected figure. | `goal-runner/critic.ts` |
| **Writer** (tasks) | AI | Combines the investigators' answers into one report, using only their numbers. | `goal-runner/writer.ts` |
| **Publisher** | Code | Ranks approved findings by impact × confidence and sends at most 3, once (idempotent delivery). Watch hits get up to 3 slots of their own, since they often have no dollar figure. Approved findings over the limit are held and sent by a later run within 7 days. Everything sent is recorded so it is not repeated. | `goal-runner/publisher.ts` |

Every stage writes to a progress log (`goal_events`) that the Patrol page shows live.

## Rules

Defaults are reviewed YAML, contributed by pull request:

- `packages/core/rules/metrics.yaml`: how a number is computed (engineer-reviewed SQL returning `property, subject, period, value`).
- `packages/core/rules/rules.yaml`: when that number is a problem.

```yaml
- name: vacancy_increase
  metric: vacancy_pct
  compare: previous_version        # or trailing_avg (with window) or portfolio_peers
  when: { change_points: { gt: 2 } } # also change_pct, ratio, value
  severity: high
  label: Vacancy up more than 2 points since the previous rent roll
```

The **Rules** tab on the Patrol page can turn a rule on or off, change thresholds and severity, and add new rules over the existing metrics. Those changes are stored in Postgres (`rule_settings`) on top of the YAML and used from the next run; **Reset** restores the reviewed default. New metrics (SQL) are not editable in the UI: they go through code review. Each rule shows the distinct problems it flagged in the last 30 days and how many the critic confirmed, so noisy rules are easy to spot.

## Watches: rules from chat, over any spreadsheet

The YAML rules cover rent rolls and T12s. A **watch** extends patrol to any table the user uploads (sales, inventory, budgets…), set up by chatting:

> "Keep an eye on my inventory and tell me whenever an item drops below its reorder level."

1. The analyst writes the metric SQL (`property` = the thing watched, e.g. a SKU or a rep; `subject`; `period` from a date column in the data as a date or `YYYY-MM`, so periods sort in time order, or `'current'`; `value`) and picks a comparison: `threshold` (the latest value alone, no history needed), `previous_version`, `trailing_avg` or `portfolio_peers`.
2. `preview_watch` checks it against today's data before anything is saved: the SQL runs (SELECT only, enforced by DuckDB's parser), returns the right columns, has history if the comparison needs it, and flags at most 15 things (more is noise: tighten or aggregate). The user sees the rule in plain words and what it would flag today.
3. Only after the user says yes, `save_watch` stores it as a custom rule carrying its own SQL (`rule_settings`, name prefixed `watch_`, no schema change). It appears in the Rules tab marked **From chat**, with the user's words and the SQL, and can be tuned, turned off or deleted there or in chat (`list_watches`, `remove_watch`).

From then on it runs with the built-in rules on every upload and daily run, through the same planner, investigators and critic, with three differences:
- **Watch hits are not crowded out.** The planner is capped at 4 hypotheses; watch hits it leaves out get their own work items in code (`uncoveredWatches`), up to 3 per run. When more fire, watches take turns: the one planned longest ago goes first. A hit is skipped if the user dismissed or snoozed it, if it was reported in the last 30 days, or if the user marked it resolved and it still fires (data often lags the fix).
- **No dollar threshold.** The user asked to hear about the condition, so the $5k/yr materiality check does not apply; the investigator and critic check it is real (not a partial period, duplicate or total row) and explain why it happened, sizing it in dollars only when the data has money in it.
- **A broken watch never breaks patrol.** If a watch's SQL stops working (its file re-uploaded with other columns), that watch is skipped with a note in the run log, and its open findings are not resolved, because nothing was checked.

Uploads replace a file of the same name rather than versioning it, so watches over generic data compare periods *inside* the data (e.g. weekly revenue from a date column), or use a threshold or peers.

## Memory and feedback

- **Fingerprints.** A finding is keyed by the scanner signal(s) it explains (`rule|property|subject`), which code computes identically every run. A later finding sharing any signal with a published one is the same problem, however the model words it.
- **Novelty.** A published finding is not pushed again for 30 days unless its impact moves by more than 20%.
- **Teams card.** In Teams, patrol's message is an Adaptive Card: each finding with its dollar figure and evidence, and **Show me** (opens it on the Patrol page, outlined), **Ask** (starts a conversation about it in the chat), **Useful**, **Not useful** and **Snooze** (30 days). Each finding has its own row of buttons. A click records the same feedback as the Patrol page and updates the card in place ("Marked not useful: patrol won't send this again", with **Undo**). The card is raw Adaptive Card JSON rebuilt from the database (`goals/card.ts`), so it always shows the current state; the Chat SDK's card helper would put every button at the bottom of the card. The web inbox gets the same content as markdown. Links use `APP_URL`. **Send to Teams** on a run (Patrol page, Runs tab) resends that run's card, with current feedback, without changing any findings.
- **Finding page** (`/patrol/findings/<id>`, where Show me lands): the case on the left (what patrol reported, the rule that fired, the planner's hypothesis, the investigator's notes, the critic's verdict, the investigator's queries re-run on today's data, and the same problem in other runs) and a chat about it docked on the right. The chat is about the finding's property: it says so in its header, and questions that name no property are answered for that property. A **Next steps** bar offers Ask the property manager (a note drafted to send by email or Teams), Watch it (an alert for better or worse), Remind me (a follow-up in 3 days) and Deep dive (a report); each puts a prepared request in the chat, and nothing is sent or scheduled until you confirm. The chat (id `finding-<id>`) gets the finding's brief from the server, is saved as "About: …" in chat history, and continues when you come back. In Teams, **Ask** on a card finding starts the same conversation in the chat, and the analyst can look findings up by itself (`recent_findings`, `get_finding`, `finding_feedback`), so "tell me more about the Maple Court one" works too.
- **Feedback.** *Not useful* stops a finding being pushed again (for good, however old the finding); *Snooze* hides it for 30 days; both are shown to the planner so it stops investigating them.
- **Dollar sizing** is fixed per kind (`goal-runner/shared.ts`), so the same problem gets the same figure every run: lost rent ×12 for vacancy, past-due above the peers' rate for delinquency (one-time), excess over baseline for expense spikes (one-time unless sustained 3+ months).

## Guardrails

- Model-spend cap per goal from AI Gateway's reported cost: patrol $1.50, task $1.00. Every agent step adds its cost to the goal's shared total as it happens, so parallel investigators and critics all stop once the cap is reached; unchecked findings are withheld and an over-budget task report falls back to the analysts' raw answers.
- One patrol at a time (from the web or chat): two concurrent cycles could both pass the novelty check.
- Cancelling a run stops its in-flight stages at their next step and before anything is sent.
- A retried stage replaces its earlier findings (one row per run and problem) instead of duplicating them, and two findings in one run that share a signal are merged into the higher-ranked one.
- Step caps: 8 tool-loop steps per investigator, 6 for the critic; at most 4 hypotheses per run.
- AI steps are tried at most twice (they cost money); code steps up to 3 times.
- One failed investigator does not fail the run: its hypothesis is recorded as "Could not finish" and the others' work is kept. If every investigator fails (e.g. the model provider is down), the run is marked failed with the reason, rather than reporting "nothing found".
- A retried critic step ignores the run's own earlier findings, so a retry never mistakes them for old news.
- Agents only ever run read-only SQL in the sealed DuckDB; delivery is idempotent.
- A typical patrol cycle takes about a minute and costs $0.10–0.50; a cycle with nothing new costs less.

## Where to look

| | |
|---|---|
| Workflow | `apps/worker/src/workflows.ts` (`goalWorkflow`) |
| Stages | `packages/core/src/goal-runner/` |
| Rules engine and settings | `packages/core/src/rules/`, `packages/core/rules/*.yaml` |
| Goal service (start, list, cancel, feedback) | `packages/core/src/goals/` |
| Chat tools | `start_task`, `task_status`, `cancel_task`, `run_patrol` in `packages/core/src/agent/tools.ts` |
| UI | `apps/web/src/components/patrol/`, page `/patrol` |
| Tests | `packages/core/test/patrol.test.ts` (rules, materiality, novelty, fingerprints, ranking), `packages/core/test/watches.test.ts` (watches: checks, turns, push slots) |

## Resolution: closing the loop

Each finding has a status: **Open**, **Working on it** or **Resolved**, set on its page (or by asking the analyst, on the web or in Teams).

- **Patrol resolves findings by itself.** At the start of every run, after the scan, any open finding that was sent is marked resolved when *every* rule behind it was checked on the current data and none fired. A rule that is disabled, or whose data is not loaded, is not checked, so it never counts as a fix; findings with no rule behind them are never auto-resolved; findings marked Not useful are left alone.
- **Announced once.** That run's message (web inbox and Teams card) has a *Resolved since last time* section, even when there is nothing new to report.
- **Recurrence is news.** If a problem patrol saw clear up comes back, it is reported again, inside the 30-day novelty window too. A finding *you* marked resolved while its rule still fires is not re-sent within 30 days (data often lags the fix).
- The Findings tab lists open findings (Working on it first) and a separate Resolved list; the Open findings count and dollar total exclude resolved ones.

## Not built yet

- Re-planning mid-run after a large finding; pausing a task to ask the user a question.
- Quiet hours and a per-user daily cap in the publisher.
- A critic pass over task reports.
- Threshold suggestions applied from rule precision (shown today, applied by a person).
