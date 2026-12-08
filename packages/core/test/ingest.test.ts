import * as XLSX from "xlsx";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { IngestError, RENT_ROLL, ingestFile, type IngestResult, type Row } from "../src/ingest";
import type { RawCell } from "../src/ingest/cells";
import { parseT12 } from "../src/ingest/parsers/t12";

const SAMPLE_DIR = join(import.meta.dirname, "../../../sample-data/out");

interface VersionMetrics {
  total_units: number;
  vacant_unrented_units: number;
  physically_vacant_units: number;
  delinquency_pct: number;
  expirations_by_month: Record<string, number>;
  vacant_units: { unit: string; days_vacant: number; pre_leased: boolean }[];
}
interface AnswerKey {
  properties: Record<string, { v1: VersionMetrics; v2: VersionMetrics; t12: Record<string, Record<string, number>> }>;
  planted_findings: { id: string; units?: Record<string, number>; true_pct?: Record<string, number> }[];
}

const answerKey = JSON.parse(readFileSync(join(SAMPLE_DIR, "answer_key.json"), "utf8")) as AnswerKey;

function ingestSample(fileName: string): IngestResult {
  return ingestFile({ fileName, bytes: readFileSync(join(SAMPLE_DIR, fileName)) });
}

function rowsOf(result: IngestResult): Row[] {
  return result.partitions.flatMap((partition) => partition.rows);
}

const RENT_ROLLS = [
  { file: "MapleCourt_RentRoll_2026-10-31.xlsx", property: "Maple Court", version: "v1", format: "yardi_rent_roll" },
  { file: "MapleCourt_RentRoll_2026-11-30.xlsx", property: "Maple Court", version: "v2", format: "yardi_rent_roll" },
  { file: "OakRidge_RentRoll_2026-10-31.xlsx", property: "Oak Ridge", version: "v1", format: "yardi_rent_roll" },
  { file: "OakRidge_RentRoll_2026-11-30.xlsx", property: "Oak Ridge", version: "v2", format: "yardi_rent_roll" },
  { file: "PineTerrace_RentRoll_2026-10-31.csv", property: "Pine Terrace", version: "v1", format: "grouped_rent_roll" },
  { file: "PineTerrace_RentRoll_2026-11-30.csv", property: "Pine Terrace", version: "v2", format: "grouped_rent_roll" },
] as const;

const AS_OF = { v1: "2026-10-31", v2: "2026-11-30" } as const;

describe.each(RENT_ROLLS)("rent roll $file", ({ file, property, version, format }) => {
  const result = ingestSample(file);
  const rows = rowsOf(result);
  const expected = answerKey.properties[property]![version];

  it("lands in the canonical rent_roll table with the right partition", () => {
    expect(result.format).toBe(format);
    expect(result.partitions).toHaveLength(1);
    expect(result.partitions[0]!.table).toBe(RENT_ROLL);
    expect(result.partitions[0]!.partitionKey).toBe(`${property}|${AS_OF[version]}`);
    for (const row of rows) expect(Object.keys(row).sort()).toEqual(RENT_ROLL.columns.map((c) => c.name).sort());
  });

  it("has one row per unit", () => {
    expect(rows).toHaveLength(expected.total_units);
    expect(new Set(rows.map((row) => row.unit)).size).toBe(expected.total_units);
  });

  it("counts vacant units, with and without pre-leasing", () => {
    const vacant = rows.filter((row) => row.status === "vacant");
    expect(vacant).toHaveLength(expected.physically_vacant_units);
    expect(vacant.filter((row) => !row.is_pre_leased)).toHaveLength(expected.vacant_unrented_units);
  });

  it("matches days_vacant for every vacant unit", () => {
    for (const unit of expected.vacant_units) {
      const row = rows.find((r) => r.unit === unit.unit);
      expect(row?.days_vacant, unit.unit).toBe(unit.days_vacant);
      expect(row?.is_pre_leased, unit.unit).toBe(unit.pre_leased);
    }
  });

  it("matches delinquency (past due / rent of occupied and notice units)", () => {
    const leased = rows.filter((row) => row.status === "occupied" || row.status === "notice");
    const rent = leased.reduce((total, row) => total + Number(row.lease_rent), 0);
    const pastDue = rows.reduce((total, row) => total + Number(row.past_due ?? 0), 0);
    expect(Math.round((10000 * pastDue) / rent) / 100).toBe(expected.delinquency_pct);
  });

  it("matches lease expirations by month", () => {
    const leased = rows.filter((row) => row.status === "occupied" || row.status === "notice");
    const byMonth: Record<string, number> = {};
    for (const row of leased) {
      const month = String(row.lease_end).slice(0, 7);
      byMonth[month] = (byMonth[month] ?? 0) + 1;
    }
    expect(byMonth).toEqual(expected.expirations_by_month);
  });

  it("reconciles with the totals printed in the file", () => {
    expect(result.reconciliation.length).toBeGreaterThan(0);
    expect(result.reconciliation.filter((check) => !check.ok)).toEqual([]);
  });
});

