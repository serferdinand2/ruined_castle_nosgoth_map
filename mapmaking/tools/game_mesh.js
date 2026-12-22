#!/usr/bin/env node
// The castle's surfaces as models for the game, from the same solid stone that the preview draws.
//
//   python3 tools/layout.py --loaded layout/castle.json > build/loaded.json
//   node tools/game_mesh.js build/loaded.json <folder> 64      writes one .ase per model and models.json; 64 units in a metre
//
// A model holds one kind of surface in one square of the plan, so the game can leave out what can't be seen.
// Layout metres, x = east, y = north, z = up; corners run anticlockwise round the side that faces the open air.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const W = require('../preview/src/world.js');
const Cliff = require('../preview/src/cliff.js');

const TILE = 32;          // metres, the side of a square of the plan
const STEP_RISE = 0.2;    // height of one step
const SLAB = 0.5;         // thickness of a staircase with open space below
const STONES = require('../assets/stones.json'), PICTURES = require('../assets/materials.json');
const WALL = { wall: 'wall', under: 'under', gablewall: 'under', linkslab: 'under', rail: 'rail', linkwall: 'wall', solid: 'wall', furniture: 'box' };
const TOP = { floor: 'floor', linkfloor: 'floor', roof: 'roof', walltop: 'under', linktop: 'under', solid: 'wall', furniture: 'box' };
// What the look shows as a carved model (MODELLED in preview/src/furnish.js). Of these only the plain box is left here, and nobody
// sees it in the game: it is there to stand against. Drawn as stone it hid the carved pillar inside it.
const MODELLED = new Set(['tomb', 'sarcophagus', 'altar', 'fountain', 'horse', 'crates', 'barrels', 'dais', 'scaffold', 'pillar', 'canopy', 'heap']);
const boxed = o => o.role === 'furniture' || !!((o.body || o.solid) && MODELLED.has((o.body || o.solid).kind));

// Which stone of assets/stones.json a surface shows: the choices of the preview, see buildMaterial in preview/src/look.js.
const PAINTED = { chapel: 'plaster', great_hall: 'plaster', hall_gallery: 'plaster', entrance_hall: 'plaster', organ_loft: 'plaster', throne_room: 'red', red_room: 'red', red_chamber: 'red',
  solar: 'smoke', library: 'smoke', council_chamber: 'smoke', long_gallery: 'smoke' };
const BOARDS = new Set(['library', 'solar', 'dormitory', 'barracks_loft', 'tower_study', 'alchemist', 'clock_room', 'bell_room', 'long_gallery', 'stables', 'portcullis_room', 'organ_loft', 'hall_gallery']);
const EARTH = { graveyard: 'ground', priory_garden: 'ground', stable_yard: 'alley', gallows_yard: 'alley', ruined_hall: 'flag' };
const FINE = new Set(['great_hall', 'throne_room', 'chapel']);

