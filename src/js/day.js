import { API } from "./config.js";
import { apiGet, getHistory } from "./api.js";
import { destroyChart, isCompact, lineSeries, renderChart, tickFont } from "./charts.js";
import { beachDayRange, formatDay, formatTime, formatTimeSpan, parseInstant, todayAtBeach } from "./dates.js";
import { emptyNode, figure, h, icon, shortLabel } from "./dom.js";
import { flagBand, flagStretches } from "./flags.js";
import { formatChance, formatNumber, formatRain, formatRange, isNumber, max, withUnit } from "./format.js";
import { getOutlook } from "./outlook.js";

const title = document.getElementById("dayTitle");
const flags = document.getElementById("dayFlags");
const weatherPanel = document.getElementById("dayWeather");

const HOUR_MS = 60 * 60 * 1000;
// The charts leave this much room for their scales, so the flags above line up with their hours.
const SCALE_WIDTH = 30;

let shownDate = null;

export function showDayFlags(date) {
  const history = getHistory();
  const readings = history.filter((reading) => reading.date === date);
  title.textContent = formatDay(date);

  const forecast = getOutlook().days.get(date);
  if (date > todayAtBeach() && forecast) {
    const chance = (name, value, words) => h("p.day-chance", icon(name), h("strong", formatChance(value)), words);
    flags.replaceChildren(...(forecast.doubleRed === null
      ? [chance("flag", forecast.red, "chance of a red flag")]
      : [chance("flag", forecast.red, "chance of red or double red"), chance("flags", forecast.doubleRed, "chance of double red")]));
    return;
  }
  if (!readings.length) {
    flags.replaceChildren(emptyNode(history.length ? "No flags were recorded." : "Flags could not be loaded."));
    return;
  }

  // The evening before's last reading still stood at midnight.
  const day = beachDayRange(date);
  const first = history.indexOf(readings[0]);
  const band = flagBand(history.slice(Math.max(0, first - 1), first + readings.length), day, Date.now());
  const percent = (share) => `${(share * 100).toFixed(2)}%`;

  flags.replaceChildren(
    h("div.day-band", { "aria-hidden": "true", style: { "--scale": `${SCALE_WIDTH}px` } }, band.map(({ flag, start, end }) => h(
      `span.flag-chip.${flag.className}`,
      { title: flag.label, style: { left: percent(start), width: percent(end - start) } },
      end - start > 0.2 && shortLabel(flag)
    ))),
    h("ol.sr-only", flagStretches(readings).map(({ flag, from, to }) => h("li", `${flag.label}, ${formatTimeSpan(from, to)}`)))
  );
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
  if (shownDate === date) renderWeather(weather, beachDayRange(date));
}

function renderWeather(weather, day) {
  const hourly = weather?.hourly_data || [];
  destroyChart("daySurf");
  destroyChart("dayWind");
  if (!hourly.length) {
    weatherPanel.replaceChildren(emptyNode("Weather and surf could not be loaded."));
    return;
  }

  const { summary } = weather;
  const marine = weather.marine_data || [];
  const waves = marine.map((row) => row.wave_height_ft).filter(isNumber);
  const surfChart = h("div.day-chart", { id: "daySurfChart", role: "img", "aria-label": "Hourly surf height in feet" });
  const windChart = h("div.day-chart", { id: "dayWindChart", role: "img", "aria-label": "Hourly wind speed and gusts in miles per hour" });

  weatherPanel.replaceChildren(
    h("div.figures", figure("surf", "Highest surf", withUnit(max(waves), 1, "ft"))),
    surfChart,
    h("div.figures",
      figure("wind", "Highest wind", withUnit(summary.wind_max, 0, "mph")),
      isNumber(summary.wind_gust_max) && h("span.gust-key", `${formatNumber(summary.wind_gust_max, 0)} mph gusts`)),
    windChart,
    h("div.figures",
      figure("air", "Air", formatRange(summary.temp_min, summary.temp_max, "°F") || "N/A"),
      figure("rain", "Rain", formatRain(summary.precipitation_sum)))
  );

  const points = (rows, key) => rows.map((row) => ({ x: Date.parse(row.time), y: row[key] })).filter(({ y }) => isNumber(y));
  renderHours("daySurf", surfChart, day, [
    lineSeries("Surf", points(marine, "wave_height_ft"), "#3fa1c0", { fill: "origin" }),
  ], { unit: "ft", digits: 1, atLeast: 3, hours: false });
  renderHours("dayWind", windChart, day, [
    lineSeries("Wind", points(hourly, "wind_speed"), "#9fb2c6", { fill: "origin" }),
    lineSeries("Gusts", points(hourly, "wind_gust"), "#e7eef6", { borderDash: [5, 5] }),
  ], { unit: "mph", digits: 0, atLeast: 15 });
}

// The two charts share their hours, so only the lower one names them. `atLeast` keeps a calm
// day looking calm.
function renderHours(key, container, day, datasets, { unit, digits, atLeast, hours = true }) {
  const font = tickFont();
  const iso = (time) => new Date(time).toISOString();
  renderChart(key, container, {
    type: "line",
    data: { datasets },
    options: {
      interaction: { mode: "index", intersect: false },
      scales: {
        // Real time, so a 23 or 25-hour day keeps every hour the same width.
        x: {
          type: "linear",
          min: Date.parse(day.from),
          max: Date.parse(day.to),
          grid: { drawTicks: hours },
          ticks: {
            display: hours,
            font,
            maxRotation: 0,
            align: "start",
            stepSize: (isCompact() ? 6 : 4) * HOUR_MS,
            callback: (time) => (time < Date.parse(day.to) ? parseInstant(iso(time)).toFormat("ha") : ""),
          },
        },
        y: { beginAtZero: true, suggestedMax: atLeast, ticks: { font, maxTicksLimit: 4 }, afterFit: (scale) => { scale.width = SCALE_WIDTH; } },
      },
      plugins: {
        tooltip: {
          callbacks: {
            title: ([item]) => (item ? formatTime(iso(item.parsed.x)) : ""),
            label: ({ dataset, parsed }) => `${dataset.label}: ${formatNumber(parsed.y, digits)} ${unit}`,
          },
        },
      },
    },
  });
}
