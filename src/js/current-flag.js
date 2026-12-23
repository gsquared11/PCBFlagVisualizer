import { API, BEACH_TIME_ZONE } from "./config.js";
import { apiGet } from "./api.js";
import { DateTime, beachDayRange, formatDate, formatDateTime, formatTime } from "./dates.js";
import { h, statNode } from "./dom.js";
import { getFlagMeta, outdatedNote, removeFlagClasses, severityLabel } from "./flags.js";
import { formatNumber, isNumber } from "./format.js";

const card = document.getElementById("currentFlagCondition");
const flagpole = document.getElementById("flagpole");
const flagLabel = card.querySelector(".flag-label");
const flagValue = card.querySelector(".flag-value");
const flagDesc = card.querySelector(".flag-desc");
const flagStats = card.querySelector(".flag-stats");
const conditionsTime = document.getElementById("currentConditionsTime");
const conditionsGrid = document.getElementById("currentConditionsGrid");
const conditionsNote = document.getElementById("currentMeaning");

// The flag is drawn as thin vertical slices so each can ride the wave a beat behind its neighbor.
flagpole.querySelectorAll(".flagpole-flag").forEach((flag) => {
  flag.append(...Array.from({ length: 30 }, (_, index) => h("span", { style: { "--i": index } })));
});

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
  const next = [reading?.date_time, reading?.flag_type, warning].join();
  if (next === shown) return;
  shown = next;

  if (!reading) {
    flagValue.textContent = "Unavailable";
    flagDesc.textContent = "Flag data could not be loaded.";
    return;
  }

  const flag = getFlagMeta(reading.flag_type);
  removeFlagClasses(card);
  card.classList.add(flag.className);
  card.classList.toggle("is-outdated", Boolean(warning));
  flagLabel.textContent = warning ? "Last recorded flag" : "Current flag";
  flagValue.textContent = flag.label;
  flagDesc.textContent = warning || flag.description;
  flagStats.replaceChildren(statNode("Updated", formatDateTime(reading.date_time) || "Unknown"));
  if (!warning) flagStats.append(statNode("Hazard", severityLabel(flag.severity)));
  flagpole.classList.add("is-raised");
}

let conditionsAt = 0;

async function refreshCurrentConditions() {
  const now = DateTime.now().setZone(BEACH_TIME_ZONE);
  const today = now.toISODate();

  try {
    const weather = await apiGet(API.weatherData, beachDayRange(today));
    const current = nearestTimedRow(weather.hourly_data || [], now);
    const marine = nearestTimedRow(weather.marine_data || [], now);
    const rain = weather.summary?.precipitation_sum;

    conditionsTime.textContent = current?.time ? `Near ${formatTime(current.time)}` : formatDate(today);
    showConditions(current?.wind_speed, current?.wind_gust, marine?.wave_height_ft, rain);
    conditionsNote.replaceChildren();
    setFlagWind(current?.wind_speed);
    conditionsAt = Date.now();
  } catch (error) {
    // One failed request doesn't blank figures from the last hour.
    if (Date.now() - conditionsAt > 60 * 60 * 1000) showConditionsUnavailable();
  }
}

function nearestTimedRow(rows, target) {
  return rows
    .map((row) => ({ row, time: DateTime.fromISO(row.time, { zone: "utc" }) }))
    .filter((entry) => entry.time.isValid)
    .sort((a, b) => Math.abs(a.time.diff(target).as("minutes")) - Math.abs(b.time.diff(target).as("minutes")))[0]?.row;
}

function showConditions(wind, gusts, surf, rain) {
  const metric = (label, value, digits, unit) =>
    h("div.condition-metric", h("span", label), h("strong", value == null ? "N/A" : `${formatNumber(value, digits)} ${unit}`));

  conditionsGrid.replaceChildren(
    metric("Wind", wind, 0, "mph"),
    metric("Gusts", gusts, 0, "mph"),
    metric("Surf", surf, 1, "ft"),
    metric("Rain", rain, 2, "in")
  );
}

function showConditionsUnavailable() {
  conditionsTime.textContent = "Unavailable";
  showConditions();
  conditionsNote.textContent = "Weather and surf data could not be loaded.";
}

// Windier conditions make the flag wave faster and wider.
function setFlagWind(mph) {
  const wind = isNumber(mph) ? Math.min(mph, 30) : 8;
  flagpole.style.setProperty("--wave-duration", `${(3.4 - wind * 0.07).toFixed(2)}s`);
  flagpole.style.setProperty("--wave-scale", (0.6 + wind / 25).toFixed(2));
}
