import { cellAt, cellText, isBlank, textOrNull, toIsoDate, toNumber, type RawCell } from "../cells";
import { headerLabels, mapColumns } from "../columns";
import { reconcile, sum } from "../reconcile";
import {
  buildingFromUnit,
  daysVacant,
  floorFromUnit,
  normalizeStatus,
  normalizeUnitType,
  rentRollIdentity,
  rentRollPartition,
  rentRollSummary,
  type RentRollRow,
} from "../rent-roll";
import type { ParserInput, SheetResult } from "../sheet";

/**
 * Rent roll grouped by building: "Building A" heading rows, unit rows, then
 * "Building A Total" / "Grand Total" rows that carry only Past Due. Keeping those
 * subtotal rows would double or triple every delinquency figure, so they are dropped.
 */

const COLUMN_ALIASES = {
  building: ["bldg", "building"],
  unit: ["unit"],
  unitType: ["floorplan", "unit type", "type"],
  sqft: ["sqft", "sq ft", "unit sq ft"],
  status: ["status"],
  name: ["resident name", "resident", "name"],
  marketRent: ["market rent"],
  leaseRent: ["lease rent", "rent"],
  leaseStart: ["lease start"],
  leaseEnd: ["lease end", "lease expiration"],
  moveOut: ["move out"],
  pastDue: ["past due", "balance"],
} as const;

type Column = keyof typeof COLUMN_ALIASES;

const TOTAL_ROW = /(^grand total\b)|(\btotals?:?$)/i;
const GRAND_TOTAL_ROW = /^grand total\b/i;

export function parseGroupedRentRoll(input: ParserInput): SheetResult {
  const { grid, headerRow, fileName } = input;
  const { property, asOf } = rentRollIdentity(grid.slice(0, headerRow), fileName);
  const columns = mapColumns(headerLabels(grid[headerRow] ?? []), COLUMN_ALIASES);
  const cell = (row: readonly RawCell[], column: Column): RawCell => cellAt(row, columns[column]);

  const rows: RentRollRow[] = [];
  const droppedTotals: string[] = [];
  let grandTotalPastDue: number | null = null;

  for (const row of grid.slice(headerRow + 1)) {
    const label = firstText(row);
    if (TOTAL_ROW.test(label)) {
      droppedTotals.push(label);
      if (GRAND_TOTAL_ROW.test(label)) grandTotalPastDue = toNumber(cell(row, "pastDue"));
      continue;
    }
    const unit = textOrNull(cell(row, "unit"));
    // Rows without a unit are building headings ("Building A") or blank separators.
    if (!unit) continue;

    const moveOut = toIsoDate(cell(row, "moveOut"));
    const status = normalizeStatus(cellText(cell(row, "status")), moveOut !== null);
    rows.push({
      property,
      as_of: asOf,
      unit,
      building: textOrNull(cell(row, "building")) ?? buildingFromUnit(unit),
      floor: floorFromUnit(unit),
      unit_type: normalizeUnitType(textOrNull(cell(row, "unitType"))),
      sqft: toNumber(cell(row, "sqft")),
      status,
      resident_id: null,
      resident_name: textOrNull(cell(row, "name")),
      market_rent: toNumber(cell(row, "marketRent")),
      lease_rent: toNumber(cell(row, "leaseRent")),
      other_charges: null,
      deposit: null,
      move_in: null,
      lease_start: toIsoDate(cell(row, "leaseStart")),
      lease_end: toIsoDate(cell(row, "leaseEnd")),
      move_out: moveOut,
      past_due: toNumber(cell(row, "pastDue")),
      is_pre_leased: false,
      future_move_in: null,
      days_vacant: daysVacant(status, moveOut, asOf),
    });
  }

  const notes =
    droppedTotals.length > 0
      ? [`Dropped ${droppedTotals.length} subtotal rows (${droppedTotals.join(", ")}) so balances are not double-counted.`]
      : [];
  const reconciliation =
    grandTotalPastDue === null
      ? []
      : [reconcile("Past due matches Grand Total", grandTotalPastDue, sum(rows.map((row) => row.past_due)))];

  return {
    format: "grouped_rent_roll",
    summary: rentRollSummary(property, asOf, rows),
    partitions: [rentRollPartition(property, asOf, rows)],
    notes,
    reconciliation,
  };
}

function firstText(row: readonly RawCell[]): string {
  const first = row.find((cell) => !isBlank(cell));
  return first === undefined ? "" : cellText(first);
}
