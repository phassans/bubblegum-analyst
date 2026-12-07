import { quoteIdent, type SealedDatabase } from "../query";
import type { TableInfo } from "./catalog";

export interface ColumnProfile {
  name: string;
  type: string;
  description?: string;
  /** Distinct values when there are only a few (property names, statuses, dates). */
  values?: (string | number)[];
}

export interface TableProfile {
  name: string;
  description: string;
  rowCount: number;
  columns: ColumnProfile[];
}

const MAX_LISTED_VALUES = 15;

/**
 * Give the model the shape of the data: columns, types, and the handful of values
 * it needs to write correct filters (exact property names, which as_of dates exist).
 */
export async function profileTables(database: SealedDatabase, tables: TableInfo[]): Promise<TableProfile[]> {
  // Sequential on purpose: queries share one connection, and a timed-out query's
  // interrupt() would cancel whichever query happened to be running.
  const profiles: TableProfile[] = [];
  for (const table of tables) {
    const columns: ColumnProfile[] = [];
    for (const column of table.columns) {
      const profile: ColumnProfile = { name: column.name, type: column.type, description: column.description };
      const values =
        column.type === "VARCHAR" || column.type === "DATE" ? await distinctValues(database, table.name, column.name) : undefined;
      columns.push(values ? { ...profile, values } : profile);
    }
    profiles.push({ name: table.name, description: table.description, rowCount: table.rowCount, columns });
  }
  return profiles;
}

async function distinctValues(database: SealedDatabase, table: string, column: string) {
  const col = quoteIdent(column);
  const result = await database.query(
    `SELECT DISTINCT CAST(${col} AS VARCHAR) AS v FROM ${quoteIdent(table)} WHERE ${col} IS NOT NULL ORDER BY 1 LIMIT ${MAX_LISTED_VALUES + 1}`,
    { maxRows: MAX_LISTED_VALUES + 1 },
  );
  if (result.rowCount > MAX_LISTED_VALUES) return undefined;
  return result.rows.map((r) => String(r.v));
}
