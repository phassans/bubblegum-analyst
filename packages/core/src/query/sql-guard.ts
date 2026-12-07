import { StatementType, type DuckDBConnection } from "@duckdb/node-api";

export class UnsafeSqlError extends Error {
  override name = "UnsafeSqlError";
}

/**
 * Accept exactly one read-only statement. We ask DuckDB's own parser rather than
 * pattern-matching keywords, so comments and string literals cannot fool the check.
 */
export async function assertSingleSelect(connection: DuckDBConnection, sql: string): Promise<void> {
  const statements = await connection.extractStatements(sql);
  if (statements.count !== 1) {
    throw new UnsafeSqlError(`Expected one SQL statement, got ${statements.count}.`);
  }
  const prepared = await statements.prepare(0);
  if (prepared.statementType !== StatementType.SELECT) {
    throw new UnsafeSqlError("Only SELECT queries are allowed.");
  }
}
