import { API, BEACH_TIME_ZONE } from "./config.js";
import { apiGet } from "./api.js";
import { DateTime, beachDayRange, formatDateTime, parseInstant, todayAtBeach } from "./dates.js";
import { figure } from "./dom.js";
import { getFlagMeta, outdatedNote } from "./flags.js";
import { formatRain, isNumber, withUnit } from "./format.js";
import { flyFlag, setWind } from "./scene.js";

const card = document.getElementById("currentFlagCondition");
const flagLabel = card.querySelector(".flag-label");
const flagValue = card.querySelector(".flag-value");
const flagDesc = card.querySelector(".flag-desc");
const flagTime = card.querySelector(".flag-time");
const conditions = document.getElementById("currentConditions");

const CHECK_EVERY = 15 * 60 * 1000;

// The API's last answer and when it was asked for. A failed check keeps both, so the
// reading on screen still grows old instead of passing for the flag flying now.
let freshness = null;
let askedAt = 0;

// Checks are numbered, so one that is answered late can't replace a later one.
let asked = 0;
let answered = 0;
let nextCheck = 0;
let shown = "";

/**
 * Marks the reading on screen once it is outdated, then asks for a newer one if a
 * check is due. Returns the newest reading after a check that worked.
 */
export async function refreshCurrentFlag(checkNow = false) {
  if (freshness) showFlag();

  const now = Date.now();
  if (now < nextCheck && !checkNow) return null;
  nextCheck = now + CHECK_EVERY;
  refreshCurrentConditions();

  const check = ++asked;
  try {
    const answer = await apiGet(API.freshness);
    if (check < answered) return null;
    answered = check;
    freshness = answer;
    askedAt = now;
  } catch (error) {
    nextCheck = 0; // Try again in a minute.
    if (freshness) return null;
  }

  showFlag();
  return freshness?.latest_reading;
}

const minutesOld = () => Math.floor(freshness.age_minutes + (Date.now() - askedAt) / 60_000);

function showFlag() {
  const reading = freshness?.latest_reading;
  const warning = reading && outdatedNote(minutesOld(), freshness.stale_after_minutes);

  // Writing the same words again would make screen readers repeat the card.
  const next = [reading?.date_time, reading?.flag_type, warning, todayAtBeach()].join();
  if (next === shown) return;
  shown = next;

  if (!reading) {
    flagValue.textContent = "Unavailable";
    flagDesc.textContent = "Flag data could not be loaded.";
    return;
  }

  const flag = getFlagMeta(reading.flag_type);
  card.classList.toggle("is-outdated", Boolean(warning));
  flagLabel.textContent = warning ? "Last recorded flag" : "Current flag";
  flagLabel.classList.toggle("sr-only", !warning);
  flagValue.textContent = flag.label;
  flagDesc.textContent = warning || flag.hazard;
  flagTime.textContent = `Updated ${updatedAt(reading.date_time)}`;
  flyFlag(flag.colors, Boolean(warning));
}

/** Just the time for today's readings, and the date too for older ones. */
function updatedAt(value) {
  const date = parseInstant(value);
  return date.toISODate() === todayAtBeach() ? date.toFormat("h:mm a") : formatDateTime(value);
}

let conditionsAt = 0;

async function refreshCurrentConditions() {
  const now = DateTime.now().setZone(BEACH_TIME_ZONE);
  const today = now.toISODate();

  try {
    const weather = await apiGet(API.weatherData, beachDayRange(today));
    const current = nearestTimedRow(weather.hourly_data || [], now);
    const marine = nearestTimedRow(weather.marine_data || [], now);

    conditions.replaceChildren(
      figure("wind", "Wind", withUnit(current?.wind_speed, 0, "mph")),
      figure("surf", "Surf", withUnit(marine?.wave_height_ft, 1, "ft")),
      figure("rain", "Rain today", formatRain(weather.summary?.precipitation_sum))
    );
    if (isNumber(current?.wind_speed)) setWind(current.wind_speed);
    conditionsAt = Date.now();
  } catch (error) {
    // One failed request doesn't blank figures from the last hour.
    if (Date.now() - conditionsAt > 60 * 60 * 1000) conditions.textContent = "Weather and surf could not be loaded.";
  }
}

function nearestTimedRow(rows, target) {
  return rows
    .map((row) => ({ row, time: DateTime.fromISO(row.time, { zone: "utc" }) }))
    .filter((entry) => entry.time.isValid)
    .sort((a, b) => Math.abs(a.time.diff(target).as("minutes")) - Math.abs(b.time.diff(target).as("minutes")))[0]?.row;
}
