// One ordered read of flag_data per data version, shared by every route.
//
// The table holds a few thousand rows and grows by six a day. The history and
// both distributions need nearly all of them, so reading the table once and
// deriving every response from that copy costs fewer D1 rows than one query
// per route. Lookups go: this isolate's memory, then this data center's
// Cache API, then D1.

import { FlagsDb } from "./db";

/** id, flag_type, date_time (stored UTC text), ordered by date_time then id. */
export type Row = [id: number, flagType: string, dateTime: string];

/**
 * How long a copy may be reused. The data version is part of every key, so a
 * new or backfilled reading is picked up at once; this bounds only how long a
 * correction to an existing row (which keeps the version) can take to appear.
 */
export const SNAPSHOT_TTL_SECONDS = 3600;

let memo: { version: string; loadedAt: number; rows: Promise<Row[]> } | null = null;

async function readTable(db: FlagsDb): Promise<Row[]> {
  const rows = await db.all<{ id: number; flag_type: string; date_time: string }>(
    "SELECT id, flag_type, date_time FROM flag_data ORDER BY date_time, id",
  );
  return rows.map((row) => [row.id, row.flag_type, row.date_time]);
}

async function load(db: FlagsDb, version: string, origin: string, ctx: ExecutionContext): Promise<Row[]> {
  const key = new Request(`${origin}/api/_snapshot?v=${encodeURIComponent(version)}`);
  const cached = await caches.default.match(key);
  if (cached) return cached.json<Row[]>();

  const rows = await readTable(db);
  ctx.waitUntil(
    caches.default.put(
      key,
      new Response(JSON.stringify(rows), {
        headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${SNAPSHOT_TTL_SECONDS}` },
      }),
    ),
  );
  return rows;
}

export function loadSnapshot(db: FlagsDb, version: string, origin: string, ctx: ExecutionContext, now: number): Promise<Row[]> {
  // Concurrent requests in one isolate share a single load.
  if (memo?.version === version && now - memo.loadedAt < SNAPSHOT_TTL_SECONDS * 1000) return memo.rows;
  const rows = load(db, version, origin, ctx);
  memo = { version, loadedAt: now, rows };
  rows.catch(() => {
    if (memo?.rows === rows) memo = null;
  });
  return rows;
}

/** Test hook: forget the in-memory copy. */
export function resetSnapshotMemo() {
  memo = null;
}

/** Index of the first row whose date_time is at or after `dateTime`. */
export function lowerBound(rows: Row[], dateTime: string): number {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (rows[middle][2] < dateTime) low = middle + 1;
    else high = middle;
  }
  return low;
}