function stones(world) {
  const bridge = id => /bridge/.test(id), area = id => world.areas[id];
  const home = new Map();
  function roomOf(s) {       // the room that a solid thing stands in
    if (!home.has(s)) {
      const x = (s.rect[0] + s.rect[2]) / 2, y = (s.rect[1] + s.rect[3]) / 2;
      home.set(s, world.areaList.filter(a => a.kind !== 'outside' && a.floor <= s.floor + 0.01 && W.insidePoly(a.polygon, x, y)).sort((a, b) => b.floor - a.floor)[0]);
    }
    return home.get(s);
  }
  return function (surface, o) {
    if (surface === 'cliff') return 'rock';
    if (surface === 'ground') return 'ground';
    if (surface === 'box') return 'timber';
    if (surface === 'roof') return 'slate';
    const A = o.solid ? roomOf(o.solid) : o.area;
    if (o.solid) return A && FINE.has(A.id) && o.solid.kind !== 'niche' ? 'plaster' : A && A.roof ? (A.floor < 0 ? 'rubble' : 'wall') : 'outer';
    if (A) {
      const deep = A.floor < 0;
      if (surface === 'wall') return PAINTED[A.id] || (A.roof ? (deep ? 'rubble' : 'wall') : 'outer');
      if (surface === 'ceiling') return deep ? 'vault' : 'beams';
      if (surface === 'floor') {
        if (bridge(A.id) || BOARDS.has(A.id)) return 'timber';
        if (A.kind === 'hall' || A.kind === 'alley') return 'alley';
        if (A.kind === 'outside') return 'ground';
        return A.kind === 'open' && A.floor <= 0.01 ? EARTH[A.id] || 'cobble' : 'flag';
      }
      return 'outer';
    }
    if (!o.link) return 'outer';
    const L = o.link, from = area(L.from), to = area(L.to), low = Math.min(...L.points.map(p => p[2])) < -1;
    const inside = L.covered || !!((from && from.roof) || (to && to.roof));
    if (surface === 'stairs') return 'flag';
    if (surface === 'floor') return bridge(L.from) || bridge(L.to) ? 'timber' : 'flag';
    if (surface === 'ceiling') return low ? 'vault' : 'beams';
    if (surface === 'under' && !low && (L.covered || !inside)) return 'outer';
    if (surface === 'rail' || surface === 'under') return low ? 'rubble' : inside ? 'wall' : 'outer';
    return low ? 'rubble' : 'wall';
  };
}

// Cut a simple polygon, anticlockwise, into triangles.
function ears(poly) {
  const left = poly.map((_, i) => i), out = [];
  const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  while (left.length > 2) {
    let best = -1, size = 1e-9;
    for (let k = 0; k < left.length; k++) {
      const [i, j, l] = [left[(k + left.length - 1) % left.length], left[k], left[(k + 1) % left.length]], a = poly[i], b = poly[j], c = poly[l];
      if (turn(a, b, c) <= size) continue;
      if (left.some(m => m !== i && m !== j && m !== l && turn(a, b, poly[m]) >= 0 && turn(b, c, poly[m]) >= 0 && turn(c, a, poly[m]) >= 0)) continue;
      best = k; size = turn(a, b, c);
    }
    if (best < 0) break;      // only points on a line are left
    out.push([left[(best + left.length - 1) % left.length], left[best], left[(best + 1) % left.length]]);
    left.splice(best, 1);
  }
  return out;
}

