// The picture behind the current flag, drawn on the graphics card by js/scene.js.
// Comments stay outside the shader text, so the built files carry none.

const HEAD = `#version 300 es
precision highp float;
`;

/** Two triangles that cover the whole canvas. */
export const COVER = `${HEAD}
const vec2 corners[3] = vec2[](vec2(-1, -1), vec2(3, -1), vec2(-1, 3));
void main() { gl_Position = vec4(corners[gl_VertexID], 0, 1); }`;

/**
 * The Gulf from three meters up, looking out to sea. Colors are linear light.
 *
 * - `sky` runs from haze at the horizon to deep color overhead, warmer toward the sun.
 * - `overcast` lays noise on a flat sheet high above, lit on the side that faces the sun.
 * - `surface` adds up waves by the deep-water rule that longer ones run faster. Each is sharper
 *   at its crest, and short ones bunch up on long ones.
 * - `sea` steps along the view until it meets the water, then mixes the sky it mirrors with the
 *   green of the water itself. The flatter the angle, the more it mirrors.
 */
export const BEACH = `${HEAD}
uniform vec2 size;
uniform float horizon, time, night;
uniform vec3 sun, light, lightColor, zenith, haze, glow;
out vec4 color;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(cell), hash(cell + vec2(1, 0)), f.x), mix(hash(cell + vec2(0, 1)), hash(cell + vec2(1, 1)), f.x), f.y);
}

float billow(vec2 p) {
  float total = 0., weight = .5;
  for (int i = 0; i < 6; i++) {
    total += weight * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.7;
    weight *= .5;
  }
  return total;
}

vec3 sky(vec3 ray) {
  float up = max(ray.y, 0.);
  float toSun = max(dot(ray, sun), 0.);
  float side = .5 + .5 * dot(normalize(ray.xz + 1e-4), normalize(sun.xz + 1e-4));
  vec3 air = mix(haze, zenith, 1. - exp(-up * 4.2));
  air += glow * side * side * exp(-up * 6.5) * .55;
  air += glow * (pow(toSun, 10.) * .22 + pow(toSun, 90.) * .5 + pow(toSun, 1400.) * 5.);
  return air;
}

vec3 overcast(vec3 ray, vec3 air) {
  if (ray.y < .004) return air;
  vec2 sheet = ray.xz / (ray.y + .09) * .62 + vec2(time * .006, 0.);
  float warp = billow(sheet * .9 + 9.);
  float depth = billow(sheet + warp * .9);
  float cover = smoothstep(.56, .86, depth + .12);
  float shade = billow(sheet + warp * .9 + normalize(light.xz + 1e-4) * .16);
  float lit = clamp(.55 + (depth - shade) * 3.2, 0., 1.);
  vec3 dark = mix(haze, zenith, .45) * .8;
  vec3 bright = mix(haze * 1.05, lightColor, .5) + glow * .12;
  vec3 cloud = mix(dark, bright, lit * .85);
  return mix(air, cloud, cover * smoothstep(.004, .1, ray.y) * .8);
}

float surface(vec2 p, int count) {
  float total = 0., number = .38;
  for (int i = 0; i < count; i++) {
    float n = float(i);
    float spread = mix(.35, 2.4, min(n / 7., 1.)) * (fract(n * .618 + .21) - .5) * 2.;
    vec2 way = vec2(sin(spread), cos(spread));
    float phase = dot(way, p) * number + sqrt(9.81 * number) * time + n * 2.4;
    float crest = exp(1.6 * (sin(phase) - 1.));
    float tall = i < 3 ? .28 * pow(.55, n) : .055 * pow(.74, n - 3.);
    total += crest * tall;
    p -= way * crest * cos(phase) * tall * .9;
    number *= i < 2 ? 1.6 : 1.43;
  }
  return total;
}

vec3 sea(vec3 eye, vec3 ray) {
  float top = .7;
  float far = eye.y / -ray.y;
  float along = max((eye.y - top) / -ray.y, 0.);
  if (far < 260.) {
    for (int i = 0; i < 26; i++) {
      vec3 at = eye + ray * along;
      float gap = at.y - surface(at.xz, 9);
      if (gap < .004 * along || along > far) break;
      along += gap * .85 / max(-ray.y + .12, .16);
    }
  } else along = far;

  vec3 at = eye + ray * along;
  float reach = max(.012, along * .0035);
  int detail = along < 45. ? 15 : along < 140. ? 11 : 8;
  float here = surface(at.xz, detail);
  vec3 normal = normalize(vec3(
    here - surface(at.xz + vec2(reach, 0.), detail), reach,
    here - surface(at.xz + vec2(0., reach), detail)));
  normal = normalize(mix(normal, vec3(0, 1, 0), smoothstep(8., 420., along) * .82));

  float facing = max(dot(normal, -ray), 0.);
  float mirror = .02 + .98 * pow(1. - facing, 5.) * .92;
  vec3 bounce = reflect(ray, normal);
  bounce.y = abs(bounce.y) + .015;
  bounce = normalize(bounce);
  vec3 reflected = mix(sky(bounce), mix(haze, zenith, .4) * .8, .2);

  float day = 1. - night;
  vec3 deep = mix(vec3(.004, .010, .018), vec3(.004, .070, .105), day);
  vec3 green = mix(vec3(.006, .020, .026), vec3(.020, .270, .235), day);
  float lifted = clamp(here / top, 0., 1.);
  vec3 body = mix(deep, green, .28 + .62 * lifted * (1. - facing * .45));
  vec3 water = mix(body, reflected, mirror);

  float glint = max(dot(bounce, light), 0.);
  water += lightColor * (pow(glint, 420.) * 7. + pow(glint, 60.) * .25) * .7;

  return mix(water, sky(normalize(vec3(ray.x, .01, ray.z))), 1. - exp(-along * .0016));
}

void main() {
  vec2 place = (gl_FragCoord.xy - vec2(size.x * .5, size.y * horizon)) / size.y;
  vec3 ray = normalize(vec3(place, 1.15));
  vec3 seen = ray.y > 0. ? overcast(ray, sky(ray)) : sea(vec3(0, 3, 0), ray);

  if (ray.y > 0. && night > 0.) {
    vec2 grid = ray.xy / ray.z * 190.;
    float star = hash(floor(grid));
    float spot = smoothstep(.34, 0., length(fract(grid) - .5));
    seen += step(.991, star) * spot * fract(star * 917.) * night * smoothstep(.02, .3, ray.y) * .55;
  }
  color = vec4(seen, 1);
}`;

