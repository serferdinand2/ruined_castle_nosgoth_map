#!/usr/bin/env node
// Where a vampire can climb, read from the castle's stone.
//
//   node tools/game_climb.js <loaded layout.json> <out.json>
//
// The game does not climb walls, it climbs "climb panels": upright sheets that say "from this foot to this top".
// Its own maps carry them; ours get them from here (tools/climb.py writes them into the map).
//
// A panel is { a: [x, y], b: [x, y], out: [nx, ny], foot, top } in metres: the stretch a-b of a wall's face,
// climbed by someone who stands on the side `out`, from the floor at `foot` up to `top`, where the wall ends
// and there is room to stand: a wall top, a flat roof, the sill of an open window, a parapet.
// Where the sky is open over a top, the panel ends a metre over it: merlons, a pierced parapet or a rail may stand
// on the edge (the look puts them there, the stone knows nothing of them), and the climb has to clear them.
// No panel leads to a ceiling or under an overhang: a climb ends where it leads. A steep roof stands on the inner side
// of its walls (world.js), so a wall under one is climbed to its top like any other: a ledge a metre wide.
// A climb has air in front of it all the way: where a floor or a roof meets the wall, it begins on that floor.
// In a fallen stretch of wall the look hangs stones from the top of the gap (preview/src/breach.js): the stone model has
// a clean hole there, but in the game they are in the way, so the room a climber needs is measured under them.
'use strict';
const fs = require('fs'), path = require('path');
const W = require(path.join(__dirname, '..', 'preview', 'src', 'world.js'));
const BREACH = require(path.join(__dirname, '..', 'preview', 'src', 'breach.js'));

const STONE = new Set(['wall', 'under', 'solid', 'linkslab', 'linkwall']);    // faces of the stone itself: not rails, furniture or roof slopes
const RISE = 1;         // metres: anything lower is stepped or jumped
const WIDE = 0.6;       // a climber's body does not find a narrower panel
const BODY = 2.4;       // free height someone needs to stand: the tallest fighter, a Tyrant, is 2.375 m (152 units, read in the game)
const CLEAR = 1;        // nothing that the look stands on an edge is higher than this: seen to work on a bare wall too
const FRONT = 0.3;      // where the climber's body is, in front of the face
const INSIDE = 0.05;    // just behind the face: is this still wall?
const EVERY = 0.5;      // a stretch is looked at this often along the wall: what stands on top of it may change
const EPS = 1e-6;

// The upright faces of the stone that lie in one plane and look one way: [{ h0, h1, lo, hi, climb }] by plane.
function planes(world) {
  const out = new Map();
  for (const w of world.walls) {
    if (!STONE.has(w.role)) continue;
    const alongY = Math.abs(w.ex) < EPS, alongX = Math.abs(w.ey) < EPS;
    if (alongX === alongY || Math.abs(w.alo - w.blo) > EPS || Math.abs(w.ahi - w.bhi) > EPS) continue;
    const axis = alongY ? 0 : 1, at = alongY ? w.ax : w.ay, free = [w.side * w.nx, w.side * w.ny];
    const key = axis + '|' + at.toFixed(4) + '|' + (free[axis] > 0 ? 1 : -1);
    if (!out.has(key)) out.set(key, { axis, at, sign: free[axis] > 0 ? 1 : -1, faces: [] });
    const h = alongY ? [w.ay, w.by] : [w.ax, w.bx];
    out.get(key).faces.push({ h0: Math.min(h[0], h[1]), h1: Math.max(h[0], h[1]), lo: w.alo, hi: w.ahi, climb: w.climb });
  }
  return [...out.values()];
}

// The rails that stand on an edge: [{ axis, at, h0, h1, lo, hi }]
function rails(world) {
  return world.walls.filter((w) => w.role === 'rail' && Math.abs(w.alo - w.blo) < EPS && (Math.abs(w.ex) < EPS) !== (Math.abs(w.ey) < EPS)).map((w) => {
    const alongY = Math.abs(w.ex) < EPS, h = alongY ? [w.ay, w.by] : [w.ax, w.bx];
    return { axis: alongY ? 0 : 1, at: alongY ? w.ax : w.ay, h0: Math.min(h[0], h[1]), h1: Math.max(h[0], h[1]), lo: w.alo, hi: Math.max(w.ahi, w.bhi) };
  });
}

// The ledges at the foot of the steep roofs: a metre wide, so without walking map, and the game starts no climb from there.
function eaves(world) {
  return world.areaList.filter((a) => a.roof && a.roof_rise > 0).map((a) => {
    const r = a.rects[0];
    return { x0: r[0] - 1, y0: r[1] - 1, x1: r[2] + 1, y1: r[3] + 1, z: a.floor + a.height + 0.5 };
  });
}

// The floor from which the air in front of a face is free up to its top: the face's own foot, or what meets the wall on the way.
function floor(blocked, lo, hi) {
  if (blocked(hi - INSIDE)) return null;
  for (let z = hi - INSIDE, next; z > lo + INSIDE; z = next) {
    next = Math.max(lo + INSIDE, z - 0.2);
    if (!blocked(next)) continue;
    let a = next, b = z;
    for (let i = 0; i < 12; i++) { const mid = (a + b) / 2; if (blocked(mid)) a = mid; else b = mid; }
    return +b.toFixed(2);
  }
  return lo;
}

