// Measures D1 rows read per page view against a realistic table: one
// synthetic reading every four hours from February 2025 to mid-December 2026.
// Run with `npm run measure` to print the table.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { api, resetReadings } from "./helpers";
import { generateReadings } from "../seed/generate.mjs";

const NOW = "2026-12-15T16:30:00Z";
const D1_FREE_ROWS_READ_PER_DAY = 5_000_000;

// The API calls the frontend makes. Weather calls read no D1 rows and are left out.
const VISITS: Record<string, string[]> = {
  "Page load (current flag + calendar)": ["/api/table-data?limit=1&offset=0", "/api/flag-history"],
  "Charts tab": ["/api/flag-distribution", "/api/all-time-flag-distribution", "/api/flag-history"],
  "Select a day": ["/api/flags-by-day?date=2026-12-14"],
  "Raw data, first two pages": ["/api/table-data?limit=25&offset=0", "/api/table-data?limit=25&offset=25"],
};

const measured: { step: string; cold: number; warm: number }[] = [];
let tableRows = 0;

async function rowsRead(paths: string[]) {
  let total = 0;
  for (const path of paths) {
    const response = await api(path);
    expect(response.status, path).toBe(200);
    await response.arrayBuffer();
    total += Number(response.headers.get("X-D1-Rows-Read"));
  }
  return total;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
  const readings = generateReadings({ end: NOW });
  tableRows = readings.length;
  await resetReadings(readings);
});

afterAll(() => {
  vi.useRealTimers();
});

describe("D1 rows read per page view", () => {
  it("measures each step cold (first visitor after a new reading) and warm (cached)", async () => {
    for (const [step, paths] of Object.entries(VISITS)) {
      const cold = await rowsRead(paths);
      const warm = await rowsRead(paths);
      measured.push({ step, cold, warm });
    }

    const total = (key: "cold" | "warm", steps = measured) => steps.reduce((sum, row) => sum + row[key], 0);
    const typical = measured.slice(0, 2);
    const lines = [
      `D1 rows read per page view, ${tableRows} readings in flag_data`,
      "",
      "| Step | Cold (cache miss) | Warm (cache hit) |",
      "| --- | ---: | ---: |",
      ...measured.map((row) => `| ${row.step} | ${row.cold} | ${row.warm} |`),
      `| Typical view (page load + charts) | ${total("cold", typical)} | ${total("warm", typical)} |`,
      `| Everything above | ${total("cold")} | ${total("warm")} |`,
      "",
      `Views per day within the D1 Free limit of ${D1_FREE_ROWS_READ_PER_DAY.toLocaleString("en-US")} rows read:`,
      `  every typical view a cache miss: ${Math.floor(D1_FREE_ROWS_READ_PER_DAY / total("cold", typical)).toLocaleString("en-US")}`,
      `  every typical view a cache hit:  ${Math.floor(D1_FREE_ROWS_READ_PER_DAY / total("warm", typical)).toLocaleString("en-US")}`,
    ];
    console.log(lines.join("\n"));

    // A cache hit only checks the data version: a couple of rows per request.
    for (const row of measured) {
      expect(row.warm, row.step).toBeLessThanOrEqual(2 * VISITS[row.step].length);
    }
    // A miss on the history reads each reading about once, not the table many times over.
    expect(total("cold", typical)).toBeLessThan(5 * tableRows);
  });
});
