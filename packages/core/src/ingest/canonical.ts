import type { TableSchema } from "./types";

/**
 * Canonical tables. Every recognised rent roll or T12, whatever system exported it,
 * lands in one of these, so questions can span properties and months.
 */

export const RENT_ROLL: TableSchema = {
  name: "rent_roll",
  description:
    "One row per unit per rent-roll date (as_of). Units with a future applicant are vacant but pre-leased.",
  columns: [
    { name: "property", type: "VARCHAR" },
    { name: "as_of", type: "DATE", description: "Rent roll date" },
    { name: "unit", type: "VARCHAR" },
    { name: "building", type: "VARCHAR" },
    { name: "floor", type: "BIGINT", description: "Derived from the unit number when possible" },
    { name: "unit_type", type: "VARCHAR", description: "Normalised floorplan such as 1BR, 2BR" },
    { name: "sqft", type: "DOUBLE" },
    {
      name: "status",
      type: "VARCHAR",
      description: "occupied | notice | vacant | model | down. model and down are non-revenue, not vacant",
    },
    { name: "resident_id", type: "VARCHAR" },
    { name: "resident_name", type: "VARCHAR" },
    { name: "market_rent", type: "DOUBLE", description: "Monthly market rent" },
    { name: "lease_rent", type: "DOUBLE", description: "Monthly contract rent (rent charge only); null when vacant" },
    { name: "other_charges", type: "DOUBLE", description: "Monthly non-rent charges (parking, pet, trash)" },
    { name: "deposit", type: "DOUBLE" },
    { name: "move_in", type: "DATE" },
    { name: "lease_start", type: "DATE" },
    { name: "lease_end", type: "DATE" },
    { name: "move_out", type: "DATE", description: "Notice move-out date, or the date a vacant unit was vacated" },
    { name: "past_due", type: "DOUBLE", description: "Resident balance owed" },
    { name: "is_pre_leased", type: "BOOLEAN", description: "Vacant unit with a future applicant" },
    { name: "future_move_in", type: "DATE" },
    { name: "days_vacant", type: "BIGINT", description: "as_of minus move_out for vacant units" },
  ],
};

export const T12: TableSchema = {
  name: "t12",
  description:
    "Trailing-12 income statement in long form: one row per property, GL account and month. Totals and NOI rows are excluded; sum the lines instead.",
  columns: [
    { name: "property", type: "VARCHAR" },
    { name: "account", type: "VARCHAR", description: "GL account number" },
    { name: "account_name", type: "VARCHAR" },
    { name: "section", type: "VARCHAR", description: "rental_income | other_income | expense" },
    { name: "month", type: "DATE", description: "First day of the month" },
    { name: "amount", type: "DOUBLE", description: "Income positive, contra-income (vacancy, concessions) negative, expenses positive" },
  ],
};

export const CANONICAL_TABLES = [RENT_ROLL, T12] as const;
