import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DuckDBInstance } from "@duckdb/node-api";
import type { Row, TableSchema } from "../ingest/types";
import { quoteIdent } from "./engine";

/**
 * Encode rows as Parquet with the schema's exact column types, so every partition
 * of a table has identical types and unions cleanly at query time.
 */
export async function rowsToParquet(schema: TableSchema, rows: Row[]): Promise<Uint8Array> {
  const dir = await mkdtemp(path.join(tmpdir(), "parquet-"));
  const instance = await DuckDBInstance.create(":memory:");
  const connection = await instance.connect();
  try {
    const jsonFile = path.join(dir, "rows.ndjson");
    const parquetFile = path.join(dir, "out.parquet");
    await writeFile(jsonFile, rows.map((r) => JSON.stringify(r)).join("\n"));

    const columns = schema.columns.map((c) => `${quoteIdent(c.name)} ${c.type}`).join(", ");
    await connection.run(`CREATE TABLE t (${columns})`);
    if (rows.length > 0) {
      const spec = schema.columns.map((c) => `'${c.name.replaceAll("'", "''")}': '${c.type}'`).join(", ");
      await connection.run(
        `INSERT INTO t SELECT * FROM read_json('${jsonFile}', format = 'newline_delimited', columns = {${spec}})`,
      );
    }
    await connection.run(`COPY t TO '${parquetFile}' (FORMAT parquet)`);
    return new Uint8Array(await readFile(parquetFile));
  } finally {
    connection.closeSync();
    instance.closeSync();
    await rm(dir, { recursive: true, force: true });
  }
}
