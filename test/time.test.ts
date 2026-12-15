import { describe, expect, it } from "vitest";
import {
  DATA_START_UTC,
  centralDayRange,
  parseCalendarDate,
  toCentral,
} from "../worker/time";
import { BACKFILL, DST_BOUNDARY_READINGS, FIRST_READING, FLAG_TYPES, GAPS, UNUSED_IDS, generateReadings } from "../seed/generate.mjs";

const reference = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZoneName: "short",
});

function expected(ms: number) {
  const parts = Object.fromEntries(reference.formatToParts(ms).map((part) => [part.type, part.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    seconds: parts.second,
    timezone: parts.timeZoneName,
  };
}

describe("Central time conversion", () => {
  it("matches Intl for every half hour from 2024 to 2027", () => {
    const mismatches: string[] = [];
    for (let ms = Date.UTC(2024, 0, 1); ms < Date.UTC(2028, 0, 1); ms += 30 * 60_000) {
      for (const probe of [ms, ms + 59_000]) {
        const actual = toCentral(probe);
        const wanted = expected(probe);
        const offset = actual.timezone === "CDT" ? "-05:00" : "-06:00";
        if (
          actual.date !== wanted.date ||
          actual.time !== wanted.time ||
          actual.timezone !== wanted.timezone ||
          actual.iso !== `${wanted.date}T${wanted.time}:${wanted.seconds}${offset}`
        ) {
          mismatches.push(`${new Date(probe).toISOString()}: ${JSON.stringify(actual)} vs ${JSON.stringify(wanted)}`);
        }
      }
    }
    expect(mismatches.slice(0, 5)).toEqual([]);
  });

  it("converts the instants either side of each 2025 change", () => {
    expect(toCentral(Date.parse("2025-03-09T07:59:59Z")).iso).toBe("2025-03-09T01:59:59-06:00");
    expect(toCentral(Date.parse("2025-03-09T08:00:00Z")).iso).toBe("2025-03-09T03:00:00-05:00");
    expect(toCentral(Date.parse("2025-11-02T06:59:59Z")).iso).toBe("2025-11-02T01:59:59-05:00");
    expect(toCentral(Date.parse("2025-11-02T07:00:00Z")).iso).toBe("2025-11-02T01:00:00-06:00");
  });

  it("gives DST days 23 and 25 hours", () => {
    const hours = (text: string) => {
      const { start, end } = centralDayRange(parseCalendarDate(text)!);
      return (end - start) / 3_600_000;
    };
    expect([hours("2025-03-08"), hours("2025-03-09"), hours("2025-11-02"), hours("2026-03-08"), hours("2026-11-01")]).toEqual([24, 23, 25, 23, 25]);
  });

  it("starts the data at midnight Central on 2025-02-28", () => {
    expect(DATA_START_UTC).toBe("2025-02-28T06:00:00Z");
  });

  it.each(["2025-02-29", "2024-02-30", "2025-00-10", "0999-01-01", "2025-1-1x", ""])("rejects the date %j", (value) => {
    expect(parseCalendarDate(value)).toBeNull();
  });

  it("accepts a leap day and one-digit fields", () => {
    expect(parseCalendarDate("2024-02-29")?.text).toBe("2024-02-29");
    expect(parseCalendarDate("2025-3-9")?.text).toBe("2025-03-09");
  });
});

describe("synthetic seed", () => {
  const readings = generateReadings({ end: "2026-12-15T16:30:00Z" });

  it("covers every flag type the scraper writes", () => {
    expect(new Set(readings.map((reading) => reading.flag_type))).toEqual(new Set(FLAG_TYPES));
  });

  it("covers both Central DST changes in 2025 and 2026", () => {
    const days = new Set(readings.map((reading) => toCentral(Date.parse(reading.date_time)).date));
    for (const day of ["2025-03-09", "2025-11-02", "2026-03-08", "2026-11-01"]) expect(days.has(day), day).toBe(true);
    const autumn = readings
      .map((reading) => toCentral(Date.parse(reading.date_time)))
      .filter((central) => central.date === "2025-11-02" && central.time === "01:30");
    expect(autumn.map((central) => central.timezone)).toEqual(["CDT", "CST"]);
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