function meshes(world) {
  const found = new Map(), stone = stones(world);
  let now = null;       // the wall, piece, ... that is being drawn
  function model(surface, at, smooth) {
    const looks = stone(surface, now), square = at ? `_${Math.floor(at[0] / TILE) + 9}_${Math.floor(at[1] / TILE) + 9}` : '', name = (smooth ? 'smooth_' : '') + (surface === 'cliff' || surface === 'box' ? surface : `${surface}_${looks}`) + square;
    if (!found.has(name)) found.set(name, { name, surface, stone: looks, smooth: !!smooth, points: [], uvs: [], faces: [] });
    return found.get(name);
  }
  const middle = pts => [0, 1, 2].map(i => pts.reduce((s, p) => s + p[i], 0) / pts.length);
  // a flat outline that faces `towards`; tris: which corners make triangles (a fan if left out); smooth: vampires can't climb it
  function face(surface, pts, uvs, towards, tris, smooth) {
    const m = model(surface, middle(pts), smooth), at = m.points.length;
    m.points.push(...pts); m.uvs.push(...uvs);
    (tris || pts.slice(2).map((_, i) => [0, i + 1, i + 2])).forEach(t => {
      const [a, b, c] = t.map(i => pts[i]), u = b.map((v, i) => v - a[i]), v = c.map((w, i) => w - a[i]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (Math.hypot(...n) < 1e-6) return;
      const f = t.map(i => i + at);
      m.faces.push(n[0] * towards[0] + n[1] * towards[1] + n[2] * towards[2] < 0 ? [f[0], f[2], f[1]] : f);
    });
  }
  const level = (surface, poly, z, up, tris) => face(surface, poly.map(p => [p[0], p[1], z]), poly.map(p => [p[0], p[1]]), [0, 0, up ? 1 : -1], tris);
  const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];

  world.walls.forEach(w => {
    if (w.role === 'edge') return;   // the rim stops people, but can't be seen
    now = w;
    face(boxed(w) ? 'box' : WALL[w.role], [[w.ax, w.ay, w.alo], [w.bx, w.by, w.blo], [w.bx, w.by, w.bhi], [w.ax, w.ay, w.ahi]],
      [[w.u0, w.alo], [w.u0 + w.len, w.blo], [w.u0 + w.len, w.bhi], [w.u0, w.ahi]], [w.side * w.nx, w.side * w.ny, 0], null, !w.climb && !boxed(w));
  });
  function slope(surface, s, off, up) {
    face(surface, [[...s.sr, s.za + off], [...s.er, s.zb + off], [...s.el, s.zb + off], [...s.sl, s.za + off]], [s.sr, s.er, s.el, s.sl], [0, 0, up ? 1 : -1]);
  }
  function steps(s) {   // the walking slope runs through the middle of each step
    const dz = s.zb - s.za, n = Math.max(2, Math.round(Math.abs(dz) / STEP_RISE));
    let z = s.za;
    for (let i = 0; i <= n; i++) {
      const next = i < n ? s.za + dz * (i + 0.5) / n : s.zb, l = lerp(s.sl, s.el, i / n), r = lerp(s.sr, s.er, i / n), back = next > z ? -1 : 1;
      const wide = Math.hypot(l[0] - r[0], l[1] - r[1]);
      face('stairs', [[...r, z], [...l, z], [...l, next], [...r, next]], [[0, z], [wide, z], [wide, next], [0, next]], [back * s.dx, back * s.dy, 0]);
      if (i < n) level('stairs', [r, lerp(s.sr, s.er, (i + 1) / n), lerp(s.sl, s.el, (i + 1) / n), l], next, true);
      z = next;
    }
  }
  const rim = world.plateau && world.plateau.outline;
  function ground(box) {
    for (let x = Math.floor(box[0] / TILE) * TILE; x < box[2]; x += TILE) for (let y = Math.floor(box[1] / TILE) * TILE; y < box[3]; y += TILE) {
      const b = [Math.max(x, box[0]), Math.max(y, box[1]), Math.min(x + TILE, box[2]), Math.min(y + TILE, box[3])];
      if (b[2] - b[0] < 1e-6 || b[3] - b[1] < 1e-6) continue;
      const poly = rim ? Cliff.clip(rim, b) : [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
      if (poly.length > 2) level('ground', poly, 0, true, ears(poly));
    }
  }
  world.pieces.forEach(p => {
    if (p.role === 'core') return;    // hidden under a slope
    now = p;
    if (p.role === 'gable') slope('roof', p.seg, 0, true);
    else if (p.role === 'strip') { steps(p.seg); if (!p.link.covered && p.link.under === 'open') slope('under', p.seg, -SLAB, false); }
    else if (p.role === 'ground') ground([p.poly[0][0], p.poly[0][1], p.poly[2][0], p.poly[2][1]]);
    else level(boxed(p) ? 'box' : TOP[p.role] || 'floor', p.poly, p.z, true);
  });
  // Where an unseen box touches floor, ceiling or wall, the stone was cut away: it is put back, as the preview does (engine.js, behind).
  world.solids.filter(s => MODELLED.has(s.kind)).forEach(s => {
    const r = s.rect, top = s.floor + s.height, x = (r[0] + r[2]) / 2, y = (r[1] + r[3]) / 2;
    const room = world.areaList.filter(a => a.floor <= s.floor + 0.01 && W.insidePoly(a.polygon, x, y)).sort((a, b) => b.floor - a.floor)[0];
    if (!room) return;
    now = { area: room };
    const corners = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
    if (Math.abs(room.floor - s.floor) < 0.01) level('floor', corners, s.floor, true);
    if (room.roof && world.mass.solidAt(x, y, top + 0.1)) level('ceiling', corners, top, false);
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % 4], l = Math.hypot(b[1] - a[1], a[0] - b[0]), nx = (b[1] - a[1]) / l, ny = (a[0] - b[0]) / l, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      if (!world.mass.solidAt(mx + nx * 0.1, my + ny * 0.1, s.floor + 0.1) || !world.mass.solidAt(mx + nx * 0.1, my + ny * 0.1, top - 0.1)) return;
      const u = Math.abs(nx) > 0.5 ? 1 : 0;
      face('wall', [[a[0], a[1], s.floor], [b[0], b[1], s.floor], [b[0], b[1], top], [a[0], a[1], top]], [[a[u], s.floor], [b[u], s.floor], [b[u], top], [a[u], top]], [-nx, -ny, 0]);
    });
  });
  world.soffits.forEach(s => { now = s; level(s.role, s.poly, s.z, false); });
  world.copings.forEach(c => { now = c; face('rail', c.p, c.p.map(p => [p[0], p[1]]), [0, 0, c.up ? 1 : -1]); });
  if (rim) {
    const B = world.bounds, xs = rim.map(p => p[0]), ys = rim.map(p => p[1]);   // the ground beyond the castle's own
    const x0 = Math.min(...xs, B.x0), x1 = Math.max(...xs, B.x1), y0 = Math.min(...ys, B.y0), y1 = Math.max(...ys, B.y1);
    [[x0, y0, x1, B.y0], [x0, B.y1, x1, y1], [x0, B.y0, B.x0, B.y1], [B.x1, B.y0, x1, B.y1]].forEach(b => { if (b[2] - b[0] > 1e-6 && b[3] - b[1] > 1e-6) ground(b); });
    const rock = Cliff.build(rim, world.plateau.drop), at = i => [rock.pos[i * 3], rock.pos[i * 3 + 1], rock.pos[i * 3 + 2]];
    for (let i = 0; i < rock.index.length; i += 3) {
      const t = [rock.index[i], rock.index[i + 1], rock.index[i + 2]], n = [0, 1, 2].map(k => t.reduce((s, v) => s + rock.nrm[v * 3 + k], 0));
      face('cliff', t.map(at), t.map(v => [rock.uv[v * 2], rock.uv[v * 2 + 1]]), n);
    }
  }
  return uncover([...found.values()]).filter(m => m.faces.length);
}

