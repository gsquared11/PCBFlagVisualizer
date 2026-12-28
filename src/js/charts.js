const charts = new Map();

export const isCompact = () => window.matchMedia("(max-width: 640px)").matches;

export function applyChartDefaults() {
  const { defaults } = window.Chart;
  defaults.color = "#9fb2c6";
  defaults.borderColor = "rgba(255, 255, 255, 0.08)";
  defaults.font.family = "'Outfit Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  defaults.font.size = 14;
  defaults.font.weight = 500;
  defaults.maintainAspectRatio = false;
  defaults.plugins.legend.position = "bottom";
  Object.assign(defaults.plugins.legend.labels, { usePointStyle: true, boxWidth: 8, boxHeight: 7, padding: 16 });
  Object.assign(defaults.plugins.tooltip, {
    backgroundColor: "#07151f",
    borderColor: "rgba(255, 255, 255, 0.14)",
    borderWidth: 1,
    padding: 12,
  });
  // A chart drawn before Outfit has loaded redraws in it once it has.
  document.fonts?.load("500 14px 'Outfit Variable'").then(() => {
    for (const chart of Object.values(window.Chart.instances)) chart.update("none");
  });
}

export function renderChart(key, container, config) {
  destroyChart(key);
  container.replaceChildren();

  const canvas = document.createElement("canvas");
  container.append(canvas);
  charts.set(key, new window.Chart(canvas.getContext("2d"), config));
}

export function destroyChart(key) {
  charts.get(key)?.destroy();
  charts.delete(key);
}

// Smaller type and tighter legends on phones, for the charts that carry the most labels.
export const tickFont = () => ({ size: isCompact() ? 12 : 14 });

export const compactLegend = () => ({
  labels: isCompact() ? { boxWidth: 7, padding: 12, font: { size: 13 } } : {},
});

export function lineSeries(label, data, color, extra = {}) {
  return { label, data, borderColor: color, backgroundColor: `${color}1f`, borderWidth: 2, pointRadius: 0, tension: 0.25, ...extra };
}

/** One colored band of a stacked bar, with a gap in the panel's color between bands. */
export function stackedSeries(label, data, color) {
  return { label, data, backgroundColor: color, borderColor: "#14283d", borderWidth: 1, borderSkipped: false, stack: "flags" };
}
