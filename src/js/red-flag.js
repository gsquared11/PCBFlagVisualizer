// The chance of a red or double red flag on the days ahead.
//
// Two things predict a day's flag: how high the surf is, and whether red was already
// flying the day before. A logistic regression learns both from every day on record, then
// each day's chance feeds the next. scripts/backtest.mjs measures how often it is right.
import { BEACH_TIME_ZONE } from "./config.js";
import { DateTime, todayAtBeach } from "./dates.js";
import { FLAGS, getFlagMeta } from "./flags.js";
import { sum } from "./format.js";

// Flags change in the morning or around midday, and the 2 or 3 PM reading shows the result.
const SETTLED_BY = "14:00";
const MIN_TRAINING_DAYS = 60;
const DAYS_SHOWN = 5;

// Surf forecasts miss by more each day ahead, and run low. Both are measured in log height
// by scripts/backtest.mjs, from today to five days ahead.
export const FORECAST_ERROR = [0, 0.1, 0.18, 0.24, 0.3, 0.35];
export const FORECAST_BIAS = [0, -0.01, -0.07, -0.1, -0.12, -0.12];

export const isRed = (flag) => flag.severity >= FLAGS["red flag"].severity;

export function nextDay(date, days = 1) {
  return DateTime.fromISO(date, { zone: BEACH_TIME_ZONE }).plus({ days }).toISODate();
}

/** The flag each day ended on, by date. Days without an afternoon reading are left out. */
export function settledFlags(history = []) {
  const flags = new Map();
  history.forEach((entry) => {
    if (entry.time >= SETTLED_BY) flags.set(entry.date, getFlagMeta(entry.flag_type));
  });
  return flags;
}

/** Each day's surf in feet, by date. */
export const surfByDate = (days = []) => new Map(days.map((day) => [day.date, day.wave_height_ft]));

// Heights are compared as ratios: 1 to 2 ft matters as much as 2 to 4 ft.
const logHeight = (feet) => Math.log(Math.max(feet, 0.2));
const sigmoid = (value) => 1 / (1 + Math.exp(-value));

/** Learns from the days before `before`, or returns null when there are too few. */
export function trainRedFlagModel(flags, surf, before = "9999") {
  const rows = [];
  flags.forEach((flag, date) => {
    const yesterday = flags.get(nextDay(date, -1));
    if (date < before && yesterday && surf.has(date)) {
      rows.push({ inputs: [1, logHeight(surf.get(date)), Number(isRed(yesterday))], red: Number(isRed(flag)) });
    }
  });

  const reds = sum(rows.map((row) => row.red));
  if (rows.length < MIN_TRAINING_DAYS || !reds || reds === rows.length) return null;
  return fitLogistic(rows);
}

// Newton's method. The small penalty keeps the weights finite if surf ever splits the days perfectly.
function fitLogistic(rows, penalty = 0.01) {
  const weights = [0, 0, 0];

  for (let step = 0; step < 30; step += 1) {
    const slope = weights.map((weight) => -penalty * weight);
    const curve = weights.map((_, i) => weights.map((__, j) => (i === j ? penalty : 0)));

    rows.forEach(({ inputs, red }) => {
      const chance = sigmoid(sum(inputs.map((input, i) => input * weights[i])));
      inputs.forEach((input, i) => {
        slope[i] += input * (red - chance);
        inputs.forEach((other, j) => { curve[i][j] += input * other * chance * (1 - chance); });
      });
    });

    const change = solve(curve, slope);
    change.forEach((value, i) => { weights[i] += value; });
    if (Math.max(...change.map(Math.abs)) < 1e-8) break;
  }

  return weights;
}

// Gaussian elimination. The matrix is always positive definite here, so no pivoting is needed.
function solve(matrix, values) {
  const rows = matrix.map((row, i) => [...row, values[i]]);
  rows.forEach((pivot, i) => {
    rows.forEach((row, j) => {
      if (i === j) return;
      const factor = row[i] / pivot[i];
      row.forEach((_, k) => { row[k] -= factor * pivot[k]; });
    });
  });
  return rows.map((row, i) => row[values.length] / row[i]);
}

function chanceOfRed([base, perHeight, ifRed], feet, wasRed, daysAhead) {
  const lead = Math.min(daysAhead, FORECAST_ERROR.length - 1);
  const score = base + perHeight * (logHeight(feet) - FORECAST_BIAS[lead]) + (wasRed ? ifRed : 0);
  // Averages over the likely surf heights around the forecast (MacKay's approximation).
  const spread = perHeight * FORECAST_ERROR[lead];
  return sigmoid(score / Math.sqrt(1 + (Math.PI * spread ** 2) / 8));
}

/** Carries the chance forward: [{ feet, daysAhead }] in order, starting from the flag flying now. */
export function chainChances(weights, startsRed, days) {
  let chance = Number(startsRed);
  return days.map(({ feet, daysAhead }) => {
    chance = chance * chanceOfRed(weights, feet, true, daysAhead) + (1 - chance) * chanceOfRed(weights, feet, false, daysAhead);
    return chance;
  });
}

/**
 * The next five days whose flag isn't settled yet: { date, feet, chance }. Today is one
 * of them until its afternoon reading. Empty without enough history or surf.
 */
export function redFlagOutlook(history, surfDays, today = todayAtBeach()) {
  const flags = settledFlags(history);
  const surf = surfByDate(surfDays);
  const weights = trainRedFlagModel(flags, surf);
  const lastSettled = [...flags.keys()].at(-1);
  if (!weights || !lastSettled) return [];

  // After an outage this starts in the past and works forward to today.
  const days = [];
  const first = flags.has(today) ? nextDay(today) : today;
  for (let date = nextDay(lastSettled); date < nextDay(first, DAYS_SHOWN) && surf.has(date); date = nextDay(date)) {
    const daysAhead = DateTime.fromISO(date).diff(DateTime.fromISO(today), "days").days;
    days.push({ date, feet: surf.get(date), daysAhead: Math.max(0, Math.round(daysAhead)) });
  }

  const chances = chainChances(weights, isRed(getFlagMeta(history.at(-1).flag_type)), days);
  return days
    .map(({ date, feet }, index) => ({ date, feet, chance: chances[index] }))
    .filter((day) => day.date >= first);
}

const SURF_BANDS = [0, 1, 1.5, 2, 2.5, 3, 4, Infinity];

/** Days by surf height, counted by the flag they ended on. Purple is left aside: marine life, not surf. */
export function flagsBySurf(history, surfDays) {
  const surf = surfByDate(surfDays);
  const bands = SURF_BANDS.slice(0, -1).map((from, index) => ({
    from, to: SURF_BANDS[index + 1], total: 0, yellow: 0, red: 0, doubleRed: 0,
  }));

  settledFlags(history).forEach((flag, date) => {
    const feet = surf.get(date);
    const band = feet == null ? null : bands.find(({ to }) => feet < to);
    if (!band || flag.severity < FLAGS["yellow flag"].severity) return;
    band.total += 1;
    if (flag.severity >= FLAGS["double red flag"].severity) band.doubleRed += 1;
    else if (isRed(flag)) band.red += 1;
    else band.yellow += 1;
  });

  return bands;
}