describe("planted findings", () => {
  it("Maple Court: slow-turn units vacant 46-61 days at 2026-11-30 and no longer pre-leased", () => {
    const rows = rowsOf(ingestSample("MapleCourt_RentRoll_2026-11-30.xlsx"));
    const slow = answerKey.planted_findings.find((f) => f.id === "maple_slow_turns")!.units!;
    for (const [unit, days] of Object.entries(slow)) {
      const row = rows.find((r) => r.unit === unit);
      expect(row).toMatchObject({ status: "vacant", days_vacant: days, is_pre_leased: false, floor: 1, unit_type: "2BR" });
    }
  });

  it("Maple Court 10/31: pre-leased units carry the applicant move-in and no extra rows", () => {
    const result = ingestSample("MapleCourt_RentRoll_2026-10-31.xlsx");
    const preLeased = rowsOf(result).filter((row) => row.is_pre_leased);
    expect(preLeased).toHaveLength(6);
    expect(preLeased.every((row) => typeof row.future_move_in === "string")).toBe(true);
    expect(result.summary).toBe("Maple Court rent roll as of 2026-10-31: 120 units (11 vacant, 6 pre-leased)");
  });

  it("Maple Court: model and down units are not vacant", () => {
    const rows = rowsOf(ingestSample("MapleCourt_RentRoll_2026-11-30.xlsx"));
    expect(rows.find((row) => row.unit === "301")?.status).toBe("model");
    expect(rows.find((row) => row.unit === "236")?.status).toBe("down");
  });

  it("Oak Ridge: 40 leases expire in June 2027 (serial dates decoded)", () => {
    const rows = rowsOf(ingestSample("OakRidge_RentRoll_2026-11-30.xlsx"));
    expect(rows.filter((row) => String(row.lease_end).startsWith("2027-06"))).toHaveLength(40);
    expect(rows.find((row) => row.unit === "B214")).toMatchObject({ building: "B", floor: 2 });
  });

  it("Pine Terrace: delinquency is 3.2% at v2 because subtotal rows are dropped", () => {
    const result = ingestSample("PineTerrace_RentRoll_2026-11-30.csv");
    const rows = rowsOf(result);
    const leased = rows.filter((row) => row.status === "occupied" || row.status === "notice");
    const rent = leased.reduce((total, row) => total + Number(row.lease_rent), 0);
    const pastDue = rows.reduce((total, row) => total + Number(row.past_due ?? 0), 0);
    expect(Math.round((10000 * pastDue) / rent) / 100).toBe(3.2);
    expect(result.notes.join(" ")).toMatch(/Dropped 3 subtotal rows/);
    expect(rows.find((row) => row.unit === "A-203")).toMatchObject({ building: "A", floor: 2 });
  });
});

