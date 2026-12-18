# Maintaining the viewer

The Worker is `gsquared-pcb`. It serves the [frontend](../src/) at [pcb.gsquared.dev](https://pcb.gsquared.dev) and reads the D1 database `gsquared-pcb-flags` through `FLAGS`. Terraform owns the database and hostname.

## Build and deploy

- [Local setup](../README.md#run-it-on-your-computer) uses Wrangler. Run `npm run types` after binding changes. The [design tests](../test/node/design.test.mjs) cover typography, colors and controls.
- [CI](../.github/workflows/ci.yml) runs `npm run check` for type checks, tests, minification checks, a deploy dry run and a local smoke test on port 8788.
- The latest passing main commit deploys through the main-only `cloudflare-production` environment with `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Verify with `npm run check:worker -- https://pcb.gsquared.dev --weather`. Retry CI on main or revert code through a PR.

## Database changes

Deployment and rollback leave the schema untouched. Add a [migration](../migrations/) and test it locally against both Workers and the [scraper test schema](https://github.com/gsquared11/PCBFlagScraper/tree/main/test/schema). Keep `date_time` unique and in UTC to whole seconds.

Confirm the selected database, a recoverable backup and owner approval. Apply compatible additions with `npm run db:migrate:production` using temporary D1 Edit access and `CLOUDFLARE_ACCOUNT_ID` before deploying code that requires them.

## Recovering missing readings

Rehearse with an isolated database. Keep exports outside Git. For missing rows after the highest stored ID, use `node scripts/import-export.mjs <export.json> --after-id <highest-id>`. Without a cutoff the local import can replace rows.

Inspect `seed/import.sql` before an approved load. The cutoff misses gaps below that ID. Check row counts, timestamps, [freshness](api.md#reading-freshness-and-errors) and the next scheduled reading.
