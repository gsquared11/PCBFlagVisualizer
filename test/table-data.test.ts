import { beforeEach, describe, expect, it } from "vitest";
import { apiJson, insertReadings, reading, resetReadings } from "./helpers";

const READINGS = [
  reading("2025-03-01T00:00:00Z", "Yellow Flag"),
  reading("2025-03-01T04:00:00Z", "Red Flag"),
  reading("2025-03-01T08:00:00Z", "Double Red Flag"),
  reading("2025-03-01T12:00:00Z", "No Flag"),
  reading("2025-03-01T12:00:01Z", "Red Over Purple Flag"), // one second later
];

describe("/api/table-data", () => {
  let ids: number[];
  beforeEach(async () => {
    ids = await resetReadings(READINGS);
  });

  it("returns the newest rows first with Azure's keys, in table order, and default limit", async () => {
    const { status, body } = await apiJson("/api/table-data");
    expect(status).toBe(200);
    expect(body.pagination).toEqual({ total_rows: 5, limit: 100, offset: 0, next_offset: null });
    expect(body.data.map((row: any) => row.id)).toEqual([ids[4], ids[3], ids[2], ids[1], ids[0]]);
    expect(Object.keys(body.data[0])).toEqual(["flag_type", "date_time", "id"]);
    // Python's isoformat() of the naive UTC datetime: no offset suffix.
    expect(body.data[0]).toEqual({ flag_type: "Red Over Purple Flag", date_time: "2025-03-01T12:00:01", id: ids[4] });
  });

  it("pages with limit and offset", async () => {
    const first = await apiJson("/api/table-data?limit=2&offset=0");
    expect(first.body.data.map((row: any) => row.flag_type)).toEqual(["Red Over Purple Flag", "No Flag"]);
    expect(first.body.pagination).toEqual({ total_rows: 5, limit: 2, offset: 0, next_offset: 2 });

    const middle = await apiJson("/api/table-data?limit=2&offset=2");
    expect(middle.body.data.map((row: any) => row.flag_type)).toEqual(["Double Red Flag", "Red Flag"]);
    expect(middle.body.pagination.next_offset).toBe(4);

    const last = await apiJson("/api/table-data?limit=2&offset=4");
    expect(last.body.data.map((row: any) => row.flag_type)).toEqual(["Yellow Flag"]);
    expect(last.body.pagination.next_offset).toBeNull();
  });

  it("serves the current flag request the frontend makes on every page view", async () => {
    const { body } = await apiJson("/api/table-data?limit=1&offset=0");
    expect(body.data).toHaveLength(1);
    expect(body.pagination).toEqual({ total_rows: 5, limit: 1, offset: 0, next_offset: 1 });
  });

  it("returns no rows at or past the end", async () => {
    for (const offset of [5, 6, 1000]) {
      const { status, body } = await apiJson(`/api/table-data?limit=2&offset=${offset}`);
      expect(status).toBe(200);
      expect(body.data).toEqual([]);
      expect(body.pagination).toEqual({ total_rows: 5, limit: 2, offset, next_offset: null });
    }
  });

  it("treats empty parameters as defaults, as Python did", async () => {
    const { body } = await apiJson("/api/table-data?limit=&offset=");
    expect(body.pagination).toMatchObject({ limit: 100, offset: 0 });
  });

  it("clamps very large limits and reports the limit applied", async () => {
    const { status, body } = await apiJson("/api/table-data?limit=50000");
    expect(status).toBe(200);
    expect(body.pagination.limit).toBe(1000);
    expect(body.data).toHaveLength(5);
  });

  it.each(["limit=0", "limit=-1", "offset=-1", "limit=abc", "limit=1.5", "offset=2e3"])(
    "rejects %s with a 400 and Python's error shape",
    async (query) => {
      const { status, body } = await apiJson(`/api/table-data?${query}`);
      expect(status).toBe(400);
      expect(body).toEqual({ error: expect.any(String) });
    },
  );

  it("orders by time, not id, when an older reading is inserted later", async () => {
    // Azure's ids record insertion order: 2025-07-26 to 2025-08-17 was backfilled.
    await resetReadings([reading("2025-03-02T00:00:00Z", "Yellow Flag"), reading("2025-03-02T08:00:00Z", "Red Flag")]);
    const [backfilled] = await insertReadings([reading("2025-03-02T04:00:00Z", "Double Red Flag")]);
    const { body } = await apiJson("/api/table-data");
    expect(body.data.map((row: any) => row.flag_type)).toEqual(["Red Flag", "Double Red Flag", "Yellow Flag"]);
    expect(body.data[1].id).toBe(backfilled);
    expect(body.data[1].id).toBeGreaterThan(body.data[0].id);
  });

  it("handles an empty table", async () => {
    await resetReadings([]);
    const { status, body } = await apiJson("/api/table-data");
    expect(status).toBe(200);
    expect(body).toEqual({ data: [], pagination: { total_rows: 0, limit: 100, offset: 0, next_offset: null } });
  });
});
