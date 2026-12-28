// The beach at the top of the page: the recorded flag in the current wind and in the light at the
// beach right now. It repeats what the text says, so it is hidden from screen readers. The shaders
// do the drawing; this decides what they draw.
import { BEACH, CLOTH, COVER, DEVELOP, FABRIC, METAL, POLE } from "./shaders.js";
import { fromBeach, skyLight, sunPosition } from "./sky.js";

const canvas = document.getElementById("sceneCanvas");
const scene = canvas.parentElement;
const flagBox = document.getElementById("sceneFlag"); // The page's layout places the flag...
const words = document.getElementById("sceneWords"); // ...and the text, which gets a darker sky
const stillness = window.matchMedia("(prefers-reduced-motion: reduce)");

const PAGE = [14, 28, 43].map((value) => value / 255); // --bg
const HORIZON = 0.4; // From the bottom of the scene
const HOIST_MS = 1400;
const SEA_FRAME_MS = 32; // The sea is the costly part, and 30 frames a second is plenty for it.
const MAX_SEA_PIXELS = 520_000;
const SLOW_FRAME_MS = 26;
const GRID = [56, 28];
const SAND = [0.72, 0.68, 0.6]; // How much light it reflects
const DIM_FILL = [0.31, 0.3, 0.3];
const MOON = { height: 32, bearing: 222 }; // Out of view. Only its light on the water and flag shows.

let wind = 8; // In mph
let sway = 0; // How far the ripples have run along the flag
let flag = null; // { colors: [top, bottom], outdated }
let hoistedAt = 0;
let size = null;
let gpu = null;
let frame = null;
let onScreen = true;
let lastFrame = 0;
let lastSea = -Infinity;
let detail = 1; // Drops on devices that can't keep up
let pace = 16; // The usual time between frames, in ms

/** Raises a flag, or two for a pair. An outdated one hangs still and faded, so it can't pass for the one flying now. */
export function flyFlag(colors, outdated) {
  if (flag?.colors.join() !== colors.join()) hoistedAt = performance.now();
  flag = { colors, outdated };
  if (!canvas.classList.contains("is-ready")) flagBox.replaceChildren(plainFlag(colors));
  draw();
}

/** Stronger wind pulls the flag straight and shakes it faster. */
export function setWind(mph) {
  wind = mph;
  draw();
}

function start() {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: true, powerPreference: "low-power" });
  if (!gl) return;

  const picture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, picture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const programs = {
    beach: program(gl, COVER, BEACH),
    develop: program(gl, COVER, DEVELOP),
    cloth: program(gl, CLOTH, FABRIC),
    metal: program(gl, POLE, METAL),
  };
  // Without this extension the picture can't hold light brighter than white; eight bits still work.
  const deep = Boolean(gl.getExtension("EXT_color_buffer_float"));
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const made = Object.values(programs);

  // Asking for a program before it is compiled would freeze the page.
  const whenReady = () => {
    if (gl.isContextLost()) return;
    if (parallel && !made.every(({ linked }) => gl.getProgramParameter(linked, parallel.COMPLETION_STATUS_KHR))) {
      window.setTimeout(whenReady, 50);
      return;
    }
    const failed = made.find(({ linked }) => !gl.getProgramParameter(linked, gl.LINK_STATUS));
    if (failed) {
      console.error(`Scene: ${gl.getProgramInfoLog(failed.linked)}`);
      return;
    }
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gpu = { gl, picture, deep, buffer: gl.createFramebuffer(), plain: gl.createVertexArray(), mesh: clothMesh(gl), ...programs };
    flagBox.replaceChildren();
    hoistedAt = performance.now();
    measure();
    canvas.classList.add("is-ready");
  };
  whenReady();
}

