import type { TableInfo, UploadInfo } from "./catalog";

/**
 * Table search: which tables a question is about, from their metadata only (names, descriptions, columns,
 * file names, partition keys such as property names). The rows are never searched or sent to the model:
 * retrieval only picks where to look, and SQL computes the answer exactly. Lexical with stemming and
 * rarity weighting, so it needs no index or embedding calls; the analyst adds synonyms to its query.
 */

export interface TableMatch {
  table: string;
  description: string;
  rowCount: number;
  files: string[];
  columns: string[];
  /** The query terms this table matched, e.g. ["revenue (column)", "region (column)"]. */
  matched: string[];
  score: number;
}

const STOP = new Set(
  "a an and any are as at be by can did do does each for from get give how i in is it its last me my of on or per show tell than that the their this to top was we were what when where which who why with csv tsv xls xlsx xlsm ods file files sheet spreadsheet data table".split(
    " ",
  ),
);

/** Words of a text, lower-cased and lightly stemmed ("Sales" → "sale", "tickets" → "ticket"). */
export function terms(text: string): string[] {
  return text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem);
}

function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && /(ches|shes|sses|xes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

interface Field {
  kind: string;
  weight: number;
  words: Set<string>;
}

/** Fields of one table, strongest evidence first. */
function fieldsOf(table: TableInfo, files: string[]): Field[] {
  const f = (kind: string, weight: number, ...texts: string[]): Field => ({ kind, weight, words: new Set(texts.flatMap(terms)) });
  return [
    f("table", 3, table.name),
    f("file", 3, ...files),
    // Rent roll and T12 partition keys hold the property and date, e.g. "Maple Court|2026-11-30"
    // (other tables' keys repeat the file name, already indexed).
    f("property", 2.5, ...(table.name === "rent_roll" || table.name === "t12" ? table.partitions.map((p) => p.split("|")[0] ?? "") : [])),
    f("column", 2, ...table.columns.map((c) => c.name)),
    f("description", 1.5, table.description),
    f("column description", 1, ...table.columns.map((c) => c.description ?? "")),
  ];
}

const matches = (word: string, words: Set<string>) =>
  words.has(word) || (word.length >= 4 && [...words].some((w) => w.length >= 4 && (w.startsWith(word) || word.startsWith(w))));

/** The tables most likely to answer `query`, best first. Tables that match nothing are left out. */
export function searchTables(query: string, tables: TableInfo[], uploads: Pick<UploadInfo, "fileName" | "tables">[], limit = 5): TableMatch[] {
  const wanted = [...new Set(terms(query))];
  if (wanted.length === 0) return [];
  const indexed = tables.map((table) => {
    const files = uploads.filter((u) => u.tables.includes(table.name)).map((u) => u.fileName);
    return { table, files, fields: fieldsOf(table, files) };
  });
  // A word most tables have ("date", "amount") says little about which table is meant.
  const rarity = new Map(
    wanted.map((w) => {
      const df = indexed.filter((t) => t.fields.some((f) => matches(w, f.words))).length;
      return [w, Math.log(1 + indexed.length / Math.max(df, 1))];
    }),
  );
  return indexed
    .map(({ table, files, fields }) => {
      let score = 0;
      const matched: string[] = [];
      for (const word of wanted) {
        const best = fields.find((f) => matches(word, f.words));
        if (!best) continue;
        score += best.weight * rarity.get(word)!;
        matched.push(`${word} (${best.kind})`);
      }
      return {
        table: table.name,
        description: table.description,
        rowCount: table.rowCount,
        files: [...new Set(files)].slice(0, 5),
        columns: table.columns.map((c) => c.name),
        matched,
        score: Math.round(score * 100) / 100,
      };
    })
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score || a.table.localeCompare(b.table))
    .slice(0, limit);
}
