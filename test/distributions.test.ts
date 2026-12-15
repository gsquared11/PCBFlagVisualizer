import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiJson, reading, resetReadings } from "./helpers";

function freezeNow(iso: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(iso));
}

afterEach(() => {
  vi.useRealTimers();
});

describe("/api/flag-distribution", () => {
  beforeEach(async () => {
    // 15 December 2025, Central time: reports November, October, September.
    freezeNow("2025-12-15T18:00:00Z");
    await resetReadings([
      reading("2025-08-31T23:00:00Z", "Double Red Flag"), // 31 August, outside the window
      reading("2025-09-01T05:00:00Z", "Red Flag"), // 00:00 CDT, 1 September
      reading("2025-09-15T12:00:00Z", "Yellow Flag"),
      reading("2025-10-10T12:00:00Z", "Yellow Flag"),
      reading("2025-10-20T12:00:00Z", "Yellow Flag"),
      // 04:59:59Z on 1 November is 23:59:59 CDT on 31 October.
      reading("2025-11-01T04:59:59Z", "Red Flag"),
      reading("2025-11-01T05:00:00Z", "Yellow Flag"), // 00:00 CDT, 1 November
      reading("2025-11-02T07:30:00Z", "Red Flag"), // the repeated 01:30 on the DST change
      // 05:59:59Z on 1 December is 23:59:59 CST on 30 November.
      reading("2025-12-01T05:59:59Z", "No Flag"),
      reading("2025-12-01T06:00:00Z", "Double Red Flag"), // December: current month, excluded
    ]);
  });

  it("counts the three previous Central calendar months", async () => {
    const { status, body } = await apiJson("/api/flag-distribution");
    expect(status).toBe(200);
    expect(body).toEqual({
      month1: {
        name: "November 2025",
        data: [
          { flag_type: "Yellow Flag", count: 1 },
          { flag_type: "Red Flag", count: 1 },
          { flag_type: "No Flag", count: 1 },
        ],
      },
      month2: {
        name: "October 2025",
        data: [
          { flag_type: "Yellow Flag", count: 2 },
          { flag_type: "Red Flag", count: 1 },
        ],
      },
      month3: {
        name: "September 2025",
        data: [
          { flag_type: "Yellow Flag", count: 1 },
          { flag_type: "Red Flag", count: 1 },
        ],
      },
    });
  });

  it("orders flags by their three-month total, then by name", async () => {
    const { body } = await apiJson("/api/flag-distribution");
    // Yellow 4, Red 3, No Flag 1. Within a month the global order is kept, as in Python.
    expect(body.month1.data.map((item: any) => item.flag_type)).toEqual(["Yellow Flag", "Red Flag", "No Flag"]);
  });

  it("uses the Central month at the turn of a month", async () => {
    // 05:30Z on 1 January 2026 is still 31 December in Central time.
    freezeNow("2026-01-01T05:30:00Z");
    const before = await apiJson("/api/flag-distribution");
    expect([before.body.month1.name, before.body.month3.name]).toEqual(["November 2025", "September 2025"]);

    freezeNow("2026-01-01T06:00:00Z");
    const after = await apiJson("/api/flag-distribution");
    expect([after.body.month1.name, after.body.month3.name]).toEqual(["December 2025", "October 2025"]);
    expect(after.body.month1.data).toEqual([{ flag_type: "Double Red Flag", count: 1 }]);
  });

  it("ignores readings before the 2025-02-28 data start", async () => {
    freezeNow("2025-04-10T18:00:00Z");
    await resetReadings([
      reading("2025-01-15T12:00:00Z", "Red Flag"),
      reading("2025-02-28T05:59:59Z", "Red Flag"), // 23:59:59 CST on 27 February
      reading("2025-02-28T06:00:00Z", "Yellow Flag"), // midnight CST: the data start
      reading("2025-03-09T08:00:00Z", "No Flag"), // 03:00 CDT, the spring change
    ]);
    const { body } = await apiJson("/api/flag-distribution");
    expect(body.month1).toEqual({ name: "March 2025", data: [{ flag_type: "No Flag", count: 1 }] });
    expect(body.month2).toEqual({ name: "February 2025", data: [{ flag_type: "Yellow Flag", count: 1 }] });
    expect(body.month3).toEqual({ name: "January 2025", data: [] });
  });

  it("handles an empty table", async () => {
    await resetReadings([]);
    const { status, body } = await apiJson("/api/flag-distribution");
    expect(status).toBe(200);
    expect(body).toEqual({
      month1: { name: "November 2025", data: [] },
      month2: { name: "October 2025", data: [] },
      month3: { name: "September 2025", data: [] },
    });
  });
});

describe("/api/all-time-flag-distribution", () => {
  it("counts every reading from midnight Central on 2025-02-28", async () => {
    await resetReadings([
      reading("2025-02-28T05:59:59Z", "Double Red Flag"), // before the data start
      reading("2025-02-28T06:00:00Z", "Red Flag"),
      reading("2025-03-09T08:00:00Z", "Yellow Flag"),
      reading("2025-11-02T06:30:00Z", "Yellow Flag"),
      reading("2025-11-02T07:30:00Z", "No Flag"),
      reading("2026-01-01T00:00:00Z", "Red Flag"),
    ]);
    const { status, body } = await apiJson("/api/all-time-flag-distribution");
    expect(status).toBe(200);
    expect(body).toEqual({
      data: [
        { flag_type: "Red Flag", count: 2 },
        { flag_type: "Yellow Flag", count: 2 },
        { flag_type: "No Flag", count: 1 },
      ],
    });
  });

  it("handles an empty table", async () => {
    await resetReadings([]);
    expect((await apiJson("/api/all-time-flag-distribution")).body).toEqual({ data: [] });
  });
});
