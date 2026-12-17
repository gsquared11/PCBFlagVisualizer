# The API

The site's Worker serves a small read-only JSON API under `/api/`. Every route is `GET`.

[openapi.json](../openapi.json) is the machine-readable contract: OpenAPI 3.1 with every route, parameter, header and response shape. `npm test` calls each documented operation and fails when the document and the Worker disagree, or when the route table below lists different routes, so change them in the same pull request.

## Time

The API speaks UTC only:

- Every time in a response is ISO 8601 UTC with whole seconds and a `Z`, as stored: `2025-03-09T08:00:00Z`.
- Time ranges are requested as `from` and `to`, half-open (`from` included, `to` excluded). Each must be an ISO 8601 time with whole seconds and `Z` or an offset; Luxon's `.000` is accepted. The Worker normalizes them, so equivalent spellings share a cache entry.
- The API returns instants in UTC, including the `time` field in hourly weather. The frontend groups readings into local days and months using [dates.js](../src/js/dates.js). For a local day it asks for that day's UTC range, for example `from=2025-11-02T05:00:00Z&to=2025-11-03T06:00:00Z` for the 25-hour 2 November 2025.

The page shows every time in Panama City Beach time, as CST or CDT for each reading. A local day is 23 or 25 hours on daylight-saving days, and the two 1:30 AM readings of a fall-back night are shown as 1:30 AM CDT and 1:30 AM CST.

## Routes

| Route | Parameters | Response |
| --- | --- | --- |
| `/api/table-data` | `limit` (positive, default 100, capped at 1000), `offset` (nonnegative, default 0) | `{data: [{flag_type, date_time, id}], pagination: {total_rows, limit, offset, next_offset}}`, newest first |
| `/api/flag-history` | none | `[{date_time, flag_type}]`, every reading since 2025-02-28T06:00:00Z (midnight CST), oldest first |
| `/api/readings` | `from`, `to` (required; at most 31 days apart) | `[{date_time, flag_type}]` in the range, oldest first |
| `/api/weather-data` | `from`, `to` (required; at most 7 days apart, from 1940 to 16 days ahead) | `{from, to, source, summary, hourly_data, marine_data}`. `hourly_data` and `marine_data` hold the hours in the range, each with a UTC `time`. `summary` (`weather_code`, `temp_max`, `temp_min`, `apparent_temp_max`, `apparent_temp_min`, `precipitation_sum`, `wind_max`, `wind_gust_max`, `wind_direction`) is computed from exactly those hours. `source` is `historical_weather` when the range ended at least five days ago, otherwise `forecast`. |
| `/api/freshness` | none | `latest_reading` (`id`, `flag_type`, `date_time`), `checked_at`, `age_minutes`, `expected_interval_minutes` (240), `stale_after_minutes` (300), `stale` and `data_version`. |

The month and all-time counts on the Charts tab are computed in the browser from `/api/flag-history`, by local month, so they need no routes of their own.

Weather comes from the Open-Meteo forecast, archive and marine APIs. If the marine API fails, `marine_data` is empty.

## Reading freshness and errors

[Freshness](https://pcb.gsquared.dev/api/freshness) reports the age of the newest reading in whole minutes. The flag becomes stale when that age exceeds 300. An empty database returns null for both `latest_reading` and `age_minutes`, with `stale` true. Use the scraper logs to verify whether a specific scheduled run succeeded.

Stop paging when `next_offset` is null. Invalid parameters return 400, unknown routes return 404 and other methods on known routes return 405 with `Allow: GET`. Weather returns 502 when the Open-Meteo forecast or archive fails or can't be reached, and 504 when it times out. Other failures return 500. Errors have the shape `{"error":"message"}` and are never cached.

## Caching

The three flag data routes share a snapshot per data version. The Worker checks the latest reading and highest ID so new readings and backfills change the cache key. The edge can reuse a snapshot for an hour. Corrections that leave the version unchanged may take time to appear. Browsers can cache responses for 60 seconds.

Weather uses a 10-minute forecast or one-day archive edge lifetime and a five-minute browser lifetime. Flag and weather responses carry `X-Cache`, an edge hit or miss. Freshness always bypasses caches. Flag and freshness responses carry `X-Data-Version` and, unless the database is empty, `X-Data-Latest` with the newest reading's time. `X-D1-Rows-Read` reports rows read for flag and freshness requests.
