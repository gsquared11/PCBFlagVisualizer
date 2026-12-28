// Runs under Node (node --test): the frontend's UTC-to-beach-time helpers,
// which the browser loads with Luxon from a CDN.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as luxon from 'luxon';

luxon.Settings.defaultLocale = 'en-US';
globalThis.window = { luxon };

const dates = await import('../../src/js/dates.js');
const analytics = await import('../../src/js/analytics.js');
const { DateTime } = luxon;

const hours = (from, to) => (Date.parse(to) - Date.parse(from)) / 3_600_000;
const hourly = (from, count) =>
  Array.from({ length: count }, (_, index) => ({ time: dates.toApiInstant(DateTime.fromISO(from, { zone: 'utc' }).plus({ hours: index })) }));

test('a beach day is asked for as its UTC range, 23, 24 or 25 hours long', () => {
  assert.deepEqual(dates.beachDayRange('2025-07-01'), { from: '2025-07-01T05:00:00Z', to: '2025-07-02T05:00:00Z' });
  assert.deepEqual(dates.beachDayRange('2025-01-15'), { from: '2025-01-15T06:00:00Z', to: '2025-01-16T06:00:00Z' });

  const spring = dates.beachDayRange('2025-03-09');
  assert.deepEqual(spring, { from: '2025-03-09T06:00:00Z', to: '2025-03-10T05:00:00Z' });
  assert.equal(hours(spring.from, spring.to), 23);

  const fall = dates.beachDayRange('2025-11-02');
  assert.deepEqual(fall, { from: '2025-11-02T05:00:00Z', to: '2025-11-03T06:00:00Z' });
  assert.equal(hours(fall.from, fall.to), 25);
});

test('UTC readings are shown in beach time with the zone in force then', () => {
  assert.equal(dates.formatDateTime('2025-01-15T06:00:00Z'), 'Jan 15, 2025 12:00 AM CST');
  assert.equal(dates.formatDateTime('2025-07-15T17:58:00Z'), 'Jul 15, 2025 12:58 PM CDT');
  assert.equal(dates.formatTime('2025-03-09T08:00:00Z'), '3:00 AM CDT');
  assert.equal(dates.formatDateTime(''), '');
});

test('the two 1:30 AM readings of a fall-back day stay apart', () => {
  const [first, second] = dates.withBeachTime([
    { date_time: '2025-11-02T06:30:00Z', flag_type: 'Yellow Flag' },
    { date_time: '2025-11-02T07:30:00Z', flag_type: 'Red Flag' },
  ]);
  assert.deepEqual([first.date, first.time, first.timezone], ['2025-11-02', '01:30', 'CDT']);
  assert.deepEqual([second.date, second.time, second.timezone], ['2025-11-02', '01:30', 'CST']);
  assert.equal(second.local.diff(first.local).as('hours'), 1);
  assert.equal(dates.parseHistoryDateTime(second).toMillis(), Date.parse('2025-11-02T07:30:00Z'));
});

test('a reading late on the last evening of a month belongs to that beach day', () => {
  const [reading] = dates.withBeachTime([{ date_time: '2025-12-01T03:00:00Z', flag_type: 'Green Flag' }]);
  assert.equal(reading.date, '2025-11-30');
  const groups = analytics.groupFlagsByDate([reading]);
  assert.deepEqual([...groups.keys()], ['2025-11-30']);
});

test('chart hours of a 25-hour day have distinct keys and labels', () => {
  const fall = dates.beachDayRange('2025-11-02');
  const rows = hourly(fall.from, 25);
  assert.equal(new Set(rows.map((row) => dates.hourKey(row.time))).size, 25);

  const labels = dates.hourLabels(rows.map((row) => row.time));
  assert.equal(new Set(labels).size, 25);
  assert.deepEqual(labels.slice(0, 4), ['12AM', '1AM CDT', '1AM CST', '2AM']);
  assert.equal(labels[24], '11PM');

  const spring = dates.beachDayRange('2025-03-09');
  assert.deepEqual(dates.hourLabels(hourly(spring.from, 23).map((row) => row.time)).slice(0, 3), ['12AM', '1AM', '3AM']);
});

test('days count toward the beach month they fall in, by their most serious flag', () => {
  const history = dates.withBeachTime([
    { date_time: '2025-09-01T03:00:00Z', flag_type: 'Yellow Flag' }, // Aug 31, 10 PM CDT
    { date_time: '2025-09-01T04:00:00Z', flag_type: 'Red Flag' }, // Aug 31, 11 PM CDT
    { date_time: '2025-09-01T05:00:00Z', flag_type: 'Yellow Flag' }, // Sep 1, midnight CDT
    { date_time: '2025-09-02T17:00:00Z', flag_type: 'Yellow Flag' },
    { date_time: '2025-12-01T03:00:00Z', flag_type: 'Double Red Flag' }, // Nov 30, 9 PM CST
  ]);
  assert.deepEqual(analytics.monthlyFlagDays(history).map(({ key, counts }) => [key, Object.fromEntries(counts)]), [
    ['2025-08', { 'Red Flag': 1 }],
    ['2025-09', { 'Yellow Flag': 2 }],
    ['2025-11', { 'Double Red Flag': 1 }],
  ]);
});

test('a flag change counts at the same reading in summer and winter, and never across a gap', () => {
  const history = dates.withBeachTime([
    { date_time: '2025-07-01T12:00:00Z', flag_type: 'Yellow Flag' },
    { date_time: '2025-07-01T16:00:00Z', flag_type: 'Red Flag' }, // 11 AM CDT
    { date_time: '2025-12-01T12:00:00Z', flag_type: 'Yellow Flag' }, // after a gap
    { date_time: '2025-12-01T16:00:00Z', flag_type: 'Red Flag' }, // 10 AM CST
    { date_time: '2025-12-01T20:00:00Z', flag_type: 'Yellow Flag' }, // 2 PM CST
  ]);
  assert.deepEqual(analytics.changeTimes(history).filter(({ changes }) => changes), [
    { label: '10-11 AM', changes: 2 },
    { label: '2-3 PM', changes: 1 },
  ]);
});

test('a span of readings names the zone once unless it changes', () => {
  assert.equal(dates.formatTimeSpan('2025-07-01T07:00:00Z', '2025-07-01T07:00:00Z'), '2:00 AM CDT');
  assert.equal(dates.formatTimeSpan('2025-07-01T07:00:00Z', '2025-07-01T15:00:00Z'), '2:00 AM to 10:00 AM CDT');
  assert.equal(dates.formatTimeSpan('2025-11-02T05:00:00Z', '2025-11-02T16:00:00Z'), '12:00 AM CDT to 10:00 AM CST');
});
