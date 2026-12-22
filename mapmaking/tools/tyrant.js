// Where a Tyrant, the biggest fighter, gets stuck: read from the castle's stone and the unseen blocks bodies bump into.
//
//   node tools/tyrant.js <loaded layout.json>    prints every staircase he can't walk up, every place he gets into and
//                                                not out of, every area he never reaches and every door he can't use;
//                                                exit code 1 if there is one (about 10 seconds)
//
// He is a cylinder 42 units in radius and 76 in half-height (read in the game: getall CylinderComponent), 64 units a metre.
// On stairs a body stands on the step edges under its uphill side, so its feet are as high as the slope there plus half a
// step (the steps of the models stand out of the slope by that much, tools/make_t3d.py HALF_STEP). Where a staircase
// climbs through rock, the stone over it is cut in steps (tools/layout.py link_boxes), and the edge of a lower one hangs
// over his downhill side: 3 m of headroom over the slope let humans through and stopped every Tyrant (2026-12-21).
'use strict';
const fs = require('fs'), path = require('path');

const RADIUS = 42 / 64, TALL = 152 / 64;
const HALF_STEP = 0.1;      // metres the steps stand out of the slope
const OVER = 0.3;           // what lies this low over his feet he steps onto; it doesn't stop him
const ALONG = 0.1, ACROSS = RADIUS / 3, UP = 0.1;   // how finely his body is looked through

// [{ id, at: [x, y, z], feet }] for every staircase where stone stands inside his body, at the first place it does
function stairs(world, layout) {
  const m = world.mass, out = [];
  for (const link of layout.links.filter((l) => l.type === 'stairs')) {
    for (let k = 0; k + 1 < link.points.length; k++) {
      const [a, b] = [link.points[k], link.points[k + 1]], run = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (Math.abs(b[2] - a[2]) < 1e-9 || run < 2 * RADIUS) { continue; }
      const ux = (b[0] - a[0]) / run, uy = (b[1] - a[1]) / run, slope = (s) => a[2] + (b[2] - a[2]) * s / run;
      const hit = inside(m, a, ux, uy, run, slope);
      if (hit) { out.push(Object.assign({ id: link.id }, hit)); break; }
    }
  }
  return out;
}

function inside(m, a, ux, uy, run, slope) {
  for (let s = RADIUS; s <= run - RADIUS + 1e-9; s += ALONG) {
    const feet = Math.max(slope(s - RADIUS), slope(s + RADIUS)) + HALF_STEP, head = feet + TALL;
    for (let d = -RADIUS; d <= RADIUS + 1e-9; d += ACROSS) {
      for (let w = -RADIUS; w <= RADIUS + 1e-9; w += ACROSS) {
        if (d * d + w * w > RADIUS * RADIUS + 1e-9) { continue; }
        const x = a[0] + ux * (s + d) - uy * w, y = a[1] + uy * (s + d) + ux * w;
        for (let z = head; z >= feet + OVER; z -= UP) {
          if (m.solidAt(x, y, z)) { return { at: [x, y, z].map((v) => +v.toFixed(2)), feet: +feet.toFixed(2) }; }
        }
      }
    }
  }
  return null;
}

// Walks his body over the castle in steps of STEP, from every start: along floors, up steps, off edges. He doesn't jump or
// climb, so what is found here may still have a way out, but what is not found has one on foot.
//   traps:     [{ area, x, y, z }] places he gets into and not back from to the first start, the biggest first
//   unreached: areas he never sets foot in
//   doors:     doors (not the walled-up ones) that don't let him through and SPACE metres away from them, on both sides
const STEP = 0.25, STEP_UP = 35 / 64, SPACE = 2.5, EDGE = 65;   // STEP_UP: the game's own step; EDGE: the fields outside go on without end
const RING = [...Array(12).keys()].map((k) => [RADIUS * Math.cos(k * Math.PI / 6), RADIUS * Math.sin(k * Math.PI / 6)]);

function room(world, blocks) {
  const grid = new Map(), cell = (x, y) => Math.floor(x) * 4096 + Math.floor(y);
  const stations = (world.pickups || []).filter((p) => p.rect).map((p) => [[[p.rect[0], p.rect[1], p.pos[2]], [p.rect[2], p.rect[3], p.pos[2] + p.height]]]);   // the game's own, without a block of ours
  for (const block of blocks.concat(stations)) {
    const at = (k, f) => f(...block.flat().map((p) => p[k])), b = [0, 1, 2].map((k) => at(k, Math.min)).concat([0, 1, 2].map((k) => at(k, Math.max)));
    for (let x = Math.floor(b[0] - 1); x <= b[3] + 1; x++) { for (let y = Math.floor(b[1] - 1); y <= b[4] + 1; y++) { const c = cell(x, y); if (!grid.has(c)) { grid.set(c, []); } grid.get(c).push(b); } }
  }
  const W = require(path.join(__dirname, '..', 'preview', 'src', 'world.js')), floor = (x, y, z) => W.supportAt(world, x, y, z - W.PLAYER.stepUp);
  // is there room for him over the floor at height z? On stairs he stands on the step under his uphill edge
  const free = (x, y, z) => {
    let feet = z;
    for (const [dx, dy] of RING) { const h = floor(x + dx, y + dy, z + STEP_UP); if (h > feet) { feet = h; } }
    if (feet > z + 0.05 && feet < z + 0.5) { feet += HALF_STEP; }
    const low = feet > z + 0.05 ? OVER : STEP_UP;
    for (const b of grid.get(cell(x, y)) || []) {
      if (b[5] <= feet + low || b[2] >= feet + TALL) { continue; }
      if (Math.hypot(Math.max(b[0] - x, 0, x - b[3]), Math.max(b[1] - y, 0, y - b[4])) < RADIUS) { return false; }
    }
    return [low + 0.02, 1.2, 1.8, TALL - 0.01].every((h) => RING.every(([dx, dy]) => !world.mass.solidAt(x + dx, y + dy, feet + h)));
  };
  return { floor, free };
}

