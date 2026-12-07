import type { ReconciliationCheck } from "./types";

/** Source totals are printed to the cent; allow for float noise only. */
const TOLERANCE = 0.01;

export function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

export function reconcile(check: string, expected: number, actual: number): ReconciliationCheck {
  const rounded = roundCents(actual);
  return { check, expected, actual: rounded, ok: Math.abs(expected - rounded) <= TOLERANCE };
}

export function sum(values: readonly (number | null)[]): number {
  return values.reduce<number>((total, value) => total + (value ?? 0), 0);
}
