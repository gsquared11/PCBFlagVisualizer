import { describe, expect, it } from "vitest";
import { DATA_START_UTC, formatInstant, parseInstant, parseRange } from "../worker/time";
import { BACKFILL, DST_BOUNDARY_READINGS, FIRST_READING, FLAG_TYPES, GAPS, UNUSED_IDS, generateReadings } from "../seed/generate.mjs";

describe("UTC instants", () => {
  it("starts the data at midnight Central on 2025-02-28", () => {
    expect(DATA_START_UTC).toBe("2025-02-28T06:00:00Z");
    const central = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago",
      hourCycle: "h23",
      dateStyle: "short",
      timeStyle: "short",
    }).format(Date.parse(DATA_START_UTC));
    expect(central).toBe("2/28/25, 00:00");
  });

  it("formats instants the way they are stored", () => {
    expect(formatInstant(Date.parse("2025-03-09T08:00:00.000Z"))).toBe("2025-03-09T08:00:00Z");
  });

  it.each([
    ["2025-03-09T08:00:00Z", "2025-03-09T08:00:00Z"],
    ["2025-03-09T08:00:00.000Z", "2025-03-09T08:00:00Z"],
    ["2025-03-09T03:00:00-05:00", "2025-03-09T08:00:00Z"],
    ["2025-03-09T13:30:00+05:30", "2025-03-09T08:00:00Z"],
    ["2024-02-29T00:00:00Z", "2024-02-29T00:00:00Z"],
  ])("reads %s", (value, utc) => {
    expect(formatInstant(parseInstant(value)!)).toBe(utc);
  });

  it.each([
    "",
    "2025-03-09",
    "2025-03-09T08:00:00",
    "2025-03-09T08:00Z",
    "2025-03-09 08:00:00Z",
    "2025-03-09T08:00:00.5Z",
    "2025-02-29T00:00:00Z",
    "2025-03-09T24:00:00Z",
    "2025-03-09T08:00:60Z",
    "2025-03-09T08:00:00+24:00",
    "0999-01-01T00:00:00Z",
  ])("rejects %j", (value) => {
    expect(parseInstant(value)).toBeNull();
  });

  it("reads a half-open range and bounds its length", () => {
    const params = (from: string, to: string) => new URLSearchParams({ from, to });
    expect(parseRange(params("2025-11-02T05:00:00Z", "2025-11-03T06:00:00Z"), 86_400_000 * 2)).toEqual({
      from: Date.parse("2025-11-02T05:00:00Z"),
      to: Date.parse("2025-11-03T06:00:00Z"),
    });
    expect(() => parseRange(params("2025-11-02T05:00:00Z", "2025-11-03T06:00:00Z"), 86_400_000)).toThrow(/at most 1 days/);
    expect(() => parseRange(params("2025-11-02T05:00:00Z", "2025-11-02T05:00:00Z"), 86_400_000)).toThrow(/after from/);
    expect(() => parseRange(new URLSearchParams(), 86_400_000)).toThrow(/required/);
  });
});

describe("synthetic seed", () => {
  const readings = generateReadings({ end: "2026-12-15T16:30:00Z" });

  it("covers every flag type the scraper writes", () => {
    expect(new Set(readings.map((reading) => reading.flag_type))).toEqual(new Set(FLAG_TYPES));
  });

  it("covers both Central DST changes in 2025 and 2026", () => {
    const central = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Chicago",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
    });
    const local = readings.map((reading) => central.format(Date.parse(reading.date_time)));
    for (const day of ["2025-03-09", "2025-11-02", "2026-03-08", "2026-11-01"]) {
      expect(local.some((text) => text.startsWith(day)), day).toBe(true);
    }
    expect(local.filter((text) => text.startsWith("2025-11-02, 01:30"))).toEqual(["2025-11-02, 01:30 CDT", "2025-11-02, 01:30 CST"]);
  });

  it("follows the real schedule: manual runs, two-hourly, then four-hourly from the data start", () => {
    expect(readings[0].date_time).toBe(FIRST_READING);
    expect(readings.some((reading) => reading.date_time < DATA_START_UTC)).toBe(true);
    const offSchedule = readings.filter((reading) => reading.date_time < "2024-10-07" && !reading.date_time.endsWith(":00:00Z"));
    expect(offSchedule.length).toBeGreaterThan(10);
    const boundary = new Set(DST_BOUNDARY_READINGS.map(([dateTime]: string[]) => dateTime));
    const twoHourly = (reading: { date_time: string }) =>
      !boundary.has(reading.date_time) &&
      reading.date_time.endsWith(":00:00Z") &&
      Number(reading.date_time.slice(11, 13)) % 4 === 2;
    expect(readings.filter((reading) => reading.date_time < DATA_START_UTC).some(twoHourly)).toBe(true);
    expect(readings.filter((reading) => reading.date_time >= DATA_START_UTC).some(twoHourly)).toBe(false);
    const times = readings.map((reading) => reading.date_time);
    expect([...times].sort()).toEqual(times);
    expect(new Set(times).size).toBe(times.length);
  });

  it("leaves the real gaps empty", () => {
    for (const [first, after] of GAPS) {
      expect(readings.some((reading) => reading.date_time >= first && reading.date_time < after), first).toBe(false);
    }
  });

  it("numbers rows in insertion order, so a backfill has later ids than newer readings", () => {
    const ids = readings.map((reading) => reading.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const unused of UNUSED_IDS) expect(ids).not.toContain(unused);
    const anchor = readings.find((reading) => reading.date_time === BACKFILL.insertedAfter)!;
    const backfilled = readings.filter((reading) => reading.date_time >= BACKFILL.from && reading.date_time <= BACKFILL.to);
    expect(backfilled.length).toBeGreaterThan(100);
    for (const reading of backfilled) expect(reading.id).toBeGreaterThan(anchor.id);
  });
});