/** A program, and `use` to select it and set its uniforms by name. */
function program(gl, vertex, fragment) {
  const linked = gl.createProgram();
  [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].forEach(([type, source]) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(linked, shader);
  });
  gl.bindAttribLocation(linked, 0, "grid");
  gl.linkProgram(linked);

  const places = new Map();
  const use = (values) => {
    gl.useProgram(linked);
    Object.entries(values).forEach(([name, value]) => {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(linked, name));
      const list = Array.isArray(value) ? value : [value];
      gl[`uniform${list.length}fv`](places.get(name), list);
    });
  };
  return { linked, use };
}

function clothMesh(gl) {
  const [across, down] = GRID;
  const points = [];
  for (let row = 0; row < down; row += 1) {
    for (let column = 0; column <= across; column += 1) {
      points.push(column / across, row / down, column / across, (row + 1) / down);
    }
  }
  const mesh = gl.createVertexArray();
  gl.bindVertexArray(mesh);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  return mesh;
}

function measure() {
  if (!gpu) return;
  const { width, height, left, top } = scene.getBoundingClientRect();
  if (!width) return;
  const place = (node) => {
    const box = node.getBoundingClientRect();
    return { left: box.left - left, top: box.top - top, right: box.right - left, bottom: box.bottom - top, width: box.width };
  };
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  const seaScale = Math.min(scale, 1.25, Math.sqrt(MAX_SEA_PIXELS / (width * height))) * detail;
  size = {
    width, height, flag: place(flagBox), words: place(words),
    full: [Math.round(width * scale), Math.round(height * scale)],
    sea: [Math.round(width * seaScale), Math.round(height * seaScale)],
  };
  [canvas.width, canvas.height] = size.full;

  const { gl, picture, buffer, deep } = gpu;
  gl.bindTexture(gl.TEXTURE_2D, picture);
  if (deep) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, ...size.sea, 0, gl.RGBA, gl.HALF_FLOAT, null);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ...size.sea, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
  lastSea = -Infinity;
  // Resizing clears the canvas, so fill it before the browser shows it.
  render(performance.now());
}

function draw() {
  if (!frame) frame = window.requestAnimationFrame(render);
}

function render(now) {
  window.cancelAnimationFrame(frame);
  frame = null;
  if (!gpu || !size) return;

  const still = stillness.matches;
  const passed = Math.min(now - lastFrame, 100);
  sway += (passed / 1000) * (2.2 + wind * 0.26);
  lastFrame = now;
  if (!still && passed < 100) pace += (passed - pace) * 0.02;
  if (pace > SLOW_FRAME_MS && detail > 0.4) {
    detail *= 0.75;
    pace = 16;
    measure();
    return;
  }

  const time = still ? 40 : now / 1000;
  const sun = sunPosition(Date.now());
  const sky = skyLight(sun.height);
  if (still || now - lastSea >= SEA_FRAME_MS) {
    paintBeach(time, sun, sky);
    lastSea = now;
  }
  develop(time, sky);
  if (flag) paintFlag(sun, sky, still ? 1 : Math.min(1, (now - hoistedAt) / HOIST_MS));

  if (onScreen && !still) draw();
}

const lightFrom = (sun, sky) => fromBeach(sky.night > 0.5 ? MOON : { ...sun, height: Math.max(sun.height, 2) });

