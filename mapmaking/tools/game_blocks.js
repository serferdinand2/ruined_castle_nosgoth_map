#!/usr/bin/env node
// The unseen blocks that bodies bump into, read from the castle's stone.
//
//   node tools/game_blocks.js <loaded layout.json> <out.json>
//
// The walls are models, and a model is hit triangle by triangle. Running along such a wall leaves a fighter a few
// hundredths of a unit away from it, and the game holds a body that is nearer than a thousandth of its radius (0.03 units):
// it can't move any more, not even fall. Players hung in the air beside walls. (A simple shape inside the model is no
// better. Measured in a test room with dev/game/push.py.) In front of a BlockingVolume a body keeps 0.12 to 0.22 units, so
// every upright face gets one, which stands PROUD of the model: nobody touches the triangles from the side any more.
// People still stand on the models (steps sound right, bots walk there), so a block ends just under the top of its model.
//
// A block is convex and given by its faces: [[[x, y, z], ...], ...] in metres. tools/make_t3d.py writes them into the map.
'use strict';
const fs = require('fs'), path = require('path');
const SRC = path.join(__dirname, '..', 'preview', 'src'), W = require(path.join(SRC, 'world.js')), { HIDDEN } = require(path.join(SRC, 'mass.js'));

const PROUD = 1 / 64;     // metres: one of the game's units, about a centimetre and a half
const DEEP = 0.06;        // how far a block reaches behind a thin face, such as the side of a rail
const FLAT = 1e-6;

// upright sides over an outline whose corners may lie at different heights: base [[x, y, low, high], ...]
function prism(base) {
  const faces = [base.map(([x, y, lo]) => [x, y, lo]), base.map(([x, y, , hi]) => [x, y, hi])];
  base.forEach(([ax, ay, al, ah], i) => {
    const [bx, by, bl, bh] = base[(i + 1) % base.length], side = [[ax, ay, al], [bx, by, bl], [bx, by, bh], [ax, ay, ah]];
    faces.push(side.filter((c, k) => side.findIndex((d) => Math.hypot(c[0] - d[0], c[1] - d[1], c[2] - d[2]) < FLAT) === k));
  });
  return faces.filter((f) => f.length > 2);
}
function box(x0, y0, z0, x1, y1, z1) {
  const lo = z0 - PROUD, hi = Math.max(z1 - PROUD, lo + PROUD);
  return prism([[x0 - PROUD, y0 - PROUD, lo, hi], [x1 + PROUD, y0 - PROUD, lo, hi], [x1 + PROUD, y1 + PROUD, lo, hi], [x0 - PROUD, y1 + PROUD, lo, hi]]);
}

// a face that belongs to no stone: a rail, the side of a flight of stairs
function slab(w) {
  const n = [w.side * w.nx, w.side * w.ny], u = [w.ex / w.len, w.ey / w.len];
  const at = (end, off, d) => [(end ? w.bx : w.ax) + u[0] * off + n[0] * d, (end ? w.by : w.ay) + u[1] * off + n[1] * d];
  const low = [w.alo - PROUD, w.blo - PROUD], high = [Math.max(w.ahi - PROUD, w.alo), Math.max(w.bhi - PROUD, w.blo)];
  return prism([[0, -PROUD, PROUD], [1, PROUD, PROUD], [1, PROUD, -DEEP], [0, -PROUD, -DEEP]].map(([end, off, d]) => [...at(end, off, d), low[end], high[end]]));
}

// a steep roof, one block for each side of it; its ends are the gables
function slope(s) {
  const n = [(s.bx - s.ax) / s.len, (s.by - s.ay) / s.len], v = [(s.sl[0] - s.sr[0]), (s.sl[1] - s.sr[1])], l = Math.hypot(...v), e = [v[0] / l * PROUD, v[1] / l * PROUD];
  const foot = s.za - PROUD, rise = PROUD * Math.hypot(1, (s.zb - s.za) / s.len);
  const corner = (p, sign, back, z) => [p[0] + e[0] * sign - n[0] * back, p[1] + e[1] * sign - n[1] * back, foot, z];
  return prism([corner(s.sr, -1, PROUD, s.za), corner(s.er, -1, 0, s.zb + rise), corner(s.el, 1, 0, s.zb + rise), corner(s.sl, 1, PROUD, s.za)]);
}

function blocks(world) {
  const out = world.mass.boxes().map((b) => box(...b));
  // A healing station gets none: the game's station brings its own body, and the point a player has to reach (InteractionOffset)
  // lay inside the block. Why ours didn't heal was their distance to the wall, though (tools/borrow.py CLEAR, 2026-12-22);
  // whether a block alone stops it too was not tried.
  const station = (p) => world.pickups.some((s) => s.rect && s.rect[0] === p.minx && s.rect[1] === p.miny && s.rect[2] === p.maxx && s.rect[3] === p.maxy && Math.abs(s.pos[2] + s.height - p.z) < FLAT);
  for (const p of world.pieces) {
    if (p.role === 'furniture') { if (!station(p)) out.push(box(p.minx, p.miny, p.z - p.thick, p.maxx, p.maxy, p.z)); }
    else if (p.role === 'gable') out.push(slope(p.seg));
  }
  for (const w of world.walls) {
    if (w.role === 'edge' || w.role === 'furniture' || w.role === 'gablewall' || w.len < FLAT) continue;
    // just behind the middle of the face: is there stone that has a block already?
    const o = world.mass.ownerAt(w.ax + w.ex / 2 - w.side * w.nx * 0.01, w.ay + w.ey / 2 - w.side * w.ny * 0.01, (w.alo + w.blo + w.ahi + w.bhi) / 4);
    if (w.role === 'rail' || o === 0 || o === HIDDEN) out.push(slab(w));
  }
  return out;
}

module.exports = { blocks, PROUD };

if (require.main === module) {
  const [from, to] = process.argv.slice(2);
  if (!from || !to) { console.error('usage: node tools/game_blocks.js <loaded layout.json> <out.json>'); process.exit(2); }
  const list = blocks(W.build(JSON.parse(fs.readFileSync(from, 'utf8')))), round = (k, v) => typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v;
  fs.writeFileSync(to, JSON.stringify(list, round));
  console.log(`${list.length} unseen blocks for bodies to bump into`);
}
