# Contributing to the viewer

See [SERVICE.md](../SERVICE.md) for ownership and verification. Follow the [local setup](../README.md#run-it-on-your-computer) to run the viewer with sample data. A Cloudflare account is optional for local development. Chart.js and Luxon load from a CDN, and weather requests need an internet connection.

## Check your changes

Run `npm run check` to check types, run the tests and try the built site locally. Leave port 8788 free for the smoke test.

- **Calendar.** Check a day with multiple readings, a gap and a daylight-saving change. [Date helpers](../src/js/dates.js) convert local day boundaries to UTC.
- **Current flag.** Check a recent reading and an outdated one. Sample readings go out of date within five hours of seeding, so seed again to see a current flag.
- **Red flag chances.** [The model](../src/js/red-flag.js) learns in the browser from every day on record. Sample flags are random, so local chances mean little. After changing the model, run `npm run backtest`, which tests it on live flag history and archived surf forecasts. Update the accuracy figures in the README and About tab, and the forecast error it reports, if they move.
- **Interface.** Check keyboard navigation and phone layouts. The [design tests](../test/node/design.test.mjs) cover the font, accent color, focus ring, corners and tab icons.
- **API.** Update [the route guide](api.md) and [OpenAPI description](../openapi.json) together. Run `npm test` to check the contract. Tests read literal routes and query keys from the Worker TypeScript project. Check computed routes separately.
- **Schema.** Add a [migration](../migrations/) and run `npm run db:migrate:local`. Keep timestamps unique. With both repositories side by side, run the scraper tests against these migrations and refresh the [standalone test schema](https://github.com/gsquared11/PCBFlagScraper/tree/main/test/schema).
