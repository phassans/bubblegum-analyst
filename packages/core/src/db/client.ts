import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "../config";
import * as schema from "./schema";

export type Database = ReturnType<typeof createDb>;

function createDb() {
  // Small pool: serverless functions each hold their own.
  const client = postgres(env().DATABASE_URL, { max: 3, prepare: false });
  return drizzle(client, { schema });
}

const globalForDb = globalThis as unknown as { __db?: Database };

/** One pool per process (survives Next.js hot reload in dev). */
export function db(): Database {
  globalForDb.__db ??= createDb();
  return globalForDb.__db;
}
