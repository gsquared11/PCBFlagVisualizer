// /api/weather-data: Open-Meteo weather and marine context for a UTC range.
// /api/surf: one wave height a day, since the data start and for the days ahead.
//
// The frontend asks for the UTC range of one US Central day (23, 24 or 25
// hours). Open-Meteo is asked for GMT Unix timestamps covering the UTC dates
// of that range, the hours inside it are kept, and the summary is computed
// from exactly those hours. Nothing depends on Open-Meteo's local days, which
// it labels with a single offset and so gets wrong across a DST change.

import { HttpError } from "./http";
import { TimeRange, formatInstant, parseRange } from "./time";

const LATITUDE = 30.1766;
const LONGITUDE = -85.8055;

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive";
const MARINE_URL = "https://marine-api.open-meteo.com/v1/marine";

const DAY_MS = 86_400_000;
/** The widest range answered. The frontend asks for one day. */
const MAX_WEATHER_SPAN_MS = 7 * DAY_MS;
/** Ranges that ended at least this long ago come from the historical archive. */
const ARCHIVE_AFTER_MS = 5 * DAY_MS;
/** Open-Meteo forecasts 16 days, counting today. */
const FORECAST_HORIZON_MS = 16 * DAY_MS;
/** The archive starts in 1940. */
const EARLIEST_MS = Date.UTC(1940, 0, 1);

/**
 * UTC hours that count toward a day's surf: 8 AM to 5 PM at the beach in summer
 * and 7 AM to 4 PM in winter. They cover the hours when flags change, and stay
 * inside one UTC date all year, so that date is also the beach's.
 */
const SURF_FIRST_HOUR = 13;
const SURF_LAST_HOUR = 22;

const HOURLY_WEATHER = [
  "temperature_2m",
  "apparent_temperature",
  "relative_humidity_2m",
  "precipitation",
  "surface_pressure",
  "wind_speed_10m",
  "wind_gusts_10m",
  "wind_direction_10m",
  "weather_code",
];
const HOURLY_MARINE = [
  "wave_height",
  "wave_period",
  "wave_direction",
  "ocean_current_velocity",
  "ocean_current_direction",
  "sea_surface_temperature",
];

export interface WeatherOptions {
  /** Per-attempt timeout. */
  timeoutMs: number;
  /** Attempts per upstream request, including the first. */
  attempts: number;
  /** Delay before the second attempt; doubles after that. */
  backoffMs: number;
  now: number;
  fetch: typeof fetch;
}

class UpstreamError extends HttpError {}

type Series = Record<string, unknown[] | undefined>;

interface OpenMeteoPayload {
  hourly?: Series;
  hourly_units?: Record<string, string>;
}

type WeatherSource = "historical_weather" | "forecast";

export function parseWeatherRange(params: URLSearchParams, now: number): TimeRange {
  const range = parseRange(params, MAX_WEATHER_SPAN_MS);
  if (range.from < EARLIEST_MS) throw new HttpError(400, "from must be on or after 1940-01-01T00:00:00Z");
  if (range.to > now + FORECAST_HORIZON_MS) throw new HttpError(400, "to must be at most 16 days from now");
  return range;
}

