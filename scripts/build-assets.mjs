// Copies the frontend into the Workers assets directory.
import { cp, rm } from 'node:fs/promises';
import { basename } from 'node:path';

const output = 'dist-cloudflare';

await rm(output, { recursive: true, force: true });
await cp('src', output, {
  recursive: true,
  filter: (source) => !['.DS_Store', 'Thumbs.db'].includes(basename(source)),
});