/**
 * Develops the picture like a photo: a graduated filter that holds the sky back behind the words,
 * so white text stays readable at any hour, but spares the sun, then exposure, the fade into the page and fine grain.
 */
export const DEVELOP = `${HEAD}
uniform sampler2D picture;
uniform vec2 size;
uniform vec4 words;
uniform vec3 page, zenith;
uniform float time, fade, horizon;
out vec4 color;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 at = gl_FragCoord.xy / size;
  vec3 seen = texture(picture, at).rgb;

  vec2 off = max(abs(at - words.xy) - words.zw, 0.) / vec2(max(.42, .9 - words.z * 2.), .34);
  float held = exp(-3. * dot(off, off));
  float bright = dot(seen, vec3(.2126, .7152, .0722));
  held *= 1. - .75 * smoothstep(.8, 3., bright) * smoothstep(0., .03, dot(off, off));
  seen = max(mix(vec3(bright), seen, 1. + .3 * held), 0.) * mix(1., .15 / (.15 + bright), held);
  seen = mix(seen, zenith * 1.1, held * .4 * smoothstep(horizon - .02, horizon + .12, at.y));

  seen = 1. - exp(-seen * 1.55);
  seen = pow(seen, vec3(1. / 2.2));
  seen = mix(page, seen, smoothstep(0., fade, at.y));
  seen += (hash(gl_FragCoord.xy + fract(time) * 61.) - .5) * .018;
  color = vec4(seen, 1);
}`;

/**
 * The cloth hangs from its left edge. Folds run out from the pole and lean, because the lower
 * edge trails the upper one, and each point also sags with its distance from the pole.
 */
export const CLOTH = `${HEAD}
uniform vec2 size, origin, cloth;
uniform float sway, wind, still;
in vec2 grid;
out vec2 weave;
out vec3 face;
out float stand;

float fold(vec2 p) {
  float loose = smoothstep(0., .4, p.x);
  float strength = .55 + min(wind, 25.) * .022;
  float main = sin(p.x * 7.2 + p.y * 1.5 - sway) * .058;
  float second = sin(p.x * 12.7 - p.y * 2.6 - sway * 1.55 + 1.3) * .02;
  float small = sin(p.x * 23. + p.y * 5.2 - sway * 2.3) * .006;
  return (main + second + small) * loose * strength * (1. - still * .55);
}

void main() {
  float e = .004;
  float z = fold(grid);
  face = vec3((z - fold(grid + vec2(e, 0))) / e, (z - fold(grid + vec2(0, e))) / e * cloth.x / cloth.y, 1.);
  stand = z;
  float sag = (1. - min(wind, 20.) / 20.) * .34 * mix(1., 1.25, still) + .03;
  vec2 at = origin + vec2(
    grid.x * cloth.x * (1. - sag * .22) + z * cloth.x * .32,
    grid.y * cloth.y + cloth.x * (sag * pow(grid.x, 1.35) + z * .62) + (grid.y - .5) * sag * cloth.y * -.12 * grid.x);
  weave = grid;
  gl_Position = vec4(at / size * vec2(2, -2) + vec2(-1, 1), 0, 1);
}`;

