// The five flag routes. Each mirrors a function in the retired
// api/function_app.py: same query parameters, same JSON keys and key order.
// They compute from the ordered snapshot of flag_data (see snapshot.ts)
// rather than querying D1 themselves.

import { HttpError } from "./http";
import { Row, lowerBound } from "./snapshot";
import {
  CalendarDate,
  DATA_START_UTC,
  centralDayRange,
  centralMonthStart,
  formatStoredUtc,
  monthName,
  parseCalendarDate,
  parseStoredUtc,
  toCentral,
} from "./time";

export const DEFAULT_LIMIT = 100;
/** Larger requests are clamped; the effective limit is echoed in pagination. */
export const MAX_LIMIT = 1000;

interface FlagCount {
  flag_type: string;
  count: number;
}

/** Highest count first, then flag name, as the SQL ORDER BY in Python ranked them. */
function byCountThenName<T extends { flag_type: string }>(count: (item: T) => number) {
  return (a: T, b: T) => count(b) - count(a) || (a.flag_type < b.flag_type ? -1 : a.flag_type > b.flag_type ? 1 : 0);
}

// ---------------------------------------------------------------- table-data

export interface TableDataParams {
  limit: number;
  offset: number;
}

function parseCount(name: string, value: string | null, fallback: number, minimum: number): number {
  // Python: int(value) if value else default. An empty value means the default.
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

/** Newest first: ORDER BY date_time DESC, id DESC with OFFSET and FETCH NEXT. */
export function tableData(rows: Row[], { limit, offset }: TableDataParams) {
  const total = rows.length;
  const data = [];
  for (let index = total - 1 - offset; index >= 0 && data.length < limit; index--) {
    const [id, flagType, dateTime] = rows[index];
    // Azure returned SELECT * in table order, with the naive SQL datetime's
    // isoformat(): UTC without a suffix.
    data.push({ flag_type: flagType, date_time: dateTime.slice(0, 19), id });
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

// --------------------------------------------------------- flag-distribution

export interface DistributionWindow {
  /** Central year and month of the current month; the three before it are reported. */
  year: number;
  month: number;
}

export function currentMonth(now: number): DistributionWindow {
  const central = toCentral(now);
  return { year: central.year, month: central.month };
}

/**
 * Readings per flag for each of the three calendar months before the current
 * one, month1 being the most recent. Months are Central calendar months.
 */
export function flagDistribution(rows: Row[], { year, month }: DistributionWindow) {
  const [currentStart, month1Start, month2Start, month3Start] = [0, 1, 2, 3].map((back) =>
    formatStoredUtc(centralMonthStart(year, month - back)),
  );
  const minimum = month3Start > DATA_START_UTC ? month3Start : DATA_START_UTC;

  const counts = new Map<string, { flag_type: string; months: [number, number, number] }>();
  for (let index = lowerBound(rows, minimum); index < rows.length; index++) {
    const [, flagType, dateTime] = rows[index];
    if (dateTime >= currentStart) break;
    const slot = dateTime >= month1Start ? 0 : dateTime >= month2Start ? 1 : 2;
    const entry = counts.get(flagType) ?? { flag_type: flagType, months: [0, 0, 0] };
    entry.months[slot] += 1;
    counts.set(flagType, entry);
  }

  const ranked = [...counts.values()].sort(byCountThenName((item) => item.months[0] + item.months[1] + item.months[2]));
  const report = (slot: 0 | 1 | 2, back: number) => ({
    name: monthName(year, month - back),
    data: ranked
      .filter((item) => item.months[slot] > 0)
      .map((item): FlagCount => ({ flag_type: item.flag_type, count: item.months[slot] })),
  });
  return { month1: report(0, 1), month2: report(1, 2), month3: report(2, 3) };
}

// ------------------------------------------------ all-time-flag-distribution

export function allTimeFlagDistribution(rows: Row[]) {
  const counts = new Map<string, number>();
  for (let index = lowerBound(rows, DATA_START_UTC); index < rows.length; index++) {
    const flagType = rows[index][1];
    counts.set(flagType, (counts.get(flagType) ?? 0) + 1);
  }
  const data = [...counts].map(([flag_type, count]): FlagCount => ({ flag_type, count }));
  return { data: data.sort(byCountThenName((item) => item.count)) };
}

// -------------------------------------------------------------- flags-by-day

/** null means no date was given, which Python answered with []. */
export function parseFlagsByDay(params: URLSearchParams): CalendarDate | null {
  const value = params.get("date");
  if (!value) return null;
  const date = parseCalendarDate(value);
  if (!date) throw new HttpError(400, "date must be a valid YYYY-MM-DD date");
  return date;
}

/** Readings within one Central calendar day, which is 23 or 25 hours long at DST changes. */
export function flagsByDay(rows: Row[], date: CalendarDate) {
  const { start, end } = centralDayRange(date);
  const last = formatStoredUtc(end);
  const result = [];
  for (let index = lowerBound(rows, formatStoredUtc(start)); index < rows.length && rows[index][2] < last; index++) {
    const [, flagType, dateTime] = rows[index];
    const central = toCentral(parseStoredUtc(dateTime));
    result.push({
      time: central.time,
      timezone: central.timezone,
      flag_type: flagType.trim(),
      date_time: central.iso,
    });
  }
  return result;
}

// -------------------------------------------------------------- flag-history

export function flagHistory(rows: Row[]) {
  const result = [];
  for (let index = lowerBound(rows, DATA_START_UTC); index < rows.length; index++) {
    const [, flagType, dateTime] = rows[index];
    const central = toCentral(parseStoredUtc(dateTime));
    result.push({
      date: central.date,
      time: central.time,
      timezone: central.timezone,
      flag_type: flagType.trim(),
    });
  }
  return result;
}
