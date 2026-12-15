// America/Chicago conversions for the API.
//
// Readings are stored as UTC instants. The Python API converted each one with
// pytz; here Intl supplies the zone rules, but only to find each year's offset
// changes. Converting a reading is then plain arithmetic, which keeps a
// several-thousand-row history well inside the Workers CPU budget.

export const BEACH_TIME_ZONE = "America/Chicago";

// Consistent collection starts at midnight Central on 2025-02-28.
export const DATA_START_DATE = "2025-02-28";

const MINUTE = 60_000;
const DAY = 86_400_000;

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const offsetFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: BEACH_TIME_ZONE,
  timeZoneName: "longOffset",
});
const nameFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: BEACH_TIME_ZONE,
  timeZoneName: "short",
});

interface ZoneState {
  offsetMinutes: number;
  abbreviation: string;
}

interface Segment extends ZoneState {
  start: number;
  end: number;
}

function zoneName(format: Intl.DateTimeFormat, ms: number): string {
  return format.formatToParts(ms).find((part) => part.type === "timeZoneName")?.value ?? "";
}

function zoneStateAt(ms: number): ZoneState {
  const offset = zoneName(offsetFormat, ms); // "GMT-06:00", or "GMT" at zero
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(offset);
  const offsetMinutes = match ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : 0;
  return { offsetMinutes, abbreviation: zoneName(nameFormat, ms) };
}

const segmentsByYear = new Map<number, Segment[]>();

// Splits one UTC year into spans of constant offset. Offsets are sampled at
// the start of each month, then each change is narrowed to the minute.
function segmentsForYear(year: number): Segment[] {
  const cached = segmentsByYear.get(year);
  if (cached) return cached;

  const samples = Array.from({ length: 13 }, (_, month) => Date.UTC(year, month, 1));
  const states = samples.map(zoneStateAt);
  const segments: Segment[] = [];
  let start = samples[0];

  for (let index = 1; index < samples.length; index++) {
    if (states[index].offsetMinutes === states[index - 1].offsetMinutes) continue;
    let low = samples[index - 1];
    let high = samples[index];
    while (high - low > MINUTE) {
      const middle = low + Math.floor((high - low) / 2 / MINUTE) * MINUTE;
      if (zoneStateAt(middle).offsetMinutes === states[index - 1].offsetMinutes) low = middle;
      else high = middle;
    }
    segments.push({ start, end: high, ...zoneStateAt(low) });
    start = high;
  }
  segments.push({ start, end: samples[12], ...zoneStateAt(samples[12] - MINUTE) });
  segmentsByYear.set(year, segments);
  return segments;
}

let lastSegment: Segment | null = null;

export function zoneAt(ms: number): ZoneState {
  // Readings arrive in time order, so the previous answer usually still holds.
  if (lastSegment && ms >= lastSegment.start && ms < lastSegment.end) return lastSegment;
  const segments = segmentsForYear(new Date(ms).getUTCFullYear());
  lastSegment = segments.find((segment) => ms >= segment.start && ms < segment.end) ?? segments[segments.length - 1];
  return lastSegment;
}

const pad = (value: number, width = 2) => String(value).padStart(width, "0");
const TWO_DIGITS = Array.from({ length: 60 }, (_, value) => pad(value));

/** Year, month and day of a count of days since 1970-01-01 (proleptic Gregorian). */
function civilFromDays(days: number): [number, number, number] {
  const shifted = days + 719_468;
  const era = Math.floor(shifted / 146_097);
  const dayOfEra = shifted - era * 146_097;
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36_524) - Math.floor(dayOfEra / 146_096)) / 365);
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const shiftedMonth = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * shiftedMonth + 2) / 5) + 1;
  const month = shiftedMonth < 10 ? shiftedMonth + 3 : shiftedMonth - 9;
  return [yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, day];
}

function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const absolute = Math.abs(minutes);
  return `${sign}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)}`;
}

