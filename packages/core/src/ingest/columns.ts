import { cellText, type RawCell } from "./cells";

/** Lower-cased, whitespace-collapsed header text, so "Market  Rent" matches "market rent". */
export function headerLabels(row: readonly RawCell[]): string[] {
  return row.map((cell) => cellText(cell).toLowerCase().replace(/\s+/g, " "));
}

/**
 * Maps each logical field to the index of the first header matching one of its aliases.
 * Fields the export does not have map to null, so parsers can treat them as optional.
 */
export function mapColumns<Field extends string>(
  labels: readonly string[],
  aliases: Record<Field, readonly string[]>,
): Record<Field, number | null> {
  const entries = Object.entries<readonly string[]>(aliases).map(([field, names]) => {
    const index = labels.findIndex((label) => names.includes(label));
    return [field, index === -1 ? null : index] as const;
  });
  return Object.fromEntries(entries) as Record<Field, number | null>;
}
