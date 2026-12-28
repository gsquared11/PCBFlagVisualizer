import { titleCase } from "./format.js";

// `colors` has two when two flags fly on one pole, top first. Keep them in step with css/base.css.
export const FLAGS = {
  "no flag": {
    label: "No Flag",
    className: "no-flag",
    colors: ["#6f879e"],
    severity: 0,
    hazard: "Check the posted flags",
  },
  "green flag": {
    label: "Green Flag",
    className: "green-flag",
    colors: ["#36a06b"],
    severity: 1,
    hazard: "Low hazard",
  },
  "yellow flag": {
    label: "Yellow Flag",
    className: "yellow-flag",
    colors: ["#d6a32b"],
    severity: 2,
    hazard: "Medium hazard",
  },
  "purple flag": {
    label: "Purple Flag",
    className: "purple-flag",
    colors: ["#8d6fd1"],
    severity: 3,
    hazard: "Marine life",
  },
  "yellow over purple flag": {
    label: "Yellow Over Purple Flag",
    className: "yellow-over-purple-flag",
    colors: ["#d6a32b", "#8d6fd1"],
    severity: 4,
    hazard: "Medium hazard, marine life",
  },
  "red flag": {
    label: "Red Flag",
    className: "red-flag",
    colors: ["#d6504e"],
    severity: 5,
    hazard: "High hazard",
  },
  "red over purple flag": {
    label: "Red Over Purple Flag",
    className: "red-over-purple-flag",
    colors: ["#d6504e", "#8d6fd1"],
    severity: 6,
    hazard: "High hazard, marine life",
  },
  "double red flag": {
    label: "Double Red Flag",
    className: "double-red-flag",
    colors: ["#a8322f", "#a8322f"],
    severity: 7,
    hazard: "Water closed",
  },
};

export const UNKNOWN_FLAG = {
  label: "Unknown",
  className: "unknown-flag",
  colors: ["#6f879e"],
  severity: 0,
  hazard: "Check the posted flags",
};

export function getFlagMeta(value) {
  return FLAGS[normalizeFlag(value)] || {
    ...UNKNOWN_FLAG,
    label: value ? titleCase(String(value).trim()) : UNKNOWN_FLAG.label,
  };
}

export function normalizeFlag(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

/** The warning for a reading too old to call current, or null while it still counts. */
export function outdatedNote(ageMinutes, limitMinutes) {
  if (ageMinutes <= limitMinutes) return null;
  const hours = Math.floor(ageMinutes / 60);
  const age = hours < 48 ? `${hours} hours` : `${Math.floor(hours / 24)} days`;
  return `This reading is over ${age} old, so the flag may have changed. Follow the flags posted at the beach.`;
}

export function mostSevereFlag(flags) {
  return flags
    .map((flag) => getFlagMeta(flag.flag_type))
    .sort((a, b) => b.severity - a.severity)[0] || UNKNOWN_FLAG;
}

/** Consecutive readings of the same flag, in time order: { flag, from, to, readings }. */
export function flagStretches(readings) {
  const stretches = [];
  readings.forEach((reading) => {
    const flag = getFlagMeta(reading.flag_type);
    const last = stretches.at(-1);
    if (last?.flag.label === flag.label) {
      last.to = reading.date_time;
      last.readings += 1;
    } else {
      stretches.push({ flag, from: reading.date_time, to: reading.date_time, readings: 1 });
    }
  });
  return stretches;
}

const READING_HOLDS_MS = 4 * 60 * 60 * 1000;
const LATE_MS = 30 * 60 * 1000;

/**
 * The flags across a day as { flag, start, end }, with 0 for midnight and 1 for the next one.
 * A reading stands until the next, or for four hours before a gap, and never past `now`.
 */
export function flagBand(readings, { from, to }, now) {
  const [first, last] = [Date.parse(from), Date.parse(to)];
  const times = readings.map((reading) => Date.parse(reading.date_time));
  const band = [];

  readings.forEach((reading, index) => {
    const next = times[index + 1] ?? Infinity;
    const holds = times[index] + READING_HOLDS_MS;
    const start = Math.max(first, times[index]);
    const end = Math.min(next <= holds + LATE_MS ? next : holds, last, now);
    if (end <= start) return;

    const flag = getFlagMeta(reading.flag_type);
    const before = band.at(-1);
    if (before?.flag.label === flag.label && before.end === start) before.end = end;
    else band.push({ flag, start, end });
  });
  const share = (time) => (time - first) / (last - first);
  return band.map(({ flag, start, end }) => ({ flag, start: share(start), end: share(end) }));
}

export function orderedFlagsFrom(items) {
  const flags = new Map();
  items.forEach((item) => {
    const flag = getFlagMeta(item.flag_type);
    flags.set(flag.label, flag);
  });
  return [...flags.values()].sort((a, b) => a.severity - b.severity);
}
