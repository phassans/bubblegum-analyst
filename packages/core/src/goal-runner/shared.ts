import { tool } from "ai";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { ALL_DATA, catalog, profileTables } from "../catalog";
import { db, goalEvents, goals, type Goal } from "../db";
import type { GoalEventDetail, GoalKind } from "../goals/types";

/** Model-spend caps per goal (USD, from AI Gateway's reported cost). Steps past the cap are skipped. */
export const SPEND_CAP_USD: Record<GoalKind, number> = { patrol: 1.5, task: 1.0 };
/** At most this many hypotheses or sub-questions per goal. */
export const MAX_WORK_ITEMS = 4;
/** Tool-loop steps per investigator. */
export const INVESTIGATOR_STEPS = 8;

export async function loadGoal(goalId: string): Promise<Goal> {
  const goal = await db().query.goals.findFirst({ where: eq(goals.id, goalId) });
  if (!goal) throw new Error(`Goal ${goalId} not found`);
  return goal;
}

export async function recordEvent(goalId: string, detail: GoalEventDetail): Promise<void> {
  await db().insert(goalEvents).values({ goalId, detail });
}

/** Add what one model call (or a whole tool loop) cost to the goal's running total. */
export async function addCost(goalId: string, costUsd: number): Promise<void> {
  if (costUsd > 0) await db().update(goals).set({ costUsd: sql`${goals.costUsd} + ${costUsd}` }).where(eq(goals.id, goalId));
}

export async function overBudget(goal: Goal): Promise<boolean> {
  const fresh = await loadGoal(goal.id);
  return fresh.costUsd >= SPEND_CAP_USD[fresh.kind];
}

/** AI Gateway reports the dollar cost of each call in provider metadata; sum it over steps. */
export function costOf(result: { steps?: { providerMetadata?: unknown }[]; providerMetadata?: unknown }): number {
  const calls = result.steps?.length ? result.steps : [result];
  return calls.reduce((total, step) => {
    const gateway = (step.providerMetadata as { gateway?: { cost?: string | number } } | undefined)?.gateway;
    const cost = Number(gateway?.cost ?? 0);
    return total + (Number.isFinite(cost) ? cost : 0);
  }, 0);
}

/**
 * The read-only data tools agents in the engine get: the same sealed DuckDB as chat, always over all
 * current data. Every query's SQL is captured so findings can show their evidence.
 */
export function analysisTools(captured: string[], onQuery?: (purpose: string) => void) {
  return {
    describe_data: tool({
      description: "List the tables with their columns, types and the distinct values of low-cardinality columns.",
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const tables = await catalog.listTables(ALL_DATA);
          return await catalog.withDatabase((database) => profileTables(database, tables));
        } catch (error) {
          return { error: String(error) };
        }
      },
    }),
    run_sql: tool({
      description: "Run one read-only DuckDB SELECT over all uploaded data. Returns at most 50 rows.",
      inputSchema: z.object({
        purpose: z.string().describe("One line: what this query checks"),
        sql: z.string().min(1),
      }),
      execute: async ({ purpose, sql: query }) => {
        onQuery?.(purpose);
        try {
          const result = await catalog.withDatabase((database) => database.query(query, { maxRows: 50 }), { forSql: query });
          captured.push(query);
          return result;
        } catch (error) {
          return { error: error instanceof Error ? error.message : String(error) };
        }
      },
    }),
  };
}

export const DEFINITIONS = `Multifamily definitions (use exactly):
- Vacancy % = units with status 'vacant' AND NOT is_pre_leased / all units at that property and as_of.
- Delinquency % = SUM(past_due) / SUM(lease_rent) over occupied and notice units.
- Loss to lease = SUM(market_rent - lease_rent) over occupied and notice units, monthly; x12 for annual.
- T12 amounts are monthly by GL account (section rental_income | other_income | expense); expenses positive.
- A vacant unit loses its market_rent per month. A normal unit turn is about 21 days.
- Before calling an expense spike new, check the same month a year earlier and whether it reverses (annual true-ups, one-off invoices).

Dollar sizing (impactUsdPerYear). Use exactly the method for the finding's kind, so the same problem gets the same figure every run:
- vacancy / slow_turns: SUM(market_rent) of units vacant, not pre-leased, more than 21 days, at the latest as_of, x 12.
- delinquency: SUM(past_due) at the latest as_of over occupied and notice units, minus what the other properties' combined delinquency rate (their SUM(past_due) / SUM(lease_rent), excluding this property, as the scanner does) would imply for this property's lease rent (one-time amount, not x 12).
- loss_to_lease: monthly loss to lease at the latest as_of x 12.
- expense_spike: the excess over the line's Dec-Sep (or earliest available) monthly average, summed over the elevated months (one-time unless the line has stayed elevated 3+ months, then the monthly excess x 12).
- expirations: SUM(lease_rent) of leases ending in the peak month x 1 (one month of rent at risk).
- other kinds: the most conservative defensible figure, and say how it was computed.`;
