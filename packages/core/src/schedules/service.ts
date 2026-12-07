import { and, desc, eq, isNull, ne, or } from "drizzle-orm";
import { db, schedules, type Schedule } from "../db";
import { nextRun } from "./cadence";
import { temporalScheduleEngine, type ScheduleEngine } from "./engine";
import type { Cadence, ScheduleAction } from "./types";

export interface NewSchedule {
  destinationId: string;
  ownerDestinationId?: string;
  title: string;
  cadence: Cadence;
  action: ScheduleAction;
}

export interface ScheduleView extends Schedule {
  nextRunAt: string | null;
}

/** CRUD for schedules. Postgres is the source of truth; the engine only holds timers. */
export function createScheduleService(engine: ScheduleEngine = temporalScheduleEngine) {
  return {
    async create(input: NewSchedule): Promise<ScheduleView> {
      const next = nextRun(input.cadence); // validates before anything is stored
      const [row] = await db().insert(schedules).values(input).returning();
      if (!row) throw new Error("Failed to create schedule");
      try {
        await engine.register(row);
      } catch (error) {
        await db().delete(schedules).where(eq(schedules.id, row.id));
        throw error;
      }
      return { ...row, nextRunAt: next.toISOString() };
    },

    /** All non-cancelled schedules, or only those created by one conversation. */
    async list(filter: { owner?: string } = {}): Promise<ScheduleView[]> {
      const rows = await db()
        .select()
        .from(schedules)
        .where(and(ne(schedules.status, "cancelled"), filter.owner ? ownedBy(filter.owner) : undefined))
        .orderBy(desc(schedules.createdAt));
      return rows.map(withNextRun);
    },

    async get(id: string): Promise<Schedule | undefined> {
      return db().query.schedules.findFirst({ where: eq(schedules.id, id) });
    },

    /** With `owner`, only a schedule created by that conversation can be cancelled (agent tools). */
    async cancel(id: string, filter: { owner?: string } = {}): Promise<Schedule> {
      const row = await this.get(id);
      if (!row) throw new Error(`No schedule with id ${id}`);
      if (filter.owner && (row.ownerDestinationId ?? row.destinationId) !== filter.owner) {
        throw new Error(`Schedule ${id} was not created in this conversation.`);
      }
      await engine.unregister(row);
      const [updated] = await db().update(schedules).set({ status: "cancelled" }).where(eq(schedules.id, id)).returning();
      return updated ?? row;
    },

    async triggerNow(id: string): Promise<void> {
      const row = await this.get(id);
      if (!row) throw new Error(`No schedule with id ${id}`);
      await engine.trigger(row);
    },
  };
}

/** Rows from before owners were recorded fall back to their delivery destination. */
function ownedBy(owner: string) {
  return or(eq(schedules.ownerDestinationId, owner), and(isNull(schedules.ownerDestinationId), eq(schedules.destinationId, owner)));
}

function withNextRun(row: Schedule): ScheduleView {
  if (row.status !== "active") return { ...row, nextRunAt: null };
  try {
    return { ...row, nextRunAt: nextRun(row.cadence).toISOString() };
  } catch {
    return { ...row, nextRunAt: null };
  }
}

export type ScheduleService = ReturnType<typeof createScheduleService>;
