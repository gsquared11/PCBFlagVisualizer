# Viewer API

All routes accept GET and return JSON. [openapi.json](../openapi.json) defines parameters, responses and headers. Update it and this table with the Worker. Run `npm test` to check both.

## Routes

| Route | Query | Result |
| --- | --- | --- |
| `/api/table-data` | `limit` (default 100, max 1000), `offset` (default 0) | Newest first. Stop when `next_offset` is null. |
| `/api/flag-history` | None | Readings from February 28, 2025, oldest first |
| `/api/readings` | `from`, `to` (up to 31 days) | Readings in time order |
| `/api/weather-data` | `from`, `to` (up to 7 days) | Hourly weather, surf and summary. Marine data can be empty. |
| `/api/freshness` | None | Latest reading, age, stale status and data version |

## Time

`from` is inclusive and `to` exclusive. Supply ISO 8601 timestamps with seconds and a UTC offset or `Z`. Responses use UTC. The [frontend](../src/js/dates.js) converts local day boundaries separately because a daylight-saving change can make a day 23 or 25 hours long.

## Reading freshness and errors

[Freshness](https://pcb.gsquared.dev/api/freshness) bypasses caches. An empty database or a reading older than 300 whole minutes sets `stale`. Check scraper logs for a specific run.

Invalid inputs return 400, unknown routes 404 and unsupported methods 405. Weather failures return 502 or 504 on timeout. Errors are never cached.

## Caching

Flag snapshots use a data version and last up to an hour at the edge and one minute in browsers. Corrections that keep the same version may take time to appear. Weather caches last 10 minutes for forecasts or one day for archives at the edge and five minutes in browsers. Inspect `X-Cache` and `X-Data-Version` when troubleshooting.
