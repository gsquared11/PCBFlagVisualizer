// The flag routes. They compute from the ordered snapshot of flag_data (see
// snapshot.ts) rather than querying D1 themselves, and report every instant
// as stored: UTC, whole seconds, Z suffix. Local time is the frontend's job.

import { HttpError } from "./http";
import { Row, lowerBound } from "./snapshot";
import { DATA_START_UTC, TimeRange, formatInstant } from "./time";

export const DEFAULT_LIMIT = 100;
/** Larger requests are clamped; the effective limit is echoed in pagination. */
export const MAX_LIMIT = 1000;
/** The widest range /api/readings answers. The frontend asks for one day. */
export const MAX_READINGS_SPAN_MS = 31 * 86_400_000;

interface Reading {
  date_time: string;
  flag_type: string;
}

// ---------------------------------------------------------------- table-data

export interface TableDataParams {
  limit: number;
  offset: number;
}

function parseCount(name: string, value: string | null, fallback: number, minimum: number): number {
  // An empty value means the default, as in the Azure API.
  if (value === null || value === "") return fallback;
  const text = value.trim();
  if (!/^[+-]?\d+$/.test(text)) throw new HttpError(400, `${name} must be an integer`);
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed) || parsed < minimum) {
    throw new HttpError(400, `${name} must be at least ${minimum}`);
  }
  return parsed;
}

export function parseTableData(params: URLSearchParams): TableDataParams {
  return {
    limit: Math.min(parseCount("limit", params.get("limit"), DEFAULT_LIMIT, 1), MAX_LIMIT),
    offset: parseCount("offset", params.get("offset"), 0, 0),
  };
}

/** Every column in table order, newest first. */
export function tableData(rows: Row[], { limit, offset }: TableDataParams) {
  const total = rows.length;
  const data = [];
  for (let index = total - 1 - offset; index >= 0 && data.length < limit; index--) {
    const [id, flagType, dateTime] = rows[index];
    data.push({ flag_type: flagType, date_time: dateTime, id });
  }
  return {
    data,
    pagination: {
      total_rows: total,
      limit,
      offset,
      next_offset: offset + limit < total ? offset + limit : null,
    },
  };
}

// -------------------------------------------------------------- flag-history

function readingsBetween(rows: Row[], from: string, to?: string): Reading[] {
  const result: Reading[] = [];
  for (let index = lowerBound(rows, from); index < rows.length; index++) {
    const [, flagType, dateTime] = rows[index];
    if (to !== undefined && dateTime >= to) break;
    result.push({ date_time: dateTime, flag_type: flagType });
  }
  return result;
}

/** Every reading since the data start, oldest first. */
export function flagHistory(rows: Row[]): Reading[] {
  return readingsBetween(rows, DATA_START_UTC);
}

// ------------------------------------------------------------------ readings

/** Readings in [from, to), oldest first. */
export function readings(rows: Row[], range: TimeRange): Reading[] {
  return readingsBetween(rows, formatInstant(range.from), formatInstant(range.to));
}
