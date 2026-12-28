# Panama City Beach Flag Viewer

Panama City Beach, Florida, flies colored flags to warn swimmers about surf, currents and marine life. [Open the flag viewer](https://pcb.gsquared.dev) to see the latest recorded flag, wind and surf, and the chance of a red flag over the next five days. Pick a day on the calendar to see how the flag changed, or open **Charts** to see how flags follow the surf.

![A yellow flag flies over the Gulf beside its name, hazard, wind, surf and rain. Below, a calendar shows the flag recorded each day and the chance of a red flag on the days ahead.](docs/screenshot.webp)

## How to read the calendar

Each day takes the color of the most serious flag recorded that day. If the flag changed, a strip shows each flag in order. Days ahead show the estimated chance of a red flag, and of double red when it is 5% or more. Select a day to see its flags, surf and wind by the hour. All times are local to Panama City Beach.

The view at the top follows the sun over the beach right now, and its flag moves with the wind. It isn’t a camera, and it doesn’t show clouds, rain or surf.

The [scraper](https://github.com/gsquared11/PCBFlagScraper) checks the flag every four hours. Changes between checks can be missed. If the latest reading is more than five hours old, the page says so. The calendar and charts start on February 28, 2025, and gaps stay blank. [Open-Meteo](https://open-meteo.com/) provides the weather and surf estimates.

## How the chances work

The flag mostly follows the surf. The viewer compares the surf forecast and the latest flag with every day on record to estimate the chance of a red or double red flag. Tested on surf forecasts from November 2025 to December 2026, it called red or not red correctly 93% of the time one day ahead and 84% five days ahead. Expecting no red flag every day would have been right 71% of the time.

Double red gets its own chance, shown on the calendar from 5%. It is rarer and harder to call. In the same test, its chance one day ahead was 50% or more on 9 of the 20 days it flew and on 3 it didn’t. Run `npm run backtest` to repeat the test.

The chances don’t cover purple flags, which warn of marine life.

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
