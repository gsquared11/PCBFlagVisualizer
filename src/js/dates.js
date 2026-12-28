// Every time from the API is a UTC instant such as 2025-03-09T08:00:00Z. This
// module turns those instants into Panama City Beach time (CST or CDT) for
// display, and a beach calendar day into the UTC range the API expects.
import { BEACH_TIME_ZONE, DATA_START_DATE } from "./config.js";

export const DateTime = window.luxon.DateTime;

/** A UTC instant from the API, in beach time. */
export function parseInstant(value) {
  return DateTime.fromISO(String(value || ""), { zone: "utc" }).setZone(BEACH_TIME_ZONE);
}

/** A beach-time DateTime as the API's UTC text. */
export function toApiInstant(date) {
  return date.toUTC().toISO({ suppressMilliseconds: true });
}

/** The UTC range [from, to) of a beach calendar day (YYYY-MM-DD): 23, 24 or 25 hours. */
export function beachDayRange(date) {
  const start = DateTime.fromISO(date, { zone: BEACH_TIME_ZONE }).startOf("day");
  return { from: toApiInstant(start), to: toApiInstant(start.plus({ days: 1 })) };
}

export function todayAtBeach() {
  return DateTime.now().setZone(BEACH_TIME_ZONE).toISODate();
}

/**
 * Readings with their beach time added once: `local` (a DateTime), `date`
 * (YYYY-MM-DD), `time` (HH:mm) and `timezone` (CST or CDT). The UTC instant
 * keeps the two 1:30 AM readings of a fall-back day apart.
 */
export function withBeachTime(readings = []) {
  return readings.map((reading) => {
    const local = parseInstant(reading.date_time);
    return { ...reading, local, date: local.toISODate(), time: local.toFormat("HH:mm"), timezone: timeZoneAbbr(local) };
  });
}

export function formatDateTime(value) {
  if (!value) return "";
  const date = parseInstant(value);
  return date.isValid ? `${date.toFormat("MMM d, yyyy h:mm a")} ${timeZoneAbbr(date)}` : "";
}

export function formatDate(value) {
  const date = DateTime.fromISO(value, { zone: BEACH_TIME_ZONE });
  return date.isValid ? date.toFormat("MMM d, yyyy") : value;
}

/** A beach day with its weekday, such as "Sun, Dec 20, 2026". */
export function formatDay(date) {
  return DateTime.fromISO(date, { zone: BEACH_TIME_ZONE }).toFormat("ccc, LLL d, yyyy");
}

export function formatTime(value) {
  const date = parseInstant(value);
  return date.isValid ? `${date.toFormat("h:mm a")} ${timeZoneAbbr(date)}` : "";
}

/** "2:00 AM to 10:00 AM CST", or one time when both are the same. */
export function formatTimeSpan(from, to) {
  if (from === to) return formatTime(from);
  const start = parseInstant(from);
  const sameZone = timeZoneAbbr(start) === timeZoneAbbr(parseInstant(to));
  return `${sameZone ? start.toFormat("h:mm a") : formatTime(from)} to ${formatTime(to)}`;
}

export function parseHistoryDateTime(entry) {
  return entry.local || parseInstant(entry.date_time);
}

export function isOnOrAfterDataStart(date) {
  return date.isValid && date >= DateTime.fromISO(DATA_START_DATE, { zone: BEACH_TIME_ZONE }).startOf("day");
}

export function timeZoneAbbr(date) {
  return date.setLocale("en-US").offsetNameShort || "CT";
}
