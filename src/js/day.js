import { API } from "./config.js";
import { apiGet, getHistory } from "./api.js";
import { destroyChart, isCompact, lineSeries, renderChart, tickFont } from "./charts.js";
import { beachDayRange, formatDay, formatTimeSpan, hourKey, hourLabels } from "./dates.js";
import { emptyNode, h, summaryCard } from "./dom.js";
import { flagStretches } from "./flags.js";
import { formatNumber, formatRange, isNumber, max } from "./format.js";

const title = document.getElementById("dayTitle");
const flagList = document.getElementById("dayFlags");
const weatherSummary = document.getElementById("dayWeather");
const charts = document.getElementById("dayCharts");
const surfChart = document.getElementById("daySurfChart");
const windChart = document.getElementById("dayWindChart");

let shownDate = null;

export function showDayFlags(date) {
  const history = getHistory();
  const readings = history.filter((reading) => reading.date === date);
  title.textContent = formatDay(date);

  if (!readings.length) {
    flagList.replaceChildren(emptyNode(history.length ? "No flags were recorded." : "Flags could not be loaded."));
    return;
  }

  flagList.replaceChildren(h("ol.flags-list", flagStretches(readings).map(({ flag, from, to }) => h(
    "li.flag-entry",
    h(`span.flag-chip.${flag.className}`),
    h("strong", flag.label),
    h("span.flag-entry-time", formatTimeSpan(from, to))
  ))));
}

export async function loadDay(date) {
  shownDate = date;
  showDayFlags(date);

  let weather;
  try {
    // The API works in UTC, so a beach day is asked for as its UTC range: 23, 24 or 25 hours.
    weather = await apiGet(API.weatherData, beachDayRange(date));
  } catch (error) {
    weather = null;
  }
  // Another day may have been chosen while this one loaded.
  if (shownDate === date) renderWeather(weather);
}

function renderWeather(weather) {
  const hourly = weather?.hourly_data || [];
  const marine = weather?.marine_data || [];
  charts.classList.toggle("hidden", !hourly.length);

  if (!hourly.length) {
    destroyChart("daySurf");
    destroyChart("dayWind");
    weatherSummary.replaceChildren(emptyNode("Weather and surf could not be loaded."));
    return;
  }

  const { summary } = weather;
  const values = (key) => marine.map((row) => row[key]).filter(isNumber);
  const waves = values("wave_height_ft");
  const currents = values("ocean_current_mph");
  const withUnit = (value, digits, unit) => (isNumber(value) ? `${formatNumber(value, digits)} ${unit}` : "N/A");

  weatherSummary.replaceChildren(
    summaryCard("Highest surf", withUnit(max(waves), 1, "ft"), currents.length && `current ${formatNumber(max(currents), 1)} mph`),
    summaryCard("Highest wind", withUnit(summary.wind_max, 0, "mph"), isNumber(summary.wind_gust_max) && `gusts to ${formatNumber(summary.wind_gust_max, 0)} mph`),
    summaryCard("Air", formatRange(summary.temp_min, summary.temp_max, "°F")),
    summaryCard("Rain", withUnit(summary.precipitation_sum, 2, "in"))
  );

  // Rows are matched by UTC hour, which stays unique on the 25-hour fall-back day.
  const labels = hourLabels(hourly.map((row) => row.time));
  const surfByHour = new Map(marine.map((row) => [hourKey(row.time), row.wave_height_ft]));
  renderHours("daySurf", surfChart, labels, [
    lineSeries("Surf", hourly.map((row) => surfByHour.get(hourKey(row.time)) ?? null), "#3fa1c0", { fill: "origin", spanGaps: true }),
  ], "ft", 1);
  renderHours("dayWind", windChart, labels, [
    lineSeries("Wind", hourly.map((row) => row.wind_speed), "#9fb2c6", { fill: "origin" }),
    lineSeries("Gusts", hourly.map((row) => row.wind_gust), "#e7eef6", { borderDash: [5, 5] }),
  ], "mph", 0);
}

function renderHours(key, container, labels, datasets, unit, digits) {
  const font = tickFont();
  renderChart(key, container, {
    type: "line",
    data: { labels, datasets },
    options: {
      interaction: { mode: "index", intersect: false },
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            font,
            maxRotation: 0,
            autoSkip: false,
            callback: function tickLabel(value, index) {
              return index % (isCompact() ? 6 : 4) === 0 ? this.getLabelForValue(value) : "";
            },
          },
        },
        y: { beginAtZero: true, ticks: { font, maxTicksLimit: 5 } },
      },
      plugins: {
        legend: { display: datasets.length > 1 },
        tooltip: { callbacks: { label: ({ dataset, parsed }) => `${dataset.label}: ${formatNumber(parsed.y, digits)} ${unit}` } },
      },
    },
  });
}