function paintBeach(time, sun, sky) {
  const { gl, buffer, beach, plain } = gpu;
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
  gl.viewport(0, 0, ...size.sea);
  gl.disable(gl.BLEND);
  beach.use({
    size: size.sea, horizon: HORIZON, time, night: sky.night,
    sun: fromBeach(sun), light: lightFrom(sun, sky), lightColor: sky.light,
    zenith: sky.zenith, haze: sky.haze, glow: sky.glow,
  });
  gl.bindVertexArray(plain);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function develop(time, sky) {
  const { gl, develop: finish, plain } = gpu;
  const { width, height, words: box } = size;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, ...size.full);
  gl.disable(gl.BLEND);
  finish.use({
    size: size.full, page: PAGE, zenith: sky.zenith, horizon: HORIZON, time, fade: 0.3,
    // Everything from the top left corner to the end of the text, as a center and half its size
    words: [box.right / 2 / width, 1 - box.bottom / 2 / height, box.right / 2 / width, box.bottom / 2 / height],
  });
  gl.bindVertexArray(plain);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

const brightness = ([red, green, blue]) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;

/** Mostly white, as eyes adjust to a sunset. In its full orange, a yellow flag would look orange too. */
function paler(color) {
  const white = brightness(color);
  return color.map((value) => white * 1.15 + (value - white) * 0.35);
}

/**
 * What lights a flag besides the sun: the sky behind the viewer, and the white sand below, which
 * throws back more light the higher the sun is. A little is added as the light dims, so red can't
 * pass for double red.
 */
function surroundings({ zenith, haze, light, night }, sunHeight) {
  const dim = Math.max(0, 1 - brightness(light)) ** 2;
  const both = (part) => [0, 1, 2].map((index) => part(index) + dim * DIM_FILL[index]);
  return {
    sky: both((index) => 0.6 * haze[index] + 0.4 * zenith[index]),
    ground: both((index) => light[index] * SAND[index] * (0.12 + 0.6 * sunHeight) * (1 - night) + 0.2 * haze[index]),
  };
}

function paintFlag(sun, sky, raised) {
  const { gl, metal, cloth, plain, mesh } = gpu;
  const { width, height, flag: box } = size;
  const [x, y, z] = lightFrom(sun, sky);
  const lit = { size: [width, height], light: [x, -y, -z], lightColor: paler(sky.light), ...surroundings(sky, y) };
  const thick = box.width > 150 ? 8 : 6;

  gl.enable(gl.BLEND);
  gl.bindVertexArray(plain);
  metal.use({ ...lit, ball: 0, foot: 0.22, box: [box.left, box.top + thick, thick, height - box.top - thick] });
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  metal.use({ ...lit, ball: 1, box: [box.left - thick * 0.45, box.top - thick * 0.5, thick * 1.9, thick * 1.9] });
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  const pair = flag.colors.length > 1;
  const reach = box.width - thick;
  const drop = reach * (pair ? 0.44 : 0.62);
  const lowered = height * 0.45 * (1 - raised) ** 3;
  gl.bindVertexArray(mesh);
  flag.colors.forEach((color, index) => {
    cloth.use({
      ...lit, dye: linear(color), cloth: [reach, drop],
      origin: [box.left + thick - 1, box.top + thick * 2.2 + index * (drop + 8) + lowered],
      sway: flag.outdated || stillness.matches ? 4 : sway + index * 0.5, wind: flag.outdated ? 0 : wind, still: Number(flag.outdated),
      opacity: flag.outdated ? 0.45 : Math.min(1, raised * 3),
    });
    const row = (GRID[0] + 1) * 2;
    for (let strip = 0; strip < GRID[1]; strip += 1) gl.drawArrays(gl.TRIANGLE_STRIP, strip * row, row);
  });
}

const linear = (hex) => [1, 3, 5].map((index) => (parseInt(hex.slice(index, index + 2), 16) / 255) ** 2.2);

/** Until the picture is ready, and for browsers without WebGL 2: the drawing from the About tab. */
function plainFlag([top, bottom]) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  svg.setAttribute("class", "flag-icon");
  svg.style.setProperty("--top", top);
  svg.style.setProperty("--bottom", bottom ?? top);
  use.setAttribute("href", bottom ? "#flag-two" : "#flag-one");
  svg.append(use);
  return svg;
}

start();
canvas.addEventListener("webglcontextlost", (event) => {
  event.preventDefault();
  gpu = null;
});
canvas.addEventListener("webglcontextrestored", start);
const resized = new ResizeObserver(measure);
[scene, words].forEach((node) => resized.observe(node));
new IntersectionObserver(([entry]) => {
  onScreen = entry.isIntersecting;
  draw();
}).observe(canvas);
stillness.addEventListener("change", draw);
window.setInterval(draw, 60_000); // With motion off, the light still follows the clock.
