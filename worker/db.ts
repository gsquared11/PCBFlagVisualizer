import { parseStoredUtc } from "./time";

/**
 * Wraps the D1 binding and adds up rows_read for every query, so each
 * response can report what it cost against the D1 daily limit.
 */
export class FlagsDb {
  rowsRead = 0;
  queries = 0;

  constructor(private readonly d1: D1Database) {}

  async all<T>(sql: string, ...params: unknown[]): Promise<T[]> {
    const result = await this.d1.prepare(sql).bind(...params).all<T>();
    this.count(result.meta);
    return result.results;
  }

  async first<T>(sql: string, ...params: unknown[]): Promise<T | null> {
    const rows = await this.all<T>(sql, ...params);
    return rows[0] ?? null;
  }

  private count(meta: D1Meta) {
    this.queries += 1;
    this.rowsRead += meta.rows_read ?? 0;
  }
}

export interface LatestReading {
  id: number;
  flag_type: string;
  date_time: string;
  max_id: number;
}

/**
 * The newest reading plus the highest id. Both come from index lookups, so
 * this costs a couple of rows however large the table grows. It identifies
 * the data version for caching and reports freshness.
 */
export async function latestReading(db: FlagsDb): Promise<LatestReading | null> {
  return db.first<LatestReading>(`
    SELECT latest.id, latest.flag_type, latest.date_time, (SELECT MAX(id) FROM flag_data) AS max_id
    FROM (
      SELECT id, flag_type, date_time
      FROM flag_data
      ORDER BY date_time DESC, id DESC
      LIMIT 1
    ) AS latest
  `);
}

/** Changes whenever a reading is added, including a backfilled older one. */
export function dataVersion(latest: LatestReading | null): string {
  return latest ? `${latest.max_id}.${parseStoredUtc(latest.date_time) / 1000}` : "empty";
}
