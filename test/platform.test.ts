import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, apiJson, insertReadings, reading, resetReadings } from "./helpers";

afterEach(() => {
  vi.useRealTimers();
});

describe("freshness", () => {
  it("reports the newest reading and its age at /api/freshness", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2025-11-02T09:15:00Z"));
    const [, latestId] = await resetReadings([
      reading("2025-11-02T04:00:00Z", "Yellow Flag"),
      reading("2025-11-02T08:00:00Z", "Red Flag"),
    ]);

    const { status, body, headers } = await apiJson("/api/freshness");
    expect(status).toBe(200);
    expect(body).toMatchObject({
      latest_reading: {
        id: latestId,
        flag_type: "Red Flag",
        date_time: "2025-11-02T08:00:00Z",
      },
      checked_at: "2025-11-02T09:15:00Z",
      age_minutes: 75,
      expected_interval_minutes: 240,
      stale_after_minutes: 300,
      stale: false,
    });
    expect(headers.get("Cache-Control")).toBe("no-store");
    expect(headers.get("X-Data-Latest")).toBe("2025-11-02T08:00:00Z");

    vi.setSystemTime(new Date("2025-11-02T13:01:00Z"));
    expect((await apiJson("/api/freshness")).body).toMatchObject({ age_minutes: 301, stale: true });
  });

  it("calls an empty table stale", async () => {
    await resetReadings([]);
    const { body } = await apiJson("/api/freshness");
    expect(body).toMatchObject({ latest_reading: null, age_minutes: null, stale: true, data_version: "empty" });
  });

  it("adds freshness headers to every data response", async () => {
    await resetReadings([reading("2025-12-01T00:00:00Z")]);
    for (const path of ["/api/table-data", "/api/flag-history", "/api/readings?from=2025-11-30T06:00:00Z&to=2025-12-01T06:00:00Z"]) {
      const response = await api(path);
      expect(response.status, path).toBe(200);
      expect(response.headers.get("X-Data-Latest"), path).toBe("2025-12-01T00:00:00Z");
      expect(response.headers.get("X-Data-Version"), path).toMatch(/^\d+\.\d+$/);
      expect(response.headers.get("Cache-Control"), path).toBe("public, max-age=60");
      expect(Number(response.headers.get("X-D1-Rows-Read")), path).toBeGreaterThan(0);
    }
  });
});

