# PCB Flag Data Visualizer

See which beach warning flag is flying at Panama City Beach, Florida, and how the flags have changed since February 2025.

**Live site: [pcb.gsquared.dev](https://pcb.gsquared.dev)**

![The site showing a Double Red Flag beside the current wind, gusts, surf and rain, above a December 2026 calendar of red and yellow days](docs/screenshot.webp)

Panama City Beach flies colored flags to warn swimmers about the water. A companion project, [PCBFlagScraper](https://github.com/gsquared11/PCBFlagScraper), reads the official flag every four hours, and this site turns those readings into a calendar and charts.

> This is a personal project. It isn't affiliated with Panama City Beach and isn't a safety service: always follow the flags and lifeguards at the beach.

## What you can do

- **See the current flag**, with the wind, gusts, surf and rain right now. The flag on the page waves harder in a stronger wind.
- **Browse the calendar** month by month. Each day takes the color of its most serious flag. Pick a day to see all its readings, with that day's weather and surf.
- **Explore the charts:**
  - every day on record as one colored square (press *Play history* to watch it fill in);
  - the flag mix for each month of the year, and a monthly hazard index;
  - how long each flag usually stays up, and what replaces it;
  - the average hazard by weekday and time of day;
  - counts for the last three months and for all time.
- **Read the raw data**, if you like the cold, hard facts.

## The flags

The readings contain five flags:

| Flag | Meaning |
| --- | --- |
| Yellow | Medium hazard: moderate surf or currents. |
| Yellow over Purple | Medium hazard, and dangerous marine life. |
| Red | High hazard: strong surf or currents. |
| Red over Purple | High hazard, and dangerous marine life. |
| Double Red | The water is closed to the public. |

The site gives each flag a severity from 0 to 7, and a month's hazard index is the average severity of its readings.

## About the data

- Readings start on February 28, 2025, when collection became consistent.
- They're taken every four hours, so a flag that goes up and comes down between two readings is missed.
- A few stretches have no readings at all, such as July 10–14 and August 27 to September 10, 2026. Nothing is filled in for them.
- Times are shown in Panama City Beach time, CST or CDT.
- Weather and surf come from [Open-Meteo](https://open-meteo.com/). They're model estimates, not measurements, so don't use them for navigation or safety decisions.

## Run it on your computer

You'll need [Node.js](https://nodejs.org/) 22.19 or later in the 22 line, 24, or 26 and later. You don't need a Cloudflare account: the site runs locally with made-up sample readings.

```bash
npm ci
npm run db:seed:local   # replaces local readings with synthetic data
npm run dev
```

Then open <http://localhost:8787>. To keep existing local readings, use `npm run db:migrate:local` instead of reseeding. The browser loads chart and date libraries from a CDN. Live weather needs Open-Meteo access.

Before opening a pull request, run `npm run check`. It runs the same type checks, tests and smoke test as CI.

## How it's built

- **The page** is plain HTML, CSS and JavaScript, with [Chart.js](https://www.chartjs.org/) for the charts and [Luxon](https://moment.github.io/luxon/) for dates. It shares its look with [gsquared.dev](https://gsquared.dev).
- **The API** is a small [Cloudflare Worker](https://developers.cloudflare.com/workers/) written in TypeScript. It reads the flag readings from a [Cloudflare D1](https://developers.cloudflare.com/d1/) database and fetches weather from Open-Meteo.
- **Deploys** run automatically after checks pass on the latest `main` commit. Database migrations are a separate release step.

## More detail

- [The API](docs/api.md): its routes, time handling, freshness, errors and caching.
- [openapi.json](openapi.json): the OpenAPI 3.1 contract for every route, which `npm test` checks against the Worker.
- [Maintaining the site](docs/maintaining.md): commands, the database, design rules, deploying and other notes.
