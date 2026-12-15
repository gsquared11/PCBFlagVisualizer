import { beforeAll, describe, expect, it } from "vitest";
import { apiJson, reading, resetReadings } from "./helpers";
import { DST_BOUNDARY_READINGS } from "../seed/generate.mjs";

const SCHEDULED = [
  // 8 to 10 March 2025: the spring change is at 08:00Z on 9 March.
  "2025-03-08T20:00:00Z",
  "2025-03-09T00:00:00Z",
  "2025-03-09T04:00:00Z",
  "2025-03-09T08:00:00Z",
  "2025-03-09T12:00:00Z",
  "2025-03-09T16:00:00Z",
  "2025-03-09T20:00:00Z",
  "2025-03-10T00:00:00Z",
  // 1 to 3 November 2025: the autumn change is at 07:00Z on 2 November.
  "2025-11-02T00:00:00Z",
  "2025-11-02T04:00:00Z",
  "2025-11-02T08:00:00Z",
  "2025-11-02T12:00:00Z",
  "2025-11-03T00:00:00Z",
  "2025-11-03T04:00:00Z",
  // Before the data start: absent from the history, present by day.
  "2025-02-27T18:00:00Z",
];

beforeAll(async () => {
  await resetReadings([
    ...SCHEDULED.map((dateTime) => reading(dateTime, "Yellow Flag")),
    ...DST_BOUNDARY_READINGS.map(([dateTime, flagType]: string[]) => reading(dateTime, flagType)),
  ]);
});

const times = (rows: any[]) => rows.map((row) => `${row.time} ${row.timezone}`);

describe("/api/flags-by-day", () => {
  it("returns the readings of a 23-hour spring-forward day", async () => {
    const { status, body } = await apiJson("/api/flags-by-day?date=2025-03-09");
    expect(status).toBe(200);
    // 00:00 CST (06:00Z) up to, not including, 00:00 CDT on the 10th (05:00Z).
    expect(times(body)).toEqual([
      "00:00 CST", // 06:00:00Z boundary reading
      "01:59 CST", // 07:59:59Z, the second before the clocks jump
      "03:00 CDT", // 08:00Z
      "07:00 CDT",
      "11:00 CDT",
      "15:00 CDT",
      "19:00 CDT",
      "23:59 CDT", // 04:59:59Z on the 10th
    ]);
    expect(body[0]).toEqual({ time: "00:00", timezone: "CST", flag_type: "Red Flag", date_time: "2025-03-09T00:00:00-06:00" });
    expect(Object.keys(body[0])).toEqual(["time", "timezone", "flag_type", "date_time"]);
    expect(body[2].date_time).toBe("2025-03-09T03:00:00-05:00");
    expect(body.at(-1).date_time).toBe("2025-03-09T23:59:59-05:00");
  });

  it("keeps the neighbouring days' boundary readings out", async () => {
    const before = await apiJson("/api/flags-by-day?date=2025-03-08");
    expect(times(before.body).slice(-2)).toEqual(["22:00 CST", "23:59 CST"]);
    const after = await apiJson("/api/flags-by-day?date=2025-03-10");
    expect(after.body[0]).toMatchObject({ time: "00:00", timezone: "CDT", date_time: "2025-03-10T00:00:00-05:00" });
  });

  it("returns both passes through the repeated hour of a 25-hour autumn day", async () => {
    const { body } = await apiJson("/api/flags-by-day?date=2025-11-02");
    expect(times(body)).toEqual([
      "00:00 CDT", // 05:00Z boundary reading
      "01:30 CDT", // 06:30Z
      "01:30 CST", // 07:30Z, an hour later
      "02:00 CST", // 08:00Z
      "06:00 CST",
      "18:00 CST", // 2025-11-03T00:00Z
      "22:00 CST",
      "23:59 CST", // 2025-11-03T05:59:59Z
    ]);
    expect(body[1].date_time).toBe("2025-11-02T01:30:00-05:00");
    expect(body[2].date_time).toBe("2025-11-02T01:30:00-06:00");
    expect(body[1].flag_type).toBe("Red Flag");
    expect(body[2].flag_type).toBe("Double Red Flag");
  });

  it("does not apply the data-start cut-off, as in Python", async () => {
    const { body } = await apiJson("/api/flags-by-day?date=2025-02-27");
    expect(times(body)).toEqual(["12:00 CST"]);
  });

  it("accepts one-digit months and days, as strptime did", async () => {
    const padded = await apiJson("/api/flags-by-day?date=2025-03-09");
    const short = await apiJson("/api/flags-by-day?date=2025-3-9");
    expect(short.body).toEqual(padded.body);
  });

  it("answers a missing or empty date with an empty list", async () => {
    for (const path of ["/api/flags-by-day", "/api/flags-by-day?date="]) {
      const { status, body } = await apiJson(path);
      expect(status).toBe(200);
      expect(body).toEqual([]);
    }
  });

  it.each(["2025-02-30", "2025-13-01", "09-03-2025", "yesterday", "2025-03-09T00:00"])(
    "rejects %s with a 400",
    async (date) => {
      const { status, body } = await apiJson(`/api/flags-by-day?date=${date}`);
      expect(status).toBe(400);
      expect(body).toEqual({ error: expect.any(String) });
    },
  );

  it("returns an empty list for a day without readings", async () => {
    expect((await apiJson("/api/flags-by-day?date=2024-07-04")).body).toEqual([]);
  });
});

describe("/api/flag-history", () => {
  it("lists readings from the data start in order, in Central time", async () => {
    const { status, body } = await apiJson("/api/flag-history");
    expect(status).toBe(200);
    expect(body[0]).toEqual({ date: "2025-03-08", time: "14:00", timezone: "CST", flag_type: "Yellow Flag" });
    expect(Object.keys(body[0])).toEqual(["date", "time", "timezone", "flag_type"]);
    expect(body.some((row: any) => row.date === "2025-02-27")).toBe(false);

    const spring = body.filter((row: any) => row.date === "2025-03-09");
    expect(times(spring)).toEqual(["00:00 CST", "01:59 CST", "03:00 CDT", "07:00 CDT", "11:00 CDT", "15:00 CDT", "19:00 CDT", "23:59 CDT"]);

    const autumn = body.filter((row: any) => row.date === "2025-11-02");
    expect(times(autumn).slice(0, 4)).toEqual(["00:00 CDT", "01:30 CDT", "01:30 CST", "02:00 CST"]);

    const keys = body.map((row: any) => `${row.date} ${row.time}`);
    expect(keys).toHaveLength(SCHEDULED.length - 1 + DST_BOUNDARY_READINGS.length);
  });

  it("handles an empty table", async () => {
    await resetReadings([]);
    const history = await apiJson("/api/flag-history");
    expect(history).toMatchObject({ status: 200, body: [] });
    expect((await apiJson("/api/flags-by-day?date=2025-03-09")).body).toEqual([]);
  });
});
