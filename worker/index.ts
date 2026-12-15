// gsquared-pcb: static frontend plus the /api routes formerly served by
// Azure Functions (api/function_app.py), reading flag_data from D1.
//
// Every D1-backed response carries:
//   X-Data-Latest     newest reading's UTC time, so clients can judge freshness
//   X-Data-Version    changes whenever a reading is added
//   X-Cache           HIT or MISS in this data center's edge cache
//   X-D1-Rows-Read    rows this request read from D1, for the free-tier budget
// Cache keys include the data version, so a new or backfilled reading is
// served at once. A cache hit costs only the version check: one or two rows.

import { FlagsDb, LatestReading, dataVersion, latestReading } from "./db";
import {
  allTimeFlagDistribution,
  currentMonth,
  flagDistribution,
  flagHistory,
  flagsByDay,
  parseFlagsByDay,
  parseTableData,
  tableData,
} from "./flags";
import { HttpError, errorResponse, json } from "./http";
import { Row, SNAPSHOT_TTL_SECONDS, loadSnapshot } from "./snapshot";
import { parseStoredUtc, toCentral } from "./time";
import { parseWeatherDate, weatherData, weatherSource } from "./weather";

/** Edge cache lifetime for D1-backed responses; see SNAPSHOT_TTL_SECONDS. */
const DATA_EDGE_TTL = SNAPSHOT_TTL_SECONDS;
/** Browser cache lifetime for D1-backed responses. */
const DATA_BROWSER_TTL = 60;
const FORECAST_EDGE_TTL = 600;
const ARCHIVE_EDGE_TTL = 86_400;
const WEATHER_BROWSER_TTL = 300;

/** The scraper runs every four hours; allow one late run before calling data stale. */
const EXPECTED_INTERVAL_MINUTES = 240;
const STALE_AFTER_MINUTES = 300;

interface Planned {
  /** Normalized parameters that identify the response, for the cache key. */
  key: Record<string, string>;
  run: (rows: Row[]) => unknown;
}

type DataRoute = (url: URL, now: number) => Planned | Response;

const DATA_ROUTES: Record<string, DataRoute> = {
  "/api/table-data": (url) => {
    const params = parseTableData(url.searchParams);
    return {
      key: { limit: String(params.limit), offset: String(params.offset) },
      run: (rows) => tableData(rows, params),
    };
  },
  "/api/flag-distribution": (_url, now) => {
    const window = currentMonth(now);
    return { key: { month: `${window.year}-${window.month}` }, run: (rows) => flagDistribution(rows, window) };
  },
  "/api/all-time-flag-distribution": () => ({ key: {}, run: (rows) => allTimeFlagDistribution(rows) }),
  "/api/flags-by-day": (url) => {
    const date = parseFlagsByDay(url.searchParams);
    // Python answered a missing date with an empty list, without a query.
    if (!date) return json([], { headers: { "Cache-Control": `public, max-age=${DATA_BROWSER_TTL}` } });
    return { key: { date: date.text }, run: (rows) => flagsByDay(rows, date) };
  },
  "/api/flag-history": () => ({ key: {}, run: (rows) => flagHistory(rows) }),
};

function cacheKey(url: URL, key: Record<string, string>): Request {
  const target = new URL(url.pathname, url.origin);
  for (const [name, value] of Object.entries(key).sort()) target.searchParams.set(name, value);
  return new Request(target.toString(), { method: "GET" });
}

function freshnessHeaders(headers: Headers, latest: LatestReading | null, version: string) {
  headers.set("X-Data-Version", version);
  if (latest) headers.set("X-Data-Latest", latest.date_time);
}

