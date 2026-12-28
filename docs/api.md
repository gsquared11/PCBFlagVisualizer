# Viewer API

[See the latest reading](https://pcb.gsquared.dev/api/freshness) or [open the last five readings](https://pcb.gsquared.dev/api/table-data?limit=5) in your browser. The API returns JSON and needs no sign-in.

Use GET with the paths below at `https://pcb.gsquared.dev`. See [OpenAPI](../openapi.json) for all parameters, response fields and headers.

## Routes

| Route | Query | Result |
| --- | --- | --- |
| `/api/table-data` | `limit` (default 100, max 1000), `offset` (default 0) | Newest first. Stop when `next_offset` is null. |
| `/api/flag-history` | None | Readings from February 28, 2025, oldest first |
| `/api/readings` | `from`, `to` (up to 31 days) | Readings in time order |
| `/api/weather-data` | `from`, `to` (up to 7 days) | Hourly weather, surf and summary. Marine data can be empty. |
| `/api/surf` | None | Highest wave each day in feet, from February 28, 2025 through five days ahead |
| `/api/freshness` | None | Latest reading, age, stale status and data version |

## Time

`from` is inclusive and `to` exclusive. Supply ISO 8601 timestamps with seconds and a UTC offset or `Z`. Responses use UTC. The [frontend](../src/js/dates.js) converts local day boundaries separately because a daylight-saving change can make a day 23 or 25 hours long. `/api/surf` lists calendar dates instead, each covering daytime at the beach.

## Reading freshness and errors

[Freshness](https://pcb.gsquared.dev/api/freshness) bypasses caches. An empty database or a reading older than 300 whole minutes sets `stale`. Check the reading time before using a result.

Invalid inputs return 400, unknown routes 404 and unsupported methods 405. Weather failures return 502, or 504 after a timeout. Unexpected errors return 500. Errors are never cached.

## Caching

Flag snapshots use a data version and last up to an hour at the edge and one minute in browsers. Corrections that keep the same version may take time to appear. Weather is cached at the edge for 10 minutes (forecasts) or one day (archives), daily surf for one hour, and both in browsers for five minutes. Inspect `X-Cache` and `X-Data-Version` when troubleshooting.
