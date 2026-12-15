// /api/weather-data: Open-Meteo weather and marine context for one day.
//
// Open-Meteo labels a whole response with one UTC offset (the zone's offset
// at request time), so its local timestamps are an hour off for dates on the
// other side of a DST change. This port asks for Unix timestamps, converts
// them with the real Central offset and keeps exactly the hours of the
// requested Central day: 23 on the spring change, 25 on the autumn change.

import { HttpError } from "./http";
import {
  BEACH_TIME_ZONE,
  CalendarDate,
  centralDayRange,
  centralDaysBetween,
  parseCalendarDate,
  toCentral,
  todayInCentral,
} from "./time";

const LATITUDE = 30.1766;
const LONGITUDE = -85.8055;

export const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
export const ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive";
export const MARINE_URL = "https://marine-api.open-meteo.com/v1/marine";

/** Dates more than this many days back come from the historical archive. */
const FORECAST_DAYS_BACK = 5;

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
const DAILY_WEATHER = [
  "weather_code",
  "temperature_2m_max",
  "temperature_2m_min",
  "apparent_temperature_max",
  "apparent_temperature_min",
  "precipitation_sum",
  "wind_speed_10m_max",
  "wind_gusts_10m_max",
  "wind_direction_10m_dominant",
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

export class UpstreamError extends HttpError {}

type Series = Record<string, unknown[] | undefined>;

interface OpenMeteoPayload {
  utc_offset_seconds?: number;
  hourly?: Series;
  hourly_units?: Record<string, string>;
  daily?: Series;
}

export function parseWeatherDate(params: URLSearchParams): CalendarDate {
  const value = params.get("date");
  if (!value) throw new HttpError(400, "No date provided");
  const date = parseCalendarDate(value);
  if (!date) throw new HttpError(400, "date must be a valid YYYY-MM-DD date");
  return date;
}

export function weatherSource(date: CalendarDate, now: number): "historical_weather" | "forecast" {
  return centralDaysBetween(date, todayInCentral(now)) > FORECAST_DAYS_BACK ? "historical_weather" : "forecast";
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

function openMeteoUrl(base: string, date: CalendarDate, extra: Record<string, string>): URL {
  // One day either side, so the Central day can be cut out whatever single
  // offset Open-Meteo applies.
  const before = new Date(Date.UTC(date.year, date.month - 1, date.day - 1)).toISOString().slice(0, 10);
  const after = new Date(Date.UTC(date.year, date.month - 1, date.day + 1)).toISOString().slice(0, 10);
  const url = new URL(base);
  url.search = new URLSearchParams({
    latitude: String(LATITUDE),
    longitude: String(LONGITUDE),
    start_date: before,
    end_date: after,
    timezone: BEACH_TIME_ZONE,
    timeformat: "unixtime",
    ...extra,
  }).toString();
  return url;
}

// ------------------------------------------------------------- value helpers

/** Python's list_value(): missing index, null and NaN all become null. */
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

/** Indexes of hourly entries inside the requested Central day. */
function hoursOfDay(payload: OpenMeteoPayload, date: CalendarDate): number[] {
  const { start, end } = centralDayRange(date);
  const times = payload.hourly?.time ?? [];
  const indexes: number[] = [];
  times.forEach((value, index) => {
    const ms = Number(value) * 1000;
    if (Number.isFinite(ms) && ms >= start && ms < end) indexes.push(index);
  });
  return indexes;
}

const hourLabel = (payload: OpenMeteoPayload, index: number) =>
  toCentral(Number(payload.hourly!.time![index]) * 1000).iso;

/**
 * Open-Meteo's daily aggregate for the requested date. Its days follow the
 * single offset it applied, so the entry is found by that offset.
 */
function dailyIndex(payload: OpenMeteoPayload, date: CalendarDate): number {
  const times = payload.daily?.time ?? [];
  const offset = payload.utc_offset_seconds ?? 0;
  const expected = Date.UTC(date.year, date.month - 1, date.day) / 1000 - offset;
  const index = times.findIndex((value) => Number(value) === expected);
  return index >= 0 ? index : Math.min(1, times.length - 1);
}

export function buildDailySummary(payload: OpenMeteoPayload, date: CalendarDate) {
  const index = dailyIndex(payload, date);
  const value = (key: string) => (index >= 0 ? listValue(payload.daily, key, index) : null);
  return {
    weather_code: value("weather_code"),
    temp_max: value("temperature_2m_max"),
    temp_min: value("temperature_2m_min"),
    apparent_temp_max: value("apparent_temperature_max"),
    apparent_temp_min: value("apparent_temperature_min"),
    precipitation_sum: value("precipitation_sum"),
    wind_max: value("wind_speed_10m_max"),
    wind_gust_max: value("wind_gusts_10m_max"),
    wind_direction: value("wind_direction_10m_dominant"),
  };
}

export function buildHourlyWeather(payload: OpenMeteoPayload, date: CalendarDate) {
  const hourly = payload.hourly;
  return hoursOfDay(payload, date).map((index) => ({
    time: hourLabel(payload, index),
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

export function buildHourlyMarine(payload: OpenMeteoPayload, date: CalendarDate) {
  const hourly = payload.hourly;
  const units = payload.hourly_units ?? {};
  return hoursOfDay(payload, date).map((index) => ({
    time: hourLabel(payload, index),
    wave_height_ft: metersToFeet(listValue(hourly, "wave_height", index)),
    wave_period: listValue(hourly, "wave_period", index),
    wave_direction: listValue(hourly, "wave_direction", index),
    ocean_current_mph: currentToMph(listValue(hourly, "ocean_current_velocity", index), units.ocean_current_velocity),
    ocean_current_direction: listValue(hourly, "ocean_current_direction", index),
    sea_surface_temperature_c: listValue(hourly, "sea_surface_temperature", index),
  }));
}

export async function weatherData(date: CalendarDate, options: WeatherOptions) {
  const source = weatherSource(date, options.now);
  const weatherUrl = openMeteoUrl(source === "forecast" ? FORECAST_URL : ARCHIVE_URL, date, {
    temperature_unit: "fahrenheit",
    wind_speed_unit: "mph",
    precipitation_unit: "inch",
    hourly: HOURLY_WEATHER.join(","),
    daily: DAILY_WEATHER.join(","),
  });
  const marineUrl = openMeteoUrl(MARINE_URL, date, { hourly: HOURLY_MARINE.join(",") });

  // Marine data is optional context: as in Python, its failure leaves marine_data empty.
  const [weather, marine] = await Promise.all([
    openMeteoJson(weatherUrl, options),
    openMeteoJson(marineUrl, options).catch((): OpenMeteoPayload => ({})),
  ]);

  return {
    date: date.text,
    source,
    summary: buildDailySummary(weather, date),
    hourly_data: buildHourlyWeather(weather, date),
    marine_data: buildHourlyMarine(marine, date),
  };
}
