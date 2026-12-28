// The chance of a red or double red flag on the days ahead, and of double red alone.
//
// Two things predict a day's flag: how high the surf is, and whether red or double red was
// already flying the day before. A logistic regression for each chance learns both from every
// day on record, then each day's chances feed the next. scripts/backtest.mjs measures how
// often they are right.
import { BEACH_TIME_ZONE } from "./config.js";
import { DateTime, todayAtBeach } from "./dates.js";
import { FLAGS, getFlagMeta } from "./flags.js";
import { sum } from "./format.js";

// Flags change in the morning or around midday, and the 2 or 3 PM reading shows the result.
const SETTLED_BY = "14:00";
const MIN_TRAINING_DAYS = 60;
const MIN_DOUBLE_RED_DAYS = 19; // The fewest the backtest learned from
const DAYS_SHOWN = 5;

// Surf forecasts miss by more each day ahead, and run low on calm days. Both are measured in log
// height by scripts/backtest.mjs, from today to five days ahead. Forecasts of the high surf that
// brings double red don't run low, so its chance leaves the bias alone.
export const FORECAST_ERROR = [0, 0.1, 0.18, 0.24, 0.3, 0.35];
export const FORECAST_BIAS = [0, -0.01, -0.07, -0.1, -0.12, -0.12];

export const isRed = (flag) => flag.severity >= FLAGS["red flag"].severity;
export const isDoubleRed = (flag) => flag.severity >= FLAGS["double red flag"].severity;
/** 0 below red, 1 for red and 2 for double red. */
export const redLevel = (flag) => Number(isRed(flag)) + Number(isDoubleRed(flag));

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

// What each chance is worked out from: the surf, and the level that flew the day before.
const redInputs = (height, before) => [1, height, Number(before >= 1)];
const doubleRedInputs = (height, before) => [...redInputs(height, before), Number(before >= 2)];

/**
 * Learns from the days before `before`: { red, doubleRed }. Null when there are too few days, and
 * without `doubleRed` when it has flown on too few.
 */
export function trainRedFlagModel(flags, surf, before = "9999") {
  const days = [];
  flags.forEach((flag, date) => {
    const yesterday = flags.get(nextDay(date, -1));
    if (date < before && yesterday && surf.has(date)) {
      days.push({ height: logHeight(surf.get(date)), before: redLevel(yesterday), level: redLevel(flag) });
    }
  });

  const reds = days.filter((day) => day.level >= 1).length;
  if (days.length < MIN_TRAINING_DAYS || !reds || reds === days.length) return null;
  const fit = (inputs, level) => fitLogistic(days.map((day) => ({ inputs: inputs(day.height, day.before), hit: Number(day.level >= level) })));
  const enough = days.filter((day) => day.level === 2).length >= MIN_DOUBLE_RED_DAYS;
  return { red: fit(redInputs, 1), doubleRed: enough ? fit(doubleRedInputs, 2) : null };
}

// Newton's method. The small penalty keeps the weights finite if surf ever splits the days perfectly.
function fitLogistic(rows, penalty = 0.01) {
  const weights = rows[0].inputs.map(() => 0);

  for (let step = 0; step < 30; step += 1) {
    const slope = weights.map((weight) => -penalty * weight);
    const curve = weights.map((_, i) => weights.map((__, j) => (i === j ? penalty : 0)));

    rows.forEach(({ inputs, hit }) => {
      const chance = sigmoid(sum(inputs.map((input, i) => input * weights[i])));
      inputs.forEach((input, i) => {
        slope[i] += input * (hit - chance);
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

function chanceOf(weights, inputs, daysAhead) {
  const score = sum(inputs.map((input, i) => input * weights[i]));
  // Averages over the likely surf heights around the forecast (MacKay's approximation).
  const spread = weights[1] * FORECAST_ERROR[daysAhead];
  return sigmoid(score / Math.sqrt(1 + (Math.PI * spread ** 2) / 8));
}

/**
 * Carries the chances forward: [{ feet, daysAhead }] in order, starting from the level flying now.
 * Each day gets { red, doubleRed }, where red includes double red. doubleRed is null if the model
 * has none.
 */
export function chainChances(model, level, days) {
  let levels = [0, 1, 2].map((each) => Number(each === level)); // The chance of each level
  return days.map(({ feet, daysAhead }) => {
    const lead = Math.min(daysAhead, FORECAST_ERROR.length - 1);
    const next = [0, 0, 0];
    levels.forEach((weight, before) => {
      const red = chanceOf(model.red, redInputs(logHeight(feet) - FORECAST_BIAS[lead], before), lead);
      const doubleRed = model.doubleRed
        ? Math.min(red, chanceOf(model.doubleRed, doubleRedInputs(logHeight(feet), before), lead))
        : 0;
      next[0] += weight * (1 - red);
      next[1] += weight * (red - doubleRed);
      next[2] += weight * doubleRed;
    });
    levels = next;
    return { red: next[1] + next[2], doubleRed: model.doubleRed ? next[2] : null };
  });
}

/**
 * The next five days whose flag isn't settled yet: { date, feet, red, doubleRed }.
 * Today is one of them until its afternoon reading. Empty without enough history or surf.
 */
export function redFlagOutlook(history, surfDays, today = todayAtBeach()) {
  const flags = settledFlags(history);
  const surf = surfByDate(surfDays);
  const model = trainRedFlagModel(flags, surf);
  const lastSettled = [...flags.keys()].at(-1);
  if (!model || !lastSettled) return [];

  // After an outage this starts in the past and works forward to today.
  const days = [];
  const first = flags.has(today) ? nextDay(today) : today;
  for (let date = nextDay(lastSettled); date < nextDay(first, DAYS_SHOWN) && surf.has(date); date = nextDay(date)) {
    const daysAhead = DateTime.fromISO(date).diff(DateTime.fromISO(today), "days").days;
    days.push({ date, feet: surf.get(date), daysAhead: Math.max(0, Math.round(daysAhead)) });
  }

  const chances = chainChances(model, redLevel(getFlagMeta(history.at(-1).flag_type)), days);
  return days
    .map(({ date, feet }, index) => ({ date, feet, ...chances[index] }))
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
    if (isDoubleRed(flag)) band.doubleRed += 1;
    else if (isRed(flag)) band.red += 1;
    else band.yellow += 1;
  });

  return bands;
}
