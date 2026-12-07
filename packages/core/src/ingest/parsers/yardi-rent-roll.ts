import { cellAt, cellText, textOrNull, toIsoDate, toNumber, type RawCell } from "../cells";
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
import type { ReconciliationCheck } from "../types";

/**
 * Yardi "Rent Roll with Lease Charges": one row per charge, the unit only on its first row,
 * a per-unit "Total" charge row, then Future Residents and Summary Groups sections.
 */

const COLUMN_ALIASES = {
  unit: ["unit"],
  unitType: ["unit type"],
  sqft: ["unit sq ft", "sq ft", "sqft"],
  resident: ["resident"],
  name: ["name", "resident name"],
  marketRent: ["market rent"],
  chargeCode: ["charge code"],
  amount: ["amount"],
  deposit: ["resident deposit", "deposit"],
  moveIn: ["move in"],
  leaseEnd: ["lease expiration", "lease end"],
  moveOut: ["move out"],
  balance: ["balance", "past due"],
} as const;

type Column = keyof typeof COLUMN_ALIASES;
type Section = "residents" | "future" | "summary";

const RENT_CHARGE_CODES = new Set(["rnt", "rent"]);
const TOTAL_CHARGE_CODE = "total";

const SECTION_HEADINGS: readonly [RegExp, Section][] = [
  [/^current\/notice\/vacant residents/i, "residents"],
  [/^future residents/i, "future"],
  [/^summary groups/i, "summary"],
];

export function parseYardiRentRoll(input: ParserInput): SheetResult {
  const { grid, headerRow, fileName } = input;
  const { property, asOf } = rentRollIdentity(grid.slice(0, headerRow), fileName);
  const columns = mapColumns(headerLabels(grid[headerRow] ?? []), COLUMN_ALIASES);
  const cell = (row: readonly RawCell[], column: Column): RawCell => cellAt(row, columns[column]);

  const units = new Map<string, RentRollRow>();
  const notes: string[] = [];
  let section: Section = "residents";
  let current: RentRollRow | null = null;
  let skippedTotalRows = 0;
  let linkedApplicants = 0;
  let summaryStart: number | null = null;

  for (let index = headerRow + 1; index < grid.length && summaryStart === null; index++) {
    const row = grid[index] ?? [];
    const heading = sectionHeading(row);
    if (heading) {
      section = heading;
      if (heading === "summary") summaryStart = index;
      continue;
    }
    const unit = textOrNull(cell(row, "unit"));

    if (section === "future") {
      if (!unit) continue;
      const target = units.get(unit);
      if (!target) {
        notes.push(`Future applicant for unit ${unit} has no matching unit and was ignored.`);
        continue;
      }
      target.is_pre_leased = true;
      target.future_move_in = toIsoDate(cell(row, "moveIn"));
      linkedApplicants++;
      continue;
    }

    if (unit) {
      current = unitRow(row, cell, unit, property, asOf);
      units.set(unit, current);
    }
    const code = cellText(cell(row, "chargeCode")).toLowerCase();
    if (code === TOTAL_CHARGE_CODE) {
      skippedTotalRows++;
    } else if (code && current) {
      addCharge(current, code, toNumber(cell(row, "amount")) ?? 0);
    }
  }

  const rows = [...units.values()];
  notes.unshift(`Combined charge rows into one row per unit and skipped ${skippedTotalRows} per-unit Total rows.`);
  if (linkedApplicants > 0) {
    notes.push(`Linked ${linkedApplicants} future applicants to their units (marked pre-leased, not added as units).`);
  }
  return {
    format: "yardi_rent_roll",
    summary: rentRollSummary(property, asOf, rows),
    partitions: [rentRollPartition(property, asOf, rows)],
    notes,
    reconciliation: summaryStart === null ? [] : summaryChecks(grid.slice(summaryStart), rows),
  };
}

function sectionHeading(row: readonly RawCell[]): Section | null {
  const first = cellText(row[0] ?? null);
  return SECTION_HEADINGS.find(([pattern]) => pattern.test(first))?.[1] ?? null;
}

function unitRow(
  row: readonly RawCell[],
  cell: (row: readonly RawCell[], column: Column) => RawCell,
  unit: string,
  property: string,
  asOf: string,
): RentRollRow {
  const moveOut = toIsoDate(cell(row, "moveOut"));
  const status = normalizeStatus(cellText(cell(row, "resident")), moveOut !== null);
  const hasResident = status === "occupied" || status === "notice";
  return {
    property,
    as_of: asOf,
    unit,
    building: buildingFromUnit(unit),
    floor: floorFromUnit(unit),
    unit_type: normalizeUnitType(textOrNull(cell(row, "unitType"))),
    sqft: toNumber(cell(row, "sqft")),
    status,
    resident_id: hasResident ? textOrNull(cell(row, "resident")) : null,
    resident_name: hasResident ? textOrNull(cell(row, "name")) : null,
    market_rent: toNumber(cell(row, "marketRent")),
    // Filled in from the charge rows; stays null for units without a lease.
    lease_rent: null,
    other_charges: hasResident ? 0 : null,
    deposit: toNumber(cell(row, "deposit")),
    move_in: toIsoDate(cell(row, "moveIn")),
    lease_start: null,
    lease_end: toIsoDate(cell(row, "leaseEnd")),
    move_out: moveOut,
    past_due: toNumber(cell(row, "balance")),
    is_pre_leased: false,
    future_move_in: null,
    days_vacant: daysVacant(status, moveOut, asOf),
  };
}

/** lease_rent is the rent charge alone so delinquency and loss-to-lease are not inflated by fees. */
function addCharge(unit: RentRollRow, code: string, amount: number): void {
  if (RENT_CHARGE_CODES.has(code)) {
    unit.lease_rent = (unit.lease_rent ?? 0) + amount;
  } else {
    unit.other_charges = (unit.other_charges ?? 0) + amount;
  }
}

/** Compares our unit rows with the report's own "Summary Groups" block. */
function summaryChecks(summary: readonly RawCell[][], rows: readonly RentRollRow[]): ReconciliationCheck[] {
  const labels = headerLabels(summary[0] ?? []);
  const value = (groupPattern: RegExp, column: string): number | null => {
    const group = summary.find((row) => groupPattern.test(cellText(row[0] ?? null)));
    const index = labels.indexOf(column);
    return group && index !== -1 ? toNumber(group[index] ?? null) : null;
  };

  const candidates: [string, number | null, number][] = [
    ["Unit count matches Summary Groups total", value(/^totals?:?$/i, "units"), rows.length],
    ["Vacant units match Summary Groups", value(/^total vacant units/i, "units"), rows.filter((r) => r.status === "vacant").length],
    ["Market rent matches Summary Groups total", value(/^totals?:?$/i, "market rent"), sum(rows.map((r) => r.market_rent))],
    ["Lease rent matches Summary Groups leased charges", value(/^totals?:?$/i, "leased charges"), sum(rows.map((r) => r.lease_rent))],
  ];
  return candidates.flatMap(([check, expected, actual]) =>
    expected === null ? [] : [reconcile(check, expected, actual)],
  );
}
