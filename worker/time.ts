// Time in the API is UTC only.
//
// Readings are stored, and every API response reports instants, as ISO 8601
// UTC with whole seconds and a Z suffix: 2025-03-09T08:00:00Z. Requests name
// time ranges the same way. The API never formats or buckets local time; the
// frontend shows US Central time (America/Chicago) and turns a Central day or
// month into the UTC range it asks for.

import { HttpError } from "./http";

/** Consistent collection starts at midnight CST on 2025-02-28. */
export const DATA_START_UTC = "2025-02-28T06:00:00Z";

/** Formats an instant the way it is stored: whole seconds, UTC, Z suffix. */
export function formatInstant(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19)}Z`;
}

/** Parses stored UTC text, such as 2025-03-09T08:00:00Z. */
export function parseStoredUtc(value: string): number {
  return Date.parse(value);
}

// Date and time, optional all-zero fraction (Luxon writes .000), then Z or an offset.
const INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.0{1,9})?(?:(Z)|([+-])(\d{2}):(\d{2}))$/;

/**
 * Parses an ISO 8601 instant with an explicit zone (Z or an offset) and whole
 * seconds. Returns epoch milliseconds, or null for anything else, including
 * impossible dates and times without a zone.
 */
export function parseInstant(value: string): number | null {
  const match = INSTANT.exec(value);
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  const wallClock = Date.UTC(year, month - 1, day, hour, minute, second);
  const check = new Date(wallClock);
  if (
    year < 1000 ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute ||
    check.getUTCSeconds() !== second
  ) {
    return null;
  }
  if (match[7]) return wallClock;
  const offsetHours = Number(match[9]);
  const offsetMinutes = Number(match[10]);
  if (offsetHours > 23 || offsetMinutes > 59) return null;
  const offset = (offsetHours * 60 + offsetMinutes) * 60_000;
  return match[8] === "+" ? wallClock - offset : wallClock + offset;
}

export interface TimeRange {
  /** Inclusive start, epoch milliseconds. */
  from: number;
  /** Exclusive end, epoch milliseconds. */
  to: number;
}

/**
 * Reads the required from and to parameters: a half-open UTC range of at most
 * maxSpanMs. Throws a 400 for anything else.
 */
export function parseRange(params: URLSearchParams, maxSpanMs: number): TimeRange {
  const fromText = params.get("from");
  const toText = params.get("to");
  if (!fromText || !toText) {
    throw new HttpError(400, "from and to are required, for example from=2025-03-09T06:00:00Z&to=2025-03-10T05:00:00Z");
  }
  const from = parseInstant(fromText);
  const to = parseInstant(toText);
  if (from === null) throw new HttpError(400, "from must be an ISO 8601 time with whole seconds and Z or an offset");
  if (to === null) throw new HttpError(400, "to must be an ISO 8601 time with whole seconds and Z or an offset");
  if (to <= from) throw new HttpError(400, "to must be after from");
  if (to - from > maxSpanMs) throw new HttpError(400, `from and to may be at most ${maxSpanMs / 86_400_000} days apart`);
  return { from, to };
}
