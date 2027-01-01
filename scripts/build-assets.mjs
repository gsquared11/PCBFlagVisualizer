// Copies the frontend into the Workers assets directory, minified: every
// JavaScript module and stylesheet with esbuild, the page with
// @swc/html. Paths and imports stay the same. Outfit's font files
// come from @fontsource-variable/outfit, as on gsquared.dev. Chart.js and Luxon
// come from their packages as they are, with their licenses.
import { copyFile, cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { transform } from 'esbuild';
import { minify } from '@swc/html';

const output = 'dist';

await rm(output, { recursive: true, force: true });
await cp('src', output, {
  recursive: true,
  filter: (source) => !['.DS_Store', 'Thumbs.db'].includes(basename(source)),
});

await mkdir(join(output, 'fonts'));
for (const font of ['outfit-latin-wght-normal.woff2', 'outfit-latin-ext-wght-normal.woff2']) {
  await copyFile(join('node_modules/@fontsource-variable/outfit/files', font), join(output, 'fonts', font));
}

for (const name of await readdir(output, { recursive: true })) {
  const path = join(output, name);
  const type = extname(name);
  if (type !== '.js' && type !== '.css' && type !== '.html') continue;
  const source = await readFile(path, 'utf8');
  const minified =
    type === '.html'
      ? (await minify(source, {
          collapseBooleanAttributes: true,
          collapseWhitespaces: 'conservative',
          minifyCss: true,
          minifyJs: true,
          quotes: true,
          removeComments: true,
          sortSpaceSeparatedAttributeValues: false,
          tagOmission: false,
        })).code
      : (await transform(source, { loader: type.slice(1), format: type === '.js' ? 'esm' : undefined, minify: true, legalComments: 'none' })).code;
  await writeFile(path, minified);
}

await mkdir(join(output, 'lib'));
for (const [name, from] of [['chart', 'chart.js/dist'], ['luxon', 'luxon/build/global']]) {
  await copyFile(join('node_modules', from, `${name}.min.js`), join(output, 'lib', `${name}.min.js`));
  await copyFile(join('node_modules', from.split('/')[0], 'LICENSE.md'), join(output, 'lib', `${name}-license.txt`));
}
