# PCB Flag Data Visualizer

[pcb.gsquared.dev](https://pcb.gsquared.dev) shows the latest recorded Panama City Beach warning flag, weather and surf. Browse the calendar by day, compare patterns in the charts or inspect individual readings.

![Flag, weather and monthly calendar in the viewer](docs/screenshot.webp)

> This independent project samples beach conditions. Follow posted flags and lifeguards at the beach.

## Reading the charts

The [scraper](https://github.com/gsquared11/PCBFlagScraper) checks the flag every four hours. Changes between checks can be missed. Charts start on February 28, 2025 and leave missing readings blank.

- Each calendar day shows its most severe recorded flag in Panama City Beach time (CST or CDT).
- The monthly hazard index averages the severity of individual readings on a 0–7 scale.
- [Open-Meteo](https://open-meteo.com/) supplies weather and surf estimates.

## Run it on your computer

Use [Node.js](https://nodejs.org/) 22.19 or later in the 22 line, 24, or 26 and later. Local development works without a Cloudflare account.

```sh
npm ci
npm run db:seed:local
npm run dev
```

Seeding replaces local readings with sample data. To keep existing readings, use `npm run db:migrate:local` instead. Open <http://localhost:8787>. Chart.js and Luxon load from a CDN.

## Development

Run `npm run check` before opening a PR. See [maintenance](docs/maintaining.md) for deployments and migrations, [API notes](docs/api.md) for time and caching, and [openapi.json](openapi.json) for the full contract.
