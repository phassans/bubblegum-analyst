import { RENT_ROLL } from "./canonical";
import type { RawCell } from "./cells";
import { daysBetween } from "./dates";
import { IngestError } from "./errors";
import { asOfDateFrom, propertyNameFrom } from "./title-rows";
import type { TablePartition } from "./types";

/**
 * Shared by every rent-roll parser: the canonical row shape and the derivations
 * (status, floor, building, unit type) that must agree across source systems.
 */

export type UnitStatus = "occupied" | "notice" | "vacant" | "model" | "down";

/** One canonical `rent_roll` row; keys mirror RENT_ROLL.columns exactly. */
export type RentRollRow = {
  property: string;
  as_of: string;
  unit: string;
  building: string | null;
  floor: number | null;
  unit_type: string | null;
  sqft: number | null;
  status: UnitStatus;
  resident_id: string | null;
  resident_name: string | null;
  market_rent: number | null;
  lease_rent: number | null;
  other_charges: number | null;
  deposit: number | null;
  move_in: string | null;
  lease_start: string | null;
  lease_end: string | null;
  move_out: string | null;
  past_due: number | null;
  is_pre_leased: boolean;
  future_move_in: string | null;
  days_vacant: number | null;
};

const STATUS_LABELS: Record<string, UnitStatus> = {
  vacant: "vacant",
  model: "model",
  down: "down",
  notice: "notice",
  occupied: "occupied",
  current: "occupied",
};

/**
 * Status from a status column ("Occupied") or a Yardi resident cell ("VACANT", "t1234567").
 * An occupied unit with a move-out date is on notice.
 */
export function normalizeStatus(label: string, hasMoveOut: boolean): UnitStatus {
  const status = STATUS_LABELS[label.trim().toLowerCase()];
  if (status && status !== "occupied") return status;
  return hasMoveOut ? "notice" : "occupied";
}

/** "mc2br" / "2 Bed" / "2BR" → "2BR"; "studio" → "Studio"; anything else is kept as written. */
export function normalizeUnitType(code: string | null): string | null {
  if (!code) return null;
  const bedrooms = /(\d)\s*(?:br|bd|bed)/i.exec(code);
  if (bedrooms) return `${bedrooms[1]}BR`;
  if (/studio|^s$|0br/i.test(code)) return "Studio";
  return code;
}

/** Floor from the unit's digits: "104" → 1, "B214" → 2, "A-203" → 2, "1204" → 12. */
export function floorFromUnit(unit: string): number | null {
  const digits = /\d+/.exec(unit)?.[0];
  if (!digits || digits.length < 3) return null;
  return Number(digits.slice(0, -2));
}

/** Building from a letter prefix: "B214" → "B", "A-203" → "A"; "104" has none. */
export function buildingFromUnit(unit: string): string | null {
  return /^([A-Za-z]+)[-\s]?\d/.exec(unit)?.[1]?.toUpperCase() ?? null;
}

/** Days since move-out for vacant units only; occupied units have no vacancy clock. */
export function daysVacant(status: UnitStatus, moveOut: string | null, asOf: string): number | null {
  return status === "vacant" && moveOut ? daysBetween(moveOut, asOf) : null;
}

export function rentRollPartition(property: string, asOf: string, rows: RentRollRow[]): TablePartition {
  return { table: RENT_ROLL, partitionKey: `${property}|${asOf}`, rows };
}

/** e.g. "Maple Court rent roll as of 2026-11-30: 120 units (11 vacant, 6 pre-leased)". */
export function rentRollSummary(property: string, asOf: string, rows: readonly RentRollRow[]): string {
  const vacant = rows.filter((row) => row.status === "vacant").length;
  const preLeased = rows.filter((row) => row.is_pre_leased).length;
  return `${property} rent roll as of ${asOf}: ${rows.length} units (${vacant} vacant, ${preLeased} pre-leased)`;
}

/** A rent roll without a property and date cannot be partitioned, so fail loudly rather than guess. */
export function rentRollIdentity(titleRows: readonly RawCell[][], fileName: string): { property: string; asOf: string } {
  const property = propertyNameFrom(titleRows);
  const asOf = asOfDateFrom(titleRows);
  if (!property || !asOf) {
    throw new IngestError(
      "missing_metadata",
      `${fileName} looks like a rent roll, but its title rows do not give the property name and "As of" date.`,
    );
  }
  return { property, asOf };
}
