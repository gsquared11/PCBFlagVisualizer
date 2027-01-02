// The viewer shares gsquared.dev's design language, which the portfolio's
// design.md sets out. These fail if a shared value drifts: change it in both.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { FLAGS, UNKNOWN_FLAG } from '../../src/js/flags.js';

const css = (await Promise.all(['base', 'scene'].map((name) => readFile(`src/css/${name}.css`, 'utf8')))).join('\n');
const page = await readFile('src/index.html', 'utf8');

test('type is Outfit, served from this site', async () => {
  assert.match(css, /--font-main: "Outfit Variable",/);
  assert.match(css, /font: 500 [^;]+ var\(--font-main\);/);
  assert.doesNotMatch(page, /fonts\.(googleapis|gstatic)\.com/);
  assert.deepEqual((await readdir('dist/fonts')).sort(), [
    'outfit-latin-ext-wght-normal.woff2',
    'outfit-latin-wght-normal.woff2',
  ]);
});

test('colors, rings, corners and blocks match gsquared.dev', () => {
  assert.match(css, /--accent: +#00bfff;/, "PCB Flags' tint on gsquared.dev");
  assert.match(css, /outline: 3px solid var\(--focus\);\s+outline-offset: 3px;/);
  assert.match(css, /--focus: #4a90e2;/);
  assert.match(css, /--radius: 8px;/);
  assert.match(css, /--block-shade: inset 0 2px 4px rgba\(255, 255, 255, 0\.48\), inset 0 -10px 18px rgba\(0, 0, 0, 0\.08\);/);
});

test('the tab reads "<page> | g²", with this site\'s own icon', () => {
  assert.match(page, /<title>[^<]+ \| g²<\/title>/);
  assert.match(page, /<link rel="icon" type="image\/svg\+xml" href="\.\/favicon\.svg" \/>/);
  assert.match(page, /<link rel="icon" type="image\/png" sizes="32x32" href="\.\/favicon-32\.png" \/>/);
  assert.match(page, /<link rel="apple-touch-icon" href="\.\/apple-touch-icon\.png" \/>/);
});

test('the flag colors in the styles match the ones the scripts draw with', () => {
  const color = (name) => css.match(new RegExp(`--f-${name}: +(#[0-9a-f]{6});`))[1];
  const [red, purple, yellow] = ['red', 'purple', 'yellow'].map(color);
  const colors = Object.fromEntries([UNKNOWN_FLAG, ...Object.values(FLAGS)].map((flag) => [flag.className, flag.colors]));
  assert.deepEqual(colors, {
    'unknown-flag': [color('none')],
    'green-flag': [color('green')],
    'yellow-flag': [yellow],
    'red-flag': [red],
    'purple-flag': [purple],
    'double-red-flag': [color('double-red'), color('double-red')],
    'red-over-purple-flag': [red, purple],
    'yellow-over-purple-flag': [yellow, purple],
  });
});
