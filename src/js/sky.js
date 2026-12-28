// The light over Panama City Beach at a given moment, for the scene at the top of the page.
const LATITUDE = 30.1766;
const LONGITUDE = -85.8055;
/** The view is a little east of straight out to sea, which keeps a low sun clear of the text. */
const FACING = 195;

const RAD = Math.PI / 180;
const sin = (degrees) => Math.sin(degrees * RAD);
const cos = (degrees) => Math.cos(degrees * RAD);

/**
 * Where the sun is, in degrees: `height` above the horizon and `bearing` clockwise from north.
 * The Astronomical Almanac's short formula, good to 0.1 degree.
 */
export function sunPosition(time) {
  const days = Number(time) / 86_400_000 - 10_957.5; // Since noon UTC on January 1, 2000
  const anomaly = 357.529 + 0.98560028 * days;
  const longitude = 280.459 + 0.98564736 * days + 1.915 * sin(anomaly) + 0.02 * sin(2 * anomaly);
  const tilt = 23.439 - 0.00000036 * days;

  const ascension = Math.atan2(cos(tilt) * sin(longitude), cos(longitude)) / RAD;
  const declination = Math.asin(sin(tilt) * sin(longitude)) / RAD;
  const hour = 15 * (18.697374558 + 24.06570982441908 * days) + LONGITUDE - ascension;

  const height = Math.asin(sin(LATITUDE) * sin(declination) + cos(LATITUDE) * cos(declination) * cos(hour)) / RAD;
  const west = Math.atan2(sin(hour), cos(hour) * sin(LATITUDE) - Math.tan(declination * RAD) * cos(LATITUDE)) / RAD;
  return { height, bearing: (west + 180) % 360 };
}

/** A direction as seen from the beach: x to the right, y up and z out to sea. */
export function fromBeach({ height, bearing }) {
  return [cos(height) * sin(bearing - FACING), sin(height), cos(height) * cos(bearing - FACING)];
}

// The sky by the sun's height: overhead, the haze at the horizon, the glow around the sun and
// the direct light. Linear light, so the horizon can be brighter than white.
const HOURS = [
  { height: -16, zenith: [0.004, 0.009, 0.022], haze: [0.012, 0.026, 0.05], glow: [0, 0, 0], light: [0.1, 0.13, 0.19] },
  { height: -8, zenith: [0.008, 0.02, 0.055], haze: [0.045, 0.06, 0.11], glow: [0.06, 0.03, 0.05], light: [0.08, 0.1, 0.16] },
  { height: -3, zenith: [0.02, 0.055, 0.14], haze: [0.2, 0.15, 0.2], glow: [0.55, 0.2, 0.1], light: [0.2, 0.15, 0.17] },
  { height: 1, zenith: [0.04, 0.115, 0.26], haze: [0.38, 0.29, 0.28], glow: [1, 0.42, 0.14], light: [0.8, 0.42, 0.22] },
  { height: 8, zenith: [0.03, 0.125, 0.33], haze: [0.36, 0.4, 0.44], glow: [0.8, 0.5, 0.26], light: [1.05, 0.8, 0.55] },
  { height: 25, zenith: [0.014, 0.1, 0.32], haze: [0.22, 0.4, 0.54], glow: [0.45, 0.4, 0.32], light: [1.15, 1.05, 0.92] },
];

/** The colors of the sky when the sun is at this height, and `night` from 0 to 1. */
export function skyLight(height) {
  const after = HOURS.findIndex((hour) => hour.height > height);
  const high = HOURS.at(after); // The last once the sun is high
  const low = after > 0 ? HOURS[after - 1] : high;
  const amount = low === high ? 0 : (height - low.height) / (high.height - low.height);
  const between = (key) => low[key].map((value, index) => value + (high[key][index] - value) * amount);
  return {
    zenith: between("zenith"),
    haze: between("haze"),
    glow: between("glow"),
    light: between("light"),
    night: Math.min(1, Math.max(0, (-height - 2) / 10)),
  };
}
