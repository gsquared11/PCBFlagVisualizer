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

test('the flag series is plain numbers or null, whatever the first hour holds', () => {
  const day = dates.beachDayRange('2025-01-15');
  const rows = hourly(day.from, 24);
  const readings = [
    { date_time: '2025-01-15T06:00:00Z', flag_type: 'Red Flag' },
    { date_time: '2025-01-15T09:58:00Z', flag_type: 'Yellow Flag' },
  ];

  const series = analytics.flagSeverityByHour(rows, readings);
  assert.equal(series.length, 24);
  assert.ok(series.every((value) => value === null || typeof value === 'number'));
  assert.equal(series[0], 5);
  assert.equal(series[3], 2);
  assert.equal(series.filter((value) => value !== null).length, 2);

  // An empty first hour: the earlier code dropped every marker in this case.
  const later = analytics.flagSeverityByHour(rows, readings.slice(1));
  assert.equal(later[0], null);
  assert.equal(later[3], 2);
});

test('month counts follow beach-time months', () => {
  const history = dates.withBeachTime([
    { date_time: '2025-09-01T04:00:00Z', flag_type: 'Red Flag' }, // Aug 31, 11 PM CDT
    { date_time: '2025-09-01T05:00:00Z', flag_type: 'Yellow Flag' }, // Sep 1, midnight CDT
    { date_time: '2025-10-15T17:00:00Z', flag_type: 'Yellow Flag' },
    { date_time: '2025-10-16T17:00:00Z', flag_type: 'Green Flag' },
    { date_time: '2025-12-01T03:00:00Z', flag_type: 'Green Flag' }, // Nov 30, 9 PM CST
    { date_time: '2025-12-01T06:00:00Z', flag_type: 'Red Flag' }, // Dec 1, midnight CST
  ]);
  const now = DateTime.fromISO('2025-12-15T12:00:00', { zone: 'America/Chicago' });

  assert.deepEqual(analytics.recentMonthCounts(history, now), [
    { name: 'September 2025', data: [{ flag_type: 'Yellow Flag', count: 1 }] },
    { name: 'October 2025', data: [{ flag_type: 'Green Flag', count: 1 }, { flag_type: 'Yellow Flag', count: 1 }] },
    { name: 'November 2025', data: [{ flag_type: 'Green Flag', count: 1 }] },
  ]);

  // Early on the 1st in UTC is still the previous month at the beach.
  const januaryNow = DateTime.fromISO('2026-01-01T03:00:00Z', { zone: 'utc' });
  assert.equal(analytics.recentMonthCounts(history, januaryNow)[2].name, 'November 2025');
});

test('all-time counts start at the data start and rank by count, then name', () => {
  const history = dates.withBeachTime([
    { date_time: '2025-02-28T05:59:59Z', flag_type: 'Red Flag' }, // Feb 27 at the beach
    { date_time: '2025-02-28T06:00:00Z', flag_type: 'Yellow Flag' },
    { date_time: '2025-03-01T06:00:00Z', flag_type: 'Green Flag' },
    { date_time: '2025-03-02T06:00:00Z', flag_type: 'Yellow Flag' },
  ]);
  assert.deepEqual(analytics.flagCounts(history), [
    { flag_type: 'Yellow Flag', count: 2 },
    { flag_type: 'Green Flag', count: 1 },
  ]);
});
