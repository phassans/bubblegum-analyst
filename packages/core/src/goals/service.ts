import { WorkflowNotFoundError } from "@temporalio/client";
import { and, desc, eq, gt, gte, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { env } from "../config";
import { db, destinations, findings, goalEvents, goals, type Destination, type Finding, type Goal, type GoalEvent } from "../db";
import { deliver, getDestination, teamsDestinations, webInbox } from "../delivery";
import { patrolCardForGoal } from "./card";
import { temporalClient, WORKFLOWS } from "../temporal";
import type { FindingFeedback, FindingStatus, GoalKind } from "./types";

export interface NewGoal {
  kind: GoalKind;
  title: string;
  goal: string;
  destinationId: string;
  ownerDestinationId?: string;
  triggerKey?: string;
}

export interface GoalView extends Goal {
  events: GoalEvent[];
  findings: Finding[];
  delivery: { kind: Destination["kind"]; label: string };
}

/** The standing goal patrol pursues every cycle. */
export const PATROL_GOAL =
  "Find risks and inefficiencies in the portfolio that cost money (vacancy, slow unit turns, delinquency, loss to lease, expense spikes, lease expirations), check each one, and push only material, new findings with a dollar figure.";

const workflowId = (goalId: string) => `goal-${goalId}`;

/**
 * Goals are the long-running side of the product: patrol (a standing goal) and tasks (a one-time
 * goal from chat) share one engine. Postgres holds the goal, its progress log and findings;
 * Temporal runs it durably on the worker.
 */
export const goalService = {
  async start(input: NewGoal): Promise<Goal> {
    if (input.triggerKey) {
      const existing = await db().query.goals.findFirst({ where: eq(goals.triggerKey, input.triggerKey) });
      if (existing) return existing;
    }
    // One patrol at a time (two cycles would each pass the novelty check before the other publishes):
    // the partial unique index goals_one_active_patrol rejects a second queued or running patrol.
    let row: Goal | undefined;
    try {
      [row] = await db().insert(goals).values(input).returning();
    } catch (error) {
      const constraint = uniqueViolation(error);
      if (constraint === "goals_one_active_patrol") throw new PatrolAlreadyRunningError();
      if (constraint === "goals_trigger_key" && input.triggerKey) {
        const existing = await db().query.goals.findFirst({ where: eq(goals.triggerKey, input.triggerKey) });
        if (existing) return existing;
      }
      throw error;
    }
    if (!row) throw new Error("Failed to create goal");
    try {
      const client = await temporalClient();
      await client.workflow.start(WORKFLOWS.goal, {
        workflowId: workflowId(row.id),
        taskQueue: env().TEMPORAL_TASK_QUEUE,
        args: [row.id, row.kind],
      });
    } catch (error) {
      await db().delete(goals).where(eq(goals.id, row.id));
      throw error;
    }
    return row;
  },

  /** A patrol cycle's goal. Delivers to Teams when a chat is connected, otherwise the web inbox. */
  async patrolInput(trigger: string): Promise<NewGoal> {
    const destination = await patrolDestination();
    return { kind: "patrol", title: `Patrol (${trigger})`, goal: PATROL_GOAL, destinationId: destination.id };
  },

  async startPatrol(trigger = "on request", triggerKey?: string): Promise<Goal> {
    return this.start({ ...(await this.patrolInput(trigger)), triggerKey });
  },

  async list(filter: { owner?: string; limit?: number } = {}): Promise<GoalView[]> {
    const rows = await db()
      .select({ goal: goals, destination: destinations })
      .from(goals)
      .innerJoin(destinations, eq(destinations.id, goals.destinationId))
      .where(filter.owner ? eq(goals.ownerDestinationId, filter.owner) : undefined)
      .orderBy(desc(goals.createdAt))
      .limit(filter.limit ?? 20);
    const ids = rows.map((r) => r.goal.id);
    if (ids.length === 0) return [];
    const [events, found] = await Promise.all([
      db().select().from(goalEvents).where(inArray(goalEvents.goalId, ids)).orderBy(goalEvents.createdAt),
      db().select().from(findings).where(inArray(findings.goalId, ids)).orderBy(desc(findings.impactUsdPerYear)),
    ]);
    return rows.map(({ goal, destination }) => ({
      ...goal,
      events: events.filter((e) => e.goalId === goal.id),
      findings: found.filter((f) => f.goalId === goal.id),
      delivery: {
        kind: destination.kind,
        label: destination.kind === "web" ? "Web inbox" : destination.kind === "teams" ? "Teams" : destination.address,
      },
    }));
  },

  async get(id: string): Promise<Goal | undefined> {
    return db().query.goals.findFirst({ where: eq(goals.id, id) });
  },

  /** With `owner`, only a goal started by that conversation can be cancelled (agent tools). */
  async cancel(id: string, filter: { owner?: string } = {}): Promise<Goal> {
    const row = await this.get(id);
    if (!row) throw new Error(`No goal with id ${id}`);
    if (filter.owner && row.ownerDestinationId !== filter.owner) throw new Error(`Goal ${id} was not started in this conversation.`);
    if (row.status !== "queued" && row.status !== "running") return row;
    try {
      const client = await temporalClient();
      await client.workflow.getHandle(workflowId(id)).terminate("cancelled by user");
    } catch (error) {
      if (!(error instanceof WorkflowNotFoundError)) throw error;
    }
    const [updated] = await db()
      .update(goals)
      .set({ status: "cancelled", finishedAt: new Date() })
      // Only a live goal: one that finished meanwhile keeps its status (and the findings it announced).
      .where(and(eq(goals.id, id), inArray(goals.status, ["queued", "running"])))
      .returning();
    return updated ?? row;
  },

  /** Feedback on a finding: the planner and publisher read it next cycle. Snooze lasts 30 days. */
  /**
   * Send a patrol run's card to Teams again (demos, or a missed message): the same card patrol sent, with
   * live buttons and current feedback. Changes no findings and no memory; logged in the inbox as a new message.
   */
  async resendToTeams(goalId: string): Promise<{ to: string }> {
    const goal = await db().query.goals.findFirst({ where: eq(goals.id, goalId) });
    if (!goal || goal.kind !== "patrol") throw new ResendError("Only patrol runs have a Teams card.");
    const card = await patrolCardForGoal(goalId);
    if (!card) throw new ResendError("This run sent no findings, so there is no card to send.");
    const original = await getDestination(goal.destinationId);
    const destination = original.kind === "teams" ? original : (await teamsDestinations())[0];
    if (!destination) throw new ResendError("No Teams chat is connected yet: message the bot in Teams once, then try again.");
    await deliver(destination, {
      title: `${goal.title}: findings to review (resent)`,
      body: goal.result ?? "Patrol findings, resent to Teams.",
      card,
      goalId,
      idempotencyKey: `${goalId}:resend:${Date.now()}`,
    });
    return { to: destination.label };
  },

  /** Record feedback on a finding, or clear it (null: Undo from the Teams card). */
  async feedback(findingId: string, feedback: FindingFeedback | null): Promise<Finding> {
    const snoozedUntil = feedback === "snoozed" ? new Date(Date.now() + 30 * 86_400_000) : null;
    const [row] = await db().update(findings).set({ feedback, snoozedUntil }).where(eq(findings.id, findingId)).returning();
    if (!row) throw new Error(`No finding with id ${findingId}`);
    return row;
  },

  /**
   * Open, Working on it, or Resolved (by the user), for the whole problem: every row with this finding's
   * fingerprint, so older rows of it cannot be resolved and announced later. Resolving what patrol already
   * resolved keeps patrol's resolution; reopening clears any resolution.
   */
  async setStatus(findingId: string, status: FindingStatus): Promise<Finding> {
    const finding = await db().query.findings.findFirst({ where: eq(findings.id, findingId) });
    if (!finding) throw new Error(`No finding with id ${findingId}`);
    if (status === "resolved" && finding.status === "resolved") return finding;
    const resolved = status === "resolved";
    const rows = await db()
      .update(findings)
      .set({
        status,
        resolvedAt: resolved ? new Date() : null,
        resolvedBy: resolved ? "user" : null,
        resolution: resolved ? "Marked resolved by you." : null,
        resolvedInGoalId: null,
      })
      .where(and(eq(findings.fingerprint, finding.fingerprint), resolved ? ne(findings.status, "resolved") : sql`true`))
      .returning();
    return rows.find((r) => r.id === findingId) ?? finding;
  },

  /**
   * What patrol currently stands behind: approved findings from the last 30 days, the latest per problem
   * (fingerprint), newest first. Includes ones with feedback so the page can show their state.
   */
  async openFindings(days = 30): Promise<Finding[]> {
    const since = new Date(Date.now() - days * 86_400_000);
    const rows = await db()
      .select()
      .from(findings)
      .where(and(gte(findings.createdAt, since), eq(findings.verdict, "approved"), isNotNull(findings.publishedAt)))
      .orderBy(desc(findings.createdAt));
    const latest = new Map<string, Finding>();
    for (const f of rows) if (!latest.has(f.fingerprint)) latest.set(f.fingerprint, f);
    return [...latest.values()].sort((a, b) => b.impactUsdPerYear - a.impactUsdPerYear);
  },

  /**
   * The memory patrol plans with and the novelty check uses: recent findings, plus any finding a user
   * marked Not useful or snoozed (still in force), however old, so that feedback never expires early.
   */
  async recentFindings(days = 60): Promise<Finding[]> {
    const since = new Date(Date.now() - days * 86_400_000);
    return db()
      .select()
      .from(findings)
      .where(
        or(gte(findings.createdAt, since), eq(findings.feedback, "not_useful"), and(eq(findings.feedback, "snoozed"), gt(findings.snoozedUntil, new Date()))),
      )
      .orderBy(desc(findings.createdAt));
  },
};

async function patrolDestination(): Promise<Destination> {
  const [teams] = await teamsDestinations();
  return teams ?? webInbox();
}

/** The constraint name of a Postgres unique violation (23505), looking through driver wrappers. */
function uniqueViolation(error: unknown): string | undefined {
  for (let e: unknown = error; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const { code, constraint_name: name } = e as { code?: unknown; constraint_name?: unknown };
    if (code === "23505") return typeof name === "string" ? name : "";
  }
  return undefined;
}

/** A resend that cannot happen for a reason the user can act on (shown as a 400, not a server error). */
export class ResendError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResendError";
  }
}

export class PatrolAlreadyRunningError extends Error {
  constructor() {
    super("Patrol is already running. Wait for it to finish, or cancel it on the Patrol page.");
    this.name = "PatrolAlreadyRunningError";
  }
}

export type GoalService = typeof goalService;
