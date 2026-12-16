// Synthetic flag readings for local development, the tests and the smoke test.
// Never production data. Deterministic for a given end time, so tests and
// local databases agree.
//
// The shape follows the real dbo.flag_data (owner's inventory, 2026-12-15) so
// the viewer meets the same quirks locally:
// - manual and test runs at arbitrary minutes and seconds from the first
//   reading on 2024-09-15 until 2024-10-06;
// - the scraper's UTC schedule: every two hours from 2024-09-22, every four
//   hours (00, 04, ... 20) from 2025-02-28;
// - the real multi-day gaps, which are never backfilled;
// - ids in insertion order, not time order: 2025-07-26 to 2025-08-17 was
//   backfilled after the 2025-09-06T16:00Z reading, and some ids were never
//   used;
// - every flag type the scraper writes, including No Flag, which Azure has
//   never stored;
// - extra readings either side of Central midnight and inside the skipped and
//   repeated hours of every DST change with data (2025 and 2026).

export const FLAG_TYPES = [
  "No Flag",
  "Yellow Flag",
  "Yellow Over Purple Flag",
  "Red Flag",
  "Red Over Purple Flag",
  "Double Red Flag",
];

// Relative frequency of each flag after a change.
const WEIGHTS = [1, 14, 2, 5, 1, 2];

export const FIRST_READING = "2024-09-15T17:58:00Z";
const MANUAL_RUNS_UNTIL = "2024-10-07T00:00:00Z";
const TWO_HOURLY_FROM = "2024-09-22T00:00:00Z";
const FOUR_HOURLY_FROM = "2025-02-28T00:00:00Z";

/** UTC days with no readings, [first, after last). Approximates the real gaps. */
export const GAPS = [
  ["2024-10-09", "2024-12-06"],
  ["2024-12-14", "2025-01-01"],
  ["2025-01-09", "2025-02-01"],
  ["2025-02-09", "2025-02-28"],
  ["2026-07-10", "2026-07-15"],
  ["2026-08-27", "2026-09-11"],
];

/** Readings in this range were inserted after the one at insertedAfter. */
export const BACKFILL = {
  from: "2025-07-26T00:00:00Z",
  to: "2025-08-17T04:00:00Z",
  insertedAfter: "2025-09-06T16:00:00Z",
};

const FIRST_ID = 10;
export const UNUSED_IDS = [37, 38, 39, 40, 1335, 2698, 2699];

// Central DST changes: 02:00 CST -> 03:00 CDT in March, 02:00 CDT -> 01:00 CST in November.
// None falls on a scheduled slot, so each adds a reading.
export const DST_BOUNDARY_READINGS = [
  // 2025-03-09, spring forward at 08:00Z. The day runs 06:00Z to 05:00Z (23 hours).
  ["2025-03-09T05:59:59Z", "Yellow Flag"], // 23:59:59 CST, still 8 March
  ["2025-03-09T06:00:00Z", "Red Flag"], // 00:00:00 CST
  ["2025-03-09T07:59:59Z", "Red Over Purple Flag"], // 01:59:59 CST, last second before the gap
  ["2025-03-10T04:59:59Z", "Double Red Flag"], // 23:59:59 CDT, last second of 9 March
  ["2025-03-10T05:00:00Z", "Yellow Over Purple Flag"], // 00:00:00 CDT, 10 March
  // 2025-11-02, fall back at 07:00Z. The day runs 05:00Z to 06:00Z next day (25 hours).
  ["2025-11-02T04:59:59Z", "No Flag"], // 23:59:59 CDT, still 1 November
  ["2025-11-02T05:00:00Z", "Yellow Flag"], // 00:00:00 CDT
  ["2025-11-02T06:30:00Z", "Red Flag"], // 01:30 CDT, first pass through the repeated hour
  ["2025-11-02T07:30:00Z", "Double Red Flag"], // 01:30 CST, second pass
  ["2025-11-03T05:59:59Z", "Yellow Over Purple Flag"], // 23:59:59 CST, last second of 2 November
  ["2025-11-03T06:00:00Z", "Red Over Purple Flag"], // 00:00:00 CST, 3 November
  // 2026-03-08, spring forward at 08:00Z.
  ["2026-03-08T06:00:00Z", "Yellow Over Purple Flag"],
  ["2026-03-08T07:59:59Z", "Double Red Flag"],
  ["2026-03-09T04:59:59Z", "No Flag"],
  // 2026-11-01, fall back at 07:00Z.
  ["2026-11-01T05:00:00Z", "Red Over Purple Flag"],
  ["2026-11-01T06:30:00Z", "Yellow Flag"],
  ["2026-11-01T07:30:00Z", "Red Flag"],
  ["2026-11-02T05:59:59Z", "Double Red Flag"],
];

