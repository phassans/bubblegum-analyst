import { T12 } from "../canonical";
import { cellAt, isBlank, textOrNull, toMonthStart, toNumber, type RawCell } from "../cells";
import { headerLabels } from "../columns";
import { IngestError } from "../errors";
import { toSnakeCase } from "../names";
import { reconcile, sum } from "../reconcile";
import type { ParserInput, SheetResult } from "../sheet";
import { propertyNameFrom } from "../title-rows";
import type { ReconciliationCheck, Row } from "../types";

/**
 * Trailing-12 income statement (accounts down, months across) turned into long form.
 * Section headings set the section of the lines below them; total and NOI lines are
 * not stored (the LLM should sum lines) but are used to prove the lines add up.
 */

const SECTION_HEADINGS: readonly [RegExp, string][] = [
  [/rental income/i, "rental_income"],
  [/other income/i, "other_income"],
  [/expense/i, "expense"],
];

const TOTAL_LINE = /^total\b|net operating income|^noi$/i;

type SectionSums = Record<string, number>;

/** Printed totals we know how to recompute from the lines. */
const TOTAL_CHECKS: readonly { pattern: RegExp; check: string; actual: (sums: SectionSums) => number }[] = [
  { pattern: /^total rental income$/i, check: "Total Rental Income", actual: (s) => s.rental_income ?? 0 },
  { pattern: /^total other income$/i, check: "Total Other Income", actual: (s) => s.other_income ?? 0 },
  { pattern: /^total income$/i, check: "Total Income", actual: (s) => income(s) },
  { pattern: /^total (operating )?expenses$/i, check: "Total Operating Expenses", actual: (s) => s.expense ?? 0 },
  { pattern: /net operating income|^noi$/i, check: "Net Operating Income", actual: (s) => income(s) - (s.expense ?? 0) },
];

interface Columns {
  account: number | null;
  name: number | null;
  total: number | null;
  months: { index: number; month: string }[];
}

export function parseT12(input: ParserInput): SheetResult {
  const { grid, headerRow, fileName } = input;
  const property = propertyNameFrom(grid.slice(0, headerRow));
  if (!property) {
    throw new IngestError("missing_metadata", `${fileName} looks like a T12, but no property name was found above the header.`);
  }
  const columns = findColumns(grid[headerRow] ?? []);

  const rows: Row[] = [];
  const sectionSums: SectionSums = {};
  const printedTotals: { label: string; amount: number }[] = [];
  const lineTotals: number[] = [];
  let section: string | null = null;
  let skippedTotals = 0;

  for (const row of grid.slice(headerRow + 1)) {
    const name = textOrNull(cellAt(row, columns.name)) ?? textOrNull(cellAt(row, columns.account));
    if (!name) continue;
    const amounts = columns.months.map(({ index, month }) => ({ month, amount: toNumber(cellAt(row, index)) }));

    if (isHeading(row, columns)) {
      section = sectionFor(name);
      continue;
    }
    if (TOTAL_LINE.test(name)) {
      skippedTotals++;
      printedTotals.push({ label: name, amount: rowTotal(row, columns, amounts) });
      continue;
    }

    const account = textOrNull(cellAt(row, columns.account));
    for (const { month, amount } of amounts) {
      if (amount === null) continue;
      rows.push({ property, account, account_name: name, section, month, amount });
      if (section) sectionSums[section] = (sectionSums[section] ?? 0) + amount;
    }
    const printed = toNumber(cellAt(row, columns.total));
    if (printed !== null) lineTotals.push(printed - sum(amounts.map(({ amount }) => amount)));
  }

  const firstMonth = columns.months[0]?.month.slice(0, 7) ?? "";
  const lastMonth = columns.months.at(-1)?.month.slice(0, 7) ?? "";
  const accounts = new Set(rows.map((row) => row.account_name)).size;
  return {
    format: "t12",
    summary: `${property} T12 ${firstMonth} to ${lastMonth}: ${accounts} accounts over ${columns.months.length} months`,
    partitions: [{ table: T12, partitionKey: `${property}|t12`, rows }],
    notes: [`Reshaped ${columns.months.length} month columns into one row per account and month; skipped ${skippedTotals} total/NOI lines.`],
    reconciliation: [...totalChecks(printedTotals, sectionSums), ...lineTotalCheck(lineTotals)],
  };
}

function findColumns(header: readonly RawCell[]): Columns {
  const labels = headerLabels(header);
  const account = labels.findIndex((label) => /\b(account|gl)\b/.test(label) && !/name|description/.test(label));
  const name = labels.findIndex((label) => /name|description/.test(label));
  const total = labels.findIndex((label) => label === "total");
  const months = header.flatMap((cell, index) => {
    const month = toMonthStart(cell);
    return month ? [{ index, month }] : [];
  });
  return {
    account: account === -1 ? null : account,
    name: name !== -1 ? name : nameBesideAccount(account, months),
    total: total === -1 ? null : total,
    months,
  };
}

/** Without a name header, names sit right of the account column, unless that column is already a month. */
function nameBesideAccount(account: number, months: readonly { index: number }[]): number | null {
  if (account === -1) return null;
  return months.some(({ index }) => index === account + 1) ? account : account + 1;
}

/**
 * A section heading has empty amount cells and no account number. A line with "-" or 0 in
 * every month is a real account with no activity, and must not change the section.
 */
function isHeading(row: readonly RawCell[], columns: Columns): boolean {
  const accountText = columns.account !== null && columns.account !== columns.name ? textOrNull(cellAt(row, columns.account)) : null;
  if (accountText && /\d/.test(accountText)) return false;
  return [...columns.months.map(({ index }) => index), ...(columns.total === null ? [] : [columns.total])].every((index) =>
    isBlank(cellAt(row, index)),
  );
}

/** Unknown headings still group their lines, under a snake_case name of the heading. */
function sectionFor(heading: string): string {
  return SECTION_HEADINGS.find(([pattern]) => pattern.test(heading))?.[1] ?? toSnakeCase(heading);
}

function income(sums: SectionSums): number {
  return (sums.rental_income ?? 0) + (sums.other_income ?? 0);
}

/** The printed Total column when present, else the sum of the printed months. */
function rowTotal(row: readonly RawCell[], columns: Columns, amounts: { amount: number | null }[]): number {
  return toNumber(cellAt(row, columns.total)) ?? sum(amounts.map(({ amount }) => amount));
}

function totalChecks(printed: readonly { label: string; amount: number }[], sums: SectionSums): ReconciliationCheck[] {
  return printed.flatMap(({ label, amount }) => {
    const known = TOTAL_CHECKS.find(({ pattern }) => pattern.test(label));
    return known ? [reconcile(`${known.check} (12 months) matches the statement`, amount, known.actual(sums))] : [];
  });
}

/** One check for all lines: each line's months must add up to its printed Total column. */
function lineTotalCheck(differences: readonly number[]): ReconciliationCheck[] {
  if (differences.length === 0) return [];
  const worst = Math.max(...differences.map(Math.abs));
  return [reconcile("Every line's months add up to its Total column (largest gap)", 0, worst)];
}

