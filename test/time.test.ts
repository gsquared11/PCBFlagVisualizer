import { describe, expect, it } from "vitest";
import { DATA_START_UTC, formatInstant, parseInstant, parseRange } from "../worker/time";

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
