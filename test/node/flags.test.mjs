// Runs under Node (node --test): the hazard and the age warning shown for a flag.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flagBand, flagStretches, getFlagMeta, outdatedNote } from '../../src/js/flags.js';

test('hazard labels follow the official flag list', () => {
  const hazard = (flag) => getFlagMeta(flag).hazard;
  assert.equal(hazard('Green Flag'), 'Low hazard');
  assert.equal(hazard('Yellow Flag'), 'Medium hazard');
  assert.equal(hazard('Red Flag'), 'High hazard');
  assert.equal(hazard('Double Red Flag'), 'Water closed');
  assert.equal(hazard('Purple Flag'), 'Marine life');
  assert.equal(hazard('Yellow Over Purple Flag'), 'Medium hazard, marine life');
  assert.equal(hazard('Red Over Purple Flag'), 'High hazard, marine life');
  assert.equal(hazard('Something new'), 'Check the posted flags');
});

test('a reading is called outdated only once it passes the limit', () => {
  const hour = 60;
  const age = (minutes) => outdatedNote(minutes, 5 * hour)?.match(/over (.+) old/)[1] ?? null;
  assert.equal(age(0), null);
  assert.equal(age(5 * hour), null);
  assert.equal(age(5 * hour + 1), '5 hours');
  assert.equal(age(48 * hour - 1), '47 hours');
  assert.equal(age(48 * hour), '2 days');
  assert.equal(age(30 * 24 * hour), '30 days');
});

test('readings of the same flag in a row are one stretch', () => {
  const at = (hour, flag_type) => ({ date_time: `2025-12-01T${hour}:00:00Z`, flag_type });
  const stretches = flagStretches([at('08', 'Red Flag'), at('12', 'red flag'), at('16', 'Yellow Flag'), at('20', 'Red Flag')]);
  assert.deepEqual(stretches.map(({ flag, from, to, readings }) => [flag.label, from.slice(11, 13), to.slice(11, 13), readings]), [
    ['Red Flag', '08', '12', 2],
    ['Yellow Flag', '16', '16', 1],
    ['Red Flag', '20', '20', 1],
  ]);
  assert.deepEqual(flagStretches([]), []);
});

test('a day is filled by its readings, from midnight to now', () => {
  const day = { from: '2025-12-01T06:00:00Z', to: '2025-12-02T06:00:00Z' };
  const at = (time, flag_type) => ({ date_time: `2025-12-${time}Z`, flag_type });
  const band = (readings, now = '2025-12-05T00:00:00Z') =>
    flagBand(readings, day, Date.parse(now)).map(({ flag, start, end }) => [flag.className, +(start * 24).toFixed(2), +(end * 24).toFixed(2)]);
  const readings = [
    at('01T04:00:00', 'Red Flag'), // 10 PM the evening before
    at('01T08:00:41', 'Red Flag'), // The scraper runs a little late now and then
    at('01T12:00:00', 'Yellow Flag'),
    at('01T16:00:00', 'yellow flag'),
  ];

  assert.deepEqual(band(readings), [['red-flag', 0, 6], ['yellow-flag', 6, 14]], 'the last reading stands for four hours');
  assert.deepEqual(band(readings, '2025-12-01T17:00:00Z'), [['red-flag', 0, 6], ['yellow-flag', 6, 11]], 'never past now');
  assert.deepEqual(band([readings[1], readings[3]]), [['red-flag', 2.01, 6.01], ['yellow-flag', 10, 14]], 'a gap stays blank');
  assert.deepEqual(band([at('02T04:00:00', 'Red Flag')]), [['red-flag', 22, 24]], 'never past midnight');
  assert.deepEqual(band([]), []);
});
