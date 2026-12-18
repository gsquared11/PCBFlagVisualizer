// wrangler.jsonc must keep these properties, or a deploy could change production.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const text = await readFile(new URL('../../wrangler.jsonc', import.meta.url), 'utf8');
const config = JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));

test('Terraform owns the domain: no routes and no workers.dev or preview URLs', () => {
  for (const target of [config, ...Object.values(config.env ?? {})]) {
    for (const key of ['routes', 'route', 'triggers']) assert.ok(!(key in target), `${key} belong in Terraform`);
    assert.equal(target.workers_dev, false);
    assert.equal(target.preview_urls, false);
  }
});

test('the Worker deploys minified, with private source maps', () => {
  assert.equal(config.minify, true);
  assert.equal(config.upload_source_maps, true);
});

test('FLAGS binds the Terraform-created production database', () => {
  assert.deepEqual(config.d1_databases.map((binding) => binding.binding), ['FLAGS']);
  const [flags] = config.d1_databases;
  assert.equal(flags.database_name, 'gsquared-pcb-flags');
  assert.match(flags.database_id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(flags.migrations_dir, 'migrations');
});
