import { cellText, type RawCell } from "./cells";

/**
 * Common ways property-management exports name the same column, mapped to the one name detection and
 * the parsers look for. Applied after normalising, so case, punctuation and "($)" never matter.
 */
const SYNONYMS: Record<string, string> = {
  "unit no": "unit",
  "unit number": "unit",
  "unit id": "unit",
  apt: "unit",
  "apt no": "unit",
  apartment: "unit",
  "mkt rent": "market rent",
  "market rent amount": "market rent",
  "unit status": "status",
  "occupancy status": "status",
  occupancy: "status",
  delinquent: "past due",
  delinquency: "past due",
  "balance due": "past due",
  "amount due": "past due",
  "past due amount": "past due",
  "past due amt": "past due",
  "building no": "building",
  "building number": "building",
  "bldg no": "bldg",
  "floor plan": "floorplan",
  "lease exp": "lease expiration",
  "lease expires": "lease expiration",
  "lease to": "lease end",
  "lease from": "lease start",
  "move in date": "move in",
  "move out date": "move out",
  "square feet": "sq ft",
  "sq feet": "sq ft",
  tenant: "resident name",
  "tenant name": "resident name",
  "chg code": "charge code",
  "actual rent": "lease rent",
  "current rent": "lease rent",
  "contract rent": "lease rent",
};

/** "Market Rent ($)" → "market rent", "Unit #" → "unit", "Move-In" → "move in", "Sq. Ft." → "sq ft". */
export function normaliseHeader(text: string): string {
  const plain = text
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[#$%.:*'’]/g, " ")
    .replace(/[-_/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return SYNONYMS[plain] ?? plain;
}

/** Normalised header text for each cell of a header row (see normaliseHeader). */
export function headerLabels(row: readonly RawCell[]): string[] {
  return row.map((cell) => normaliseHeader(cellText(cell)));
}

/**
 * Maps each logical field to the index of the first header matching one of its aliases.
 * Fields the export does not have map to null, so parsers can treat them as optional.
 */
export function mapColumns<Field extends string>(labels: readonly string[], aliases: Record<Field, readonly string[]>): Record<Field, number | null> {
  const entries = Object.entries<readonly string[]>(aliases).map(([field, names]) => {
    const index = labels.findIndex((label) => names.includes(label));
    return [field, index === -1 ? null : index] as const;
  });
  return Object.fromEntries(entries) as Record<Field, number | null>;
}
