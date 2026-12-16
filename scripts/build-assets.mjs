// Copies the frontend into the Workers assets directory, minified: every
// JavaScript module and stylesheet with esbuild, the page with
// html-minifier-terser. Paths and imports stay the same.
import { cp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { transform } from 'esbuild';
import { minify } from 'html-minifier-terser';

const output = 'dist-cloudflare';

await rm(output, { recursive: true, force: true });
await cp('src', output, {
  recursive: true,
  filter: (source) => !['.DS_Store', 'Thumbs.db'].includes(basename(source)),
});

for (const name of await readdir(output, { recursive: true })) {
  const path = join(output, name);
  const type = extname(name);
  if (type !== '.js' && type !== '.css' && type !== '.html') continue;
  const source = await readFile(path, 'utf8');
  const minified =
    type === '.html'
      ? await minify(source, {
          collapseBooleanAttributes: true,
          collapseWhitespace: true,
          conservativeCollapse: true,
          minifyCSS: true,
          minifyJS: true,
          removeComments: true,
        })
      : (await transform(source, { loader: type.slice(1), format: type === '.js' ? 'esm' : undefined, minify: true, legalComments: 'none' })).code;
  await writeFile(path, minified);
}
