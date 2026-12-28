import { changeTimes, monthlyFlagDays } from "./analytics.js";
import { loadHistory, loadSurf } from "./api.js";
import { destroyChart, flagSeries, isCompact, renderChart, tickFont } from "./charts.js";
import { DateTime } from "./dates.js";
import { emptyNode, hideError, showError } from "./dom.js";
import { FLAGS, orderedFlagsFrom } from "./flags.js";
import { renderFollowUps } from "./follow-ups.js";
import { sum } from "./format.js";
import { flagsBySurf } from "./red-flag.js";
import { renderRibbon } from "./ribbon.js";

const surfFlagChart = document.getElementById("surfFlagChart");
const monthChart = document.getElementById("monthChart");
const changeTimeChart = document.getElementById("changeTimeChart");

const dayCount = (count) => `${count} ${count === 1 ? "day" : "days"}`;

// Every chart works from the same history, in beach time, so month edges and
// daylight-saving changes are handled in one place (dates.js).
export async function refreshCharts() {
  try {
    const history = await loadHistory();
    renderRibbon(history);
    renderMonths(history);
    renderFollowUps(history);
    renderChangeTimes(history);
    hideError();
    await renderSurf(history);
  } catch (error) {
    showError(`Failed to load charts: ${error.message}`);
  }
}

async function renderSurf(history) {
  let bands;
  try {
    bands = flagsBySurf(history, await loadSurf());
  } catch (error) {
    destroyChart("surfFlag");
    surfFlagChart.replaceChildren(emptyNode("Surf history could not be loaded."));
    return;
  }

  const font = tickFont();
  const series = [["yellow", "yellow flag"], ["red", "red flag"], ["doubleRed", "double red flag"]];
  renderChart("surfFlag", surfFlagChart, {
    type: "bar",
    data: {
      labels: bands.map(({ from, to }) => (from === 0 ? `<${to} ft` : to === Infinity ? `${from}+ ft` : `${from}-${to}`)),
      datasets: series.map(([key, flag]) =>
        flagSeries(FLAGS[flag], bands.map((band) => (band.total ? (band[key] / band.total) * 100 : 0)))),
    },
    options: {
      interaction: { mode: "index", intersect: false },
      scales: {
        x: { stacked: true, grid: { display: false }, ticks: { font, maxRotation: 0, autoSkip: false } },
        y: { stacked: true, max: 100, ticks: { font, maxTicksLimit: 6, callback: (value) => `${value}%` } },
      },
      plugins: {
        tooltip: {
          filter: ({ raw }) => raw > 0,
          callbacks: {
            title: ([item]) => (item ? `${item.label.replace(" ft", "")} ft` : ""),
            label: ({ dataset, dataIndex, datasetIndex, raw }) =>
              `${dataset.label}: ${Math.round(raw)}% (${dayCount(bands[dataIndex][series[datasetIndex][0]])})`,
            footer: ([item]) => (item ? dayCount(bands[item.dataIndex].total) : ""),
          },
        },
      },
    },
  });
}

function renderMonths(history) {
  const months = monthlyFlagDays(history);
  if (!months.length) {
    destroyChart("months");
    monthChart.replaceChildren(emptyNode("No flags are on record yet."));
    return;
  }

  const font = tickFont();
  const names = months.map(({ key }) => DateTime.fromISO(`${key}-01`));
  const flags = orderedFlagsFrom(months.flatMap(({ counts }) => [...counts.keys()].map((label) => ({ flag_type: label }))));
  renderChart("months", monthChart, {
    type: "bar",
    data: {
      labels: names.map((month) => month.toFormat("LLL yyyy")),
      datasets: flags.map((flag) => flagSeries(flag, months.map(({ counts }) => counts.get(flag.label) || 0))),
    },
    options: {
      interaction: { mode: "index", intersect: false },
      scales: {
        x: {
          stacked: true,
          grid: { display: false },
          ticks: {
            font,
            maxRotation: 0,
            autoSkip: false,
            // The year goes under the first month shown and each January.
            callback: (_, index) => {
              const month = names[index];
              if ((month.month - 1) % (isCompact() ? 6 : 3)) return "";
              return month.month === 1 || index < 3 ? [month.toFormat("LLL"), month.toFormat("yyyy")] : month.toFormat("LLL");
            },
          },
        },
        y: { stacked: true, max: 31, ticks: { font, stepSize: 10 } },
      },
      plugins: {
        tooltip: {
          filter: ({ raw }) => raw > 0,
          callbacks: {
            label: ({ dataset, raw }) => `${dataset.label}: ${dayCount(raw)}`,
            footer: ([item]) => (item ? `${dayCount(sum([...months[item.dataIndex].counts.values()]))} on record` : ""),
          },
        },
      },
    },
  });
}

function renderChangeTimes(history) {
  const times = changeTimes(history);
  const total = sum(times.map(({ changes }) => changes));
  if (!total) {
    destroyChart("changeTimes");
    changeTimeChart.replaceChildren(emptyNode("Not enough flag changes are on record yet."));
    return;
  }

  const font = tickFont();
  renderChart("changeTimes", changeTimeChart, {
    type: "bar",
    data: {
      labels: times.map(({ label }) => label.split(" ")),
      datasets: [{ label: "Changes", data: times.map(({ changes }) => changes), backgroundColor: "#3fa1c0", borderRadius: 4, maxBarThickness: 48 }],
    },
    options: {
      scales: {
        x: { grid: { display: false }, ticks: { font, maxRotation: 0, autoSkip: false } },
        y: { beginAtZero: true, ticks: { font, maxTicksLimit: 6, precision: 0 } },
      },
      plugins: {
        tooltip: {
          callbacks: {
            title: ([item]) => times[item.dataIndex].label,
            label: ({ raw }) => `${raw} of ${total} changes (${Math.round((raw / total) * 100)}%)`,
          },
        },
      },
    },
  });
}
