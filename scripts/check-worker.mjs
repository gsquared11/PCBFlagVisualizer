// Smoke-tests the Worker over HTTP in the real runtime.
//
//   node scripts/check-worker.mjs            starts `wrangler dev` on a scratch
//                                            local database seeded with synthetic data
//   node scripts/check-worker.mjs <URL>      checks a deployed Worker; a
//                                            workers.dev preview must also send noindex
//   add --weather to either form to call Open-Meteo as well
//
// Vitest calls the handler directly; this catches what only a running Worker
// shows, such as entry-module export errors, asset routing and headers.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { generateReadings, toSql } from '../seed/generate.mjs';

const remote = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
const origin = remote ? remote.replace(/\/$/, '') : 'http://127.0.0.1:8788';
const persist = '.wrangler/check-state';
const env = { ...process.env, CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false', WRANGLER_SEND_METRICS: 'false' };

async function get(path, status = 200) {
  const response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(20_000) });
  assert.equal(response.status, status, `${path} returned ${response.status}`);
  return response;
}

async function getJson(path, status = 200) {
  const response = await get(path, status);
  assert.match(response.headers.get('content-type') || '', /^application\/json/, `${path} content type`);
  return { body: await response.json(), headers: response.headers };
}

async function verify() {
  for (let attempt = 1; ; attempt++) {
    try {
      await get('/');
      break;
    } catch (error) {
      if (attempt >= 30) throw error;
      await wait(remote ? 2000 : 1000);
    }
  }

  const home = await get('/');
  assert.match(await home.text(), /PCB Flag Data Visualizer/);
  if (remote && new URL(origin).hostname.endsWith('.workers.dev')) {
    assert.match(home.headers.get('x-robots-tag') || '', /noindex/, 'preview must send noindex');
  }
  await get('/js/api.js');
  await get('/no-such-page', 404);

  const freshness = await getJson('/api/freshness');
  assert.equal(freshness.body.expected_interval_minutes, 240);
  const seeded = freshness.body.latest_reading !== null;
  if (!remote) assert.ok(seeded, 'the scratch database should hold the synthetic readings');

  const table = await getJson('/api/table-data?limit=1&offset=0');
  assert.deepEqual(Object.keys(table.body), ['data', 'pagination']);
  assert.equal(table.body.pagination.limit, 1);
  if (seeded) {
    assert.deepEqual(Object.keys(table.body.data[0]), ['flag_type', 'date_time', 'id']);
    assert.ok(table.headers.get('x-data-latest'), 'freshness header');
  }

  const history = await getJson('/api/flag-history');
  assert.ok(Array.isArray(history.body));
  if (seeded) assert.deepEqual(Object.keys(history.body[0]), ['date', 'time', 'timezone', 'flag_type']);

  const recent = await getJson('/api/flag-distribution');
  assert.deepEqual(Object.keys(recent.body), ['month1', 'month2', 'month3']);
  const allTime = await getJson('/api/all-time-flag-distribution');
  assert.ok(Array.isArray(allTime.body.data));

  const autumn = await getJson('/api/flags-by-day?date=2025-11-02');
  if (seeded) {
    const zones = new Set(autumn.body.map((row) => row.timezone));
    assert.deepEqual([...zones].sort(), ['CDT', 'CST'], 'the fall-back day spans both offsets');
  }
  assert.deepEqual((await getJson('/api/flags-by-day')).body, []);

  await getJson('/api/table-data?limit=0', 400);
  await getJson('/api/weather-data', 400);
  await getJson('/api/not-a-route', 404);

  if (process.argv.includes('--weather')) {
    const weather = await getJson(`/api/weather-data?date=${new Date(Date.now() - 864e5).toISOString().slice(0, 10)}`);
    assert.deepEqual(Object.keys(weather.body), ['date', 'source', 'summary', 'hourly_data', 'marine_data']);
  }

  const second = await getJson('/api/flag-history');
  console.log(
    `Verified the frontend, 404s and every API route at ${origin}` +
    ` (${seeded ? `${history.body.length} history rows` : 'empty database'};` +
    ` repeat history request read ${second.headers.get('x-d1-rows-read')} D1 rows).`,
  );
}

let server;
if (!remote) {
  await rm(persist, { recursive: true, force: true });
  await mkdir('seed', { recursive: true });
  await writeFile('seed/check.sql', toSql(generateReadings()));
  for (const args of [
    ['d1', 'migrations', 'apply', 'FLAGS', '--local', '--persist-to', persist],
    ['d1', 'execute', 'FLAGS', '--local', '--persist-to', persist, '--file', 'seed/check.sql', '--yes'],
  ]) {
    const result = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], { env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || result.stdout);
  }
  server = spawn(process.execPath, [
    'node_modules/wrangler/bin/wrangler.js', 'dev', '--local', '--persist-to', persist,
    '--ip', '127.0.0.1', '--port', '8788', '--log-level', 'error',
  ], { stdio: ['ignore', 'inherit', 'inherit'], env });
}

try {
  await verify();
  if (server) assert.equal(server.exitCode, null, 'wrangler dev exited; is port 8788 in use?');
} finally {
  if (server) server.kill();
}
