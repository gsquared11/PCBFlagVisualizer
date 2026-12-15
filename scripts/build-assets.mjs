// Copies the frontend into the Workers assets directory, adding the
// Cloudflare-only _headers file so src/ holds only the site itself.
import { copyFile, cp, rm } from 'node:fs/promises';
import { basename } from 'node:path';

const output = 'dist-cloudflare';

await rm(output, { recursive: true, force: true });
await cp('src', output, {
  recursive: true,
  filter: (source) => !['.DS_Store', 'Thumbs.db'].includes(basename(source)),
});
await copyFile('scripts/cloudflare-headers', `${output}/_headers`);
