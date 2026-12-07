import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import type { CellValue, ColumnType, Row } from "../ingest/types";
import { assertSingleSelect } from "./sql-guard";

export interface QueryResult {
  columns: string[];
  rows: Row[];
  /** Total rows the query produced; `rows` may be truncated to the cap. */
  rowCount: number;
  truncated: boolean;
}

export interface QueryOptions {
  maxRows?: number;
  timeoutMs?: number;
}

/** A table to expose to SQL, backed by one or more Parquet files. */
export interface TableSource {
  name: string;
  parquetFiles: Uint8Array[];
}

const DEFAULTS = { maxRows: 50, timeoutMs: 20_000 } satisfies Required<QueryOptions>;

/**
 * A throwaway, in-memory DuckDB that holds only the tables it was given.
 * Tables are loaded first; then external access is switched off and the
 * configuration locked, so model-written SQL can read those tables and nothing else:
 * no files, no network, no settings changes.
 */
export class SealedDatabase {
  private constructor(
    private readonly instance: DuckDBInstance,
    private readonly connection: DuckDBConnection,
  ) {}

  static async open(tables: TableSource[]): Promise<SealedDatabase> {
    const instance = await DuckDBInstance.create(":memory:", { threads: "2" });
    const connection = await instance.connect();
    const dir = await mkdtemp(path.join(tmpdir(), "sealed-"));
    try {
      for (const table of tables) {
        const files = await Promise.all(
          table.parquetFiles.map(async (bytes, i) => {
            const file = path.join(dir, `${table.name}_${i}.parquet`);
            await writeFile(file, bytes);
            return `'${file}'`;
          }),
        );
        if (files.length === 0) continue;
        await connection.run(
          `CREATE TABLE ${quoteIdent(table.name)} AS SELECT * FROM read_parquet([${files.join(", ")}], union_by_name = true)`,
        );
      }
      await connection.run("SET enable_external_access = false");
      await connection.run("SET lock_configuration = true");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    return new SealedDatabase(instance, connection);
  }

  async query(sql: string, options: QueryOptions = {}): Promise<QueryResult> {
    const { maxRows, timeoutMs } = { ...DEFAULTS, ...options };
    await assertSingleSelect(this.connection, sql);

    const timer = setTimeout(() => this.connection.interrupt(), timeoutMs);
    try {
      const reader = await this.connection.runAndReadAll(sql);
      const columns = reader.columnNames();
      const numeric = reader.columnTypes().map((t) => isNumericType(t.toString()));
      const all = reader.getRowObjectsJson();
      const rows = all.slice(0, maxRows).map((row) => normaliseRow(row, columns, numeric));
      return { columns, rows, rowCount: all.length, truncated: all.length > maxRows };
    } finally {
      clearTimeout(timer);
    }
  }

  close(): void {
    this.connection.closeSync();
    this.instance.closeSync();
  }
}

/** Run `fn` against a sealed database and always release it. */
export async function withSealedDatabase<T>(
  tables: TableSource[],
  fn: (db: SealedDatabase) => Promise<T>,
): Promise<T> {
  const database = await SealedDatabase.open(tables);
  try {
    return await fn(database);
  } finally {
    database.close();
  }
}

export function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function isNumericType(type: string): boolean {
  return /^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|U\w*INT|DECIMAL|DOUBLE|FLOAT)/.test(type);
}

/** DuckDB serialises BIGINT/DECIMAL as strings to keep precision; analysts want numbers. */
function normaliseRow(row: Record<string, unknown>, columns: string[], numeric: boolean[]): Row {
  const out: Row = {};
  columns.forEach((column, i) => {
    const value = row[column];
    out[column] = numeric[i] && typeof value === "string" ? Number(value) : toCell(value);
  });
  return out;
}

function toCell(value: unknown): CellValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  return JSON.stringify(value);
}

export type { ColumnType };
