// Guards wrangler.jsonc before any remote command.
//
//   node scripts/check-config.mjs              structure only; placeholders allowed
//   node scripts/check-config.mjs preview      also requires the preview database ID
//   node scripts/check-config.mjs production   also requires the production database ID
//
// The checks keep previews off production data and stop Wrangler from
// provisioning a database that Terraform is meant to own.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const PRODUCTION = { worker: 'gsquared-pcb', database: 'gsquared-pcb-flags' };
const PREVIEW = { worker: 'gsquared-pcb-preview', database: 'gsquared-pcb-flags-preview' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Removes // and /* comments outside strings, then trailing commas. */
export function parseJsonc(text) {
  let output = '';
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '"') {
      let end = index + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      output += text.slice(index, end + 1);
      index = end;
    } else if (char === '/' && text[index + 1] === '/') {
      while (index < text.length && text[index] !== '\n') index++;
      output += '\n';
    } else if (char === '/' && text[index + 1] === '*') {
      index = text.indexOf('*/', index + 2) + 1;
    } else {
      output += char;
    }
  }
  return JSON.parse(output.replace(/,(\s*[}\]])/g, '$1'));
}

function flagsBinding(config, label) {
  const bindings = (config.d1_databases ?? []).filter((binding) => binding.binding === 'FLAGS');
  assert.equal(bindings.length, 1, `${label}: expected exactly one FLAGS D1 binding`);
  const [binding] = bindings;
  assert.ok(binding.database_id, `${label}: database_id must be set, or Wrangler provisions a new database on deploy`);
  assert.equal(binding.migrations_dir, 'migrations', `${label}: migrations_dir must be migrations`);
  return binding;
}

export function checkConfig(config, target) {
  const production = flagsBinding(config, 'production');
  const preview = flagsBinding(config.env?.preview ?? {}, 'env.preview');

  assert.equal(config.name, PRODUCTION.worker, 'production Worker name');
  assert.equal(production.database_name, PRODUCTION.database, 'production database name');
  assert.equal(config.workers_dev, false, 'production must not be served on workers.dev');
  for (const key of ['routes', 'route']) {
    assert.ok(!(key in config), `production ${key} belong in Terraform, not wrangler.jsonc`);
  }

  assert.equal(config.env.preview.name, PREVIEW.worker, 'preview Worker name');
  assert.equal(preview.database_name, PREVIEW.database, 'preview database name');
  assert.notEqual(preview.database_id, production.database_id, 'preview must not share the production database');
  assert.notEqual(preview.database_name, production.database_name, 'preview must not share the production database');

  const required = { production, preview }[target];
  if (target) {
    assert.ok(required, `unknown target ${target}; use preview or production`);
    assert.match(required.database_id, UUID, `${target} database_id is still a placeholder; set the real D1 ID first`);
  }

  return {
    production: UUID.test(production.database_id) ? 'database ID set' : 'database ID placeholder',
    preview: UUID.test(preview.database_id) ? 'database ID set' : 'database ID placeholder',
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const target = process.argv[2];
  try {
    const status = checkConfig(parseJsonc(await readFile('wrangler.jsonc', 'utf8')), target);
    console.log(`wrangler.jsonc OK${target ? ` for ${target}` : ''}: production ${status.production}, preview ${status.preview}.`);
  } catch (error) {
    console.error(`wrangler.jsonc check failed: ${error.message}`);
    process.exit(1);
  }
}
