// Everything deployed is minified. npm test builds dist-cloudflare first, so
// this fails if the build stops minifying.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { isMinified } from '../../scripts/minified.mjs';

// Copied from their packages, already minified. Chart.js keeps its license comment.
const libraries = ['lib/chart.min.js', 'lib/luxon.min.js'];

test('every built page, stylesheet and script is minified', async () => {
  const files = (await readdir('dist-cloudflare', { recursive: true })).filter((file) => /\.(html|css|js)$/.test(file));
  const expected = (await readdir('src', { recursive: true })).filter((file) => /\.(html|css|js)$/.test(file));
  assert.ok(expected.includes('index.html'), 'missing source entry point');
  assert.deepEqual(files.sort(), [...expected, ...libraries].sort(), 'build must include every source page, stylesheet and script');
  for (const file of expected) {
    const [built, source] = await Promise.all([readFile(join('dist-cloudflare', file), 'utf8'), readFile(join('src', file), 'utf8')]);
    assert.ok(built.length < source.length, `${file} is not smaller than its source`);
    assert.ok(isMinified(file, built), `${file} keeps comments or indented markup`);
  }
});

// The privacy page (https://gsquared.dev/privacy/) counts on this.
test('the built files load nothing from other websites', async () => {
  const files = (await readdir('dist-cloudflare', { recursive: true })).filter((file) => /\.(html|css)$/.test(file));
  for (const file of files) {
    const text = await readFile(join('dist-cloudflare', file), 'utf8');
    assert.doesNotMatch(text, /\bsrc=["']?(https?:)?\/\/|<link\b[^>]*(https?:)?\/\/|url\(["']?(https?:)?\/\/|@import/i, file);
  }
});