async function serveData(route: DataRoute, request: Request, env: Env, ctx: ExecutionContext, now: number) {
  const url = new URL(request.url);
  const planned = route(url, now);
  if (planned instanceof Response) {
    planned.headers.set("X-D1-Rows-Read", "0");
    return planned;
  }

  const db = new FlagsDb(env.FLAGS);
  const latest = await latestReading(db);
  const version = dataVersion(latest);
  const key = cacheKey(url, { ...planned.key, v: version });
  const cache = caches.default;

  let body = await (await cache.match(key))?.text();
  const hit = body !== undefined;
  if (!hit) {
    body = JSON.stringify(planned.run(await loadSnapshot(db, version, url.origin, ctx, now)));
    const stored = new Response(body, {
      headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${DATA_EDGE_TTL}` },
    });
    ctx.waitUntil(cache.put(key, stored));
  }

  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": `public, max-age=${DATA_BROWSER_TTL}`,
    "X-Cache": hit ? "HIT" : "MISS",
    "X-D1-Rows-Read": String(db.rowsRead),
    "X-D1-Queries": String(db.queries),
  });
  freshnessHeaders(headers, latest, version);
  return new Response(body, { headers });
}

/** Not in the Python API: how old the newest reading is. */
async function serveFreshness(env: Env, now: number) {
  const db = new FlagsDb(env.FLAGS);
  const latest = await latestReading(db);
  const version = dataVersion(latest);
  const ageMinutes = latest ? Math.floor((now - parseStoredUtc(latest.date_time)) / 60_000) : null;
  const headers = new Headers({ "Cache-Control": "no-store", "X-D1-Rows-Read": String(db.rowsRead) });
  freshnessHeaders(headers, latest, version);
  return json(
    {
      latest_reading: latest
        ? {
          id: latest.id,
          flag_type: latest.flag_type,
          date_time: latest.date_time,
          date_time_central: toCentral(parseStoredUtc(latest.date_time)).iso,
        }
        : null,
      checked_at: new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z"),
      age_minutes: ageMinutes,
      expected_interval_minutes: EXPECTED_INTERVAL_MINUTES,
      stale_after_minutes: STALE_AFTER_MINUTES,
      stale: ageMinutes === null || ageMinutes > STALE_AFTER_MINUTES,
      data_version: version,
    },
    { headers },
  );
}

async function serveWeather(request: Request, env: Env, ctx: ExecutionContext, now: number) {
  const url = new URL(request.url);
  const date = parseWeatherDate(url.searchParams);
  const source = weatherSource(date, now);
  const key = cacheKey(url, { date: date.text, source });
  const cache = caches.default;

  let body = await (await cache.match(key))?.text();
  const hit = body !== undefined;
  if (!hit) {
    body = JSON.stringify(
      await weatherData(date, {
        now,
        fetch: (input, init) => fetch(input, init),
        timeoutMs: Number(env.WEATHER_TIMEOUT_MS ?? 6000),
        attempts: Number(env.WEATHER_ATTEMPTS ?? 2),
        backoffMs: Number(env.WEATHER_BACKOFF_MS ?? 250),
      }),
    );
    const ttl = source === "forecast" ? FORECAST_EDGE_TTL : ARCHIVE_EDGE_TTL;
    const stored = new Response(body, {
      headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${ttl}` },
    });
    ctx.waitUntil(cache.put(key, stored));
  }

  return new Response(body, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": `public, max-age=${WEATHER_BROWSER_TTL}`,
      "X-Cache": hit ? "HIT" : "MISS",
    },
  });
}

async function handleApi(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const { pathname } = new URL(request.url);
  const now = Date.now();
  const dataRoute = DATA_ROUTES[pathname];
  const known = dataRoute || pathname === "/api/weather-data" || pathname === "/api/freshness";

  if (!known) return errorResponse(404, "Not found");
  if (request.method !== "GET") {
    const response = errorResponse(405, "Method not allowed");
    response.headers.set("Allow", "GET");
    return response;
  }

  try {
    if (dataRoute) return await serveData(dataRoute, request, env, ctx, now);
    if (pathname === "/api/freshness") return await serveFreshness(env, now);
    return await serveWeather(request, env, ctx, now);
  } catch (error) {
    if (error instanceof HttpError) return errorResponse(error.status, error.message);
    console.error(JSON.stringify({ message: "API request failed", path: pathname, error: String(error) }));
    return errorResponse(500, "Internal error");
  }
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    const response = await handleApi(request, env, ctx);
    response.headers.set("X-Robots-Tag", "noindex");
    return response;
  },
} satisfies ExportedHandler<Env>;
