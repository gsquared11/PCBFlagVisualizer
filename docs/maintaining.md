# Maintaining the site

Notes for whoever changes or deploys the viewer. The [README](../README.md) covers what it is and how to run it.

## Layout

- `src/`: the frontend, HTML, CSS and JavaScript ES modules. `src/js/dates.js` turns Panama City Beach days and months into UTC ranges.
- `worker/`: the API, a Cloudflare Worker in TypeScript named `gsquared-pcb`. It reads the D1 database `gsquared-pcb-flags` through the `FLAGS` binding, and serves the frontend as Workers static assets.
- `migrations/`: the database schema.
- `openapi.json`: the API contract. Change it with the routes; see [The API](api.md).
- A separate, private infrastructure repository provisions the database with Terraform and attaches `pcb.gsquared.dev`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the site at <http://localhost:8787> in the local `workerd` runtime, with a local D1 database under `.wrangler/` |
| `npm run build` | Builds the frontend into `dist-cloudflare/`, minified. `npm run dev`, `npm test` and deploys run it themselves |
| `npm run db:migrate:local` | Applies new migrations to the local D1 database without reseeding it |
| `npm run db:seed:local` | Applies migrations and replaces local readings with synthetic data |
| `npm test` | Vitest inside the Workers runtime against a migrated local D1, including the `openapi.json` contract test, plus Node tests for the config, the frontend's time handling, the design rules, the minified build, and that `openapi.json` lists exactly the routes and query parameters the Worker reads and the routes in the `docs/api.md` table |
| `npm run check` | Runs type checks, tests, a deploy dry run and a local HTTP smoke test on port 8788 |
| `npm run check:worker -- <URL>` | The HTTP smoke test against a deployed Worker. Add `--weather` to call Open-Meteo too. |
| `npm run types` | Regenerates `worker/worker-configuration.d.ts` after a `wrangler.jsonc` change |

## The database

`migrations/` owns the schema. `flag_data` keeps Azure's ids and stores `date_time` as UTC text such as `2025-03-09T08:00:00Z`, unique and checked by format. Change it with a new migration; never edit one that has been applied.

## The data

- Flag readings come from [PCBFlagScraper](https://github.com/gsquared11/PCBFlagScraper).
- Charts and summaries use only records on or after February 28, 2025, because earlier records were not collected consistently.
- Readings are every four hours, and were every two hours before February 28, 2025.
- Gaps in the readings stay empty. Stretch lengths in "When a flag goes up" skip any stretch interrupted by a gap of more than 12 hours.

## Design

The viewer shares gsquared.dev's design language, on its own dark page:

- Outfit Variable, served from this site: `scripts/build-assets.mjs` copies it from `@fontsource-variable/outfit`. Text is 500, labels and buttons 700, h3 800 and headings 900, with no tightened letter-spacing.
- PCB Flags' tint on gsquared.dev, `#00bfff`, is the accent. Focus rings are 3px `#4a90e2` at a 3px offset.
- Corners are 8px. Buttons are at least 44px tall, with a bold 14px label, and lift 2px on hover.
- The logo and the flag-coloured days are blocks: 20% corners on the logo, and the portfolio's block shade on both. The title ends with a full stop, and the tab reads "<page> | g²".

`test/node/design.test.mjs` checks the font, the body weight, the accent, the focus ring, the corners, the block shade, the logo's corners and the tab title. A shared value changes in both the viewer and the portfolio.

## Deploying

[CI](../.github/workflows/ci.yml) checks pull requests without deployment credentials. Each push to `main` that passes checks deploys the latest `main` commit to Cloudflare. To retry, run CI on `main` in Actions. To roll back code, revert through a pull request.

The GitHub environment `cloudflare-production` allows only the `main` branch. Set `CLOUDFLARE_ACCOUNT_ID` as an environment variable and `CLOUDFLARE_API_TOKEN` as an environment secret: an account API token with Workers Editor on the target account. Only the publish step receives the token. Rotate it in the environment when needed.

After publishing, verify with `node scripts/check-worker.mjs https://pcb.gsquared.dev --weather`.

The deploy job does not run migrations. Test a new migration locally and check compatibility with both Workers and the scraper's test schema. Confirm a recoverable backup and approval for the selected database before running `npm run db:migrate:production` with a temporary D1 Edit token and `CLOUDFLARE_ACCOUNT_ID`. Apply compatible additions before releasing dependent code. Reverting a Worker leaves D1 unchanged.

### Minified builds

Everything deployed is minified. `scripts/build-assets.mjs` minifies the frontend (esbuild for JavaScript and CSS, html-minifier-terser for the page), and Wrangler minifies the Worker (`minify` in `wrangler.jsonc`). Wrangler also uploads the Worker's source maps (`upload_source_maps`), so errors in Workers logs point at the source; Cloudflare keeps them private and never serves them. `npm test` fails if either stops, and `scripts/check-worker.mjs` checks that what a deployment serves is minified. The rule in `scripts/minified.mjs` (no comments, no indented markup) is the portfolio's too.

### Recovering missing readings

For an approved recovery, [the import helper](../scripts/import-export.mjs) accepts a JSON array in the original export format. Keep data files outside Git. Rehearse in an isolated local database first. The helper's local mode without an ID cutoff replaces local rows.

To prepare a missing tail, run `node scripts/import-export.mjs <export.json> --after-id <highest-id>`. Inspect the ignored `seed/import.sql` and reconcile counts and timestamps before loading anything. This cutoff skips gaps below the highest ID. The inserts reject duplicates. Verify [freshness](api.md#reading-freshness-and-errors) and the next scheduled reading after recovery.

## Browser dependencies

The page loads Luxon and Chart.js from jsDelivr. Check their pinned URLs in [index.html](../src/index.html) when updating dependencies. The site serves Outfit locally.
