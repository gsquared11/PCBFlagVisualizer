// The source side of the API contract: every /api/ route and query parameter
// the Worker reads must be in openapi.json, and nothing else. test/openapi.test.ts
// calls each documented operation and checks its responses.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';

const spec = JSON.parse(await readFile(new URL('../../openapi.json', import.meta.url), 'utf8'));
const dir = new URL('../../worker/', import.meta.url);
const files = (await readdir(dir)).filter((name) => name.endsWith('.ts') && !name.endsWith('.d.ts'));
const source = (await Promise.all(files.map((name) => readFile(new URL(name, dir), 'utf8')))).join('\n');

const deref = (node) =>
  node?.$ref ? deref(node.$ref.slice(2).split('/').reduce((value, key) => value[key], spec)) : node;
const operations = Object.values(spec.paths).flatMap((item) => Object.values(item));

test('every /api/ route in the Worker is documented, and only those', () => {
  const routes = new Set([...source.matchAll(/"(\/api\/[a-z0-9_-]+)"/g)].map((match) => match[1]));
  const documented = Object.keys(spec.paths).filter((path) => path.startsWith('/api/'));
  assert.deepEqual([...routes].sort(), documented.sort());
});

test('every query parameter the Worker reads is documented, and only those', () => {
  const read = new Set([...source.matchAll(/\.get\("([a-z_]+)"\)/g)].map((match) => match[1]));
  const documented = new Set(
    operations.flatMap((operation) => (operation.parameters ?? []).map(deref)).filter((p) => p.in === 'query').map((p) => p.name),
  );
  assert.deepEqual([...read].sort(), [...documented].sort());
});

// A public repository documents only what it already publishes: public operations, and hosts and Workers named in
// its own wrangler.jsonc or README. Resource IDs never appear.
test('the public document names only what this repository already publishes', async () => {
  const published = (await readFile(new URL('../../wrangler.jsonc', import.meta.url), 'utf8')) +
    (await readFile(new URL('../../README.md', import.meta.url), 'utf8'));
  const servers = [spec.servers ?? [], ...Object.values(spec.paths).map((item) => item.servers ?? [])].flat();
  const names = [
    ...servers.flatMap((server) => [new URL(server.url).host, server['x-worker']]),
    ...spec['x-entrypoints'].map((entry) => entry.worker),
  ].filter(Boolean);
  for (const name of names) assert.ok(published.includes(name), name + ' is not published in this repository');
  for (const operation of operations) assert.equal(operation['x-auth'], 'public');
  assert.doesNotMatch(JSON.stringify(spec), /[0-9a-f]{8}-[0-9a-f]{4}-|\b[0-9a-f]{32}\b/i);
});

test('the route table in docs/api.md lists the documented routes', async () => {
  const doc = await readFile(new URL('../../docs/api.md', import.meta.url), 'utf8');
  const listed = [...doc.matchAll(/^\| `(\/api\/[a-z0-9_-]+)` \|/gm)].map((match) => match[1]);
  assert.deepEqual(listed.sort(), Object.keys(spec.paths).filter((path) => path.startsWith('/api/')).sort());
});
