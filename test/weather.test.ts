import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, apiJson } from "./helpers";

const FORECAST = "api.open-meteo.com";
const ARCHIVE = "archive-api.open-meteo.com";
const MARINE = "marine-api.open-meteo.com";

/**
 * Builds a payload the way Open-Meteo does for timezone=GMT and
 * timeformat=unixtime: every hour from midnight UTC on start_date through
 * end_date. Each value is its hour's index in the series.
 */
function openMeteoPayload(url: URL) {
  const day = (name: string) => Date.parse(`${url.searchParams.get(name)}T00:00:00Z`) / 1000;
  const count = (day("end_date") - day("start_date")) / 3600 + 24;
  const hours = Array.from({ length: count }, (_, index) => day("start_date") + index * 3600);
  const hourly: Record<string, unknown[]> = { time: hours };
  for (const name of url.searchParams.get("hourly")!.split(",")) hourly[name] = hours.map((_, index) => index);
  return {
    utc_offset_seconds: 0,
    timezone: "GMT",
    hourly,
    hourly_units: { time: "unixtime", wave_height: "m", ocean_current_velocity: "km/h" },
  };
}

/** The UTC range of a Central day, as the frontend sends it. */
function centralDay(date: string): string {
  const midnight = (text: string) => {
    for (const offset of ["-06:00", "-05:00"]) {
      const ms = Date.parse(`${text}T00:00:00${offset}`);
      const local = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", hourCycle: "h23", dateStyle: "short", timeStyle: "short" }).format(ms);
      if (local === `${text}, 00:00`) return new Date(ms).toISOString().replace(".000Z", "Z");
    }
    throw new Error(`no midnight for ${text}`);
  };
  const next = new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return `from=${midnight(date)}&to=${midnight(next)}`;
}

type Handler = (url: URL, signal: AbortSignal | undefined) => Response | Promise<Response>;

function mockOpenMeteo(handlers: Partial<Record<string, Handler>> = {}) {
  const calls: URL[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url);
    const handler = handlers[url.host] ?? ((target: URL) => Response.json(openMeteoPayload(target)));
    return handler(url, init?.signal ?? undefined);
  });
  return { calls, spy, hosts: () => calls.map((url) => url.host) };
}

/** Never answers; rejects when the Worker's timeout aborts the request. */
const hang: Handler = (_url, signal) =>
  new Promise((_resolve, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason));
  });