// The band at the top of each fallen gap that its hanging stones fill: [{ x, y, u, n, half, t, lo, hi }]
function hanging(world) {
  return BREACH.plan({ areas: world.areaList, windows: world.windows, links: world.linkList })
    .map((b) => ({ x: b.x, y: b.y, u: b.u, n: b.n, half: b.half, t: b.t, lo: b.z0 + b.h - BREACH.HANG, hi: b.z0 + b.h }));
}
const hangsAt = (g, x, y, z) => z >= g.lo && z <= g.hi && Math.abs((x - g.x) * g.u[0] + (y - g.y) * g.u[1]) <= g.half &&
  Math.abs((x - g.x) * g.n[0] + (y - g.y) * g.n[1]) <= g.t / 2;

function panels(world) {
  const m = world.mass, railing = rails(world), steep = eaves(world), gaps = hanging(world), found = [];
  for (const plane of planes(world)) {
    const { axis, at, sign, faces } = plane, out = axis === 0 ? [sign, 0] : [0, sign];
    const point = (h, d) => axis === 0 ? [at + sign * d, h] : [h, at + sign * d];          // d metres in front of the face (behind it if negative)
    const solid = (h, d, z) => { const p = point(h, d); return m.solidAt(p[0], p[1], z) || gaps.some((g) => hangsAt(g, p[0], p[1], z)); };
    const cuts = [...new Set(faces.flatMap((f) => [f.h0, f.h1]).map((v) => +v.toFixed(6)))].sort((p, q) => p - q);
    let open = null;
    const close = () => { if (open && open.h1 - open.h0 >= WIDE - EPS) found.push({ a: point(open.h0, 0), b: point(open.h1, 0), out, foot: open.foot, top: open.top }); open = null; };
    for (let i = 0; i + 1 < cuts.length; i++) {
      const count = Math.max(1, Math.ceil((cuts[i + 1] - cuts[i]) / EVERY - EPS), 1), step = (cuts[i + 1] - cuts[i]) / count;
      for (let k = 0; k < count; k++) {
        const h0 = cuts[i] + k * step, h1 = k === count - 1 ? cuts[i + 1] : h0 + step, h = (h0 + h1) / 2;
        // the face over this stretch, from each floor upwards as far as it goes on
        const here = faces.filter((f) => f.h0 <= h && h <= f.h1).sort((p, q) => p.lo - q.lo), runs = [];
        for (const f of here) {
          const last = runs[runs.length - 1];
          if (last && f.lo <= last.hi + EPS) { last.hi = Math.max(last.hi, f.hi); last.climb = last.climb && f.climb; } else runs.push({ lo: f.lo, hi: f.hi, climb: f.climb });
        }
        let stretch = null;
        for (const run of runs) {
          if (!run.climb || solid(h, -INSIDE, run.hi + INSIDE)) continue;                  // the wall ends at the top
          const foot = floor((z) => solid(h, FRONT, z), run.lo, run.hi);
          if (foot === null || !solid(h, FRONT, foot - INSIDE)) continue;                  // and there is a floor to start from
          run.lo = foot;
          const q = point(h, FRONT);                                                      // where the climber stands
          if (steep.some((e) => Math.abs(e.z - foot) < 0.3 && q[0] > e.x0 && q[0] < e.x1 && q[1] > e.y0 && q[1] < e.y1)) continue;
          let top = run.hi;
          for (const r of railing) if (r.axis === axis && Math.abs(r.at - at) < 0.4 && Math.abs(r.lo - run.hi) < 0.05 && r.h0 <= h && h <= r.h1) top = Math.max(top, r.hi);
          const free = (z) => !solid(h, FRONT, z) && !solid(h, -FRONT, z);
          const room = (from, to) => { for (let z = from + 0.1; z < to; z += 0.3) if (!free(z)) return false; return free(to - INSIDE); };
          if (!room(top, top + BODY) || top - run.lo < RISE - EPS) continue;
          if (top < run.hi + CLEAR && room(top + BODY, run.hi + CLEAR + BODY)) top = run.hi + CLEAR;
          stretch = { foot: run.lo, top };       // the lowest climb of this stretch: the one that starts where someone can walk up to it
          break;
        }
        if (open && stretch && Math.abs(open.foot - stretch.foot) < EPS && Math.abs(open.top - stretch.top) < EPS && Math.abs(open.h1 - h0) < EPS) { open.h1 = h1; continue; }
        close();
        if (stretch) open = { h0, h1, foot: stretch.foot, top: stretch.top };
      }
    }
    close();
  }
  return found;
}

module.exports = { panels, RISE, WIDE };

if (require.main === module) {
  const [from, to] = process.argv.slice(2);
  if (!from || !to) { console.error('usage: node tools/game_climb.js <loaded layout.json> <out.json>'); process.exit(2); }
  const list = panels(W.build(JSON.parse(fs.readFileSync(from, 'utf8'))));
  fs.writeFileSync(to, JSON.stringify(list));
  const long = list.reduce((s, p) => s + Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]), 0), high = Math.max(0, ...list.map((p) => p.top - p.foot));
  console.log(`${list.length} climb panels, ${long.toFixed(0)} m of wall, the highest ${high.toFixed(1)} m`);
}
