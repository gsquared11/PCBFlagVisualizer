// The source side of the API contract: every /api/ route and query parameter
// the Worker reads must be in openapi.json, and nothing else. test/openapi.test.ts
// calls each documented operation and checks its responses.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { API } from 'typescript/unstable/sync';
import { isCallExpression, isPropertyAccessExpression, isStringLiteralLikeNode } from 'typescript/unstable/ast';

const spec = JSON.parse(await readFile(new URL('../../openapi.json', import.meta.url), 'utf8'));

// Use the same files and types as the Worker build. Headers, maps and caches also
// expose get() or has(), but their keys are not public query parameters.
function inspectWorker() {
  const routes = new Set();
  const query = new Set();
  const api = new API();
  try {
    const config = fileURLToPath(new URL('../../worker/tsconfig.json', import.meta.url));
    const project = api.updateSnapshot({ openProjects: [config] }).getProject(config);
    const { checker, program, rootFiles } = project;
    function visit(node) {
      if (isStringLiteralLikeNode(node) && /^\/api\/[\w.-]+(?:\/[\w.-]+)*$/.test(node.text)) routes.add(node.text);
      if (isCallExpression(node) && isPropertyAccessExpression(node.expression) &&
          ['get', 'getAll', 'has'].includes(node.expression.name.text)) {
        const type = checker.getTypeAtLocation(node.expression.expression);
        if (type && checker.typeToString(type) === 'URLSearchParams') {
          const [key] = node.arguments;
          assert.ok(key && isStringLiteralLikeNode(key), 'Review computed query keys against openapi.json');
          query.add(key.text);
        }
      }
      node.forEachChild(visit);
    }
    for (const file of rootFiles) {
      if (!file.endsWith('.d.ts')) visit(program.getSourceFile(file));
    }
    return { routes, query };
  } finally {
    api.close();
  }
}

const { routes, query } = inspectWorker();

const deref = (node) =>
  node?.$ref ? deref(node.$ref.slice(2).split('/').reduce((value, key) => value[key], spec)) : node;
const methods = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']);
const operations = Object.values(spec.paths).flatMap((item) =>
  Object.entries(item).filter(([key]) => methods.has(key)).map(([, operation]) => operation),
);

test('every /api/ route in the Worker is documented, and only those', () => {
  const documented = Object.keys(spec.paths).filter((path) => path.startsWith('/api/'));
  assert.deepEqual([...routes].sort(), documented.sort());
});

test('every query parameter the Worker reads is documented, and only those', () => {
  const documented = new Set(
    [...Object.values(spec.paths), ...operations].flatMap((item) => (item.parameters ?? []).map(deref)).filter((p) => p.in === 'query').map((p) => p.name),
  );
  assert.deepEqual([...query].sort(), [...documented].sort());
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
  const listed = [...doc.matchAll(/^\| `(\/api\/[\w.-]+(?:\/[\w.-]+)*)` \|/gm)].map((match) => match[1]);
  assert.deepEqual(listed.sort(), Object.keys(spec.paths).filter((path) => path.startsWith('/api/')).sort());
});
