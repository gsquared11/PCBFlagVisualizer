# PCB Flag Data Visualizer

A web application that displays current and historical beach flag data for Panama City Beach, Florida.

See the website here: <https://pcb.gsquared.dev>

Data collection is handled by [PCBFlagScraper](https://github.com/gsquared11/PCBFlagScraper). Consistent flag data collection for this viewer starts on February 28, 2025.

> **Moving to Cloudflare.** The app is being ported from Azure Static Web Apps and Azure SQL to a Cloudflare Worker backed by D1. The Worker in `worker/` serves the `src/` frontend and a UTC-only API. Until the owner cuts over, the live site is the Azure app at <https://pcbflags.gsquared.dev>, frozen at its last deployment: the frontend here no longer works with the old Python API, so the Azure deploy workflow has been removed. After cutover both names serve the Worker: <https://pcb.gsquared.dev>, the primary name, and <https://pcbflags.gsquared.dev>, which Terraform attaches to the same Worker as a second custom domain in place of its Azure CNAME. There is no redirect. See [Deploying to Cloudflare](#deploying-to-cloudflare) and [Legacy Azure app](#legacy-azure-app).

## Features

- **Current Flag Status**: Shows the latest recorded PCB beach flag with current wind, gusts, surf, and rain. The flag on the page waves harder as the wind picks up.
- **Interactive Calendar**: Browse recorded flags by month and select individual days for detailed readings.
- **Weather and Surf Context**: Pulls Open-Meteo weather and marine data for a selected date, including wind, gusts, rain, wave height, and ocean current estimates.
- **Charts**, grouped into four sections:
  - *At a glance*: key figures and every day on record as one colored square, with a flag filter and a play-through of the history.
  - *Through the year*: the flag mix for each calendar month and a monthly hazard index.
  - *Day to day*: how long each flag usually stays up and what replaces it, plus a weekday/time heatmap.
  - *Flag counts*: the last three months and the all-time distribution since February 28, 2025.
- **Collapsible Raw Data**: If you like looking at the cold, hard facts.

## Technology Stack

- **Frontend**: HTML, CSS, JavaScript ES modules, Chart.js, Luxon (`src/`). It shows every time in Panama City Beach time and turns local days and months into UTC ranges (`src/js/dates.js`).
- **API**: a Cloudflare Worker in TypeScript (`worker/`) reading Cloudflare D1 (SQLite) through the `FLAGS` binding. Static files are served from Workers static assets.
- **Weather Data**: Open-Meteo forecast, archive and marine APIs
- **Deployment**: Cloudflare Workers (`gsquared-pcb`) on `pcb.gsquared.dev`, the primary name, and after cutover also on `pcbflags.gsquared.dev`. Terraform in the infra repository provisions the database and both custom domains; `wrangler.jsonc` declares none.
- **Legacy, live until cutover and no longer deployed from here**: Azure Static Web Apps with Python Azure Functions (`api/`) on Azure SQL. See [Legacy Azure app](#legacy-azure-app).

## Data Notes

- Flag data is collected from the public Panama City Beach flag page by my [PCBFlagScraper](https://github.com/gsquared11/PCBFlagScraper).
- Charts and summaries are restricted to records on or after February 28, 2025 because earlier records were not collected consistently.
- Readings are taken every four hours (every two hours before February 28, 2025), so flag changes shorter than that are not captured. Some periods have no readings at all, such as July 10–14 and August 27 to September 10, 2026; nothing fills them in. Stretch lengths in "When a flag goes up" skip any stretch interrupted by a gap of more than 12 hours in the readings.
- Times are stored and served in UTC and displayed in Panama City Beach local time, as CST or CDT for each reading. A local day is 23 or 25 hours on daylight-saving days, and the two 1:30 AM readings of a fall-back night are shown as 1:30 AM CDT and 1:30 AM CST.
- Open-Meteo weather and marine values are model estimates. Marine data is useful for context, but it should not be used for navigation or safety-critical decisions.

## Local Development

You need Node.js 22.19 or later (24 is what CI uses) and npm. You do not need a Cloudflare account: the Worker runs in the local `workerd` runtime with a local D1 database under `.wrangler/`.

```bash
npm install
npm run db:seed:local
npm run dev
```

Then open <http://localhost:8787>.

`db:seed:local` applies the migrations to the local database and replaces its rows with synthetic readings from `seed/generate.mjs`. Running it again replaces the data. The readings are shaped like the real table, so the app meets the same quirks locally. There are about 4,350 of them:
- manual runs at odd minutes and seconds from 2024-09-15;
- the scraper's schedule: every two hours from 2024-09-22, every four hours from 2025-02-28;
- the real multi-day gaps;
- ids in insertion order rather than time order, after a backfill, with some ids unused;
- all six flag types;
- extra readings around the four US Central daylight-saving changes in 2025 and 2026: both edges of local midnight, and both 1:30 AM passes on the fall-back days.

Weather and marine data come from Open-Meteo live, so that part needs a network connection.

The gitignored `.env` file in the repository root belongs to the old Azure app. Every script here sets `CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false`, so Wrangler and Vitest never load it. If the Worker ever needs local settings, put them in `.dev.vars`, which is also ignored.

| Command | What it does |
| --- | --- |
| `npm test` | Vitest inside the Workers runtime (`@cloudflare/vitest-plugin`) against a migrated, in-memory D1 for every route, plus Node tests for the config guard and the frontend's time handling (`test/node/frontend-time.test.mjs`, with the Luxon version the page loads) |
| `npm run typecheck` | TypeScript for the Worker and the tests |
| `npm run check:worker` | Starts `wrangler dev` on port 8788 with a scratch database seeded from the generator, then checks the frontend, 404s and every route over HTTP. Add `-- --weather` to call Open-Meteo too. |
| `npm run check` | Everything CI runs: typecheck, tests, deploy dry runs for both environments, the config guard and the HTTP smoke test |
| `npm run measure` | Prints D1 rows read per page view, cold and warm |
| `npm run types` | Regenerates `worker/worker-configuration.d.ts` after a `wrangler.jsonc` change |
| `node scripts/import-export.mjs <export.json>` | Checks an Azure export of `dbo.flag_data` against the schema, prints totals to reconcile, and writes `seed/import.sql`. Add `--local` (and `--persist-to <dir>` for a scratch database) to load it locally. See [Production](#production). |

### Layout

| Path | Contents |
| --- | --- |
| `src/` | The frontend, served as static assets (copied to `dist-cloudflare/` by `scripts/build-assets.mjs`) |
| `worker/` | The API: routing and caching (`index.ts`), the flag routes (`flags.ts`), weather (`weather.ts`), reading UTC times and ranges (`time.ts`), D1 access (`db.ts`, `snapshot.ts`) |
| `migrations/` | Versioned D1 migrations. This repository owns the schema. |
| `seed/` | The synthetic data generator. Generated SQL is ignored. |
| `scripts/` | Seeding, importing an Azure export, the deploy config guard and the HTTP smoke test |
| `test/` | Vitest suites, one per route group, plus `rows-read.test.ts` |
| `api/` | The legacy Python Azure Functions API, kept for reference until Azure is retired |

## Database

`migrations/0001_create_flag_data.sql` creates one table, a copy of Azure SQL `dbo.flag_data` as confirmed by the owner's inventory on 2026-12-15. It keeps Azure's column order, because `/api/table-data` returns every column in table order, as Azure's `SELECT *` did. Change the schema with a new migration; never edit a migration that has been applied to a shared database.

| Column | Azure | D1 | Notes |
| --- | --- | --- | --- |
| `flag_type` | `varchar(255) NOT NULL` | `TEXT NOT NULL` | Not empty, trimmed, at most 255 characters. Not an enumeration, so an unknown upstream flag is still stored. |
| `date_time` | `datetime NOT NULL` | `TEXT NOT NULL`, unique | UTC as `YYYY-MM-DDTHH:MM:SSZ`, for example `2025-03-09T08:00:00Z`. Fixed width, so text order is time order. A `CHECK` rejects any other layout, offsets, fractions and impossible dates. |
| `id` | `int IDENTITY`, clustered primary key | `INTEGER PRIMARY KEY` | Azure's values are kept on import. New rows get the highest `id` plus one. |

`id` records insertion order, not time order. Readings from 2025-07-26 to 2025-08-17 were backfilled after 2025-09-06, and a few ids were never used. Everything sorts by `date_time`, and `id` serves only as a cursor for syncing.

The unique index on `date_time` serves every query: newest-first pages, day ranges and the ordered snapshot. It also turns a retried scraper write of the same instant into an error instead of a second row. The scraper must write `date_time` in exactly this format; the `CHECK` rejects anything else.

## API

All routes are `GET` and return JSON. The API speaks UTC only:

- Every time in a response is ISO 8601 UTC with whole seconds and a `Z`, as stored: `2025-03-09T08:00:00Z`.
- Time ranges are requested as `from` and `to`, half-open (`from` included, `to` excluded). Each must be an ISO 8601 time with whole seconds and `Z` or an offset; Luxon's `.000` is accepted. The Worker normalizes them, so equivalent spellings share a cache entry.
- The API never formats local time, never buckets by local day or month, and returns no `date`, `time` or `timezone` fields. The frontend does all of that in `src/js/dates.js`. For a local day it asks for that day's UTC range, for example `from=2025-11-02T05:00:00Z&to=2025-11-03T06:00:00Z` for the 25-hour 2 November 2025.

| Route | Parameters | Response |
| --- | --- | --- |
| `/api/table-data` | `limit` (default 100, at most 1000), `offset` (default 0) | `{data: [{flag_type, date_time, id}], pagination: {total_rows, limit, offset, next_offset}}`, newest first |
| `/api/flag-history` | none | `[{date_time, flag_type}]`, every reading since 2025-02-28T06:00:00Z (midnight CST), oldest first |
| `/api/readings` | `from`, `to` (required; at most 31 days apart) | `[{date_time, flag_type}]` in the range, oldest first |
| `/api/weather-data` | `from`, `to` (required; at most 7 days apart, from 1940 to 16 days ahead) | `{from, to, source, summary, hourly_data, marine_data}`. `hourly_data` and `marine_data` hold the hours in the range, each with a UTC `time`. `summary` (`weather_code`, `temp_max`, `temp_min`, `apparent_temp_max`, `apparent_temp_min`, `precipitation_sum`, `wind_max`, `wind_gust_max`, `wind_direction`) is computed from exactly those hours. `source` is `historical_weather` when the range ended more than five days ago, otherwise `forecast`. |
| `/api/freshness` | none | The latest reading (`id`, `flag_type`, `date_time`), `checked_at`, its age in minutes, and `stale` (true after 300 minutes; the scraper runs every 240). Never cached. |

The month and all-time counts on the Charts tab are computed in the browser from `/api/flag-history`, by local month, so they need no routes of their own.

### Changes from the Azure API

The API is not compatible with the Azure Functions API, and the frontend in `src/` works only with this one.

- **UTC only.** `table-data` times gain their `Z` (Azure returned UTC without a suffix). `flag-history` returns `date_time` instead of Central `date`, `time` and `timezone`.
- **Routes.** `/api/flags-by-day?date=` became `/api/readings?from=&to=`. `/api/flag-distribution` and `/api/all-time-flag-distribution` were removed: the browser computes both from the history it already loads for the calendar, so the Charts tab now makes one request instead of three. The old paths return `404`.
- **Month counts.** The last three months are now local calendar months. Azure grouped by UTC month, so the 00:00 and 04:00 UTC readings on the first of each month, which are the previous evening at the beach, were counted in the wrong month.
- **Weather.** Open-Meteo labels a whole response with the zone's offset at request time, so for dates across a daylight-saving change from today, Azure's hours were one hour off and its daily summary covered the wrong 24 hours. The Worker asks for GMT Unix times and returns exactly the hours in the range, 23 or 25 on change days, with a summary computed from them. The marine API ignores `current_velocity_unit`, so the Worker converts the km/h it returns to mph itself.
- **Errors.** Bad input returns `400` (Azure returned `500`), for example `limit=0`, `offset=-1`, a time without a zone or a reversed range. Open-Meteo failures return `502`, and timeouts `504`. Unexpected errors return `500` with `{"error": "Internal error"}`, so internals never reach the client. Unknown routes return `404`; other methods return `405`.
- **Limits.** `table-data` caps `limit` at 1000; ranges are bounded as in the table.
- **Retries.** Each Open-Meteo call times out after 6 seconds. It is tried once more after a timeout, a 429, a 5xx or a network error. If only the marine call fails, `marine_data` is empty and the weather still returns.
- **Headers.** Data routes add `X-Data-Version`, `X-Data-Latest` (the newest reading's UTC time), `X-Cache`, `X-D1-Rows-Read` and `X-D1-Queries`. All API responses send `X-Robots-Tag: noindex`.

### Frontend fixes in the same change

- **Weather chart markers.** The flag markers were passed to Chart.js as `{x, y}` objects with `null` for hours without a reading, and Chart.js picks its parser from the first entry. If the day's first hour had no reading, the markers were silently dropped, which with the scraper's schedule was almost every day. If it had one, the chart threw and the page said weather was unavailable: on the live site, the 27 days from 2024-12-06 to 2025-02-09 with a reading at midnight CST. The series is now plain numbers or `null` per hour.
- **Daylight-saving days.** Chart hours are matched by UTC hour, so the repeated hour of a fall-back day no longer overwrites the first, and its labels read `1AM CDT` and `1AM CST`. The two 1:30 AM readings of that night are kept apart everywhere, including the charts' flag stretches.
- **Calendar.** It opens on the current month at the beach, not in the visitor's own time zone.
- **Luxon** is pinned to 3.7.2, the version the Node tests use.

### Checked against Azure

On 2026-12-15 all 4,264 rows were loaded into a scratch local database with `scripts/import-export.mjs`. They were rebuilt from Azure's public `/api/table-data` pages, which return every column; the totals matched the owner's inventory. The Worker and the frontend's own code were then compared with the live Azure API:

- **Identical:**
  - `table-data`: the first page, a page from the end, and the newest row, once Azure's times gain their `Z`.
  - The history as the browser shows it: all 3,829 readings since the data start, with the same local date, time and zone as Azure's `flag-history`.
  - The browser's all-time counts and Azure's `all-time-flag-distribution`.
  - `readings` over the local-day range against Azure's `flags-by-day` on 11 dates: the first manual runs, a day with a reading at midnight CST, the data start, all four daylight-saving days, the backfilled period, a gap day and today.
  - Every hourly weather value, matched by instant, on 2026-12-01, 2026-06-15, the fall-back day 2025-11-02 and the spring-forward day 2026-03-08.
- **Month counts** differ only by the 6 readings on the evenings of 30 September, 31 October and 30 November, as described above.
- **Weather summaries** match on the December day, including the dominant wind direction. On the summer and change days they differ slightly, because Azure's covered the wrong hours.

The frontend, served by the Worker with these rows, renders the current flag and conditions, the calendar, every chart, day views (the 25-hour 1 November 2026 and a day with a midnight-CST reading included) and the raw table without errors.

## Caching, freshness and D1 usage

D1 Free allows 5,000,000 rows read and 100,000 rows written per day. The Worker is built to read the table about once per new reading, not once per visitor:

1. Every data request first looks up the data version: the newest reading and the highest `id`. This is an index lookup that reads about 2 rows. A new reading changes it, and so does a late or corrected one.
2. Each response is cached in the data center's Cache API under its route, its normalized parameters and that version. Responses are kept for an hour, and for 60 seconds in browsers. A new reading changes the version, so no one sees stale data for longer than the scraper interval.
3. On a miss, every route is computed from one ordered read of `flag_data`. That read is shared by concurrent requests in the same isolate and cached in the data center for an hour.
4. Weather responses are cached for 10 minutes (forecast) or a day (archive).

Rows read per step with the synthetic seed (`npm run measure`, 4,356 rows):

| Step | Cold | Warm |
| --- | ---: | ---: |
| Page load (current flag and calendar) | 4,360 | 4 |
| Charts tab | 2 | 2 |
| Select a day | 2 | 2 |
| Raw data, first two pages | 4 | 4 |
| **Typical view (page load and charts)** | **4,362** | **6** |

"Cold" is the first visitor after a new reading. A cold view costs roughly the table size plus 6 rows; a warm view costs 6. With the real 4,264 rows, the cold page load read 4,268.

Each data center reads the full table at most about 30 times a day: 6 new readings and up to 24 hourly expiries. At today's 4,264 rows that is about 128,000 rows per data center per day. At 10 data centers it is 1.3 million, about a quarter of the free allowance, with warm views adding 6 rows each. The table grows by about 2,200 rows a year.

Cache entries are keyed by hostname, so `pcb.gsquared.dev` and `pcbflags.gsquared.dev` keep separate copies. A data center that serves both names can read the table up to twice per new reading or expiry, unless the second request reaches an isolate that already holds it in memory. In the worst case, at 10 data centers, that is 2.6 million rows a day, about half the free allowance.

The Cache API only works on custom domains. On `workers.dev` (the preview) it does nothing, so only the in-memory copy in each isolate saves reads there.

`/api/freshness` and the `X-Data-Latest` header show how recent the data is. When the scraper stops, `stale` turns true after 300 minutes.

## Deploying to Cloudflare

Nothing in this repository deploys production or creates Cloudflare resources. Merging a pull request does not deploy production. Production steps are run by the owner, locally, after approval.

`wrangler.jsonc` defines two Workers:

| Environment | Worker | D1 database (`FLAGS`) | URL |
| --- | --- | --- | --- |
| production (top level, `--env=`) | `gsquared-pcb` | `gsquared-pcb-flags`, provisioned by Terraform | `https://pcb.gsquared.dev` (primary) and, from cutover, `https://pcbflags.gsquared.dev`, both attached by Terraform; `workers.dev` is off |
| `preview` | `gsquared-pcb-preview` | `gsquared-pcb-flags-preview`, synthetic data only | `https://gsquared-pcb-preview.gsq2.workers.dev` |

Both `database_id` values are placeholders. Wrangler would create a new database on deploy if the ID were missing. `scripts/check-config.mjs` refuses to migrate or deploy an environment until its ID is a real UUID, and refuses if preview and production share a name or ID. Every deploy and remote migration script runs it first.

### Preview

The preview mirrors the portfolio's: a separate Worker on `workers.dev`, published by `.github/workflows/cloudflare-preview.yml` after each push to `main`. Every page and API response sends `X-Robots-Tag: noindex`. The preview is public (anyone with the URL can open it), but it serves only synthetic data. Put Cloudflare Access in front of it if that is not acceptable.

One-time setup, by the owner:

1. Create the preview database `gsquared-pcb-flags-preview`. Terraform in the infra repository, next to the production database, is the recommended way. Put its ID in `env.preview` in `wrangler.jsonc`.
2. Load the schema and the synthetic data: `npm run db:migrate:preview` then `npm run db:seed:preview`.
3. Deploy once locally with `npm run deploy:preview`. Creating a Worker needs Workers Admin; later deploys do not.
4. Create an account-owned API token with **Workers Editor on `gsquared-pcb-preview` only**. Deploying a Worker with a D1 binding needs no D1 permission. D1 permissions apply to every database in the account, production included, so CI never applies migrations. Add the token as the repository secret `CLOUDFLARE_API_TOKEN`, the account ID as the variable `CLOUDFLARE_ACCOUNT_ID`, and a `cloudflare-preview` environment.
5. Set the repository variable `CLOUDFLARE_PREVIEW_ENABLED` to `true`.

From then on, every push to `main` passes the full check, deploys the preview and runs `scripts/check-worker.mjs` against it. If a change adds a migration, run `npm run db:migrate:preview` before merging it. Pull requests run the checks only.

### Production

In order, each step approved by the owner:

1. Provision `gsquared-pcb-flags` with Terraform (`provision_database` in `live/production/pcb`). Copy its `database_id` into the top-level D1 binding in `wrangler.jsonc`. `node scripts/check-config.mjs production` should pass.
2. `npm run db:migrate:production`
3. Export `dbo.flag_data` as JSON (`id`, `flag_type`, `date_time`), as for the rehearsal, and keep the file outside the repository.
4. Run `node scripts/import-export.mjs <export.json>`. Compare the totals it prints (rows, ids, first and last reading, per-flag counts) with the source.
5. Load the rows with `npx wrangler d1 execute FLAGS --env= --remote --file seed/import.sql`. That is about 4,300 rows written, far below D1 Free's 100,000 a day. The file has no `DELETE`, so it fails rather than overwrite existing rows.
6. `npm run deploy:production`. The Worker has no public URL until a domain is attached.
7. Terraform attaches `pcb.gsquared.dev` while `pcbflags.gsquared.dev` still serves Azure. Check the new host: `node scripts/check-worker.mjs https://pcb.gsquared.dev --weather`.
8. Switch the scraper:
   - Stop the Azure scraper.
   - Export again and load only the rows added since the first import: `--after-id <highest id in D1>`. Ids record insertion order, so this also catches late backfills.
   - Start the ported scraper against the same database.
9. Terraform attaches `pcbflags.gsquared.dev` to `gsquared-pcb` as a second custom domain, replacing its CNAME to Azure. Both names then serve the Worker; neither redirects. Check it: `node scripts/check-worker.mjs https://pcbflags.gsquared.dev --weather`.
10. Retire Azure: the Static Web App and its Azure SQL database, the repository secret `AZURE_STATIC_WEB_APPS_API_TOKEN_AGREEABLE_SAND_0A8B27810`, `api/` and the local `.env`.

## Legacy Azure app

Until cutover, <https://pcbflags.gsquared.dev> is served by Azure Static Web Apps; afterwards it serves the Worker, like <https://pcb.gsquared.dev>. The Static Web App needs `SQL_CONNECTION_STRING` in its application settings.

The workflow that deployed it (`azure-static-web-apps-agreeable-sand-0a8b27810.yml`) was removed when the frontend moved to the UTC API. From then on `src/` only works with the Worker, so a deploy to Azure would break the live site. The Azure site keeps serving its last deployment, which reads the live Azure SQL data, until cutover. If it needs a fix before then, deploy from a commit before the removal.

To run it locally you need Python 3.9+ and [Azure Functions Core Tools](https://learn.microsoft.com/en-us/azure/azure-functions/functions-run-local). The [Static Web Apps CLI](https://azure.github.io/static-web-apps-cli/) is optional.

```bash
cd api
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
pip install -r requirements.txt
```

Create `api/local.settings.json` with a `SQL_CONNECTION_STRING` setting. Then run `func start` in `api/`, or `swa start src --api-location api` from the repository root to serve the frontend and API together.

## Notes

- The frontend loads Luxon 3.7.2 and Chart.js 3.9.1 from a CDN and the Inter typeface from Google Fonts, so those must be reachable by clients.
- The frontend uses relative URLs only, so it works on either production name and on the preview host.