describe.each([
  { file: "MapleCourt_T12_Dec2025-Nov2026.xlsx", property: "Maple Court" },
  { file: "OakRidge_T12_Dec2025-Nov2026.xlsx", property: "Oak Ridge" },
  { file: "PineTerrace_T12_Dec2025-Nov2026.csv", property: "Pine Terrace" },
])("T12 $file", ({ file, property }) => {
  const result = ingestSample(file);
  const rows = rowsOf(result);

  it("is long form: 22 accounts x 12 months, no total lines", () => {
    expect(result.format).toBe("t12");
    expect(result.partitions[0]!.partitionKey).toBe(`${property}|t12`);
    expect(rows).toHaveLength(22 * 12);
    expect(rows.some((row) => /total|net operating/i.test(String(row.account_name)))).toBe(false);
    expect(rows[0]).toMatchObject({ property, account: "4000", section: "rental_income", month: "2025-12-01" });
  });

  it("matches the answer key's monthly amounts", () => {
    for (const [account, byMonth] of Object.entries(answerKey.properties[property]!.t12)) {
      for (const [month, amount] of Object.entries(byMonth)) {
        const row = rows.find((r) => r.account_name === account && r.month === `${month}-01`);
        expect(row?.amount, `${account} ${month}`).toBeCloseTo(amount, 2);
      }
    }
  });

  it("reconciles section totals, NOI and the Total column", () => {
    const checks = result.reconciliation.map((check) => check.check).join(" | ");
    expect(checks).toMatch(/Total Operating Expenses/);
    expect(checks).toMatch(/Net Operating Income/);
    expect(checks).toMatch(/Total column/);
    expect(result.reconciliation.filter((check) => !check.ok)).toEqual([]);
  });

  it("keeps contra-income negative and sections assigned", () => {
    const vacancy = rows.find((row) => row.account_name === "Vacancy Loss");
    expect(Number(vacancy?.amount)).toBeLessThan(0);
    expect(new Set(rows.map((row) => row.section))).toEqual(new Set(["rental_income", "other_income", "expense"]));
  });
});

it("Maple Court R&M was 24,800 in Nov 2026", () => {
  const rows = rowsOf(ingestSample("MapleCourt_T12_Dec2025-Nov2026.xlsx"));
  const rm = rows.find((row) => row.account_name === "Repairs & Maintenance" && row.month === "2026-11-01");
  expect(rm?.amount).toBe(24800);
});

describe("generic sheets", () => {
  const csv = [
    "Acme Corp Sales",
    "Q1 2026 export",
    "",
    "Order ID,Customer,Order Date,Amount ($),Shipped,Zip",
    "1001,Globex,01/15/2026,\"$1,200.50\",true,02134",
    "1002,Initech,2026-02-03,300,false,10001",
    ",,,,,",
    "1003,Umbrella,03/31/2026,(50.25),TRUE,94105",
    "Total,,,\"$1,450.25\",,",
  ].join("\n");
  const result = ingestFile({ fileName: "Sales Q1.csv", bytes: new TextEncoder().encode(csv) });
  const partition = result.partitions[0]!;

  it("finds the header under title rows and drops blank and total rows", () => {
    expect(result.format).toBe("generic");
    expect(partition.table.name).toBe("sales_q1");
    expect(partition.partitionKey).toBe("Sales Q1.csv|Sheet1");
    expect(partition.rows).toHaveLength(3);
    expect(result.notes).toEqual(["Skipped 3 title rows above the header.", "Dropped 1 total rows so sums are not double-counted."]);
  });

  it("makes snake_case columns with inferred types", () => {
    expect(partition.table.columns.map(({ name, type }) => [name, type])).toEqual([
      ["order_id", "BIGINT"],
      ["customer", "VARCHAR"],
      ["order_date", "DATE"],
      ["amount", "DOUBLE"],
      ["shipped", "BOOLEAN"],
      ["zip", "VARCHAR"],
    ]);
    expect(partition.rows[0]).toEqual({
      order_id: 1001,
      customer: "Globex",
      order_date: "2026-01-15",
      amount: 1200.5,
      shipped: true,
      zip: "02134",
    });
    expect(partition.rows[2]?.amount).toBe(-50.25);
  });

  it("reconciles numeric columns against the total row", () => {
    expect(result.reconciliation).toEqual([{ check: "amount sums to the Total row", expected: 1450.25, actual: 1450.25, ok: true }]);
  });
});

