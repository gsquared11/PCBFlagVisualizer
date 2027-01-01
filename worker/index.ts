// gsquared-pcb: static frontend plus the /api routes, reading flag_data from D1.
//
// The API speaks UTC only (see time.ts): every instant in a response, and every
// range in a request, is ISO 8601 UTC. The frontend shows US Central time.
//
// Flag and freshness responses carry:
//   X-Data-Version    changes whenever a reading is added
//   X-Data-Latest     newest reading's UTC time, absent when the table is empty
//   X-D1-Rows-Read    rows this request read from D1, for the free-tier budget
// Flag and weather responses carry:
//   X-Cache           HIT or MISS in this data center's edge cache
// Flag cache keys include the data version, so a new or backfilled reading is
// served at once. A cache hit costs only the version check: one or two rows.

import { FlagsDb, LatestReading, dataVersion, latestReading } from "./db";
import { MAX_READINGS_SPAN_MS, flagHistory, parseTableData, readings, tableData } from "./flags";
import { HttpError, errorResponse, json } from "./http";
import { Row, SNAPSHOT_TTL_SECONDS, loadSnapshot } from "./snapshot";
import { DATA_START_UTC, formatInstant, parseRange, parseStoredUtc } from "./time";
import { SurfDay, WeatherOptions, dailySurf, parseWeatherRange, weatherData, weatherSource } from "./weather";

/** Edge cache lifetime for D1-backed responses; see SNAPSHOT_TTL_SECONDS. */
const DATA_EDGE_TTL = SNAPSHOT_TTL_SECONDS;
/** Browser cache lifetime for D1-backed responses. */
const DATA_BROWSER_TTL = 60;
const FORECAST_EDGE_TTL = 600;
const ARCHIVE_EDGE_TTL = 86_400;
const WEATHER_BROWSER_TTL = 300;

const DAY_MS = 86_400_000;
const SURF_EDGE_TTL = 3600;
/** Surf up to this many days ago is settled, so it is fetched once a day; later days are fetched hourly. */
const SURF_SETTLED_DAYS = 2;
/** Days of surf forecast after today. */
const SURF_DAYS_AHEAD = 5;

/** The scraper runs every four hours; allow one late run before calling data stale. */
const EXPECTED_INTERVAL_MINUTES = 240;
const STALE_AFTER_MINUTES = 300;

interface Planned {
  /** Normalized parameters that identify the response, for the cache key. */
  key: Record<string, string>;
  run: (rows: Row[]) => unknown;
}

type DataRoute = (url: URL) => Planned;

const DATA_ROUTES: Record<string, DataRoute> = {
  "/api/table-data": (url) => {
    const params = parseTableData(url.searchParams);
    return {
      key: { limit: String(params.limit), offset: String(params.offset) },
      run: (rows) => tableData(rows, params),
    };
  },
  "/api/flag-history": () => ({ key: {}, run: (rows) => flagHistory(rows) }),
  "/api/readings": (url) => {
    const range = parseRange(url.searchParams, MAX_READINGS_SPAN_MS);
    return {
      key: { from: formatInstant(range.from), to: formatInstant(range.to) },
      run: (rows) => readings(rows, range),
    };
  },
};

function cacheKey(url: URL, key: Record<string, string>): Request {
  const target = new URL(url.pathname, url.origin);
  for (const [name, value] of Object.entries(key).sort()) target.searchParams.set(name, value);
  return new Request(target.toString(), { method: "GET" });
}

