// Runs under Node (node --test): the hazard shown for each flag.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getFlagMeta, severityLabel } from '../../src/js/flags.js';

test('hazard labels follow the official flag list', () => {
  const hazard = (flag) => severityLabel(getFlagMeta(flag).severity);
  assert.equal(hazard('Green Flag'), 'Low');
  assert.equal(hazard('Yellow Flag'), 'Medium');
  assert.equal(hazard('Yellow Over Purple Flag'), 'Medium');
  assert.equal(hazard('Red Flag'), 'High');
  assert.equal(hazard('Red Over Purple Flag'), 'High');
  assert.equal(hazard('Double Red Flag'), 'Extreme');
});
