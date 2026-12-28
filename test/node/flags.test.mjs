// Runs under Node (node --test): the hazard and the age warning shown for a flag.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flagStretches, getFlagMeta, outdatedNote, severityLabel } from '../../src/js/flags.js';

test('hazard labels follow the official flag list', () => {
  const hazard = (flag) => severityLabel(getFlagMeta(flag).severity);
  assert.equal(hazard('Green Flag'), 'Low');
  assert.equal(hazard('Yellow Flag'), 'Medium');
  assert.equal(hazard('Yellow Over Purple Flag'), 'Medium');
  assert.equal(hazard('Red Flag'), 'High');
  assert.equal(hazard('Red Over Purple Flag'), 'High');
  assert.equal(hazard('Double Red Flag'), 'Extreme');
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