describe("errors", () => {
  it("rejects an empty file", () => {
    expect(() => ingestFile({ fileName: "empty.csv", bytes: new Uint8Array() })).toThrow(IngestError);
  });

  it("rejects a file with no data", () => {
    expect(() => ingestFile({ fileName: "blank.csv", bytes: new TextEncoder().encode(",,\n,,\n") })).toThrow(/no data/);
  });
});

describe("rejecting files that are not spreadsheets", () => {
  const bytes = (text: string) => new TextEncoder().encode(text);

  it("refuses unsupported extensions", () => {
    expect(() => ingestFile({ fileName: "notes.txt", bytes: bytes("hello") })).toThrow(/not supported/);
  });

  it("reads OpenDocument (.ods) spreadsheets", () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["City", "Population"], ["Austin", 979882], ["Denver", 715522]]), "Cities");
    const result = ingestFile({ fileName: "cities.ods", bytes: new Uint8Array(XLSX.write(wb, { type: "buffer", bookType: "ods" })) });
    expect(result.partitions[0]?.rows).toHaveLength(2);
  });

  it("refuses random bytes named .xlsx", () => {
    const random = new Uint8Array(2000).map((_, i) => (i * 7919) % 256);
    expect(() => ingestFile({ fileName: "garbage.xlsx", bytes: random })).toThrow(/not a valid Excel workbook/);
  });

  it("refuses binary content named .csv", () => {
    expect(() => ingestFile({ fileName: "data.csv", bytes: new Uint8Array([1, 0, 2, 0, 3]) })).toThrow(/not a valid text file/);
  });

  it("refuses a sheet with a header but no rows", () => {
    expect(() => ingestFile({ fileName: "headers.csv", bytes: bytes("Name,Amount\n") })).toThrow(/no table found/);
  });
});

describe("review regressions", () => {
  const csv = (text: string) => new TextEncoder().encode(text);
  const months = ["Jan 2026", "Feb 2026", "Mar 2026"];

  it("does not merge an unrecognised 'Rent Roll' sheet into the canonical rent_roll table", () => {
    const result = ingestFile({ fileName: "Rent Roll.csv", bytes: csv("Item,Amount\nA,1\nB,2\n") });
    expect(result.partitions[0]?.table.name).toBe("rent_roll_upload");
  });

  it("handles generic sheets with very many rows", () => {
    const rows = Array.from({ length: 150_000 }, (_, i) => `${i},${i % 7}`).join("\n");
    const result = ingestFile({ fileName: "ledger.csv", bytes: csv(`id,value\n${rows}\n`) });
    expect(result.partitions[0]?.rows).toHaveLength(150_000);
  });

  // Called directly: these minimal grids are too small for format detection to call them T12s.
  const t12 = (rows: RawCell[][]) =>
    parseT12({
      fileName: "t12.xlsx",
      sheetName: "Sheet1",
      sheetCount: 1,
      grid: [["Elm Street Apartments"], ["12 Month Statement"], [], ...rows],
      headerRow: 3,
    });

  it("keeps account-only T12 names and skips their total lines", () => {
    const result = t12([
      ["GL Account", ...months, "Total"],
      ["Rental Income", null, null, null, null],
      ["4000 - Rent", 100, 100, 100, 300],
      ["Total Rental Income", 100, 100, 100, 300],
    ]);
    const rows = result.partitions[0]?.rows ?? [];
    expect(new Set(rows.map((r) => r.account_name))).toEqual(new Set(["4000 - Rent"]));
    expect(rows.every((r) => r.section === "rental_income")).toBe(true);
  });

  it("does not treat a zero-activity line as a section heading", () => {
    const result = t12([
      ["Account", "Account Name", ...months, "Total"],
      [null, "Operating Expenses", null, null, null, null],
      ["6100", "Pest Control", "-", "-", "-", "-"],
      ["6200", "Repairs", 50, 50, 50, 150],
    ]);
    const repairs = (result.partitions[0]?.rows ?? []).filter((r) => r.account_name === "Repairs");
    expect(repairs).toHaveLength(3);
    expect(repairs.every((r) => r.section === "expense")).toBe(true);
  });
});