describe("caching", () => {
  it("serves repeat requests from the edge cache until a reading is added", async () => {
    await resetReadings([reading("2025-12-01T00:00:00Z", "Yellow Flag"), reading("2025-12-01T04:00:00Z", "Red Flag")]);

    const first = await api("/api/flag-history");
    expect(first.headers.get("X-Cache")).toBe("MISS");
    const firstBody = await first.json();

    const second = await api("/api/flag-history");
    expect(second.headers.get("X-Cache")).toBe("HIT");
    expect(await second.json()).toEqual(firstBody);
    // A hit still checks the data version, which reads one or two rows.
    expect(Number(second.headers.get("X-D1-Rows-Read"))).toBeLessThanOrEqual(2);

    await insertReadings([reading("2025-12-01T08:00:00Z", "Double Red Flag")]);
    const third = await api("/api/flag-history");
    expect(third.headers.get("X-Cache")).toBe("MISS");
    expect(third.headers.get("X-Data-Latest")).toBe("2025-12-01T08:00:00Z");
    expect(((await third.json()) as unknown[]).length).toBe(3);
  });

  it("notices a backfilled older reading", async () => {
    await resetReadings([reading("2025-12-02T00:00:00Z", "Yellow Flag")]);
    const before = await api("/api/flag-history");
    await before.text();
    await insertReadings([reading("2025-11-15T00:00:00Z", "Red Flag")]);
    const after = await api("/api/flag-history");
    expect(after.headers.get("X-Cache")).toBe("MISS");
    expect(((await after.json()) as any[]).map((row) => row.date_time)).toEqual(["2025-11-15T00:00:00Z", "2025-12-02T00:00:00Z"]);
  });

  it("reads the table once for concurrent first requests, as the browser sends them", async () => {
    await resetReadings(Array.from({ length: 40 }, (_, index) => reading(`2025-12-0${1 + (index % 9)}T${String(index % 24).padStart(2, "0")}:00:00Z`)));
    const responses = await Promise.all(
      ["/api/table-data?limit=1&offset=0", "/api/flag-history", "/api/table-data?limit=25&offset=0"].map((path) => api(path)),
    );
    const rows = responses.map((response) => Number(response.headers.get("X-D1-Rows-Read")));
    // Three version checks of up to two rows each, plus one 40-row read.
    expect(rows.reduce((sum, value) => sum + value, 0)).toBeLessThanOrEqual(40 + 3 * 2);
  });

  it("ignores unknown query parameters in the cache key", async () => {
    await resetReadings([reading("2025-12-03T00:00:00Z")]);
    await (await api("/api/flag-history")).text();
    const busted = await api("/api/flag-history?nocache=123");
    expect(busted.headers.get("X-Cache")).toBe("HIT");
  });

  it("does not cache errors", async () => {
    const response = await api("/api/table-data?limit=0");
    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("routing", () => {
  it("returns 404 JSON for unknown API paths, including the retired Central-time routes", async () => {
    for (const path of ["/api/does-not-exist", "/api/flags-by-day?date=2025-11-30", "/api/flag-distribution", "/api/all-time-flag-distribution"]) {
      const { status, body } = await apiJson(path);
      expect(status, path).toBe(404);
      expect(body).toEqual({ error: "Not found" });
    }
  });

  it("allows only GET", async () => {
    const response = await api("/api/flag-history", { method: "POST" });
    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("GET");
  });

  it("marks API responses noindex", async () => {
    for (const path of ["/api/flag-history", "/api/readings", "/api/does-not-exist"]) {
      expect((await api(path)).headers.get("X-Robots-Tag"), path).toBe("noindex");
    }
  });

  it("serves the frontend from static assets", async () => {
    const response = await env.ASSETS.fetch("https://pcb.example.test/");
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("PCB Flag Data Visualizer");
    expect(html).toContain('src="./app.js"');
    const api = await env.ASSETS.fetch("https://pcb.example.test/js/config.js");
    // The assets are minified, so match the route however it is spaced.
    expect(await api.text()).toMatch(/readings:\s*"\/api\/readings"/);
  });

  it("returns a 500 without internals when D1 fails", async () => {
    await env.FLAGS.prepare("ALTER TABLE flag_data RENAME TO flag_data_moved").run();
    try {
      const { status, body } = await apiJson("/api/flag-history");
      expect(status).toBe(500);
      expect(body).toEqual({ error: "Internal error" });
    } finally {
      await env.FLAGS.prepare("ALTER TABLE flag_data_moved RENAME TO flag_data").run();
    }
  });
});

describe("schema", () => {
  beforeEach(async () => {
    await resetReadings();
  });

  const insert = (flagType: string, dateTime: string) =>
    env.FLAGS.prepare("INSERT INTO flag_data (flag_type, date_time) VALUES (?1, ?2)").bind(flagType, dateTime).run();

  it.each([
    "2025-03-09 08:00:00", // the scraper's naive layout must be converted first
    "2025-03-09T08:00:00",
    "2025-03-09T08:00:00+00:00",
    "2025-03-09T08:00:00.000Z",
    "2025-3-9T08:00:00Z",
    "2025-02-30T08:00:00Z",
  ])("rejects the timestamp %s", async (value) => {
    await expect(insert("Red Flag", value)).rejects.toThrow(/CHECK constraint failed/);
  });

  it.each(["", " Red Flag", "Red Flag "])("rejects the flag type %j", async (value) => {
    await expect(insert(value, "2025-03-09T08:00:00Z")).rejects.toThrow(/CHECK constraint failed/);
  });

  it("limits flag types to Azure's varchar(255)", async () => {
    await expect(insert("F".repeat(256), "2025-03-09T09:00:00Z")).rejects.toThrow(/CHECK constraint failed/);
    await expect(insert("F".repeat(255), "2025-03-09T09:00:00Z")).resolves.toBeTruthy();
  });

  it("rejects a second reading at the same instant", async () => {
    await insert("Red Flag", "2025-03-09T10:00:00Z");
    await expect(insert("Yellow Flag", "2025-03-09T10:00:00Z")).rejects.toThrow(/UNIQUE constraint failed/);
  });

  it("accepts an unrecognised flag so a new upstream flag is still recorded", async () => {
    await expect(insert("Purple Flag", "2025-03-09T08:00:00Z")).resolves.toBeTruthy();
  });

  it("orders text timestamps in time order through the unique index", async () => {
    const plan = await env.FLAGS.prepare(
      "EXPLAIN QUERY PLAN SELECT id FROM flag_data ORDER BY date_time DESC, id DESC LIMIT 1",
    ).all<{ detail: string }>();
    expect(plan.results.map((row) => row.detail).join(" ")).toMatch(/USING (COVERING )?INDEX flag_data_date_time/);
    expect(plan.results.map((row) => row.detail).join(" ")).not.toMatch(/TEMP B-TREE/);
  });
});