export function weatherSource(range: TimeRange, now: number): WeatherSource {
  return range.to <= now - ARCHIVE_AFTER_MS ? "historical_weather" : "forecast";
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function retryable(status: number): boolean {
  return status === 429 || status >= 500;
}

/** GET with a per-attempt timeout and a short retry on 429, 5xx and network errors. */
async function openMeteoJson(url: URL, options: WeatherOptions): Promise<OpenMeteoPayload> {
  let lastError: UpstreamError = new UpstreamError(502, "Open-Meteo request failed");

  for (let attempt = 1; attempt <= options.attempts; attempt++) {
    if (attempt > 1) await sleep(options.backoffMs * 2 ** (attempt - 2));
    let response: Response;
    try {
      response = await options.fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(options.timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      lastError = timedOut
        ? new UpstreamError(504, `Open-Meteo did not respond within ${options.timeoutMs} ms`)
        : new UpstreamError(502, "Open-Meteo could not be reached");
      continue;
    }

    const payload = (await response.json().catch(() => null)) as (OpenMeteoPayload & { error?: boolean; reason?: string }) | null;
    if (response.ok && payload && !payload.error) return payload;

    const reason = payload?.reason ? `: ${payload.reason}` : "";
    lastError = new UpstreamError(502, `Open-Meteo returned HTTP ${response.status}${reason}`);
    if (!retryable(response.status)) break;
  }
  throw lastError;
}

const utcDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The UTC dates covering [from, to), in GMT Unix time. */
function openMeteoUrl(base: string, range: TimeRange, extra: Record<string, string>): URL {
  const url = new URL(base);
  url.search = new URLSearchParams({
    latitude: String(LATITUDE),
    longitude: String(LONGITUDE),
    start_date: utcDate(range.from),
    end_date: utcDate(range.to - 1000),
    timezone: "GMT",
    timeformat: "unixtime",
    ...extra,
  }).toString();
  return url;
}

// ------------------------------------------------------------- value helpers

/** A finite number, or null for a missing index, null or NaN. */
function listValue(series: Series | undefined, key: string, index: number): number | null {
  const value = series?.[key]?.[index];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function metersToFeet(value: number | null): number | null {
  return value === null ? null : value * 3.28084;
}

function currentToMph(value: number | null, unit: string | undefined): number | null {
  if (value === null) return null;
  switch (unit) {
    case "mph":
    case "mp/h":
      return value;
    case "km/h":
      return value * 0.621371;
    case "m/s":
      return value * 2.23694;
    case "kn":
      return value * 1.15078;
    default:
      return value;
  }
}

/** Indexes and instants of the hourly entries inside [from, to). */
function hoursIn(payload: OpenMeteoPayload, range: TimeRange): { index: number; time: string }[] {
  const hours: { index: number; time: string }[] = [];
  (payload.hourly?.time ?? []).forEach((value, index) => {
    const ms = Number(value) * 1000;
    if (Number.isFinite(ms) && ms >= range.from && ms < range.to) hours.push({ index, time: formatInstant(ms) });
  });
  return hours;
}

function buildHourlyWeather(payload: OpenMeteoPayload, range: TimeRange) {
  const hourly = payload.hourly;
  return hoursIn(payload, range).map(({ index, time }) => ({
    time,
    temperature: listValue(hourly, "temperature_2m", index),
    apparent_temperature: listValue(hourly, "apparent_temperature", index),
    humidity: listValue(hourly, "relative_humidity_2m", index),
    precipitation: listValue(hourly, "precipitation", index),
    pressure: listValue(hourly, "surface_pressure", index),
    wind_speed: listValue(hourly, "wind_speed_10m", index),
    wind_gust: listValue(hourly, "wind_gusts_10m", index),
    wind_direction: listValue(hourly, "wind_direction_10m", index),
    weather_code: listValue(hourly, "weather_code", index),
  }));
}

function buildHourlyMarine(payload: OpenMeteoPayload, range: TimeRange) {
  const hourly = payload.hourly;
  const units = payload.hourly_units ?? {};
  return hoursIn(payload, range).map(({ index, time }) => ({
    time,
    wave_height_ft: metersToFeet(listValue(hourly, "wave_height", index)),
    wave_period: listValue(hourly, "wave_period", index),
    wave_direction: listValue(hourly, "wave_direction", index),
    ocean_current_mph: currentToMph(listValue(hourly, "ocean_current_velocity", index), units.ocean_current_velocity),
    ocean_current_direction: listValue(hourly, "ocean_current_direction", index),
    sea_surface_temperature_c: listValue(hourly, "sea_surface_temperature", index),
  }));
}

type HourlyWeather = ReturnType<typeof buildHourlyWeather>[number];

const numbers = (rows: HourlyWeather[], key: keyof HourlyWeather) =>
  rows.map((row) => row[key]).filter((value): value is number => typeof value === "number");
const largest = (values: number[]) => (values.length ? Math.max(...values) : null);
const smallest = (values: number[]) => (values.length ? Math.min(...values) : null);

/** Speed-weighted mean direction, in whole degrees. */
function dominantDirection(rows: HourlyWeather[]): number | null {
  let east = 0;
  let north = 0;
  for (const row of rows) {
    if (row.wind_speed === null || row.wind_direction === null) continue;
    const radians = (row.wind_direction * Math.PI) / 180;
    east += row.wind_speed * Math.sin(radians);
    north += row.wind_speed * Math.cos(radians);
  }
  if (east === 0 && north === 0) return null;
  return Math.round(((Math.atan2(east, north) * 180) / Math.PI + 360) % 360);
}

/** The range's summary, computed from its hours. */
function buildSummary(hourly: HourlyWeather[]) {
  const precipitation = numbers(hourly, "precipitation");
  return {
    // WMO codes rise with severity, so the largest is the day's most severe weather.
    weather_code: largest(numbers(hourly, "weather_code")),
    temp_max: largest(numbers(hourly, "temperature")),
    temp_min: smallest(numbers(hourly, "temperature")),
    apparent_temp_max: largest(numbers(hourly, "apparent_temperature")),
    apparent_temp_min: smallest(numbers(hourly, "apparent_temperature")),
    precipitation_sum: precipitation.length
      ? Math.round(precipitation.reduce((total, value) => total + value, 0) * 1000) / 1000
      : null,
    wind_max: largest(numbers(hourly, "wind_speed")),
    wind_gust_max: largest(numbers(hourly, "wind_gust")),
    wind_direction: dominantDirection(hourly),
  };
}

export async function weatherData(range: TimeRange, options: WeatherOptions) {
  const source = weatherSource(range, options.now);
  const weatherUrl = openMeteoUrl(source === "forecast" ? FORECAST_URL : ARCHIVE_URL, range, {
    temperature_unit: "fahrenheit",
    wind_speed_unit: "mph",
    precipitation_unit: "inch",
    hourly: HOURLY_WEATHER.join(","),
  });
  const marineUrl = openMeteoUrl(MARINE_URL, range, { hourly: HOURLY_MARINE.join(",") });

  // Marine data is optional context: its failure leaves marine_data empty.
  const [weather, marine] = await Promise.all([
    openMeteoJson(weatherUrl, options),
    openMeteoJson(marineUrl, options).catch((): OpenMeteoPayload => ({})),
  ]);

  const hourly = buildHourlyWeather(weather, range);
  return {
    from: formatInstant(range.from),
    to: formatInstant(range.to),
    source,
    summary: buildSummary(hourly),
    hourly_data: hourly,
    marine_data: buildHourlyMarine(marine, range),
  };
}

export interface SurfDay {
  date: string;
  wave_height_ft: number;
}

/** The highest wave during each day's beach hours. Days without marine data are left out. */
export async function dailySurf(range: TimeRange, options: WeatherOptions): Promise<SurfDay[]> {
  const { hourly } = await openMeteoJson(openMeteoUrl(MARINE_URL, range, { hourly: "wave_height" }), options);
  const highest = new Map<number, number>();

  (hourly?.time ?? []).forEach((value, index) => {
    const ms = Number(value) * 1000;
    const hour = (ms % DAY_MS) / 3_600_000;
    const height = metersToFeet(listValue(hourly, "wave_height", index));
    if (height === null || !(hour >= SURF_FIRST_HOUR && hour <= SURF_LAST_HOUR)) return;
    const day = ms - (ms % DAY_MS);
    highest.set(day, Math.max(height, highest.get(day) ?? 0));
  });

  return [...highest].map(([day, height]) => ({ date: utcDate(day), wave_height_ft: Math.round(height * 100) / 100 }));
}
