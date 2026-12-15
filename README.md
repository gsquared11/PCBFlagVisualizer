# PCB Flag Data Visualizer

A web application that displays current and historical beach flag data for Panama City Beach, Florida.

See the website here: <https://pcb.gsquared.dev>

Data collection is handled by [PCBFlagScraper](https://github.com/gsquared11/PCBFlagScraper). Consistent flag data collection for this viewer starts on February 28, 2025.

> **Moving to Cloudflare.** The app is being ported from Azure Static Web Apps and Azure SQL to a Cloudflare Worker backed by D1. The Worker in `worker/` serves the same `src/` frontend and the same API routes. Until the owner cuts over, the live site is the Azure app in `src/` and `api/` at <https://pcbflags.gsquared.dev>. At cutover that old host redirects permanently to <https://pcb.gsquared.dev>, keeping the path and query. See [Deploying to Cloudflare](#deploying-to-cloudflare).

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

- **Frontend**: HTML, CSS, JavaScript ES modules, Chart.js, Luxon (`src/`, unchanged by the port)
- **API**: a Cloudflare Worker in TypeScript (`worker/`) reading Cloudflare D1 (SQLite) through the `FLAGS` binding. Static files are served from Workers static assets.
- **Weather Data**: Open-Meteo forecast, archive and marine APIs
- **Deployment**: Cloudflare Workers (`gsquared-pcb`) on `pcb.gsquared.dev`. Terraform in the infra repository provisions the database and custom domain.
- **Legacy, live until cutover**: Azure Static Web Apps with Python Azure Functions (`api/`) on Azure SQL. See [Legacy Azure app](#legacy-azure-app).

## Data Notes

- Flag data is collected from the public Panama City Beach flag page by my [PCBFlagScraper](https://github.com/gsquared11/PCBFlagScraper).
- Charts and summaries are restricted to records on or after February 28, 2025 because earlier records were not collected consistently.
- Readings are taken every four hours (every two hours before February 28, 2025), so flag changes shorter than that are not captured. Some periods have no readings at all, such as July 10–14 and August 27 to September 10, 2026; nothing fills them in. Stretch lengths in "When a flag goes up" skip any stretch interrupted by a gap of more than 12 hours in the readings.
- Times are displayed in Panama City Beach local time and dynamically reflect CST or CDT.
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
| `npm test` | Vitest inside the Workers runtime (`@cloudflare/vitest-plugin`) against a migrated, in-memory D1 for every route, plus Node tests for the config guard |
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
| `worker/` | The API: routing and caching (`index.ts`), the flag routes (`flags.ts`), weather (`weather.ts`), US Central time (`time.ts`), D1 access (`db.ts`, `snapshot.ts`) |
| `migrations/` | Versioned D1 migrations. This repository owns the schema. |
| `seed/` | The synthetic data generator. Generated SQL is ignored. |
| `scripts/` | Seeding, importing an Azure export, the deploy config guard and the HTTP smoke test |
| `test/` | Vitest suites, one per route group, plus `rows-read.test.ts` |
| `api/` | The legacy Python Azure Functions API |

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

All routes are `GET` and return JSON. Each takes the same query parameters, and returns the same shape, as the Azure Functions API it replaces.

| Route | Parameters | Response |
| --- | --- | --- |
| `/api/table-data` | `limit` (default 100, at most 1000), `offset` (default 0) | `{data: [{flag_type, date_time, id}], pagination: {total_rows, limit, offset, next_offset}}`, newest first. `date_time` is UTC without a suffix. |
| `/api/flag-distribution` | none | `{month1, month2, month3}`, the three US Central calendar months before the current one |
| `/api/all-time-flag-distribution` | none | Counts per flag since February 28, 2025, largest first |
| `/api/flags-by-day` | `date` (`YYYY-MM-DD`; no date returns `[]`) | `[{time, timezone, flag_type, date_time}]` for that US Central day (23 or 25 hours on daylight-saving days) |
| `/api/flag-history` | none | `[{date, time, timezone, flag_type}]`, every reading since February 28, 2025 in US Central time |
| `/api/weather-data` | `date` (required) | `{date, source, summary, hourly_data, marine_data}` from Open-Meteo. `source` is `historical_weather` for dates more than five days ago, otherwise `forecast`. |
| `/api/freshness` | none | **New.** The latest reading, its age in minutes, and `stale` (true after 300 minutes; the scraper runs every 240). Never cached. |

### Differences from the Azure API

The frontend needs no changes for any of these.

- **Errors.** Bad input returns `400` (Azure returned `500`), for example `limit=0`, `offset=-1`, `limit=abc` or an impossible date. Open-Meteo failures return `502`, and timeouts `504`. Unexpected errors return `500` with `{"error": "Internal error"}`, so internals never reach the client. Unknown routes return `404`; other methods return `405`.
- **`table-data`.** `limit` is capped at 1000.
- **Time zones.** `flag-distribution` uses US Central calendar months. Azure used the server's UTC clock, so the readings at 00:00 and 04:00 UTC on the first of each month were counted in the wrong month. Equal counts are ordered by flag name, so the response is stable.
- **Weather hours.** Open-Meteo labels a whole response with the zone's offset at request time. On a date across a daylight-saving change from today, every hour was off by one in Azure. The Worker asks for Unix times and keeps exactly the hours of the requested US Central day: 23 or 25 on change days. `date` is echoed back normalized (`2025-3-9` becomes `2025-03-09`). The marine API ignores `current_velocity_unit`, so the request no longer sends it and the Worker converts the km/h it returns to mph itself.
- **Retries.** Each Open-Meteo call times out after 6 seconds. It is tried once more after a timeout, a 429, a 5xx or a network error. If only the marine call fails, `marine_data` is `{}` and the weather still returns.
- **Headers.** Data routes add `X-Data-Version`, `X-Data-Latest` (the newest reading's UTC time), `X-Cache`, `X-D1-Rows-Read` and `X-D1-Queries`. All API responses send `X-Robots-Tag: noindex`.

### Checked against Azure

On 2026-12-15 the owner's export of all 4,264 rows was loaded into a scratch local database with `scripts/import-export.mjs`. The Worker's answers were then compared with the live Azure API's:

- **Identical:**
  - `table-data`: first page, last page and key order;
  - `flag-history` and `all-time-flag-distribution`;
  - `flags-by-day` on 13 dates: the first manual runs, the data start, all four daylight-saving days, the backfilled period, a gap day and today;
  - `weather-data` for a December date.
- **`flag-distribution`** differs only by the 00:00 and 04:00 UTC readings at each month edge, as described above.
- **`weather-data`** for 2026-06-15 has the same hour labels, but Azure's values sit one hour away from the Worker's: the Worker's hour *i*+1 equals Azure's hour *i*. This is the off-by-one Azure error described above.
- **Errors:** the Worker returns `400` where Azure returned `500`, and Azure's `500` bodies include ODBC error text.

The unchanged frontend, served by the Worker with the real data, renders the current flag, the calendar (gaps show as empty days), charts, day views and the raw table without errors.

## Caching, freshness and D1 usage

D1 Free allows 5,000,000 rows read and 100,000 rows written per day. The Worker is built to read the table about once per new reading, not once per visitor:

1. Every data request first looks up the data version: the newest reading and the highest `id`. This is an index lookup that reads about 2 rows. A new reading changes it, and so does a late or corrected one.
2. Each response is cached in the data center's Cache API under its route, its normalized parameters and that version. Responses are kept for an hour, and for 60 seconds in browsers. A new reading changes the version, so no one sees stale data for longer than the scraper interval.
3. On a miss, every route is computed from one ordered read of `flag_data`. That read is shared by concurrent requests in the same isolate and cached in the data center for an hour.
4. Weather responses are cached for 10 minutes (forecast) or a day (archive).

Rows read per step, with the real 4,264 rows (measured on the rehearsal database) and with the synthetic seed (`npm run measure`):

| Step | Real data, cold | Synthetic (4,356 rows), cold | Warm (both) |
| --- | ---: | ---: | ---: |
| Page load (current flag and calendar) | 4,268 | 4,360 | 4 |
| Charts tab | 6 | 6 | 6 |
| Select a day | 2 | 2 | 2 |
| Raw data, first two pages | 4 | 4 | 4 |
| **Typical view (page load and charts)** | **4,274** | **4,366** | **10** |

"Cold" is the first visitor after a new reading. A cold view costs roughly the table size plus 10 rows; a warm view costs 10.

Each data center reads the full table at most about 30 times a day: 6 new readings and up to 24 hourly expiries. At today's 4,264 rows that is about 128,000 rows per data center per day. At 10 data centers it is 1.3 million, about a quarter of the free allowance, with warm views adding 10 rows each. The table grows by about 2,200 rows a year.

The Cache API only works on custom domains. On `workers.dev` (the preview) it does nothing, so only the in-memory copy in each isolate saves reads there.

`/api/freshness` and the `X-Data-Latest` header show how recent the data is. When the scraper stops, `stale` turns true after 300 minutes.

## Deploying to Cloudflare

Nothing in this repository deploys production or creates Cloudflare resources. Merging a pull request does not deploy production. Production steps are run by the owner, locally, after approval.

`wrangler.jsonc` defines two Workers:

| Environment | Worker | D1 database (`FLAGS`) | URL |
| --- | --- | --- | --- |
| production (top level, `--env=`) | `gsquared-pcb` | `gsquared-pcb-flags`, provisioned by Terraform | `https://pcb.gsquared.dev`, attached by Terraform; `workers.dev` is off |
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
9. Terraform redirects `pcbflags.gsquared.dev` to `pcb.gsquared.dev` (301, path and query kept).
10. Retire Azure: the Azure workflow, `api/` and the local `.env`.

## Legacy Azure app

Until cutover, <https://pcbflags.gsquared.dev> is served by Azure Static Web Apps; afterwards it redirects to <https://pcb.gsquared.dev>. `.github/workflows/azure-static-web-apps-agreeable-sand-0a8b27810.yml` deploys `src` as the frontend and `api` as the Python Azure Functions backend. It runs only when a change touches `src/` or `api/`, so Worker-only changes never deploy to Azure or open an Azure staging environment. The Static Web App needs `SQL_CONNECTION_STRING` in its application settings.

To run it locally you need Python 3.9+ and [Azure Functions Core Tools](https://learn.microsoft.com/en-us/azure/azure-functions/functions-run-local). The [Static Web Apps CLI](https://azure.github.io/static-web-apps-cli/) is optional.

```bash
cd api
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
pip install -r requirements.txt
```

Create `api/local.settings.json` with a `SQL_CONNECTION_STRING` setting. Then run `func start` in `api/`, or `swa start src --api-location api` from the repository root to serve the frontend and API together.

## Notes

- The frontend loads Luxon and Chart.js from a CDN and the Inter typeface from Google Fonts, so those must be reachable by clients.
- The frontend uses relative URLs only, so it works on `pcb.gsquared.dev`, on `pcbflags.gsquared.dev` and on the preview host.
- **Known frontend issue, not changed here.** On the day view, the flag markers in the weather chart are passed to Chart.js as `{x, y}` objects, with `null` for hours that have no reading. Chart.js picks its parser from the first entry.
  - If the day's first hour has no reading, the markers are silently dropped. With the scraper's schedule, that is almost every day.
  - If that hour does have a reading, the chart throws and the page says weather is unavailable. That happens on the live site today for the 27 days between 2024-12-06 and 2025-02-09 that have a reading at 06:00 UTC, which is midnight CST. Locally the synthetic midnight readings show it on 2025-11-02 and 2025-11-03.

  The fix, in `src/js/day.js`, is `data: hourly.map((row) => flagByHour.get(formatHourKey(row.time)) ?? null)`. It is left for a separate change, because changing `src/` redeploys the live Azure site.