/** The JSON body cached in this data center under `key`, or computed and cached for `ttl` seconds. */
async function cachedJson(
  key: Request,
  ttl: number,
  ctx: ExecutionContext,
  compute: () => Promise<unknown>,
): Promise<{ body: string; hit: boolean }> {
  const cache = caches.default;
  const cached = await (await cache.match(key))?.text();
  if (cached !== undefined) return { body: cached, hit: true };

  const body = JSON.stringify(await compute());
  const stored = new Response(body, {
    headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${ttl}` },
  });
  ctx.waitUntil(cache.put(key, stored));
  return { body, hit: false };
}

function freshnessHeaders(headers: Headers, latest: LatestReading | null, version: string) {
  headers.set("X-Data-Version", version);
  if (latest) headers.set("X-Data-Latest", latest.date_time);
}

async function serveData(route: DataRoute, request: Request, env: Env, ctx: ExecutionContext, now: number) {
  const url = new URL(request.url);
  const planned = route(url);

  const db = new FlagsDb(env.FLAGS);
  const latest = await latestReading(db);
  const version = dataVersion(latest);
  const key = cacheKey(url, { ...planned.key, v: version });
  const { body, hit } = await cachedJson(key, DATA_EDGE_TTL, ctx, async () =>
    planned.run(await loadSnapshot(db, version, url.origin, ctx, now)),
  );

  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": `public, max-age=${DATA_BROWSER_TTL}`,
    "X-Cache": hit ? "HIT" : "MISS",
    "X-D1-Rows-Read": String(db.rowsRead),
  });
  freshnessHeaders(headers, latest, version);
  return new Response(body, { headers });
}

/** How old the newest reading is. */
async function serveFreshness(env: Env, now: number) {
  const db = new FlagsDb(env.FLAGS);
  const latest = await latestReading(db);
  const version = dataVersion(latest);
  const ageMinutes = latest ? Math.floor((now - parseStoredUtc(latest.date_time)) / 60_000) : null;
  const headers = new Headers({ "Cache-Control": "no-store", "X-D1-Rows-Read": String(db.rowsRead) });
  freshnessHeaders(headers, latest, version);
  return json(
    {
      latest_reading: latest ? { id: latest.id, flag_type: latest.flag_type, date_time: latest.date_time } : null,
      checked_at: formatInstant(now),
      age_minutes: ageMinutes,
      expected_interval_minutes: EXPECTED_INTERVAL_MINUTES,
      stale_after_minutes: STALE_AFTER_MINUTES,
      stale: ageMinutes === null || ageMinutes > STALE_AFTER_MINUTES,
      data_version: version,
    },
    { headers },
  );
}

function weatherOptions(env: Env, now: number): WeatherOptions {
  return {
    now,
    fetch: (input, init) => fetch(input, init),
    timeoutMs: Number(env.WEATHER_TIMEOUT_MS ?? 6000),
    attempts: Number(env.WEATHER_ATTEMPTS ?? 2),
    backoffMs: Number(env.WEATHER_BACKOFF_MS ?? 250),
  };
}

function weatherResponse({ body, hit }: { body: string; hit: boolean }): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": `public, max-age=${WEATHER_BROWSER_TTL}`,
      "X-Cache": hit ? "HIT" : "MISS",
    },
  });
}

async function serveWeather(request: Request, env: Env, ctx: ExecutionContext, now: number) {
  const url = new URL(request.url);
  const range = parseWeatherRange(url.searchParams, now);
  const source = weatherSource(range, now);
  const key = cacheKey(url, { from: formatInstant(range.from), to: formatInstant(range.to), source });
  const ttl = source === "forecast" ? FORECAST_EDGE_TTL : ARCHIVE_EDGE_TTL;
  return weatherResponse(await cachedJson(key, ttl, ctx, () => weatherData(range, weatherOptions(env, now))));
}

/** Daily surf from the data start through the days ahead. */
async function serveSurf(request: Request, env: Env, ctx: ExecutionContext, now: number) {
  const url = new URL(request.url);
  const options = weatherOptions(env, now);
  const today = now - (now % DAY_MS);
  const start = parseStoredUtc(DATA_START_UTC);
  const settled = today - SURF_SETTLED_DAYS * DAY_MS;

  const answer = await cachedJson(cacheKey(url, { today: formatInstant(today) }), SURF_EDGE_TTL, ctx, async () => {
    const [past, recent] = await Promise.all([
      cachedJson(cacheKey(url, { before: formatInstant(settled) }), ARCHIVE_EDGE_TTL, ctx, () =>
        dailySurf({ from: start - (start % DAY_MS), to: settled }, options),
      ),
      dailySurf({ from: settled, to: today + (SURF_DAYS_AHEAD + 1) * DAY_MS }, options),
    ]);
    return { days: [...(JSON.parse(past.body) as SurfDay[]), ...recent] };
  });
  return weatherResponse(answer);
}

async function handleApi(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const { pathname } = new URL(request.url);
  const now = Date.now();
  const dataRoute = DATA_ROUTES[pathname];
  const known = dataRoute || ["/api/weather-data", "/api/surf", "/api/freshness"].includes(pathname);

  if (!known) return errorResponse(404, "Not found");
  if (request.method !== "GET") {
    const response = errorResponse(405, "Method not allowed");
    response.headers.set("Allow", "GET");
    return response;
  }

  try {
    if (dataRoute) return await serveData(dataRoute, request, env, ctx, now);
    if (pathname === "/api/freshness") return await serveFreshness(env, now);
    if (pathname === "/api/surf") return await serveSurf(request, env, ctx, now);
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
    // Static assets are served first, so only unknown addresses get here.
    if (!pathname.startsWith("/api/")) return new Response(null, { status: 404 });

    const response = await handleApi(request, env, ctx);
    response.headers.set("X-Robots-Tag", "noindex");
    return response;
  },
} satisfies ExportedHandler<Env>;
