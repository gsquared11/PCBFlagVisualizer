import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, apiJson } from "./helpers";

const FORECAST = "api.open-meteo.com";
const ARCHIVE = "archive-api.open-meteo.com";
const MARINE = "marine-api.open-meteo.com";

/**
 * Builds a payload the way Open-Meteo does: one fixed UTC offset for the whole
 * response (the zone's offset at request time, here CST), Unix timestamps,
 * three days of hours and one daily entry per date.
 */
function openMeteoPayload(url: URL, offsetSeconds = -21_600) {
  const [year, month, day] = url.searchParams.get("start_date")!.split("-").map(Number);
  const first = Date.UTC(year, month - 1, day) / 1000 - offsetSeconds;
  const hours = Array.from({ length: 72 }, (_, index) => first + index * 3600);
  const days = [0, 1, 2].map((index) => first + index * 86_400);
  const hourly: Record<string, unknown[]> = { time: hours };
  for (const name of url.searchParams.get("hourly")!.split(",")) hourly[name] = hours.map((_, index) => index);
  const payload: Record<string, unknown> = {
    utc_offset_seconds: offsetSeconds,
    timezone: "America/Chicago",
    hourly,
    hourly_units: { time: "unixtime", wave_height: "m", ocean_current_velocity: "km/h" },
  };
  const daily = url.searchParams.get("daily");
  if (daily) {
    payload.daily = { time: days, ...Object.fromEntries(daily.split(",").map((name) => [name, [100, 200, 300]])) };
  }
  return payload;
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
  it("requires a date, with Python's message", async () => {
    const mock = mockOpenMeteo();
    const { status: code, body } = await apiJson("/api/weather-data");
    expect(code).toBe(400);
    expect(body).toEqual({ error: "No date provided" });
    expect(mock.calls).toHaveLength(0);
  });

  it("rejects an invalid date", async () => {
    mockOpenMeteo();
    const { status: code, body } = await apiJson("/api/weather-data?date=2025-02-29");
    expect(code).toBe(400);
    expect(body).toEqual({ error: expect.any(String) });
  });

  it("uses the forecast for the last five days and the archive before that", async () => {
    const mock = mockOpenMeteo();
    const recent = await apiJson("/api/weather-data?date=2025-12-10");
    expect(recent.body.source).toBe("forecast");
    const older = await apiJson("/api/weather-data?date=2025-12-09");
    expect(older.body.source).toBe("historical_weather");
    expect(mock.hosts()).toEqual([FORECAST, MARINE, ARCHIVE, MARINE]);
  });

  it("asks Open-Meteo for Unix times around the day, in the Python units", async () => {
    const mock = mockOpenMeteo();
    await api("/api/weather-data?date=2025-12-11");
    const weather = mock.calls.find((url) => url.host === FORECAST)!;
    expect(Object.fromEntries(weather.searchParams)).toMatchObject({
      latitude: "30.1766",
      longitude: "-85.8055",
      start_date: "2025-12-10",
      end_date: "2025-12-12",
      timezone: "America/Chicago",
      timeformat: "unixtime",
      temperature_unit: "fahrenheit",
      wind_speed_unit: "mph",
      precipitation_unit: "inch",
    });
    expect(weather.searchParams.get("hourly")!.split(",")).toContain("wind_gusts_10m");
    expect(weather.searchParams.get("daily")!.split(",")).toContain("wind_direction_10m_dominant");
  });

  it("returns Python's shape for an ordinary day", async () => {
    mockOpenMeteo();
    const { status: code, body } = await apiJson("/api/weather-data?date=2025-12-01");
    expect(code).toBe(200);
    expect(Object.keys(body)).toEqual(["date", "source", "summary", "hourly_data", "marine_data"]);
    expect(body.date).toBe("2025-12-01");
    expect(body.summary).toEqual({
      weather_code: 200,
      temp_max: 200,
      temp_min: 200,
      apparent_temp_max: 200,
      apparent_temp_min: 200,
      precipitation_sum: 200,
      wind_max: 200,
      wind_gust_max: 200,
      wind_direction: 200,
    });
    expect(body.hourly_data).toHaveLength(24);
    expect(body.hourly_data[0]).toEqual({
      time: "2025-12-01T00:00:00-06:00",
      temperature: 24,
      apparent_temperature: 24,
      humidity: 24,
      precipitation: 24,
      pressure: 24,
      wind_speed: 24,
      wind_gust: 24,
      wind_direction: 24,
      weather_code: 24,
    });
    expect(body.hourly_data[23].time).toBe("2025-12-01T23:00:00-06:00");
    expect(body.marine_data[0]).toEqual({
      time: "2025-12-01T00:00:00-06:00",
      wave_height_ft: 24 * 3.28084,
      wave_period: 24,
      wave_direction: 24,
      ocean_current_mph: 24 * 0.621371,
      ocean_current_direction: 24,
      sea_surface_temperature_c: 24,
    });
  });

  it("labels summer hours with CDT even though Open-Meteo applied CST", async () => {
    mockOpenMeteo();
    const { body } = await apiJson("/api/weather-data?date=2025-07-01");
    expect(body.hourly_data).toHaveLength(24);
    expect(body.hourly_data[0].time).toBe("2025-07-01T00:00:00-05:00");
    expect(body.hourly_data[23].time).toBe("2025-07-01T23:00:00-05:00");
    // Midnight CDT is 05:00Z, the 23rd hour of Open-Meteo's CST-aligned series.
    expect(body.hourly_data[0].temperature).toBe(23);
  });

  it("returns 23 hours on the spring-forward day", async () => {
    mockOpenMeteo();
    const { body } = await apiJson("/api/weather-data?date=2025-03-09");
    const times = body.hourly_data.map((row: any) => row.time);
    expect(times).toHaveLength(23);
    expect(times.slice(0, 3)).toEqual([
      "2025-03-09T00:00:00-06:00",
      "2025-03-09T01:00:00-06:00",
      "2025-03-09T03:00:00-05:00",
    ]);
    expect(times.at(-1)).toBe("2025-03-09T23:00:00-05:00");
    expect(body.marine_data).toHaveLength(23);
  });

  it("returns 25 hours, with the repeated hour twice, on the fall-back day", async () => {
    mockOpenMeteo();
    const { body } = await apiJson("/api/weather-data?date=2025-11-02");
    const times = body.hourly_data.map((row: any) => row.time);
    expect(times).toHaveLength(25);
    expect(times.slice(0, 4)).toEqual([
      "2025-11-02T00:00:00-05:00",
      "2025-11-02T01:00:00-05:00",
      "2025-11-02T01:00:00-06:00",
      "2025-11-02T02:00:00-06:00",
    ]);
    expect(times.at(-1)).toBe("2025-11-02T23:00:00-06:00");
  });

  it("turns null and missing values into null", async () => {
    mockOpenMeteo({
      [FORECAST]: (url) => {
        const payload: any = openMeteoPayload(url);
        payload.hourly.temperature_2m[24] = null;
        payload.hourly.wind_speed_10m = payload.hourly.wind_speed_10m.slice(0, 10);
        payload.daily.temperature_2m_max = [1, null, 3];
        delete payload.daily.precipitation_sum;
        return Response.json(payload);
      },
    });
    const { body } = await apiJson("/api/weather-data?date=2025-12-12");
    expect(body.hourly_data[0].temperature).toBeNull();
    expect(body.hourly_data[0].wind_speed).toBeNull();
    expect(body.summary.temp_max).toBeNull();
    expect(body.summary.precipitation_sum).toBeNull();
  });

  it("still answers when the marine API fails, with empty marine data", async () => {
    const mock = mockOpenMeteo({ [MARINE]: status(500) });
    const { status: code, body } = await apiJson("/api/weather-data?date=2025-12-13");
    expect(code).toBe(200);
    expect(body.marine_data).toEqual([]);
    expect(body.hourly_data).toHaveLength(24);
    expect(mock.hosts().filter((host) => host === MARINE)).toHaveLength(2); // retried once
  });

  it("still answers when the marine API times out", async () => {
    mockOpenMeteo({ [MARINE]: hang });
    const { status: code, body } = await apiJson("/api/weather-data?date=2025-12-14");
    expect(code).toBe(200);
    expect(body.marine_data).toEqual([]);
  });

  it("retries a 429 and then succeeds", async () => {
    let attempts = 0;
    const mock = mockOpenMeteo({
      [ARCHIVE]: (url) => (++attempts === 1 ? Response.json({}, { status: 429 }) : Response.json(openMeteoPayload(url))),
    });
    const { status: code } = await apiJson("/api/weather-data?date=2025-11-20");
    expect(code).toBe(200);
    expect(mock.hosts().filter((host) => host === ARCHIVE)).toHaveLength(2);
  });

  it("reports a 502 after repeated server errors", async () => {
    const mock = mockOpenMeteo({ [ARCHIVE]: status(503) });
    const { status: code, body } = await apiJson("/api/weather-data?date=2025-11-21");
    expect(code).toBe(502);
    expect(body).toEqual({ error: "Open-Meteo returned HTTP 503" });
    expect(mock.hosts().filter((host) => host === ARCHIVE)).toHaveLength(2);
  });

  it("passes on Open-Meteo's reason for a rejected request without retrying", async () => {
    const mock = mockOpenMeteo({ [ARCHIVE]: status(400, { error: true, reason: "Invalid date" }) });
    const { status: code, body } = await apiJson("/api/weather-data?date=2025-11-22");
    expect(code).toBe(502);
    expect(body).toEqual({ error: "Open-Meteo returned HTTP 400: Invalid date" });
    expect(mock.hosts().filter((host) => host === ARCHIVE)).toHaveLength(1);
  });

  it("reports a 504 when the weather API times out", async () => {
    const mock = mockOpenMeteo({ [ARCHIVE]: hang });
    const { status: code, body } = await apiJson("/api/weather-data?date=2025-11-23");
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
    const { status: code, body } = await apiJson("/api/weather-data?date=2025-11-24");
    expect(code).toBe(502);
    expect(body).toEqual({ error: "Open-Meteo could not be reached" });
  });

  it("caches a successful answer and does not cache failures", async () => {
    const failing = mockOpenMeteo({ [ARCHIVE]: status(500) });
    expect((await api("/api/weather-data?date=2025-11-25")).status).toBe(502);
    failing.spy.mockRestore();

    const mock = mockOpenMeteo();
    const first = await api("/api/weather-data?date=2025-11-25");
    expect(first.status).toBe(200);
    expect(first.headers.get("X-Cache")).toBe("MISS");
    const second = await api("/api/weather-data?date=2025-11-25");
    expect(second.headers.get("X-Cache")).toBe("HIT");
    expect(await second.json()).toEqual(await first.json());
    expect(mock.calls).toHaveLength(2); // weather and marine, once
  });
});