// Two faces in one plane that look the same way and cover each other flicker through each other in the game, and each
// is lit on its own: the gable of a steep roof on the inner wall of the taller house beside it, the last step of a
// flight on the wall under a floor's edge. The face that ranks lower loses the part that is covered.
const RANK = ['stairs', 'floor', 'wall', 'ceiling', 'roof', 'under', 'rail', 'ground'];
function uncover(models) {
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const size = p => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - a[1] * b[0]; }, 0) / 2;
  function split(p, a, b) {      // a convex outline: [what lies left of a -> b, what lies right of it]
    const side = c => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), left = [], right = [];
    p.forEach((s, i) => {
      const e = p[(i + 1) % p.length], x = side(s), y = side(e);
      if (x >= 0) left.push(s);
      if (x <= 0) right.push(s);
      if ((x > 0 && y < 0) || (x < 0 && y > 0)) { const c = [s[0] + (e[0] - s[0]) * x / (x - y), s[1] + (e[1] - s[1]) * x / (x - y)]; left.push(c); right.push(c); }
    });
    return [left, right];
  }
  const planes = new Map();
  models.forEach((m, at) => {
    if (m.surface === 'cliff' || m.surface === 'box') return;
    const rank = RANK.indexOf(m.surface) < 0 ? RANK.length : RANK.indexOf(m.surface);
    m.faces.forEach((f, i) => {
      const [a, b, c] = f.map(k => m.points[k]), n0 = cross(b.map((v, k) => v - a[k]), c.map((v, k) => v - a[k])), l = Math.hypot(...n0);
      if (l < 1e-9) return;
      const n = n0.map(v => v / l), key = n.map(v => Math.round(v * 1e4)).join() + '|' + Math.round(dot(n, a) * 1e3);
      if (!planes.has(key)) planes.set(key, []);
      planes.get(key).push({ m, i, n, rank, order: at * 1e6 + i });
    });
  });
  const cut = new Map();       // model -> face -> the pieces left of it
  for (const group of planes.values()) {
    if (group.length < 2) continue;
    const n = group[0].n, u0 = Math.abs(n[2]) > 0.9 ? [1, 0, 0] : cross(n, [0, 0, 1]), l = Math.hypot(...u0), u = u0.map(v => v / l), v = cross(n, u);
    for (const t of group) {
      t.p = t.m.faces[t.i].map(k => [dot(t.m.points[k], u), dot(t.m.points[k], v)]);
      t.ccw = size(t.p) < 0 ? [...t.p].reverse() : t.p;
      t.lo = [Math.min(...t.p.map(c => c[0])), Math.min(...t.p.map(c => c[1]))]; t.hi = [Math.max(...t.p.map(c => c[0])), Math.max(...t.p.map(c => c[1]))];
    }
    group.sort((a, b) => a.rank - b.rank || a.order - b.order);
    group.forEach((t, at) => {
      let pieces = [t.ccw], touched = false;
      for (let k = 0; k < at && pieces.length; k++) {
        const s = group[k];
        if (s.lo[0] >= t.hi[0] - 1e-6 || t.lo[0] >= s.hi[0] - 1e-6 || s.lo[1] >= t.hi[1] - 1e-6 || t.lo[1] >= s.hi[1] - 1e-6) continue;
        const next = [];
        for (const p of pieces) {
          let rest = p; const outside = [];
          for (let e = 0; e < 3 && rest.length > 2; e++) {
            const [left, right] = split(rest, s.ccw[e], s.ccw[(e + 1) % 3]);
            if (right.length > 2 && size(right) > 1e-7) outside.push(right);
            rest = left;
          }
          if (rest.length > 2 && size(rest) > 1e-6) { touched = true; next.push(...outside); }    // `rest` lies under s
          else next.push(p);         // they only touch
        }
        pieces = next;
      }
      if (touched) { if (!cut.has(t.m)) cut.set(t.m, new Map()); cut.get(t.m).set(t.i, { pieces, t, u, v }); }
    });
  }
  for (const [m, faces] of cut) {
    const points = [], uvs = [], out = [];
    const put = (p, t) => { points.push(p); uvs.push(t); return points.length - 1; };
    m.faces.forEach((f, i) => {
      const c = faces.get(i);
      if (!c) { out.push(f.map(k => put(m.points[k], m.uvs[k]))); return; }
      const [A, B, C] = c.t.p, [pa, pb, pc] = f.map(k => m.points[k]), [ta, tb, tc] = f.map(k => m.uvs[k]), whole = size(c.t.p);
      const corner = q => {      // a point of the plane, by its weights in the triangle it was cut from
        const wa = size([q, B, C]) / whole, wb = size([A, q, C]) / whole, wc = 1 - wa - wb;
        return put([0, 1, 2].map(k => pa[k] * wa + pb[k] * wb + pc[k] * wc), [0, 1].map(k => ta[k] * wa + tb[k] * wb + tc[k] * wc));
      };
      for (const piece of c.pieces) {
        const ring = (whole < 0 ? [...piece].reverse() : piece).map(corner);     // round the way the triangle went
        for (let k = 1; k + 1 < ring.length; k++) {     // a fan; what is left of a sliver may be thinner than a hair
          const [a, b, d] = [ring[0], ring[k], ring[k + 1]].map(q => points[q]);
          if (Math.hypot(...cross(b.map((x, j) => x - a[j]), d.map((x, j) => x - a[j]))) > 2e-6) out.push([ring[0], ring[k], ring[k + 1]]);
        }
      }
    });
    m.points = points; m.uvs = uvs; m.faces = out;
  }
  return models;
}

