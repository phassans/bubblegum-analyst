import { describe, expect, it } from "vitest";
import type { TableInfo } from "../src/catalog/catalog";
import { searchTables, terms } from "../src/catalog/search";

const table = (name: string, description: string, columns: string[], partitions: string[] = ["all"]): TableInfo => ({
  name,
  description,
  rowCount: 100,
  partitions,
  columns: columns.map((c) => ({ name: c, type: "VARCHAR" })) as TableInfo["columns"],
});

const tables = [
  table("q4_sales_report", "Q4_Sales_Report.xlsx", ["date", "region", "rep", "product", "revenue"]),
  table("inventory", "Inventory.xls", ["sku", "item", "on_hand", "reorder_level"]),
  table("support_tickets", "Support_Tickets.csv", ["ticket_id", "opened", "closed", "category", "agent", "status"]),
  table("employees", "employees.csv", ["name", "department", "salary", "start_date"]),
  table(
    "rent_roll",
    "Rent roll: one row per unit",
    ["property", "unit", "status", "market_rent", "balance"],
    ["Maple Court|2026-11-30", "Oak Ridge|2026-11-30"],
  ),
  table("vendor_invoices", "Vendor invoices", ["invoice_no", "vendor", "amount", "due_date", "paid"]),
];
const uploads = tables.map((t) => ({ fileName: t.description.includes(".") ? t.description : `${t.name}.xlsx`, tables: [t.name] }));
const top = (q: string) => searchTables(q, tables, uploads)[0]?.table;

describe("table search", () => {
  it("stems and drops filler words", () => {
    expect(terms("What were the Sales by Region?")).toEqual(["sale", "region"]);
    expect(terms("reorderLevel tickets categories")).toEqual(["reorder", "level", "ticket", "category"]);
  });

  it("finds the table a question is about", () => {
    expect(top("total revenue by region")).toBe("q4_sales_report");
    expect(top("which items are below their reorder level")).toBe("inventory");
    expect(top("billing tickets open more than a week")).toBe("support_tickets");
    expect(top("average salary per department")).toBe("employees");
    expect(top("vacancy at Maple Court")).toBe("rent_roll");
    expect(top("unpaid invoices by vendor")).toBe("vendor_invoices");
  });

  it("weights rare words above common ones and explains matches", () => {
    const [best] = searchTables("status of tickets", tables, uploads);
    expect(best?.table).toBe("support_tickets");
    expect(best?.matched).toContain("ticket (table)");
  });

  it("returns nothing rather than guessing", () => {
    expect(searchTables("weather in Paris", tables, uploads)).toEqual([]);
    expect(searchTables("the of and", tables, uploads)).toEqual([]);
    expect(searchTables("the csv with weather data", tables, uploads)).toEqual([]);
  });
});
