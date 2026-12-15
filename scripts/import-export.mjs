// Converts an Azure SQL export of dbo.flag_data into D1 SQL, after checking it
// against the D1 schema, and prints totals to reconcile with the source.
//
// The export is a JSON array of { id, flag_type, date_time }, with date_time as
// Azure's naive UTC 'YYYY-MM-DD HH:MM:SS.000'. It is real data: keep it out of
// the repository. The SQL goes to seed/import.sql, which git ignores.
//
//   node scripts/import-export.mjs <export.json>
//       check the export and write seed/import.sql
//   node scripts/import-export.mjs <export.json> --after-id <n>
//       only rows with id above n, for the final sync before cutover (ids
//       record insertion order, so this also picks up late backfills)
//   node scripts/import-export.mjs <export.json> --local [--persist-to <dir>]
//       also load a local database: its rows are replaced, or with --after-id
//       the newer rows are added
//
// The SQL holds plain INSERTs and no DELETE: applied to a database that already
// has any of the rows, it fails rather than overwriting them. Apply it to a
// remote database only as an owner-approved step, for example
//   npx wrangler d1 execute FLAGS --env= --remote --file seed/import.sql
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { toSql } from '../seed/generate.mjs';

const DATA_START_UTC = '2025-02-28T06:00:00Z';
const AZURE_DATETIME = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?:\.0{1,7})?$/;

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
};
const source = args.find((arg, index) => !arg.startsWith('--') && !['--after-id', '--persist-to'].includes(args[index - 1]));
if (!source) {
  console.error('Usage: node scripts/import-export.mjs <export.json> [--after-id <n>] [--local [--persist-to <dir>]]');
  process.exit(2);
}
const afterId = option('--after-id') === undefined ? 0 : Number(option('--after-id'));
if (!Number.isInteger(afterId) || afterId < 0) {
  console.error('--after-id must be a whole number.');
  process.exit(2);
}

const exported = JSON.parse(await readFile(source, 'utf8'));
if (!Array.isArray(exported)) throw new Error('The export must be a JSON array of rows.');

const problems = [];
const rows = [];
const seenIds = new Set();
const seenTimes = new Set();
for (const [index, row] of exported.entries()) {
  const where = `row ${index + 1}`;
  const id = Number(row?.id);
  if (!/^\d+$/.test(String(row?.id)) || !Number.isSafeInteger(id) || id < 1) problems.push(`${where}: id ${JSON.stringify(row?.id)} is not a positive integer`);
  else if (seenIds.has(id)) problems.push(`${where}: id ${id} appears twice`);
  seenIds.add(id);

  const flagType = typeof row?.flag_type === 'string' ? row.flag_type.trim() : '';
  if (!flagType || flagType.length > 255) problems.push(`${where}: flag_type ${JSON.stringify(row?.flag_type)} is empty or too long`);
  else if (flagType !== row.flag_type) problems.push(`${where}: flag_type ${JSON.stringify(row.flag_type)} has surrounding spaces`);

  const match = AZURE_DATETIME.exec(String(row?.date_time));
  const dateTime = match ? `${match[1]}T${match[2]}Z` : null;
  if (!dateTime || new Date(dateTime).toISOString().slice(0, 19) !== dateTime.slice(0, 19)) {
    problems.push(`${where}: date_time ${JSON.stringify(row?.date_time)} is not a whole-second 'YYYY-MM-DD HH:MM:SS'`);
  } else if (seenTimes.has(dateTime)) problems.push(`${where}: date_time ${dateTime} appears twice`);
  seenTimes.add(dateTime);

  rows.push({ id, flag_type: flagType, date_time: dateTime });
}
if (problems.length) {
  console.error(`The export does not fit the D1 schema (${problems.length} problems):`);
  for (const problem of problems.slice(0, 20)) console.error(`  ${problem}`);
  process.exit(1);
}

const selected = rows.filter((row) => row.id > afterId);
const byTime = [...rows].sort((a, b) => (a.date_time < b.date_time ? -1 : 1));
const byId = [...rows].sort((a, b) => a.id - b.id);
const counts = {};
for (const row of rows) counts[row.flag_type] = (counts[row.flag_type] ?? 0) + 1;
let outOfOrder = 0;
for (let index = 1; index < byId.length; index++) if (byId[index].date_time < byId[index - 1].date_time) outOfOrder++;
const ids = byId.map((row) => row.id);

console.log(`${rows.length} rows; ids ${ids[0]} to ${ids.at(-1)}, ${ids.at(-1) - ids[0] + 1 - ids.length} unused`);
console.log(`${byTime[0].date_time} to ${byTime.at(-1).date_time}; ${rows.filter((row) => row.date_time >= DATA_START_UTC).length} since the data start`);
console.log(`${outOfOrder} places where id order and time order disagree`);
for (const [flagType, count] of Object.entries(counts).sort((a, b) => b[1] - a[1])) console.log(`  ${flagType}: ${count}`);

await mkdir('seed', { recursive: true });
const file = 'seed/import.sql';
await writeFile(file, toSql(selected, { replace: false }));
console.log(`Wrote ${selected.length} rows${afterId ? ` with id above ${afterId}` : ''} to ${file}.`);

if (args.includes('--local')) {
  const persist = option('--persist-to');
  const location = ['--local', ...(persist ? ['--persist-to', persist] : [])];
  const env = { ...process.env, CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false', WRANGLER_SEND_METRICS: 'false' };
  for (const command of [
    ['d1', 'migrations', 'apply', 'FLAGS', ...location],
    ...(afterId ? [] : [['d1', 'execute', 'FLAGS', ...location, '--command', 'DELETE FROM flag_data', '--yes']]),
    ['d1', 'execute', 'FLAGS', ...location, '--file', file, '--yes'],
  ]) {
    const result = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...command], { env, encoding: 'utf8' });
    if (result.status !== 0) {
      process.stdout.write(result.stdout ?? '');
      process.stderr.write(result.stderr ?? '');
      process.exit(result.status ?? 1);
    }
  }
  console.log(`${afterId ? 'Added the rows to' : 'Replaced the rows of'} the local database${persist ? ` in ${persist}` : ''}.`);
}