// The text form the editor imports. It turns y round by itself. `turn`: pictures per metre.
// Baked light needs a second layout of every model in which each triangle has a place of its own. Triangles that touch
// and look the same way stay together; each group gets a box in a square picture, rows of boxes from tall to flat.
const LIGHT = { floor: 3, wall: 3, ceiling: 2, under: 2, box: 2, roof: 1, ground: 1.5, cliff: 0.4 };    // light points in a metre
const SIZES = [32, 64, 128, 256, 512];
const lit = new WeakMap();

function lightmap(m) {
  if (lit.has(m)) return lit.get(m);
  const way = m.faces.map(f => {
    const [a, b, c] = f.map(i => m.points[i]), u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], k = [0, 1, 2].sort((p, q) => Math.abs(n[q]) - Math.abs(n[p]))[0];
    return k * 2 + (n[k] > 0 ? 1 : 0);
  });
  const up = m.faces.map((_, i) => i), top = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, edges = new Map();
  const spot = m.points.map(p => p.map(v => Math.round(v * 500)).join());
  m.faces.forEach((f, i) => f.forEach((p, j) => {
    const key = way[i] + '|' + [spot[p], spot[f[(j + 1) % 3]]].sort().join('|');
    if (edges.has(key)) up[top(i)] = top(edges.get(key)); else edges.set(key, i);
  }));
  const charts = m.faces.map((_, i) => top(i)), boxes = new Map();
  m.faces.forEach((f, i) => {
    const k = way[i] >> 1, [p, q] = k === 0 ? [1, 2] : k === 1 ? [0, 2] : [0, 1];
    const box = boxes.get(charts[i]) || boxes.set(charts[i], { p, q, lo: [Infinity, Infinity], hi: [-Infinity, -Infinity] }).get(charts[i]);
    f.forEach(v => [p, q].forEach((axis, j) => { box.lo[j] = Math.min(box.lo[j], m.points[v][axis]); box.hi[j] = Math.max(box.hi[j], m.points[v][axis]); }));
  });
  function pack(size, density) {
    const list = [...boxes.values()].map(b => ({ b, w: Math.ceil((b.hi[0] - b.lo[0]) * density) + 2, h: Math.ceil((b.hi[1] - b.lo[1]) * density) + 2 })).sort((a, b) => b.h - a.h || b.w - a.w);
    let x = 0, y = 0, row = 0;
    for (const e of list) {
      if (e.w > size) return false;
      if (x + e.w > size) { x = 0; y += row; row = 0; }
      if (y + e.h > size) return false;
      e.b.at = [x, y]; x += e.w; row = Math.max(row, e.h);
    }
    return true;
  }
  let density = LIGHT[m.surface] || 2, size;
  while (!(size = SIZES.find(s => pack(s, density)))) density *= 0.85;
  const uvs = [], faces = m.faces.map((f, i) => f.map(v => {
    const b = boxes.get(charts[i]);
    uvs.push([b.p, b.q].map((axis, j) => (b.at[j] + 0.5 + (m.points[v][axis] - b.lo[j]) * density) / size));
    return uvs.length - 1;
  }));
  const out = { size, density, charts, uvs, faces };
  lit.set(m, out);
  return out;
}

