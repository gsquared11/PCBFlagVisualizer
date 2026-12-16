// The viewer shares gsquared.dev's design language, which the portfolio's
// design.md sets out. These fail if a shared value drifts: change it in both.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

const css = await readFile('src/css/base.css', 'utf8');
const page = await readFile('src/index.html', 'utf8');

test('type is Outfit, served from this site', async () => {
  assert.match(css, /--font-main: "Outfit Variable",/);
  assert.match(css, /font: 500 [^;]+ var\(--font-main\);/);
  assert.doesNotMatch(page, /fonts\.(googleapis|gstatic)\.com/);
  const sources = (await readdir('src', { recursive: true })).filter((file) => /\.(css|js|html)$/.test(file));
  for (const file of sources) {
    assert.doesNotMatch(await readFile(join('src', file), 'utf8'), /\bInter\b/, `${file} still names Inter`);
  }
  assert.deepEqual((await readdir('dist-cloudflare/fonts')).sort(), [
    'outfit-latin-ext-wght-normal.woff2',
    'outfit-latin-wght-normal.woff2',
  ]);
});

test('colours, rings, corners and blocks match gsquared.dev', () => {
  assert.match(css, /--accent: +#00bfff;/, "PCB Flags' tint on gsquared.dev");
  assert.match(css, /outline: 3px solid var\(--focus\);\s+outline-offset: 3px;/);
  assert.match(css, /--focus: #4a90e2;/);
  assert.match(css, /--radius: 8px;/);
  assert.match(css, /--block-shade: inset 0 2px 4px rgba\(255, 255, 255, 0\.48\), inset 0 -10px 18px rgba\(0, 0, 0, 0\.08\);/);
  assert.match(css, /border-radius: 20%;/, 'the logo is a block');
});

test('the tab reads "<page> | g²", with this site\'s own icon', () => {
  assert.match(page, /<title>[^<]+ \| g²<\/title>/);
  assert.match(page, /<link rel="icon" type="image\/svg\+xml" href="\.\/favicon\.svg" \/>/);
  assert.match(page, /<link rel="icon" type="image\/png" sizes="32x32" href="\.\/favicon-32\.png" \/>/);
  assert.match(page, /<link rel="apple-touch-icon" href="\.\/apple-touch-icon\.png" \/>/);
});
