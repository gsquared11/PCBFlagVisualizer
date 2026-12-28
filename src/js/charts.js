import { shortLabel } from "./dom.js";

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
  defaults.plugins.legend.display = false; // The flags at the top of the tab are the key.
  Object.assign(defaults.plugins.tooltip, {
    backgroundColor: "#07151f",
    borderColor: "rgba(255, 255, 255, 0.14)",
    borderWidth: 1,
    padding: 12,
    displayColors: false,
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

// Smaller type on phones.
export const tickFont = () => ({ size: isCompact() ? 12 : 14 });

export function lineSeries(label, data, color, extra = {}) {
  return { label, data, borderColor: color, backgroundColor: `${color}1f`, borderWidth: 2, pointRadius: 0, tension: 0.25, ...extra };
}

/** One flag's band of a stacked bar, with a gap in the panel's color between bands. */
export function flagSeries(flag, data) {
  return { label: shortLabel(flag), data, backgroundColor: flagFill(flag), borderColor: "#14283d", borderWidth: 1, borderSkipped: false, stack: "flags" };
}

// A pair of different flags is striped in both colors.
function flagFill({ colors: [top, bottom = top] }) {
  if (top === bottom) return top;
  const tile = document.createElement("canvas");
  tile.width = 20;
  tile.height = 20;
  const context = tile.getContext("2d");
  context.fillStyle = top;
  context.fillRect(0, 0, 20, 20);
  context.strokeStyle = bottom;
  context.lineWidth = 7;
  for (const x of [-20, 0, 20]) {
    context.moveTo(x - 5, 25);
    context.lineTo(x + 25, -5);
  }
  context.stroke();
  const pattern = context.createPattern(tile, "repeat");
  pattern.setTransform(new DOMMatrix().scale(0.5)); // Twice the detail, for sharp screens
  return pattern;
}