function walk(world, layout, blocks) {
  const { floor, free } = room(world, blocks), lowest = Math.min(...layout.areas.map((a) => a.floor)) - 0.6;
  const known = new Map(), I = [], J = [], Z = [], out = [], AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const add = (i, j, z) => {
    if (Math.abs(i * STEP) > EDGE || Math.abs(j * STEP) > EDGE) { return -1; }
    const key = ((i + 512) * 1024 + j + 512) * 256 + Math.round((z + 12) * 4);
    if (!known.has(key)) { known.set(key, free(i * STEP, j * STEP, z) ? I.push(i) - 1 : -1); if (known.get(key) >= 0) { J.push(j); Z.push(z); } }
    return known.get(key);
  };
  const next = (n) => AROUND.map(([a, b]) => { const z = floor((I[n] + a) * STEP, (J[n] + b) * STEP, Z[n] + STEP_UP); return z < lowest ? -1 : add(I[n] + a, J[n] + b, z); }).filter((t) => t >= 0);
  for (const s of layout.spawns) { add(Math.round(s.pos[0] / STEP), Math.round(s.pos[1] / STEP), s.pos[2]); }
  for (let n = 0; n < I.length; n++) { out.push(next(n)); }

  const back = I.map(() => []); out.forEach((ways, n) => ways.forEach((t) => back[t].push(n)));
  const spread = (from, ways, ok = () => true) => { const seen = new Set(from), todo = [...from]; while (todo.length) { for (const t of ways(todo.pop())) { if (!seen.has(t) && ok(t)) { seen.add(t); todo.push(t); } } } return seen; };
  const home = spread([0], (n) => back[n]), lost = new Set(I.keys().filter((n) => !home.has(n))), traps = [];
  const span = (all, of) => all.reduce(([a, b], n) => [Math.min(a, of(n)), Math.max(b, of(n))], [Infinity, -Infinity]).map((v) => +v.toFixed(2));
  while (lost.size) {
    const all = [...spread([lost.values().next().value], (n) => out[n].concat(back[n]), (n) => lost.has(n))]; all.forEach((n) => lost.delete(n));
    traps.push({ area: all.length * STEP * STEP, x: span(all, (n) => I[n] * STEP), y: span(all, (n) => J[n] * STEP), z: span(all, (n) => Z[n]) });
  }

  const inner = (a) => { const [x, y] = [0, 1].map((k) => a.polygon.map((p) => p[k])); return (n) => Math.abs(Z[n] - a.floor) < 0.3 && I[n] * STEP > Math.min(...x) && I[n] * STEP < Math.max(...x) && J[n] * STEP > Math.min(...y) && J[n] * STEP < Math.max(...y); };
  const unreached = layout.areas.filter((a) => Math.max(...a.polygon.flat().map(Math.abs)) <= EDGE && !I.some((_, n) => inner(a)(n))).map((a) => a.id);
  const doors = layout.links.filter((l) => l.type === 'door' && !l.breakable).filter((l) => {
    const [p, q] = [l.points[0], l.points[l.points.length - 1]], long = Math.hypot(q[0] - p[0], q[1] - p[1]), ux = (q[0] - p[0]) / long, uy = (q[1] - p[1]) / long;
    if (Math.max(...l.points.flat().map(Math.abs)) > EDGE - SPACE - 1) { return false; }
    const along = (n) => (I[n] * STEP - p[0]) * ux + (J[n] * STEP - p[1]) * uy, far = (n) => Math.hypot(I[n] * STEP - (p[0] + q[0]) / 2, J[n] * STEP - (p[1] + q[1]) / 2);
    const near = (n) => far(n) < long / 2 + l.width / 2 + 2 * SPACE && Math.abs(Z[n] - p[2]) < 2.5;
    const middle = [...I.keys()].filter((n) => along(n) >= 0 && along(n) <= long && far(n) <= (long + l.width) / 2 && Math.abs(Z[n] - p[2]) < 0.3);
    const seen = [...spread(middle, (n) => out[n], near)], from = ([x, y]) => (n) => Math.hypot(I[n] * STEP - x, J[n] * STEP - y) > SPACE;
    return !(seen.some((n) => along(n) < 0 && from(p)(n)) && seen.some((n) => along(n) > long && from(q)(n)));
  }).map((l) => l.id);
  return { traps: traps.sort((a, b) => b.area - a.area), unreached, doors };
}

module.exports = { stairs, walk, RADIUS, TALL };

if (require.main === module) {
  const W = require(path.join(__dirname, '..', 'preview', 'src', 'world.js')), { blocks } = require('./game_blocks.js');
  const layout = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), world = W.build(layout), stuck = stairs(world, layout), found = walk(world, layout, blocks(world));
  const say = stuck.map((s) => `${s.id}: a Tyrant's head meets stone at ${JSON.stringify(s.at)}, his feet at ${s.feet}`)
    .concat(found.traps.map((t) => `no way back: ${t.area} m2 at x ${t.x.join('..')}, y ${t.y.join('..')}, height ${t.z.join('..')}`), found.unreached.map((a) => `${a}: he never gets there`), found.doors.map((d) => `${d}: he doesn't fit through or past it`));
  console.log(say.join('\n') || 'a Tyrant gets everywhere and back');
  process.exit(say.length ? 1 : 0);
}
