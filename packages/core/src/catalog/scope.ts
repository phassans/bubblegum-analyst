/**
 * Which data a conversation may use. `undefined` uploadIds means everything;
 * a list restricts questions to the partitions those uploads provided.
 */
export interface DataScope {
  uploadIds?: string[];
}

export const ALL_DATA: DataScope = {};

/**
 * Tables a SQL statement could touch. A table has to be named in the text to be read,
 * so a word match gives a safe superset: we may load one table too many, never one too few.
 */
export function tablesReferencedBy(sql: string, known: string[]): string[] {
  const text = sql.toLowerCase();
  return known.filter((name) => new RegExp(`(^|[^a-z0-9_])${escapeRegExp(name.toLowerCase())}($|[^a-z0-9_])`).test(text));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
