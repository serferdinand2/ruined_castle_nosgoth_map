#!/usr/bin/env node
// The castle seen from above, as the picture of the game's small map, from the same solid stone as the models.
//
//   node tools/game_plan.js build/loaded.json <folder for pictures> [side]     writes plan_map.tga and planm_map.tga
//
// The layout's "radar" says which square of the ground the picture shows: {"centre": [x, y], "size": metres}.
// North is up and east is right, as in the editor's view from above; planm is the mirror image, in case the
// game lays the picture down the other way round (the actor in castle_art_c names one of them: tools/borrow.py).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const W = require('../preview/src/world.js');
const Mass = require('../preview/src/mass.js');
const { tga } = require('./game_sky.js');

const COLOURS = { valley: [8, 9, 13], pit: [16, 17, 22], ground: [30, 33, 40], yard: [46, 50, 58], room: [86, 88, 98], stairs: [124, 110, 90], wall: [170, 172, 180] };
const EYE = 1.2;                          // metres over the ground floor: what stands there is a wall
const STEPS = Array.from({ length: 21 }, (_, i) => -0.3 + 0.3 * i);    // heights up to the next floor at which a flight of stairs is looked for: its slab is 0.4 m thick
const FINE = 2;                           // a pixel is the mean of FINE x FINE spots, so edges are smooth

const inside = (x, y, poly) => poly.reduce((odd, a, i) => {
  const b = poly[(i + 1) % poly.length];
  return (a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]) ? !odd : odd;
}, false);

/** What the spot x, y of the ground floor is: a key of COLOURS. */
function kindAt(world, x, y) {
  const m = world.mass;
  if (world.plateau && !inside(x, y, world.plateau.outline)) return 'valley';
  if (STEPS.some(z => m.ownerAt(x, y, z) === Mass.HIDDEN)) return 'stairs';
  if (m.solidAt(x, y, EYE)) return 'wall';
  if (!m.solidAt(x, y, -0.3)) return 'pit';
  const it = world.items[m.roomAt(x, y, EYE)];
  if (!it) return 'ground';
  if (it.kind !== 'area') return 'room';                                  // a doorway
  return it.obj.roof || it.obj.within ? 'room' : it.obj.kind === 'outside' ? 'ground' : 'yard';
}

/** side x side pixels of red, green, blue; the first row is the southernmost. mirror: west and east change over. */
function picture(world, radar, side, mirror) {
  const out = new Uint8Array(side * side * 3), step = radar.size / side / FINE;
  const west = radar.centre[0] - radar.size / 2, south = radar.centre[1] - radar.size / 2;
  for (let row = 0; row < side; row++) for (let col = 0; col < side; col++) {
    const sum = [0, 0, 0];
    for (let j = 0; j < FINE; j++) for (let i = 0; i < FINE; i++) {
      COLOURS[kindAt(world, west + (col * FINE + i + 0.5) * step, south + (row * FINE + j + 0.5) * step)].forEach((v, k) => { sum[k] += v; });
    }
    const at = (row * side + (mirror ? side - 1 - col : col)) * 3;
    sum.forEach((v, k) => { out[at + k] = Math.round(v / FINE / FINE); });
  }
  return out;
}

module.exports = { COLOURS, kindAt, picture };

if (require.main === module) {
  const [from, folder, side = 1024] = process.argv.slice(2);
  if (!folder) { console.error('usage: game_plan.js <loaded layout.json> <folder for pictures> [side]'); process.exit(2); }
  const layout = JSON.parse(fs.readFileSync(from, 'utf8')), world = W.build(layout);
  fs.writeFileSync(path.join(folder, 'plan_map.tga'), tga(picture(world, layout.radar, Number(side)), Number(side)));
  fs.writeFileSync(path.join(folder, 'planm_map.tga'), tga(picture(world, layout.radar, Number(side), true), Number(side)));
  console.log('a plan for the small map');
}
