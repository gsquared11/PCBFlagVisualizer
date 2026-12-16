# PCB Flag Data Visualizer

A web application that displays current and historical beach flag data for Panama City Beach, Florida.

See the website here: <https://pcb.gsquared.dev>

Data collection is handled by [PCBFlagScraper](https://github.com/gsquared11/PCBFlagScraper). Consistent flag data collection for this viewer starts on February 28, 2025.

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

- **Frontend**: HTML, CSS, JavaScript ES modules, Chart.js and Luxon in `src/`. It shows every time in Panama City Beach time and turns local days and months into UTC ranges (`src/js/dates.js`).
- **API**: a Cloudflare Worker in TypeScript (`worker/`), `gsquared-pcb`, reading the D1 database `gsquared-pcb-flags` through the `FLAGS` binding. Static files are served from Workers static assets.
- **Weather Data**: Open-Meteo forecast, archive and marine APIs.
- **Hosting**: Terraform in the infra repository provisions the database and attaches `pcb.gsquared.dev`.

## Data Notes

- Flag data is collected from the public Panama City Beach flag page by my [PCBFlagScraper](https://github.com/gsquared11/PCBFlagScraper).
- Charts and summaries are restricted to records on or after February 28, 2025 because earlier records were not collected consistently.
- Readings are taken every four hours (every two hours before February 28, 2025), so flag changes shorter than that are not captured. Some periods have no readings at all, such as July 10–14 and August 27 to September 10, 2026; nothing fills them in. Stretch lengths in "When a flag goes up" skip any stretch interrupted by a gap of more than 12 hours in the readings.
- Times are stored and served in UTC and displayed in Panama City Beach local time, as CST or CDT for each reading. A local day is 23 or 25 hours on daylight-saving days, and the two 1:30 AM readings of a fall-back night are shown as 1:30 AM CDT and 1:30 AM CST.
- Open-Meteo weather and marine values are model estimates. Marine data is useful for context, but it should not be used for navigation or safety-critical decisions.

## Local Development

You need Node.js 22.19 or later and npm. No Cloudflare account is needed: the Worker runs in the local `workerd` runtime with a local D1 database under `.wrangler/`.

```bash
npm install
npm run db:seed:local   # migrations plus about 4,350 synthetic readings
npm run dev
```

Then open <http://localhost:8787>. Weather comes from Open-Meteo live, so that part needs a network connection.

| Command | What it does |
| --- | --- |
| `npm test` | Vitest inside the Workers runtime against a migrated local D1, plus Node tests for the config, the frontend's time handling and the minified build |
| `npm run check` | Everything CI runs: typecheck, tests, a deploy dry run and an HTTP smoke test of `wrangler dev` |
| `npm run check:worker -- <URL>` | The HTTP smoke test against a deployed Worker. Add `--weather` to call Open-Meteo too. |
| `npm run types` | Regenerates `worker/worker-configuration.d.ts` after a `wrangler.jsonc` change |

`migrations/` owns the schema. `flag_data` keeps Azure's ids and stores `date_time` as UTC text such as `2025-03-09T08:00:00Z`, unique and checked by format. Change it with a new migration; never edit one that has been applied.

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

Every data response is cached in the data center under a data version (the newest reading and highest id), so a new reading invalidates it, and the table is read about once per new reading rather than once per visitor. Weather is cached for 10 minutes (forecast) or a day (archive). `/api/freshness` turns `stale` after 300 minutes without a reading.

## Design

The viewer shares gsquared.dev's design language, set out in the portfolio's `design.md`, on its own dark page:

- Outfit Variable, served from this site: `scripts/build-assets.mjs` copies it from `@fontsource-variable/outfit`. Text is 500, labels and buttons 700, h3 800 and headings 900, with no tightened letter-spacing.
- PCB Flags' tint on gsquared.dev, `#00bfff`, is the accent. Focus rings are 3px `#4a90e2` at a 3px offset.
- Corners are 8px. Buttons are at least 44px tall, with a bold 14px label, and lift 2px on hover.
- The logo and the flag-coloured days are blocks: 20% corners on the logo, and the portfolio's block shade on both. The title ends with a full stop, and the tab reads "<page> | g²".

`test/node/design.test.mjs` fails if one of these drifts. Change a shared value in both repositories.

## Deploying

Everything deployed is minified, at the owner's request: `scripts/build-assets.mjs` minifies the frontend (esbuild for JavaScript and CSS, html-minifier-terser for the page), and Wrangler minifies the Worker (`minify` in `wrangler.jsonc`). It also uploads the Worker's source maps (`upload_source_maps`), so errors in Workers logs point at the source; Cloudflare keeps them private and never serves them. `npm test` fails if either stops, and `scripts/check-worker.mjs` checks that what a deployment serves is minified. The rule (`scripts/minified.mjs`: no comments, no indented markup) is the portfolio's too.

[CI](.github/workflows/ci.yml) checks pull requests without deployment credentials. Each push to main that passes checks deploys the latest main commit to Cloudflare. To retry, run CI on main in Actions. Revert through a pull request to roll back code.

The GitHub environment `cloudflare-production` allows only the main branch. Set `CLOUDFLARE_ACCOUNT_ID` as an environment variable and `CLOUDFLARE_API_TOKEN` as an environment secret with Workers Scripts Edit on the target account. Only the publish step receives the token. Rotate it in the environment when needed.

After publishing, verify with `node scripts/check-worker.mjs https://pcb.gsquared.dev --weather`. The deploy job does not run schema migrations.

A new migration goes first, with a temporary Account > D1 > Edit token: `npm run db:migrate:production`. Apply it to the scraper's smoke-test database, `gsquared-pcb-flags-preview`, as well.

`node scripts/import-export.mjs <export.json> --after-id <highest id in D1>` checks an Azure export of `dbo.flag_data` and writes the rows above that id to `seed/import.sql`, for loading with `npx wrangler d1 execute FLAGS --env= --remote --file seed/import.sql`. Azure was retired on 2026-12-16; its final export of 4,265 readings is archived privately, and this is how to load it.

## Notes

- The frontend loads Luxon 3.7.2 and Chart.js 3.9.1 from a CDN, so it must be reachable by clients. The Outfit typeface is served from this site.
- The old Azure app and its `pcbflags.gsquared.dev` address were retired on 2026-12-16. Its code is at [3252ee0](https://github.com/gsquared11/PCBFlagVisualizer/tree/3252ee0).
