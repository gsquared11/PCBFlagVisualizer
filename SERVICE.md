# Flag viewer

## Service record

The [viewer](README.md) presents recorded beach flags, weather estimates and the chance of a red flag. It owns [database migrations](migrations/). The [scraper](https://github.com/gsquared11/PCBFlagScraper) supplies readings every four hours. Preserve the beach safety notice and distinguish missing readings and estimates from recorded flags.

## Development checks

Follow [AGENTS.md](AGENTS.md), the [local setup](README.md#run-it-on-your-computer) and the [contributing guide](docs/maintaining.md). Run `npm run check`. Keep the [API guide](docs/api.md) and [OpenAPI](openapi.json) aligned. Test schema changes against both projects and refresh the scraper’s local fixture.

## Release and recovery

Merging to `main` builds and tests a release. The owner then approves it. After it’s live, verify the [live viewer](https://pcb.gsquared.dev), [freshness](https://pcb.gsquared.dev/api/freshness) and affected routes. Revert code through a reviewed PR and release that. Handle schema and data recovery separately. Keep operational access and recovery details private.
