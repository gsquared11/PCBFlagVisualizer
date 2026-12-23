# Panama City Beach Flag Viewer

Panama City Beach, Florida, flies colored flags to warn swimmers about surf, currents and marine life. [Open the flag viewer](https://pcb.gsquared.dev) to see the latest recorded flag, wind and surf. Pick a day on the calendar to see how the flag changed, or open **Charts** to compare months.

![The viewer shows the latest flag and weather above a calendar colored by the flag recorded each day.](docs/screenshot.webp)

## How to read the calendar

Each day takes the color of the most serious flag recorded that day. If a square says **2 types**, select it to see both flags and when each was recorded. All times are local to Panama City Beach.

The [scraper](https://github.com/gsquared11/PCBFlagScraper) checks the flag every four hours. Changes between checks can be missed. If the latest reading is more than five hours old, the page says so. The calendar and charts start on February 28, 2025, and gaps stay blank. [Open-Meteo](https://open-meteo.com/) provides the weather and surf estimates.

> This is an independent project. For current conditions, follow posted flags and lifeguards at the beach.

## Run it on your computer

With [Node.js](https://nodejs.org/) 24 and npm installed, run these commands from the project folder. On Windows, use [WSL](https://learn.microsoft.com/windows/wsl/).

```sh
npm ci
npm run db:seed:local
npm run dev
```

Open <http://localhost:8787>. The seed command replaces local readings with sample data. To keep existing readings, use `npm run db:migrate:local` instead.

## Explore the data

[Read the API guide](docs/api.md) to get the readings as JSON. For local tests and code changes, see [contributing](docs/maintaining.md).
