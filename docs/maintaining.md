# Contributing to the viewer

See [SERVICE.md](../SERVICE.md) for ownership and verification. Follow the [local setup](../README.md#run-it-on-your-computer) to run the viewer with sample data. A Cloudflare account is optional for local development. Weather requests need an internet connection.

## Check your changes

Run `npm run check` to check types, run the tests and try the built site locally. Leave port 8788 free for the smoke test.

- **Calendar.** Check a day with multiple readings, a gap and a daylight-saving change. [Date helpers](../src/js/dates.js) convert local day boundaries to UTC.
- **Current flag.** Check a recent reading and an outdated one. Sample readings go out of date within five hours of seeding, so seed again to see a current flag.
- **Scene.** [The scene](../src/js/scene.js) draws the beach and flag with WebGL 2 for the sun’s current position. Check it at noon, sunset and night by changing your computer’s clock. White text on it needs a contrast of 4.5:1 at every hour. Also check it with reduced motion, which shows a still picture, and with WebGL off, which shows a plain flag.
- **Red flag chances.** [The model](../src/js/red-flag.js) learns in the browser from every day on record. Sample flags are random, so local chances mean little. After changing the model, run `npm run backtest`, which tests it on live flag history and archived surf forecasts. Update the accuracy figures in the README and About tab, and the forecast error it reports, if they move.
- **Interface.** Check keyboard navigation and phone layouts. The [design tests](../test/node/design.test.mjs) cover the font, accent and flag colors, focus ring, corners and tab icons.
- **Privacy.** The site’s own files load nothing from other websites, which [a test](../test/node/assets.test.mjs) checks. If the site starts to collect something, [the privacy page](https://gsquared.dev/privacy/) has to say so first.
- **API.** Update [the route guide](api.md) and [OpenAPI description](../openapi.json) together. Run `npm test` to check the contract. Tests read literal routes and query keys from the Worker TypeScript project. Check computed routes separately.
- **Schema.** Add a [migration](../migrations/) and run `npm run db:migrate:local`. Keep timestamps unique. With both repositories side by side, run the scraper tests against these migrations and refresh the [standalone test schema](https://github.com/gsquared11/PCBFlagScraper/tree/main/test/schema).
