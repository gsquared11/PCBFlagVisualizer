// Copies the unchanged frontend into the Workers assets directory. Keeping
// src/ free of Cloudflare files lets the Azure deployment keep working from
// the same tree until cutover.
import { copyFile, cp, rm } from 'node:fs/promises';
import { basename } from 'node:path';

const output = 'dist-cloudflare';

await rm(output, { recursive: true, force: true });
await cp('src', output, {
  recursive: true,
  filter: (source) => !['.DS_Store', 'Thumbs.db'].includes(basename(source)),
});
await copyFile('scripts/cloudflare-headers', `${output}/_headers`);
