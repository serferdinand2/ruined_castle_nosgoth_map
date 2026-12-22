#!/usr/bin/env node
// The sky for the game: the same dusk as in the preview (SKY_FRAG in preview/src/look.js, kept in step by hand),
// painted into four pictures for a dome around the castle.
//
//   node tools/game_sky.js <folder for pictures> <folder for models> <units in a metre> [side]
const fs = require('node:fs');
const path = require('node:path');

const SUN = [222, 11], MOON = [52, 38];        // where they are in the layout: degrees from east to north, and height
const HORIZON = [0.37, 0.265, 0.285], ZENITH = [0.075, 0.075, 0.17];
const LOWEST = -12;                            // degrees: below that everything is mist
const RADIUS = 900;                            // metres
const MIST = -58;                              // the dome ends in a flat floor of mist; the cliff goes 2 metres deeper

const { sin, cos, floor, exp, abs, sqrt, acos, atan2, pow, max, min } = Math;
const fract = x => x - floor(x), clamp = (x, a, b) => min(max(x, a), b), mod = (a, b) => a - b * floor(a / b);
const lerp = (a, b, t) => a + (b - a) * t, mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t)), add = (a, b, k) => a.map((v, i) => v + b[i] * k);
const step = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const h2 = (x, y) => fract(sin(x * 127.1 + y * 311.7) * 43758.5453), h3 = (x, y, z) => fract(sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453);
function n2(x, y) {
  const i = floor(x), j = floor(y); let f = x - i, g = y - j;
  f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g);
  return lerp(lerp(h2(i, j), h2(i + 1, j), f), lerp(h2(i, j + 1), h2(i + 1, j + 1), f), g);
}
function fbm(x, y, times = 6, shift = 7.3) {
  let s = 0, a = 0.5;
  for (let i = 0; i < times; i++) { s += a * n2(x, y); [x, y] = [1.6 * x - 1.2 * y + shift, 1.2 * x + 1.6 * y + shift]; a *= 0.5; }
  return s;
}
const fbm3 = (x, y) => fbm(x, y, 4, 3.1);

// The shader has its y axis up and z to the south.
const turned = ([az, el]) => { const a = az * Math.PI / 180, b = el * Math.PI / 180; return [cos(b) * cos(a), sin(b), -cos(b) * sin(a)]; };
const sun = turned(SUN), moon = turned(MOON);
const flat = v => { const l = Math.hypot(v[0] + 1e-4, v[2] + 1e-4); return [(v[0] + 1e-4) / l, (v[2] + 1e-4) / l]; };
const toMoon = flat(moon), toSunFlat = flat(sun);

/** Colour of the sky (0 to 1, as on a screen) in a direction [east, north, up]. */
function colour([east, north, upward]) {
  const d = [east, upward, -north], h = d[1], az = atan2(d[2], d[0]), up = max(h, 0);
  let col = mix(HORIZON, ZENITH, pow(clamp(h, 0, 1), 0.42));
  const daz = mod(az - atan2(sun[2], sun[0]) + 3.14159, 6.28318) - 3.14159, toSun = exp(-daz * daz * 0.55);
  col = mix(col, [0.80, 0.33, 0.16], exp(-up * 5.5) * (0.12 + 0.80 * toSun));
  col = mix(col, [1.0, 0.62, 0.26], exp(-up * 13) * toSun * 0.75);
  col = add(col, [0.20, 0.05, 0.10], exp(-abs(up - 0.26) * 6) * (0.25 + 0.5 * toSun));
  // stars
  const sp = d.map(v => v * 170), c = sp.map(floor), r = h3(...c);
  if (r > 0.982) {
    const o = [1.7, 3.1, 5.3].map(k => (h3(c[0] + k, c[1] + k, c[2] + k) - 0.5) * 0.6);
    const far = Math.hypot(...sp.map((v, i) => v - c[i] - 0.5 - o[i]));
    col = add(col, [0.8, 0.85, 1.0], (1 - step(0, 0.2, far)) * (0.25 + (r - 0.982) / 0.018) * step(0.3, 0.8, h) * 0.4);
  }
  // moon
  const md = dot(d, moon), ang = acos(clamp(md, -1, 1)), mu = unit(cross(moon, [0, 1, 0])), mv = cross(mu, moon);
  const mp = [dot(d, mu) / 0.05, dot(d, mv) / 0.05], mr = Math.hypot(...mp), disc = (1 - step(0.965, 1, mr)) * (md >= 0 ? 1 : 0);
  const halo = exp(-ang * ang * 70) * 0.3 + exp(-ang * 4.5) * 0.09;
  // clouds
  const cx = d[0] / (up + 0.09) * 0.42, cy = d[2] / (up + 0.09) * 0.42;
  const c1 = fbm(cx, cy), c2 = fbm(cx + toMoon[0] * 0.07, cy + toMoon[1] * 0.07), c3 = fbm(cx + toSunFlat[0] * 0.09, cy + toSunFlat[1] * 0.09);
  const cover = step(0.27, 0.47, c1) * step(0, 0.14, h), lit = clamp((c1 - c2) * 11 + 0.3, 0, 1), fire = clamp((c1 - c3) * 10 + 0.35, 0, 1);
  const sa = acos(clamp(dot(d, sun), -1, 1)), low = exp(-up * 2.6);
  let cloud = mix([0.10, 0.085, 0.14], [0.30, 0.17, 0.20], low * 0.8);
  cloud = add(cloud, [0.85, 0.30, 0.12], fire * (0.16 + 0.95 * exp(-sa * 0.95)) * (0.45 + 0.55 * low));
  cloud = add(cloud, [0.14, 0.13, 0.18], exp(-ang * 2) * lit);
  col = add(col, [0.55, 0.5, 0.6], halo * 0.3 * (1 - cover * 0.75));
  if (disc > 0) {
    const maria = fbm3(mp[0] * 1.7 + 4, mp[1] * 1.7 + 4), crat = step(0.55, 0.62, fbm3(mp[0] * 5 + 1, mp[1] * 5 + 1)) * 0.25, limb = sqrt(max(0, 1 - mr * mr));
    const k = (0.58 + 0.42 * step(0.32, 0.62, maria) - crat) * (0.5 + 0.5 * limb) * 1.15;
    col = mix(col, mix(col, [0.93 * k, 0.91 * k, 0.86 * k], 0.72), disc * (1 - step(0.25, 0.85, cover)));
  }
  col = add(col, [1.0, 0.42, 0.14], exp(-sa * 7) * 0.55 + exp(-sa * 2.2) * 0.16);
  col = mix(col, cloud, cover * 0.9);
  col = mix(col, mix([1.0, 0.36, 0.12], [1.0, 0.80, 0.45], step(0.1, 0.24, h)), (1 - step(0.040, 0.0425, sa)) * (1 - 0.75 * cover));
  col = add(col, [1.0, 0.45, 0.16], exp(-sa * 11) * 0.35);
  // mountains
  const a = cos(az), b = sin(az);
  const mh = 0.012 + 0.075 * fbm3(a * 1.8 + 1.3, b * 1.8 + 1.3) * step(0.25, 0.75, fbm3(a * 0.8 + 4, b * 0.8 + 4)) + 0.012 * n2(a * 14, b * 14);
  const hill = mix(HORIZON, mix([0.16, 0.11, 0.15], [0.36, 0.15, 0.11], toSun), step(0, mh, h));
  col = mix(col, hill, 1 - step(mh - 0.0015, mh + 0.0015, h));
  return mix(col, HORIZON, 1 - step(-0.04, 0, h)).map(v => clamp(v, 0, 1));
}

