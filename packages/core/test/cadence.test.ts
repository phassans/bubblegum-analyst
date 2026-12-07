import { describe, expect, it } from "vitest";
import { describeCadence } from "../src/schedules/cadence";

const cron = (expr: string) => describeCadence({ type: "cron", cron: expr, timezone: "UTC" });

describe("describeCadence", () => {
  it("names common recurring cadences", () => {
    expect(cron("0 9 * * 1")).toBe("Every Monday at 9:00 AM UTC");
    expect(cron("30 8 * * 1-5")).toBe("Weekdays at 8:30 AM UTC");
    expect(cron("0 17 * * *")).toBe("Daily at 5:00 PM UTC");
    expect(cron("0 0 1 * *")).toBe("Monthly on day 1 at 12:00 AM UTC");
    expect(cron("15 * * * *")).toBe("Hourly at :15");
    expect(cron("*/15 * * * *")).toBe("Every 15 minutes");
  });

  it("falls back to the expression for unusual cadences", () => {
    expect(cron("0 9 * 1 1")).toBe("Cron 0 9 * 1 1 (UTC)");
    expect(cron("0 0 9 * * 1")).toBe("Cron 0 0 9 * * 1 (UTC)");
  });

  it("describes one-time runs in the given zone", () => {
    expect(describeCadence({ type: "once", at: "2026-12-07T20:52:00Z" }, "UTC")).toMatch(/^One-time · Mon, 7 Dec, 8:52 PM UTC$|^One-time · Mon, Dec 7, 8:52 PM UTC$/);
  });
});
