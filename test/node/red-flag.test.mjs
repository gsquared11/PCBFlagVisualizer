// Runs under Node (node --test): the chance of a red flag on the days ahead.
// scripts/backtest.mjs measures how accurate it is on real flags.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as luxon from 'luxon';

globalThis.window = { luxon };
const { withBeachTime } = await import('../../src/js/dates.js');
const { chainChances, flagsBySurf, nextDay, redFlagOutlook, settledFlags, surfByDate, trainRedFlagModel } = await import('../../src/js/red-flag.js');
const { formatChance } = await import('../../src/js/format.js');

const LAST = '2025-12-10';
const reading = (date, hour, flag_type) => ({ date_time: `${date}T${hour}:00:00Z`, flag_type });

// 200 days whose surf cycles from 0.5 to 5 ft. Red goes up above 3 ft and stays up until the surf
// is under 2 ft, except on every ninth day.
function record() {
  const readings = [];
  const surf = [];
  let red = false;
  for (let index = 0, date = nextDay(LAST, -199); index < 200; index += 1, date = nextDay(date)) {
    const feet = 0.5 + 4.5 * Math.abs(Math.sin(index / 5));
    surf.push({ date, wave_height_ft: feet });
    red = (feet > (red ? 2 : 3)) !== (index % 9 === 0);
    readings.push(reading(date, '20', red ? 'Red Flag' : 'Yellow Flag'));
  }
  return { readings, surf };
}

const ahead = (heights, from = nextDay(LAST)) => heights.map((wave_height_ft, index) => ({ date: nextDay(from, index), wave_height_ft }));

test('higher surf and a flag that is already red both raise the chance', () => {
  const { readings, surf } = record();
  const weights = trainRedFlagModel(settledFlags(withBeachTime(readings)), surfByDate(surf));
  const chance = (startsRed, feet, daysAhead = 1) => chainChances(weights, startsRed, [{ feet, daysAhead }])[0];

  assert.ok(weights.every(Number.isFinite));
  assert.ok(chance(false, 1) < 0.2, String(chance(false, 1)));
  assert.ok(chance(false, 4.5) > 0.8, String(chance(false, 4.5)));
  assert.ok(chance(false, 2) < chance(false, 3));
  assert.ok(chance(false, 2.5) < chance(true, 2.5));
  // The same high surf is less certain five days out.
  assert.ok(chance(false, 4.5, 5) < chance(false, 4.5, 0));
});

test('the outlook covers five days, starting today until its afternoon reading', () => {
  const { readings, surf } = record();
  const today = nextDay(LAST);
  const days = [...surf, ...ahead([1, 1, 4, 4, 1, 1])];
  const morning = withBeachTime([...readings, reading(today, '16', 'Yellow Flag')]); // 10 AM CST
  const evening = withBeachTime([...readings, reading(today, '20', 'Yellow Flag')]); // 2 PM CST

  const before = redFlagOutlook(morning, days, today);
  assert.deepEqual(before.map(({ date }) => date), [0, 1, 2, 3, 4].map((index) => nextDay(today, index)));
  assert.ok(before[2].chance > before[1].chance);
  assert.equal(redFlagOutlook(evening, days, today)[0].date, nextDay(today));
});

test('the outlook works through an outage and stops where the surf forecast does', () => {
  const { readings, surf } = record();
  const history = withBeachTime(readings);
  const today = nextDay(LAST, 3);
  const outlook = redFlagOutlook(history, [...surf, ...ahead([1, 1, 1, 4])], today);
  assert.deepEqual(outlook.map(({ date }) => date), [today, nextDay(today)]);
  assert.deepEqual(redFlagOutlook(history, surf, today), []);
});

test('no chances are given without enough days or both outcomes', () => {
  const { readings, surf } = record();
  const days = [...surf, ...ahead([1, 1, 1, 1, 1])];
  assert.deepEqual(redFlagOutlook([], days, nextDay(LAST)), []);
  assert.deepEqual(redFlagOutlook(withBeachTime(readings.slice(-30)), days, nextDay(LAST)), []);
  const calm = readings.map((entry) => ({ ...entry, flag_type: 'Yellow Flag' }));
  assert.deepEqual(redFlagOutlook(withBeachTime(calm), days, nextDay(LAST)), []);
});

test('days are counted by surf height and the surf flag they ended on', () => {
  const history = withBeachTime([
    reading('2025-12-01', '16', 'Double Red Flag'), // 10 AM, replaced by the afternoon
    reading('2025-12-01', '20', 'Red Over Purple Flag'),
    reading('2025-12-02', '20', 'Yellow Over Purple Flag'),
    reading('2025-12-03', '20', 'Double Red Flag'),
    reading('2025-12-04', '20', 'Green Flag'), // not on the chart
    reading('2025-12-05', '20', 'Red Flag'), // no surf that day
  ]);
  const bands = flagsBySurf(history, ahead([1, 0.9, 6, 2], '2025-12-01'));
  assert.deepEqual(bands.filter(({ total }) => total), [
    { from: 0, to: 1, total: 1, yellow: 1, red: 0, doubleRed: 0 },
    { from: 1, to: 1.5, total: 1, yellow: 0, red: 1, doubleRed: 0 },
    { from: 4, to: Infinity, total: 1, yellow: 0, red: 0, doubleRed: 1 },
  ]);
});

test('chances are rounded to 5% and never shown as certain', () => {
  assert.deepEqual([0, 0.049, 0.05, 0.482, 0.95, 0.951, 1].map(formatChance), ['<5%', '<5%', '5%', '50%', '95%', '>95%', '>95%']);
});