const HOUR_MS = 3_600_000;

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function pick(random) {
  const total = WEIGHTS.reduce((sum, weight) => sum + weight, 0);
  let roll = random() * total;
  for (let index = 0; index < FLAG_TYPES.length; index++) {
    roll -= WEIGHTS[index];
    if (roll < 0) return FLAG_TYPES[index];
  }
  return FLAG_TYPES[FLAG_TYPES.length - 1];
}

export const toStored = (ms) => `${new Date(ms).toISOString().slice(0, 19)}Z`;

const dayStart = (date) => Date.parse(`${date}T00:00:00Z`);
const inGap = (ms) => GAPS.some(([first, after]) => ms >= dayStart(first) && ms < dayStart(after));

/** @typedef {{ flag_type: string, date_time: string }} Reading */
/** @typedef {{ id: number, flag_type: string, date_time: string }} Row */

/**
 * Returns readings from the first reading up to `end`, ordered by time, with
 * ids in the order Azure would have inserted them.
 * @returns {Row[]}
 */
export function generateReadings({ end = new Date().toISOString(), seed = 20240915 } = {}) {
  const random = mulberry32(seed);
  const last = Date.parse(end);
  const times = new Set();

  // Manual and test runs: a burst in the first minutes, then scattered.
  const first = Date.parse(FIRST_READING);
  times.add(first);
  for (let index = 0; index < 6; index++) times.add(first + Math.floor(random() * 600) * 1000);
  const manualSpan = Date.parse(MANUAL_RUNS_UNTIL) - first;
  for (let index = 0; index < 24; index++) times.add(first + Math.floor(random() * manualSpan / 1000) * 1000);

  // The schedule.
  const switchover = Date.parse(FOUR_HOURLY_FROM);
  for (let ms = Date.parse(TWO_HOURLY_FROM); ms <= last; ms += (ms < switchover ? 2 : 4) * HOUR_MS) times.add(ms);

  const explicit = new Map(DST_BOUNDARY_READINGS.map(([dateTime, flagType]) => [Date.parse(dateTime), flagType]));
  for (const ms of explicit.keys()) times.add(ms);

  let flag = "Yellow Flag";
  const readings = [...times]
    .filter((ms) => ms <= last && !inGap(ms))
    .sort((a, b) => a - b)
    .map((ms) => {
      if (explicit.has(ms)) return { flag_type: explicit.get(ms), date_time: toStored(ms) };
      // Flags persist for a while, as on the beach.
      if (random() < 0.22) flag = pick(random);
      return { flag_type: flag, date_time: toStored(ms) };
    });

  return withInsertionIds(readings);
}

/**
 * @param {Reading[]} readings
 * @returns {Row[]}
 */
function withInsertionIds(readings) {
  const backfilled = (reading) => reading.date_time >= BACKFILL.from && reading.date_time <= BACKFILL.to;
  const onTime = readings.filter((reading) => !backfilled(reading));
  let at = onTime.findIndex((reading) => reading.date_time > BACKFILL.insertedAfter);
  if (at === -1) at = onTime.length;
  const inserted = [...onTime.slice(0, at), ...readings.filter(backfilled), ...onTime.slice(at)];

  const unused = new Set(UNUSED_IDS);
  /** @type {Map<Reading, number>} */
  const ids = new Map();
  let id = FIRST_ID;
  for (const reading of inserted) {
    while (unused.has(id)) id++;
    ids.set(reading, id++);
  }
  return readings.map((reading) => ({ id: /** @type {number} */ (ids.get(reading)), ...reading }));
}

const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;

/**
 * SQL that inserts the readings in id order, in statements well under D1's
 * size limit. With replace, it first deletes every existing row.
 */
export function toSql(readings, { chunk = 400, replace = true } = {}) {
  const ordered = [...readings].sort((a, b) => a.id - b.id);
  const statements = replace ? ["DELETE FROM flag_data;"] : [];
  for (let index = 0; index < ordered.length; index += chunk) {
    const values = ordered
      .slice(index, index + chunk)
      .map((row) => `(${quote(row.flag_type)}, ${quote(row.date_time)}, ${row.id})`)
      .join(",\n");
    statements.push(`INSERT INTO flag_data (flag_type, date_time, id) VALUES\n${values};`);
  }
  return `${statements.join("\n")}\n`;
}
