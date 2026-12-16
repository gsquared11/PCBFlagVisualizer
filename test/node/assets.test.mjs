// Everything deployed is minified, at the owner's request. npm test builds
// dist-cloudflare first, so this fails if the build stops minifying.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { isMinified } from '../../scripts/minified.mjs';

test('every built page, stylesheet and script is minified', async () => {
  const files = (await readdir('dist-cloudflare', { recursive: true })).filter((file) => /\.(html|css|js)$/.test(file));
  assert.ok(files.length > 0, 'run node scripts/build-assets.mjs first');
  for (const file of files) {
    const [built, source] = await Promise.all([readFile(join('dist-cloudflare', file), 'utf8'), readFile(join('src', file), 'utf8')]);
    assert.ok(built.length < source.length, `${file} is not smaller than its source`);
    assert.ok(isMinified(file, built), `${file} keeps comments or indented markup`);
  }
});