const status = (code: number, body: unknown = {}): Handler => () => Response.json(body, { status: code });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2025-12-15T18:00:00Z")); // noon CST, 15 December 2025
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("/api/weather-data", () => {
  it("requires a UTC range", async () => {
    const mock = mockOpenMeteo();
    const { status: code, body } = await apiJson("/api/weather-data");
    expect(code).toBe(400);
    expect(body).toEqual({ error: expect.stringContaining("from and to are required") });
    expect((await apiJson("/api/weather-data?date=2025-12-01")).status).toBe(400);
    expect(mock.calls).toHaveLength(0);
  });

  it.each([
    ["an invalid instant", "from=2025-02-29T06:00:00Z&to=2025-03-01T06:00:00Z"],
    ["a range over seven days", "from=2025-12-01T06:00:00Z&to=2025-12-08T06:00:01Z"],
    ["a range before the archive starts", "from=1939-12-31T06:00:00Z&to=1940-01-01T06:00:00Z"],
    ["a range past the forecast horizon", "from=2025-12-31T06:00:00Z&to=2026-01-01T18:00:01Z"],
  ])("rejects %s", async (_name, query) => {
    const mock = mockOpenMeteo();
    const { status: code, body } = await apiJson(`/api/weather-data?${query}`);
    expect(code).toBe(400);
    expect(body).toEqual({ error: expect.any(String) });
    expect(mock.calls).toHaveLength(0);
  });

  it("uses the forecast for ranges ending in the last five days and the archive before that", async () => {
    const mock = mockOpenMeteo();
    const recent = await apiJson(`/api/weather-data?${centralDay("2025-12-10")}`);
    expect(recent.body.source).toBe("forecast");
    const older = await apiJson(`/api/weather-data?${centralDay("2025-12-09")}`);
    expect(older.body.source).toBe("historical_weather");
    const ahead = await apiJson(`/api/weather-data?${centralDay("2025-12-20")}`);
    expect(ahead.body.source).toBe("forecast");
    expect(mock.hosts()).toEqual([FORECAST, MARINE, ARCHIVE, MARINE, FORECAST, MARINE]);
  });

  it("asks Open-Meteo for GMT Unix times over the range's UTC dates, in US units", async () => {
    const mock = mockOpenMeteo();
    await api(`/api/weather-data?${centralDay("2025-12-11")}`);
    const weather = mock.calls.find((url) => url.host === FORECAST)!;
    expect(Object.fromEntries(weather.searchParams)).toMatchObject({
      latitude: "30.1766",
      longitude: "-85.8055",
      start_date: "2025-12-11",
      end_date: "2025-12-12",
      timezone: "GMT",
      timeformat: "unixtime",
      temperature_unit: "fahrenheit",
      wind_speed_unit: "mph",
      precipitation_unit: "inch",
    });
    expect(weather.searchParams.get("hourly")!.split(",")).toContain("wind_gusts_10m");
    expect(weather.searchParams.has("daily")).toBe(false);
  });

  it("returns the hours of the range in UTC", async () => {
    mockOpenMeteo();
    const { status: code, body } = await apiJson(`/api/weather-data?${centralDay("2025-12-01")}`);
    expect(code).toBe(200);
    expect(Object.keys(body)).toEqual(["from", "to", "source", "summary", "hourly_data", "marine_data"]);
    expect([body.from, body.to]).toEqual(["2025-12-01T06:00:00Z", "2025-12-02T06:00:00Z"]);
    expect(body.hourly_data).toHaveLength(24);
    expect(body.hourly_data[0]).toEqual({
      time: "2025-12-01T06:00:00Z",
      temperature: 6,
      apparent_temperature: 6,
      humidity: 6,
      precipitation: 6,
      pressure: 6,
      wind_speed: 6,
      wind_gust: 6,
      wind_direction: 6,
      weather_code: 6,
    });
    expect(body.hourly_data[23].time).toBe("2025-12-02T05:00:00Z");
    expect(body.marine_data[0]).toEqual({
      time: "2025-12-01T06:00:00Z",
      wave_height_ft: 6 * 3.28084,
      wave_period: 6,
      wave_direction: 6,
      ocean_current_mph: 6 * 0.621371,
      ocean_current_direction: 6,
      sea_surface_temperature_c: 6,
    });
  });

  it("returns the right hours for a summer day", async () => {
    mockOpenMeteo();
    const { body } = await apiJson(`/api/weather-data?${centralDay("2025-07-01")}`);
    expect(body.hourly_data).toHaveLength(24);
    expect(body.hourly_data[0]).toMatchObject({ time: "2025-07-01T05:00:00Z", temperature: 5 });
    expect(body.hourly_data[23].time).toBe("2025-07-02T04:00:00Z");
  });

  it("returns 23 hours for the spring-forward day", async () => {
    mockOpenMeteo();
    const { body } = await apiJson(`/api/weather-data?${centralDay("2025-03-09")}`);
    const times = body.hourly_data.map((row: any) => row.time);
    expect(times).toHaveLength(23);
    expect(times.slice(0, 3)).toEqual(["2025-03-09T06:00:00Z", "2025-03-09T07:00:00Z", "2025-03-09T08:00:00Z"]);
    expect(times.at(-1)).toBe("2025-03-10T04:00:00Z");
    expect(body.marine_data).toHaveLength(23);
  });

  it("returns 25 hours for the fall-back day", async () => {
    mockOpenMeteo();
    const { body } = await apiJson(`/api/weather-data?${centralDay("2025-11-02")}`);
    const times = body.hourly_data.map((row: any) => row.time);
    expect(times).toHaveLength(25);
    expect(times[0]).toBe("2025-11-02T05:00:00Z");
    expect(times.at(-1)).toBe("2025-11-03T05:00:00Z");
  });

  it("summarizes exactly the hours in the range", async () => {
    // A Central December day is series hours 6 to 29.
    const series = (fill: number | null, overrides: Record<number, number | null>) =>
      Array.from({ length: 48 }, (_, index) => (index in overrides ? overrides[index] : fill));
    mockOpenMeteo({
      [FORECAST]: (url) => {
        const payload: any = openMeteoPayload(url);
        Object.assign(payload.hourly, {
          temperature_2m: series(70, { 3: 999, 10: 80, 11: 55, 12: null }),
          apparent_temperature: series(null, {}),
          precipitation: series(0, { 7: 0.1, 8: 0.2, 40: 5 }),
          wind_speed_10m: series(10, { 20: 25 }),
          wind_gusts_10m: series(15, { 2: 99, 21: 40 }),
          wind_direction_10m: payload.hourly.time.map((_: unknown, index: number) => (index % 2 ? 10 : 350)),
          weather_code: series(1, { 15: 61, 30: 95 }),
        });
        return Response.json(payload);
      },
    });
    const { body } = await apiJson(`/api/weather-data?${centralDay("2025-12-12")}`);
    expect(body.summary).toEqual({
      weather_code: 61,
      temp_max: 80,
      temp_min: 55,
      apparent_temp_max: null,
      apparent_temp_min: null,
      precipitation_sum: 0.3,
      wind_max: 25,
      wind_gust_max: 40,
      // Mostly north, pulled west by the stronger wind from 350 degrees.
      wind_direction: 359,
    });
  });

  it("turns null and missing values into null", async () => {
    mockOpenMeteo({
      [FORECAST]: (url) => {
        const payload: any = openMeteoPayload(url);
        payload.hourly.temperature_2m[6] = null;
        payload.hourly.wind_speed_10m = payload.hourly.wind_speed_10m.slice(0, 5);
        return Response.json(payload);
      },
    });
    const { body } = await apiJson(`/api/weather-data?${centralDay("2025-12-13")}`);
    expect(body.hourly_data[0].temperature).toBeNull();
    expect(body.hourly_data[0].wind_speed).toBeNull();
    expect(body.summary.wind_max).toBeNull();
    expect(body.summary.wind_direction).toBeNull();
  });

  it("normalizes the range in its cache key", async () => {
    const mock = mockOpenMeteo();
    const first = await api("/api/weather-data?from=2025-11-26T06:00:00Z&to=2025-11-27T06:00:00Z");
    expect(first.headers.get("X-Cache")).toBe("MISS");
    const offsets = await api(
      `/api/weather-data?from=${encodeURIComponent("2025-11-26T00:00:00-06:00")}&to=2025-11-27T06:00:00.000Z`,
    );
    expect(offsets.headers.get("X-Cache")).toBe("HIT");
    expect(mock.calls).toHaveLength(2);
  });

  it("still answers when the marine API fails, with empty marine data", async () => {
    const mock = mockOpenMeteo({ [MARINE]: status(500) });
    const { status: code, body } = await apiJson(`/api/weather-data?${centralDay("2025-12-15")}`);
    expect(code).toBe(200);
    expect(body.marine_data).toEqual([]);
    expect(body.hourly_data).toHaveLength(24);
    expect(mock.hosts().filter((host) => host === MARINE)).toHaveLength(2); // retried once
  });

  it("still answers when the marine API times out", async () => {
    mockOpenMeteo({ [MARINE]: hang });
    const { status: code, body } = await apiJson(`/api/weather-data?${centralDay("2025-12-14")}`);
    expect(code).toBe(200);
    expect(body.marine_data).toEqual([]);
  });

  it("retries a 429 and then succeeds", async () => {
    let attempts = 0;
    const mock = mockOpenMeteo({
      [ARCHIVE]: (url) => (++attempts === 1 ? Response.json({}, { status: 429 }) : Response.json(openMeteoPayload(url))),
    });
    const { status: code } = await apiJson(`/api/weather-data?${centralDay("2025-11-20")}`);
    expect(code).toBe(200);
    expect(mock.hosts().filter((host) => host === ARCHIVE)).toHaveLength(2);
  });

  it("reports a 502 after repeated server errors", async () => {
    const mock = mockOpenMeteo({ [ARCHIVE]: status(503) });
    const { status: code, body } = await apiJson(`/api/weather-data?${centralDay("2025-11-21")}`);
    expect(code).toBe(502);
    expect(body).toEqual({ error: "Open-Meteo returned HTTP 503" });
    expect(mock.hosts().filter((host) => host === ARCHIVE)).toHaveLength(2);
  });

  it("passes on Open-Meteo's reason for a rejected request without retrying", async () => {
    const mock = mockOpenMeteo({ [ARCHIVE]: status(400, { error: true, reason: "Invalid date" }) });
    const { status: code, body } = await apiJson(`/api/weather-data?${centralDay("2025-11-22")}`);
    expect(code).toBe(502);
    expect(body).toEqual({ error: "Open-Meteo returned HTTP 400: Invalid date" });
    expect(mock.hosts().filter((host) => host === ARCHIVE)).toHaveLength(1);
  });

  it("reports a 504 when the weather API times out", async () => {
    const mock = mockOpenMeteo({ [ARCHIVE]: hang });
    const { status: code, body } = await apiJson(`/api/weather-data?${centralDay("2025-11-23")}`);
    expect(code).toBe(504);
    expect(body).toEqual({ error: "Open-Meteo did not respond within 50 ms" });
    expect(mock.hosts().filter((host) => host === ARCHIVE)).toHaveLength(2);
  });

  it("reports a 502 when Open-Meteo cannot be reached", async () => {
    mockOpenMeteo({
      [ARCHIVE]: () => {
        throw new TypeError("Network connection lost");
      },
    });
    const { status: code, body } = await apiJson(`/api/weather-data?${centralDay("2025-11-24")}`);
    expect(code).toBe(502);
    expect(body).toEqual({ error: "Open-Meteo could not be reached" });
  });

  it("caches a successful answer and does not cache failures", async () => {
    const failing = mockOpenMeteo({ [ARCHIVE]: status(500) });
    expect((await api(`/api/weather-data?${centralDay("2025-11-25")}`)).status).toBe(502);
    failing.spy.mockRestore();

    const mock = mockOpenMeteo();
    const first = await api(`/api/weather-data?${centralDay("2025-11-25")}`);
    expect(first.status).toBe(200);
    expect(first.headers.get("X-Cache")).toBe("MISS");
    const second = await api(`/api/weather-data?${centralDay("2025-11-25")}`);
    expect(second.headers.get("X-Cache")).toBe("HIT");
    expect(await second.json()).toEqual(await first.json());
    expect(mock.calls).toHaveLength(2); // weather and marine, once
  });
});

