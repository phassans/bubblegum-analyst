import type { QueryResult } from "../query";

const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** Render a query result as a compact Markdown table (Teams and the web both render it). */
export function toMarkdownTable(result: QueryResult, maxRows = 20): string {
  if (result.rows.length === 0) return "_No rows._";
  const header = `| ${result.columns.join(" | ")} |`;
  const divider = `| ${result.columns.map(() => "---").join(" | ")} |`;
  const body = result.rows.slice(0, maxRows).map(
    (row) => `| ${result.columns.map((c) => formatCell(row[c] ?? null)).join(" | ")} |`,
  );
  const more = result.rowCount > maxRows ? [`\n_${result.rowCount - maxRows} more rows not shown._`] : [];
  return [header, divider, ...body, ...more].join("\n");
}

function formatCell(value: string | number | boolean | null): string {
  if (value === null) return "";
  if (typeof value === "number") return numberFormat.format(value);
  return String(value).replaceAll("|", "\\|");
}