export interface CentralTime {
  /** YYYY-MM-DD in Central time. */
  date: string;
  /** HH:MM in Central time. */
  time: string;
  /** CST or CDT, as pytz's tzname() reported it. */
  timezone: string;
  /** ISO 8601 with the Central offset, as Python's isoformat() wrote it. */
  iso: string;
  year: number;
  month: number;
}

// Plain arithmetic rather than Date#toISOString, which costs several times
// more per call and dominates a long history.
export function toCentral(ms: number): CentralTime {
  const zone = zoneAt(ms);
  const local = ms + zone.offsetMinutes * MINUTE;
  const days = Math.floor(local / DAY);
  const [year, month, day] = civilFromDays(days);
  const seconds = Math.floor((local - days * DAY) / 1000);
  const date = `${pad(year, 4)}-${TWO_DIGITS[month]}-${TWO_DIGITS[day]}`;
  const time = `${TWO_DIGITS[Math.floor(seconds / 3600)]}:${TWO_DIGITS[Math.floor(seconds / 60) % 60]}`;
  return {
    date,
    time,
    timezone: zone.abbreviation,
    iso: `${date}T${time}:${TWO_DIGITS[seconds % 60]}${formatOffset(zone.offsetMinutes)}`,
    year,
    month,
  };
}

/** Parses the stored UTC text, such as 2025-03-09T08:00:00Z. */
export function parseStoredUtc(value: string): number {
  return Date.parse(value);
}

/** Formats an instant the way it is stored: whole seconds, UTC, Z suffix. */
export function formatStoredUtc(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19)}Z`;
}

export interface CalendarDate {
  year: number;
  month: number;
  day: number;
  /** Zero-padded YYYY-MM-DD. */
  text: string;
}

/**
 * Parses a YYYY-MM-DD date. Like Python's strptime("%Y-%m-%d"), a one-digit
 * month or day is accepted; impossible dates are rejected.
 */
export function parseCalendarDate(value: string): CalendarDate | null {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (year < 1000 || check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day, text: `${pad(year, 4)}-${pad(month)}-${pad(day)}` };
}

/** The UTC instant of midnight Central at the start of the given day. */
export function centralMidnight(year: number, month: number, day: number): number {
  const wallClock = Date.UTC(year, month - 1, day);
  let utc = wallClock - zoneAt(wallClock).offsetMinutes * MINUTE;
  // A second pass settles the offset when the first guess straddled a change.
  utc = wallClock - zoneAt(utc).offsetMinutes * MINUTE;
  return utc;
}

/** [start, end) of a Central calendar day as UTC instants: 23, 24 or 25 hours. */
export function centralDayRange(date: CalendarDate): { start: number; end: number } {
  const next = new Date(Date.UTC(date.year, date.month - 1, date.day) + DAY);
  return {
    start: centralMidnight(date.year, date.month, date.day),
    end: centralMidnight(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate()),
  };
}

/** Midnight Central on the first of a month; month may run past 1-12. */
export function centralMonthStart(year: number, month: number): number {
  const normalized = new Date(Date.UTC(year, month - 1, 1));
  return centralMidnight(normalized.getUTCFullYear(), normalized.getUTCMonth() + 1, 1);
}

export function monthName(year: number, month: number): string {
  const normalized = new Date(Date.UTC(year, month - 1, 1));
  return `${MONTH_NAMES[normalized.getUTCMonth()]} ${normalized.getUTCFullYear()}`;
}

/** Whole Central calendar days from `from` to `to`, as Python's date subtraction counted them. */
export function centralDaysBetween(from: CalendarDate, to: CalendarDate): number {
  return Math.round((Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) / DAY);
}

export function todayInCentral(now: number): CalendarDate {
  return parseCalendarDate(toCentral(now).date)!;
}

export const DATA_START_UTC = formatStoredUtc(centralMidnight(2025, 2, 28));