function ase(m, scale, turn = 1 / (STONES[m.stone].metres || PICTURES[STONES[m.stone].picture].metres)) {
  const out = ['*3DSMAX_ASCIIEXPORT\t200', '*COMMENT "castle"', '*MATERIAL_LIST {', '\t*MATERIAL_COUNT 1', '\t*MATERIAL 0 {',
    '\t\t*MATERIAL_NAME "stone"', '\t\t*MATERIAL_CLASS "Standard"', '\t}', '}', '*GEOMOBJECT {', `\t*NODE_NAME "${m.name}"`, '\t*MESH {', '\t\t*TIMEVALUE 0',
    `\t\t*MESH_NUMVERTEX ${m.points.length}`, `\t\t*MESH_NUMFACES ${m.faces.length}`, '\t\t*MESH_VERTEX_LIST {'];
  m.points.forEach((p, i) => out.push(`\t\t\t*MESH_VERTEX ${i}\t${p.map(v => (v * scale).toFixed(4)).join('\t')}`));
  out.push('\t\t}', '\t\t*MESH_FACE_LIST {');
  m.faces.forEach((f, i) => out.push(`\t\t\t*MESH_FACE ${i}: A: ${f[0]} B: ${f[1]} C: ${f[2]} AB: 1 BC: 1 CA: 1\t*MESH_SMOOTHING 1\t*MESH_MTLID 0`));
  out.push('\t\t}', `\t\t*MESH_NUMTVERTEX ${m.uvs.length}`, '\t\t*MESH_TVERTLIST {');
  m.uvs.forEach((t, i) => out.push(`\t\t\t*MESH_TVERT ${i}\t${(t[0] * turn).toFixed(5)}\t${(t[1] * turn).toFixed(5)}\t0.00000`));
  out.push('\t\t}', `\t\t*MESH_NUMTVFACES ${m.faces.length}`, '\t\t*MESH_TFACELIST {');
  m.faces.forEach((f, i) => out.push(`\t\t\t*MESH_TFACE ${i}\t${f.join('\t')}`));
  const light = lightmap(m);
  out.push('\t\t}', '\t\t*MESH_MAPPINGCHANNEL 2 {', `\t\t\t*MESH_NUMTVERTEX ${light.uvs.length}`, '\t\t\t*MESH_TVERTLIST {');
  light.uvs.forEach((t, i) => out.push(`\t\t\t\t*MESH_TVERT ${i}\t${t[0].toFixed(6)}\t${t[1].toFixed(6)}\t0.00000`));
  out.push('\t\t\t}', `\t\t\t*MESH_NUMTVFACES ${light.faces.length}`, '\t\t\t*MESH_TFACELIST {');
  light.faces.forEach((f, i) => out.push(`\t\t\t\t*MESH_TFACE ${i}\t${f.join('\t')}`));
  out.push('\t\t\t}', '\t\t}', '\t\t}', '\t}', '\t*MATERIAL_REF 0', '}');
  return out.join('\r\n') + '\r\n';
}

module.exports = { meshes, ears, ase, lightmap, MODELLED };

if (require.main === module) {
  const [from, to, units] = process.argv.slice(2);
  if (!(units > 0)) { console.error('usage: game_mesh.js <loaded layout.json> <folder> <units in a metre>'); process.exit(2); }
  const list = meshes(W.build(JSON.parse(fs.readFileSync(from, 'utf8'))));
  fs.mkdirSync(to, { recursive: true });
  list.forEach(m => fs.writeFileSync(path.join(to, m.name + '.ase'), ase(m, Number(units))));
  fs.writeFileSync(path.join(to, 'models.json'), JSON.stringify(list.map(m => ({ name: m.name, surface: m.surface, stone: m.stone, smooth: m.smooth, triangles: m.faces.length, light: lightmap(m).size })), null, 1) + '\n');
  console.log(`${list.length} models, ${list.reduce((s, m) => s + m.faces.length, 0)} triangles`);
}
