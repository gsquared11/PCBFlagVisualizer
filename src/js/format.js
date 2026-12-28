export function formatRange(minValue, maxValue, suffix) {
  if (!isNumber(minValue) || !isNumber(maxValue)) return "";
  return `${formatNumber(minValue, 0)}-${formatNumber(maxValue, 0)}${suffix}`;
}

export function formatNumber(value, digits = 1) {
  return isNumber(value) ? Number(value).toFixed(digits) : "N/A";
}

export function withUnit(value, digits, unit) {
  return isNumber(value) ? `${formatNumber(value, digits)} ${unit}` : "N/A";
}

/** Rain in inches, without the decimals on a dry day. */
export function formatRain(inches) {
  return withUnit(inches, inches > 0 ? 2 : 0, "in");
}

export function formatInteger(value) {
  return new Intl.NumberFormat("en-US").format(value || 0);
}

/** A chance from 0 to 1 to the nearest 5%, which is as fine as the backtest supports. */
export function formatChance(chance) {
  if (chance < 0.05) return "<5%";
  if (chance > 0.95) return ">95%";
  return `${Math.round(chance * 20) * 5}%`;
}

export function titleCase(value) {
  return String(value).replace(/\w\S*/g, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
}

export function isNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

export function max(values) {
  return values.length ? Math.max(...values) : null;
}

export function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function formatDuration(hours) {
  if (!isNumber(hours)) return "N/A";
  const days = Number((hours / 24).toFixed(1));
  return `${days} ${days === 1 ? "day" : "days"}`;
}
