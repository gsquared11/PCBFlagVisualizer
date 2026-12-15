// Synthetic flag readings for local development and the preview database.
// Never production data. Deterministic for a given range, so tests and local
// databases agree.
//
// Coverage:
// - every flag type the scraper writes;
// - readings on the scraper's UTC schedule (00, 04, ... 20), starting a week
//   before the 2025-02-28 data start so its cut-off is visible;
// - extra readings either side of Central midnight and inside the skipped and
//   repeated hours of every DST change in range (2025 and 2026);
// - one day-long outage, which the charts treat as a gap.

export const FLAG_TYPES = [
  "No Flag",
  "Yellow Flag",
  "Yellow Over Purple Flag",
  "Red Flag",
  "Red Over Purple Flag",
  "Double Red Flag",
];

// Relative frequency of each flag after a change.
const WEIGHTS = [3, 10, 2, 5, 1, 1];

export const DEFAULT_START = "2025-02-21T00:00:00Z";

// Central DST changes: 02:00 CST -> 03:00 CDT in March, 02:00 CDT -> 01:00 CST in November.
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

/** A UTC day with no readings, as after a scraper outage. */
export const OUTAGE_DAY = "2025-06-15";

const SLOT_MS = 4 * 3_600_000;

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

/**
 * Returns readings from `start` up to and including the last scheduled slot
 * at or before `end`, ordered by time and numbered from 1.
 */
export function generateReadings({ start = DEFAULT_START, end = new Date().toISOString(), seed = 20250228 } = {}) {
  const random = mulberry32(seed);
  const first = Math.ceil(Date.parse(start) / SLOT_MS) * SLOT_MS;
  const last = Math.floor(Date.parse(end) / SLOT_MS) * SLOT_MS;
  const readings = [];
  let flag = "Yellow Flag";

  for (let ms = first; ms <= last; ms += SLOT_MS) {
    if (toStored(ms).startsWith(OUTAGE_DAY)) continue;
    // Flags persist for a while, as on the beach.
    if (random() < 0.22) flag = pick(random);
    readings.push({ flag_type: flag, date_time: toStored(ms) });
  }

  for (const [dateTime, flagType] of DST_BOUNDARY_READINGS) {
    const ms = Date.parse(dateTime);
    if (ms >= Date.parse(start) && ms <= last) readings.push({ flag_type: flagType, date_time: dateTime });
  }

  readings.sort((a, b) => (a.date_time < b.date_time ? -1 : a.date_time > b.date_time ? 1 : 0));
  return readings.map((reading, index) => ({ id: index + 1, ...reading }));
}

const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;

/** SQL that replaces every row of flag_data, in statements well under D1's size limit. */
export function toSql(readings, { chunk = 400 } = {}) {
  const statements = ["DELETE FROM flag_data;"];
  for (let index = 0; index < readings.length; index += chunk) {
    const values = readings
      .slice(index, index + chunk)
      .map((row) => `(${row.id}, ${quote(row.flag_type)}, ${quote(row.date_time)})`)
      .join(",\n");
    statements.push(`INSERT INTO flag_data (id, flag_type, date_time) VALUES\n${values};`);
  }
  return `${statements.join("\n")}\n`;
}
