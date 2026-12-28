// Measures the red and double red chances the page shows against what happened.
//
//   npm run backtest
//
// For each day since Open-Meteo began archiving old wave forecasts, this trains
// src/js/red-flag.js on the days before that month, gives it the surf forecast
// issued one to five days earlier, and compares its answer with the flag that
// flew. It reads public data only: the live flag history and Open-Meteo.
import * as luxon from 'luxon';

globalThis.window = { luxon };
const { withBeachTime } = await import('../src/js/dates.js');
const { FORECAST_BIAS, FORECAST_ERROR, chainChances, nextDay, redLevel, settledFlags, trainRedFlagModel } = await import('../src/js/red-flag.js');

const LEADS = [1, 2, 3, 4, 5];
const SITE = 'https://pcb.gsquared.dev';

async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
}

const flags = settledFlags(withBeachTime(await getJson(`${SITE}/api/flag-history`)));
const dates = [...flags.keys()];

// The same place, hours and daily maximum as /api/surf (worker/weather.ts).
const marine = new URL('https://marine-api.open-meteo.com/v1/marine');
marine.search = new URLSearchParams({
  latitude: '30.1766',
  longitude: '-85.8055',
  start_date: dates[0],
  end_date: dates.at(-1),
  timezone: 'GMT',
  timeformat: 'unixtime',
  hourly: ['wave_height', ...LEADS.map((lead) => `wave_height_previous_day${lead}`)].join(','),
});
const { hourly } = await getJson(marine);

function dailyHighest(series) {
  const days = new Map();
  hourly.time.forEach((time, index) => {
    const hour = new Date(time * 1000).getUTCHours();
    if (hour < 13 || hour > 22 || series[index] === null) return;
    const date = new Date(time * 1000).toISOString().slice(0, 10);
    days.set(date, Math.max(days.get(date) ?? 0, series[index] * 3.28084));
  });
  return days;
}

const surf = dailyHighest(hourly.wave_height);
const forecasts = LEADS.map((lead) => dailyHighest(hourly[`wave_height_previous_day${lead}`]));

const mean = (values) => values.reduce((total, value) => total + value, 0) / values.length;
const percent = (value) => `${(value * 100).toFixed(0)}%`;

for (const lead of LEADS) {
  const errors = [...forecasts[lead - 1]].filter(([date]) => surf.has(date))
    .map(([date, feet]) => Math.log(Math.max(feet, 0.2)) - Math.log(Math.max(surf.get(date), 0.2)));
  const bias = mean(errors);
  const error = Math.sqrt(mean(errors.map((value) => (value - bias) ** 2)));
  console.log(`Surf ${lead} days ahead, in log height: error ${error.toFixed(2)} (page uses ${FORECAST_ERROR[lead]})` +
    `, bias ${bias.toFixed(2)} (page uses ${FORECAST_BIAS[lead]})`);
}

const models = new Map();
const results = LEADS.map(() => []);
for (const date of dates) {
  LEADS.forEach((lead, index) => {
    const from = nextDay(date, -lead);
    const days = LEADS.slice(0, lead).map((daysAhead) => ({ feet: forecasts[daysAhead - 1].get(nextDay(from, daysAhead)), daysAhead }));
    if (!flags.has(from) || days.some((day) => day.feet === undefined)) return;
    // Trained only on days before the forecast was made.
    const before = nextDay(`${date.slice(0, 7)}-01`, 1 - lead);
    if (!models.has(before)) models.set(before, trainRedFlagModel(flags, surf, before));
    const now = redLevel(flags.get(from));
    results[index].push({ date, now, level: redLevel(flags.get(date)), ...chainChances(models.get(before), now, days).at(-1) });
  });
}

function report(name, key, level, lead, days) {
  const rows = days.filter((day) => day[key] !== null)
    .map((day) => ({ chance: day[key], flew: day.level >= level, stayed: (day.now >= level) === (day.level >= level) }));
  const said = rows.filter((row) => row.chance >= 0.5);
  const flew = rows.filter((row) => row.flew);
  const rate = flew.length / rows.length;
  const brier = mean(rows.map((row) => (row.chance - Number(row.flew)) ** 2));

  console.log(`\n${name}, ${lead} days ahead, ${rows.length} days from ${days[0].date} to ${days.at(-1).date}`);
  console.log(`  right ${percent(mean(rows.map((row) => (row.chance >= 0.5) === row.flew)))}` +
    `, same as now ${percent(mean(rows.map((row) => row.stayed)))}, never ${percent(1 - rate)}`);
  console.log(`  gave ${said.filter((row) => row.flew).length} of ${flew.length} days 50% or more, and ${said.filter((row) => !row.flew).length} it didn't fly on`);
  console.log(`  expected ${rows.reduce((total, row) => total + row.chance, 0).toFixed(0)} days in all` +
    `, Brier score ${brier.toFixed(3)}, ${percent(1 - brier / (rate * (1 - rate)))} better than always giving the average`);
  for (const [low, high] of [[0, 0.05], [0.05, 0.2], [0.2, 0.4], [0.4, 0.6], [0.6, 0.8], [0.8, 0.95], [0.95, 1.01]]) {
    const band = rows.filter((row) => row.chance >= low && row.chance < high);
    if (band.length) console.log(`  said ${percent(mean(band.map((row) => row.chance))).padStart(4)}: flew on ${percent(mean(band.map((row) => row.flew)))} of ${band.length} days`);
  }
}

LEADS.forEach((lead, index) => report('Red or double red', 'red', 1, lead, results[index]));
LEADS.forEach((lead, index) => report('Double red', 'doubleRed', 2, lead, results[index]));