/**
 * Cloth in the scene's own light, with x to the right, y down and z toward the viewer.
 *
 * - The sun lights the side it is on. From behind, it glows through the weave, deeper in color.
 * - The sky lights what faces up, and sunlit sand and water light what faces down.
 * - Folds are darker where they fall back, in the shade of the ones beside them.
 * - `crease` adds the lines that pull from the two corners tied to the pole.
 */
export const FABRIC = `${HEAD}
uniform vec3 dye, light, lightColor, sky, ground;
uniform vec2 cloth;
uniform float opacity;
in vec2 weave;
in vec3 face;
in float stand;
out vec4 color;

float pull(vec2 from) {
  float reach = length(from);
  return sin(atan(from.y, from.x + .02) * 15.) * .009 * smoothstep(0., .12, reach) * exp(-reach * 4.5);
}

float crease(vec2 p) {
  float drop = cloth.y / cloth.x;
  return pull(p * vec2(1, drop)) + pull(vec2(p.x, (1. - p.y) * drop));
}

void main() {
  float e = .004;
  float here = crease(weave);
  vec2 fine = vec2(here - crease(weave + vec2(e, 0)), here - crease(weave + vec2(0, e))) / e;
  vec3 normal = normalize(vec3(face.xy * 1.9 + fine, 1));
  float toward = dot(normal, light);
  float hollow = smoothstep(-.055, .045, stand);
  float shade = mix(.45, 1., hollow);

  vec3 deep = pow(dye, vec3(1.22));
  vec3 around = mix(ground, sky, .5 - .5 * normal.y) * mix(.45, 1.1, hollow);
  float front = .5 * (sqrt(toward * toward + .02) + toward);
  float through = .5 * (sqrt(toward * toward + .02) - toward);
  vec3 seen = deep * around + lightColor * shade * (deep * front * .8 + deep * through * through * .75);

  float sheen = pow(max(dot(normal, normalize(light + vec3(0, 0, 1.2))), 0.), 14.);
  seen += (dye + .15) * lightColor * sheen * max(toward, 0.) * .12;

  vec2 thread = weave * cloth;
  float inner = min(min(weave.y, 1. - weave.y) * cloth.y, cloth.x - thread.x);
  float hem = mix(.74, 1., smoothstep(2.6, 3.4, inner)) * mix(.66, 1., smoothstep(4.6, 5.6, thread.x));
  float stitch = 1. - .16 * step(abs(inner - 5.), .5) * step(.4, fract((thread.x + thread.y) * .22));
  seen *= hem * stitch * (1. + sin(thread.x * 2.6) * sin(thread.y * 2.6) * .025);

  float most = max(max(seen.r, seen.g), max(seen.b, 1e-4));
  seen *= (1. - exp(-most * 1.55)) / most;
  color = vec4(pow(seen, vec3(1. / 2.2)), 1) * opacity;
}`;

/** A white pole that fades into the page at its foot, with a gilded ball on top, in the same light. */
export const POLE = `${HEAD}
uniform vec2 size;
uniform vec4 box;
out vec2 at;
const vec2 corners[4] = vec2[](vec2(0, 0), vec2(1, 0), vec2(0, 1), vec2(1, 1));
void main() {
  at = corners[gl_VertexID];
  gl_Position = vec4((box.xy + at * box.zw) / size * vec2(2, -2) + vec2(-1, 1), 0, 1);
}`;

export const METAL = `${HEAD}
uniform vec3 light, lightColor, sky, ground;
uniform vec4 box;
uniform float ball, foot;
in vec2 at;
out vec4 color;

vec3 lit(vec3 normal, vec3 paint, float gloss, float shine) {
  vec3 around = mix(ground, sky, .5 - .5 * normal.y) * mix(.45, 1.1, normal.z);
  float sheen = pow(max(dot(normal, normalize(light + vec3(0, 0, 1.2))), 0.), gloss);
  return paint * (around + lightColor * max(dot(normal, light), 0.)) + (lightColor + sky * .4) * sheen * shine;
}

void main() {
  vec2 p = at * 2. - 1.;
  vec3 seen;
  float alpha;
  if (ball > .5) {
    float r = dot(p, p);
    seen = lit(vec3(p, sqrt(max(1. - r, 0.))), vec3(.78, .5, .16), 22., .7);
    alpha = smoothstep(1., .86, r);
  } else {
    seen = lit(vec3(p.x, 0., sqrt(max(1. - p.x * p.x, 0.))), vec3(.8, .82, .84), 18., .1);
    alpha = smoothstep(1., .8, abs(p.x)) * smoothstep(1., 1. - foot, at.y);
  }
  color = vec4(pow(1. - exp(-seen * 1.55), vec3(1. / 2.2)), 1) * alpha;
}`;
