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
  // Before the data start: absent from the history, present in a range.
  "2025-02-27T18:00:00Z",
];

beforeAll(async () => {
  await resetReadings([
    ...SCHEDULED.map((dateTime) => reading(dateTime, "Yellow Flag")),
    ...DST_BOUNDARY_READINGS.map(([dateTime, flagType]: string[]) => reading(dateTime, flagType)),
  ]);
});

const instants = (rows: { date_time: string }[]) => rows.map((row) => row.date_time);

// The UTC ranges the frontend sends for a Central day.
const SPRING_DAY = "from=2025-03-09T06:00:00Z&to=2025-03-10T05:00:00Z"; // 23 hours
const FALL_DAY = "from=2025-11-02T05:00:00Z&to=2025-11-03T06:00:00Z"; // 25 hours

describe("/api/readings", () => {
  it("returns the readings in [from, to) in UTC, oldest first", async () => {
    const { status, body } = await apiJson(`/api/readings?${SPRING_DAY}`);
    expect(status).toBe(200);
    expect(instants(body)).toEqual([
      "2025-03-09T06:00:00Z", // the boundary reading at midnight CST is in
      "2025-03-09T07:59:59Z",
      "2025-03-09T08:00:00Z",
      "2025-03-09T12:00:00Z",
      "2025-03-09T16:00:00Z",
      "2025-03-09T20:00:00Z",
      "2025-03-10T00:00:00Z",
      "2025-03-10T04:59:59Z", // the next day's boundary reading at 05:00Z is out
    ]);
    expect(body[0]).toEqual({ date_time: "2025-03-09T06:00:00Z", flag_type: "Red Flag" });
    expect(Object.keys(body[0])).toEqual(["date_time", "flag_type"]);
  });

  it("returns both readings in the repeated hour of a 25-hour day", async () => {
    const { body } = await apiJson(`/api/readings?${FALL_DAY}`);
    expect(instants(body).slice(0, 4)).toEqual([
      "2025-11-02T05:00:00Z",
      "2025-11-02T06:30:00Z", // 01:30 CDT
      "2025-11-02T07:30:00Z", // 01:30 CST, an hour later
      "2025-11-02T08:00:00Z",
    ]);
    expect(body.at(-1).date_time).toBe("2025-11-03T05:59:59Z");
    expect(body).toHaveLength(8);
  });

  it("accepts offsets and Luxon's zero milliseconds, and normalizes them in the cache key", async () => {
    const utc = await apiJson(`/api/readings?${SPRING_DAY}`);
    const offset = await apiJson(
      `/api/readings?from=${encodeURIComponent("2025-03-09T00:00:00-06:00")}&to=${encodeURIComponent("2025-03-10T00:00:00-05:00")}`,
    );
    const millis = await apiJson("/api/readings?from=2025-03-09T06:00:00.000Z&to=2025-03-10T05:00:00.000Z");
    expect(offset.body).toEqual(utc.body);
    expect(millis.body).toEqual(utc.body);
    expect(millis.headers.get("X-Cache")).toBe("HIT");
  });

  it("does not apply the data-start cut-off", async () => {
    const { body } = await apiJson("/api/readings?from=2025-02-27T06:00:00Z&to=2025-02-28T06:00:00Z");
    expect(instants(body)).toEqual(["2025-02-27T18:00:00Z"]);
  });

  it("returns an empty list for a range without readings", async () => {
    expect((await apiJson("/api/readings?from=2024-07-04T05:00:00Z&to=2024-07-05T05:00:00Z")).body).toEqual([]);
  });

  it.each([
    ["no range", ""],
    ["no to", "from=2025-03-09T06:00:00Z"],
    ["an empty from", "from=&to=2025-03-10T05:00:00Z"],
    ["a date without a time", "from=2025-03-09&to=2025-03-10"],
    ["a time without a zone", "from=2025-03-09T06:00:00&to=2025-03-10T05:00:00"],
    ["fractional seconds", "from=2025-03-09T06:00:00.5Z&to=2025-03-10T05:00:00Z"],
    ["an impossible date", "from=2025-02-30T06:00:00Z&to=2025-03-10T05:00:00Z"],
    ["an empty range", "from=2025-03-09T06:00:00Z&to=2025-03-09T06:00:00Z"],
    ["a reversed range", "from=2025-03-10T05:00:00Z&to=2025-03-09T06:00:00Z"],
    ["more than 31 days", "from=2025-01-01T00:00:00Z&to=2025-02-01T00:00:01Z"],
  ])("rejects %s with a 400", async (_name, query) => {
    const { status, body } = await apiJson(`/api/readings?${query}`);
    expect(status).toBe(400);
    expect(body).toEqual({ error: expect.any(String) });
  });
});

describe("/api/flag-history", () => {
  it("lists readings from the data start in UTC, oldest first", async () => {
    const { status, body } = await apiJson("/api/flag-history");
    expect(status).toBe(200);
    expect(body[0]).toEqual({ date_time: "2025-03-08T20:00:00Z", flag_type: "Yellow Flag" });
    expect(Object.keys(body[0])).toEqual(["date_time", "flag_type"]);
    expect(body.some((row: any) => row.date_time < "2025-02-28T06:00:00Z")).toBe(false);
    expect(instants(body)).toEqual([...instants(body)].sort());
    expect(body).toHaveLength(SCHEDULED.length - 1 + DST_BOUNDARY_READINGS.length);
  });

  it("handles an empty table", async () => {
    await resetReadings([]);
    expect(await apiJson("/api/flag-history")).toMatchObject({ status: 200, body: [] });
    expect((await apiJson(`/api/readings?${SPRING_DAY}`)).body).toEqual([]);
  });
});
