// Runs under Node (node --test): the sun and light in the scene behind the current flag.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromBeach, skyLight, sunPosition } from '../../src/js/sky.js';

const sun = (time) => sunPosition(new Date(time));
const near = (actual, expected, margin, message) => assert.ok(Math.abs(actual - expected) < margin, `${message}: ${actual}, expected ${expected}`);

test('the sun is where the seasons put it at Panama City Beach', () => {
  // At noon by the sun its height is 90 - latitude + tilt: 83.3 degrees in June, 36.4 in December.
  const noon = (date) => {
    const positions = Array.from({ length: 24 * 60 }, (_, minute) => sun(Date.parse(`${date}T06:00:00Z`) + minute * 60_000));
    return positions.reduce((best, position) => (position.height > best.height ? position : best));
  };
  near(noon('2026-06-21').height, 83.26, 0.1, 'June solstice');
  near(noon('2026-12-21').height, 36.39, 0.1, 'December solstice');
  near(noon('2026-03-20').bearing, 180, 0.5, 'due south at its highest');
});

test('the sun is east in the morning, west in the evening and down at night', () => {
  // On the equinox it rises due east and sets due west, about 12 hours apart.
  const rise = sun('2026-03-20T11:49:00Z');
  const set = sun('2026-03-20T23:55:00Z');
  near(rise.height, 0, 1.5, 'sunrise');
  near(rise.bearing, 90, 1.5, 'sunrise bearing');
  near(set.height, 0, 1.5, 'sunset');
  near(set.bearing, 270, 1.5, 'sunset bearing');
  assert.ok(sun('2026-12-28T06:00:00Z').height < -14, 'midnight');
});

test('from the beach, west is to the right and south is out to sea', () => {
  const west = fromBeach({ height: 0, bearing: 270 });
  const south = fromBeach({ height: 0, bearing: 180 });
  assert.ok(west[0] > 0.9);
  assert.ok(south[2] > 0.9);
  near(fromBeach({ height: 90, bearing: 0 })[1], 1, 1e-9, 'straight up');
});

test('the light changes smoothly through the day, from dark to a warm low sun to blue', () => {
  const [night, sunset, noon] = [-40, 1, 60].map(skyLight);
  assert.equal(night.night, 1);
  assert.equal(noon.night, 0);
  assert.ok(sunset.glow[0] > 3 * sunset.glow[2], 'a low sun glows orange');
  assert.ok(noon.zenith[2] > 3 * noon.zenith[0], 'a high sun leaves a blue sky');

  for (let height = -90; height < 90; height += 0.25) {
    const [now, next] = [skyLight(height), skyLight(height + 0.25)];
    ['zenith', 'haze', 'glow', 'light'].forEach((part) => now[part].forEach((value, index) => {
      near(next[part][index], value, 0.05, `${part} at ${height} degrees`);
    }));
  }
});
