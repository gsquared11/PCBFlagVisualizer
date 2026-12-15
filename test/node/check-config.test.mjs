// Runs under Node (node --test): the guard is a Node script, not Worker code.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { checkConfig, parseJsonc } from '../../scripts/check-config.mjs';

const config = parseJsonc(await readFile(new URL('../../wrangler.jsonc', import.meta.url), 'utf8'));
const clone = () => structuredClone(config);
const ID_A = '0a1b2c3d-0000-4000-8000-000000000001';
const ID_B = '0a1b2c3d-0000-4000-8000-000000000002';

test('the committed config passes the structural checks', () => {
  assert.doesNotThrow(() => checkConfig(clone()));
});

test('the committed IDs allow each deploy', () => {
  assert.doesNotThrow(() => checkConfig(clone(), 'production'));
  assert.doesNotThrow(() => checkConfig(clone(), 'preview'));
});

test('deploys are refused while a database ID is a placeholder', () => {
  const unset = clone();
  unset.d1_databases[0].database_id = 'PLACEHOLDER-production';
  unset.env.preview.d1_databases[0].database_id = 'PLACEHOLDER-preview';
  assert.throws(() => checkConfig(unset, 'production'), /placeholder/);
  assert.throws(() => checkConfig(unset, 'preview'), /placeholder/);
});

test('real, distinct IDs allow each deploy', () => {
  const ready = clone();
  ready.d1_databases[0].database_id = ID_A;
  ready.env.preview.d1_databases[0].database_id = ID_B;
  assert.doesNotThrow(() => checkConfig(ready, 'production'));
  assert.doesNotThrow(() => checkConfig(ready, 'preview'));
});

test('the preview may never bind the production database', () => {
  const shared = clone();
  shared.d1_databases[0].database_id = ID_A;
  shared.env.preview.d1_databases[0].database_id = ID_A;
  assert.throws(() => checkConfig(shared, 'preview'), /production database/);

  const named = clone();
  named.env.preview.d1_databases[0].database_name = 'gsquared-pcb-flags';
  assert.throws(() => checkConfig(named), /preview database name/);
});

test('a missing database ID is refused, since Wrangler would provision one', () => {
  const missing = clone();
  delete missing.d1_databases[0].database_id;
  assert.throws(() => checkConfig(missing), /provisions a new database/);
});

test('routes belong to Terraform', () => {
  const routed = clone();
  routed.routes = [{ pattern: 'pcb.gsquared.dev', custom_domain: true }];
  assert.throws(() => checkConfig(routed), /Terraform/);
});

test('JSONC comments and trailing commas are handled, strings are not touched', () => {
  assert.deepEqual(parseJsonc('{\n  // note\n  "a": "http://x/*y*/", /* b */ "c": [1, 2,],\n}'), { a: 'http://x/*y*/', c: [1, 2] });
});
