// Replaces flag_data in the local or preview database with synthetic readings.
//
//   node scripts/seed.mjs --local      local D1 under .wrangler/state
//   node scripts/seed.mjs --preview    remote gsquared-pcb-flags-preview (owner only)
//
// There is deliberately no production target.
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { generateReadings, toSql, FLAG_TYPES } from '../seed/generate.mjs';

const target = process.argv.includes('--preview') ? 'preview' : process.argv.includes('--local') ? 'local' : null;
if (!target) {
  console.error('Usage: node scripts/seed.mjs --local | --preview');
  process.exit(2);
}

const location = target === 'local' ? ['--local'] : ['--env', 'preview', '--remote'];
const wrangler = (...args) => {
  // d1 execute prints a result per statement; show Wrangler's output only on failure.
  const result = spawnSync('npx', ['wrangler', ...args], {
    stdio: ['inherit', 'pipe', 'inherit'],
    encoding: 'utf8',
    env: { ...process.env, CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false' },
  });
  if (result.status !== 0) {
    process.stdout.write(result.stdout ?? '');
    process.exit(result.status ?? 1);
  }
};

const readings = generateReadings();
await mkdir('seed', { recursive: true });
const file = `seed/${target}.sql`;
await writeFile(file, toSql(readings));

wrangler('d1', 'migrations', 'apply', 'FLAGS', ...location);
wrangler('d1', 'execute', 'FLAGS', ...location, '--file', file, '--yes');

const types = new Set(readings.map((reading) => reading.flag_type));
console.log(
  `Seeded ${readings.length} synthetic readings (${types.size}/${FLAG_TYPES.length} flag types) ` +
  `from ${readings[0].date_time} to ${readings.at(-1).date_time} into the ${target} database.`,
);
