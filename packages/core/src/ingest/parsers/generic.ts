import { CANONICAL_TABLES } from "../canonical";
import { cellAt, cellText, isBlank, isBlankRow, toNumber, type RawCell } from "../cells";
import { fileStem, toIdentifier, toSnakeCase } from "../names";
import { reconcile, sum } from "../reconcile";
import type { ParserInput, SheetResult } from "../sheet";
import type { CellValue, ColumnSpec, ReconciliationCheck, Row } from "../types";
import { convertCell, inferColumnType } from "./column-types";

/**
 * Any sheet we do not recognise: header row → snake_case columns, inferred types,
 * one row per data row. Total rows are dropped so SUM() over the table is correct.
 */

const TOTAL_ROW = /^(grand )?totals?\b/i;

/** A kept source column: where it sits in the grid and what it becomes in the table. */
interface Field {
  index: number;
  spec: ColumnSpec;
}

export function parseGeneric(input: ParserInput): SheetResult {
  const { grid, headerRow, fileName, sheetName, sheetCount } = input;
  const header = grid[headerRow] ?? [];
  const body = grid.slice(headerRow + 1).filter((row) => !isBlankRow(row));
  const dataRows = body.filter((row) => !isTotalRow(row));
  const totalRows = body.filter(isTotalRow);

  // reduce, not Math.max(...rows): spreading 100k+ rows overflows the call stack.
  const width = dataRows.reduce((max, row) => Math.max(max, row.length), header.length);
  const indexes = [...Array(width).keys()].filter(
    (index) => !isBlank(cellAt(header, index)) || dataRows.some((row) => !isBlank(cellAt(row, index))),
  );
  const names = uniqueNames(indexes.map((index) => toSnakeCase(cellText(cellAt(header, index))) || `column_${index + 1}`));
  const fields: Field[] = indexes.map((index, position) => ({
    index,
    spec: {
      name: names[position] ?? `column_${index + 1}`,
      type: inferColumnType(dataRows.map((row) => cellAt(row, index))),
      description: cellText(cellAt(header, index)) || undefined,
    },
  }));
  const columns = fields.map((field) => field.spec);

  const rows: Row[] = dataRows.map((row) =>
    Object.fromEntries(fields.map(({ index, spec }) => [spec.name, convertCell(cellAt(row, index), spec.type)])),
  );

  const stem = fileStem(fileName);
  const tableName = avoidCanonicalName(toIdentifier(sheetCount > 1 ? `${stem}_${sheetName}` : stem, "uploaded_sheet"));
  const notes = [
    ...(headerRow > 0 ? [`Skipped ${headerRow} title rows above the header.`] : []),
    ...(totalRows.length > 0 ? [`Dropped ${totalRows.length} total rows so sums are not double-counted.`] : []),
  ];

  return {
    format: "generic",
    summary: `${fileName}${sheetCount > 1 ? ` (${sheetName})` : ""}: ${rows.length} rows × ${columns.length} columns as table ${tableName}`,
    partitions: [
      {
        table: { name: tableName, description: `Uploaded from ${fileName}, sheet ${sheetName}.`, columns },
        partitionKey: `${fileName}|${sheetName}`,
        rows,
      },
    ],
    notes,
    reconciliation: totalRows.length === 1 && totalRows[0] ? grandTotalChecks(totalRows[0], fields, rows) : [],
  };
}

const CANONICAL_NAMES = new Set<string>(CANONICAL_TABLES.map((table) => table.name));

/** "Rent Roll.xlsx" in an unknown layout must not merge into the canonical rent_roll table. */
function avoidCanonicalName(name: string): string {
  return CANONICAL_NAMES.has(name) ? `${name}_upload` : name;
}

function isTotalRow(row: readonly RawCell[]): boolean {
  const first = row.find((cell) => !isBlank(cell));
  return first !== undefined && TOTAL_ROW.test(cellText(first));
}

/** Duplicate headers ("Amount", "Amount") become amount, amount_2. */
function uniqueNames(names: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : `${name}_${count}`;
  });
}

/** With a single grand-total row, each numeric column it fills must equal the column sum. */
function grandTotalChecks(totalRow: readonly RawCell[], fields: readonly Field[], rows: readonly Row[]): ReconciliationCheck[] {
  return fields.flatMap(({ index, spec }) => {
    if (spec.type !== "DOUBLE" && spec.type !== "BIGINT") return [];
    const expected = toNumber(cellAt(totalRow, index));
    if (expected === null) return [];
    const actual = sum(rows.map((row) => numberOrNull(row[spec.name])));
    return [reconcile(`${spec.name} sums to the Total row`, expected, actual)];
  });
}

function numberOrNull(value: CellValue | undefined): number | null {
  return typeof value === "number" ? value : null;
}
