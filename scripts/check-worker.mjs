// Smoke-tests the Worker over HTTP in the real runtime.
//
//   node scripts/check-worker.mjs            starts `wrangler dev` on a scratch
//                                            local database seeded with synthetic data
//   node scripts/check-worker.mjs <URL>      checks a deployed Worker
//   add --weather to either form to call Open-Meteo as well
//
// Vitest calls the handler directly; this catches what only a running Worker
// shows, such as entry-module export errors, asset routing and headers.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { generateReadings, toSql } from '../seed/generate.mjs';
import { isMinified } from './minified.mjs';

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

  // What is served, locally or deployed, is the minified build.
  const page = await (await get('/')).text();
  assert.match(page, /PCB Flag Data Visualizer/);
  assert.match(page, /src="?\.\/app\.js/);
  assert.match(await (await get('/js/config.js')).text(), /flagHistory:\s*"\/api\/flag-history"/);
  assert.ok(isMinified('index.html', page), '/ is not minified');
  for (const path of ['/js/api.js', '/css/base.css']) {
    assert.ok(isMinified(path, await (await get(path)).text()), `${path} is not minified`);
  }
  for (const path of ['/lib/luxon.min.js', '/lib/chart.min.js']) await get(path);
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

  const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
  if (seeded) assert.match(table.body.data[0].date_time, utc, 'table-data times are UTC');

  const history = await getJson('/api/flag-history');
  assert.ok(Array.isArray(history.body));
  if (seeded) {
    assert.deepEqual(Object.keys(history.body[0]), ['date_time', 'flag_type']);
    assert.match(history.body[0].date_time, utc, 'history times are UTC');
  }

  // 2 November 2025 in Central time: 25 hours, with the repeated 1 AM hour.
  const fallBack = 'from=2025-11-02T05:00:00Z&to=2025-11-03T06:00:00Z';
  const autumn = await getJson(`/api/readings?${fallBack}`);
  assert.ok(Array.isArray(autumn.body));
  if (seeded) {
    assert.ok(autumn.body.length > 0, 'the seed has readings on the fall-back day');
    for (const row of autumn.body) {
      assert.match(row.date_time, utc);
      assert.ok(row.date_time >= '2025-11-02T05:00:00Z' && row.date_time < '2025-11-03T06:00:00Z', row.date_time);
    }
  }

  await getJson('/api/table-data?limit=0', 400);
  await getJson('/api/readings', 400);
  await getJson('/api/weather-data', 400);
  await getJson('/api/not-a-route', 404);

  if (process.argv.includes('--weather')) {
    const weather = await getJson(`/api/weather-data?${fallBack}`);
    assert.deepEqual(Object.keys(weather.body), ['from', 'to', 'source', 'summary', 'hourly_data', 'marine_data']);
    assert.equal(weather.body.hourly_data.length, 25, 'the fall-back day has 25 hours of weather');
    assert.equal(weather.body.hourly_data[0].time, '2025-11-02T05:00:00Z');

    const { days } = (await getJson('/api/surf')).body;
    assert.equal(days[0].date, '2025-02-28');
    assert.ok(Date.parse(days.at(-1).date) > Date.now(), 'daily surf reaches past today');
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