// The answer is cached per UTC date, so each test has its own.
describe("/api/surf", () => {
  it("gives each date its highest beach-hours wave, from the data start through five days ahead", async () => {
    vi.setSystemTime(new Date("2026-01-10T18:00:00Z"));
    const mock = mockOpenMeteo({
      [MARINE]: (url) => {
        const payload = openMeteoPayload(url);
        // 1 m at 13:00 UTC, half that until 22:00, and 9 m outside beach hours.
        payload.hourly.wave_height = (payload.hourly.time as number[]).map((time) => {
          const hour = (time / 3600) % 24;
          if (hour === 13) return 1;
          return hour > 13 && hour <= 22 ? 0.5 : 9;
        });
        return Response.json(payload);
      },
    });
    const { status: code, body, headers } = await apiJson("/api/surf");
    expect(code).toBe(200);
    expect(headers.get("X-Cache")).toBe("MISS");
    expect(body.days[0]).toEqual({ date: "2025-02-28", wave_height_ft: 3.28 });
    expect(body.days.at(-1)).toEqual({ date: "2026-01-15", wave_height_ft: 3.28 });
    // Every date once: the settled past and the recent days meet without a gap or an overlap.
    const count = (Date.UTC(2026, 0, 15) - Date.UTC(2025, 1, 28)) / 86_400_000 + 1;
    expect(body.days).toHaveLength(count);
    expect(new Set(body.days.map((day: any) => day.date)).size).toBe(count);
    expect(mock.calls.map((url) => [url.searchParams.get("start_date"), url.searchParams.get("end_date")]).sort()).toEqual([
      ["2025-02-28", "2026-01-07"],
      ["2026-01-08", "2026-01-15"],
    ]);

    expect((await api("/api/surf")).headers.get("X-Cache")).toBe("HIT");
    expect(mock.calls).toHaveLength(2);
  });

  it("leaves out days without marine data", async () => {
    vi.setSystemTime(new Date("2026-02-10T18:00:00Z"));
    mockOpenMeteo({
      [MARINE]: (url) => {
        const payload = openMeteoPayload(url);
        payload.hourly.wave_height = (payload.hourly.time as number[]).map((time) => (time * 1000 >= Date.UTC(2026, 1, 13) ? null : 1));
        return Response.json(payload);
      },
    });
    const { body } = await apiJson("/api/surf");
    expect(body.days.at(-1).date).toBe("2026-02-12");
  });

  it("reports a 502 when the marine API fails, and does not cache it", async () => {
    vi.setSystemTime(new Date("2026-03-10T18:00:00Z"));
    const failing = mockOpenMeteo({ [MARINE]: status(503) });
    const failed = await apiJson("/api/surf");
    expect(failed.status).toBe(502);
    expect(failed.headers.get("Cache-Control")).toBe("no-store");
    failing.spy.mockRestore();

    mockOpenMeteo();
    expect((await api("/api/surf")).status).toBe(200);
  });
});