const direction = (az, el) => { const a = az * Math.PI / 180, b = el * Math.PI / 180; return [cos(b) * cos(a), cos(b) * sin(a), sin(b)]; };

/** Quarter q of the sky: rows from the mist up to the zenith, columns from q * 90 degrees on, 3 bytes each. */
function picture(q, side) {
  const out = new Uint8Array(side * side * 3);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++)
    colour(direction(((q + x / (side - 1)) * 90) % 360, LOWEST + (90 - LOWEST) * y / (side - 1))).forEach((v, i) => { out[(y * side + x) * 3 + i] = Math.round(v * 255); });
  return out;
}

/** A 24-bit .tga, whose first row is the lowest. */
function tga(rows, side) {
  const head = Buffer.alloc(18), body = Buffer.from(rows);
  head[2] = 2; head.writeUInt16LE(side, 12); head.writeUInt16LE(side, 14); head[16] = 24;
  for (let i = 0; i < body.length; i += 3) [body[i], body[i + 2]] = [body[i + 2], body[i]];
  return Buffer.concat([head, body]);
}

/** The dome, as four models that look inwards. */
function models(radius = RADIUS, side = 1024, across = 12) {
  const rows = [-90, -50, -25, LOWEST, -6, -2, 0, 4, 8, 13, 20, 28, 37, 47, 58, 69, 80, 90], inset = t => (0.5 + t * (side - 1)) / side;
  return [0, 1, 2, 3].map(q => {
    const m = { name: `sky_${q}`, stone: `sky_${q}`, surface: 'sky', backdrop: true, smooth: false, points: [], uvs: [], faces: [] };
    for (const el of rows) for (let x = 0; x <= across; x++) {
      const p = direction((q + x / across) * 90, el).map(v => v * radius);
      m.points.push([p[0], p[1], Math.max(p[2], MIST)]);
      m.uvs.push([inset(x / across), inset(clamp((el - LOWEST) / (90 - LOWEST), 0, 1))]);
    }
    for (let y = 0; y + 1 < rows.length; y++) for (let x = 0; x < across; x++) {
      const a = y * (across + 1) + x, b = a + 1, c = a + across + 1, d = c + 1;
      if (y > 0) m.faces.push([a, d, b]);
      if (y + 2 < rows.length) m.faces.push([a, c, d]);
    }
    return m;
  });
}

module.exports = { MIST, colour, picture, tga, models };

if (require.main === module) {
  const [pictures, folder, units, side = 1024] = process.argv.slice(2);
  if (!(units > 0)) { console.error('usage: game_sky.js <folder for pictures> <folder for models> <units in a metre> [side]'); process.exit(2); }
  const { ase } = require('./game_mesh.js');
  for (let q = 0; q < 4; q++) fs.writeFileSync(path.join(pictures, `sky_${q}_map.tga`), tga(picture(q, Number(side)), Number(side)));
  const list = path.join(folder, 'models.json'), all = JSON.parse(fs.readFileSync(list, 'utf8')), sky = models(RADIUS, Number(side));
  sky.forEach(m => fs.writeFileSync(path.join(folder, m.name + '.ase'), ase(m, Number(units), 1)));
  fs.writeFileSync(list, JSON.stringify(all.concat(sky.map(m => ({ name: m.name, surface: m.surface, stone: m.stone, smooth: false, backdrop: true, triangles: m.faces.length, light: 0 }))), null, 1) + '\n');
  console.log('a sky');
}
