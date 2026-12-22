#!/usr/bin/env node
// The preview's carvings, statues and furniture as models for the game.
//
//   node tools/game_scene.js <loaded layout.json> <pictures folder> <models folder> <units in a metre>
//
// Opens preview/castle.html?few=1 in a Chrome without a window and takes what stands in its finished scene: big carved pieces,
// and crowds of copies of one model. Writes one .ase per model, the pictures they use as .png, and scene.json, which says
// which model stands where and shows what. Small pieces that occur often are baked into big ones, because each thing costs time to draw.
// Here x is east, y is up and z is south, as in three.js; the game has x east, y south, z up.
'use strict';
const fs = require('node:fs'), path = require('node:path');
const { simplify } = require('./simplify.js'), W = require('../preview/src/world.js');

const MOST = 12000;                  // triangles in one model
const PROP = [250, 1000, 4000];      // in one that stands around in copies: at least, for each metre it reaches, at most
const SMALL = 64, OFTEN = 12;        // a model with at most so many triangles and at least so many copies is baked
const CELL = 24;                     // metres: baked copies in one square of the plan become one model
const LEFT_OUT = /^castle-look-(sky|shades|flames|blood|cobwebs|coal|bat|rack|supplies|bottles|hookring)$/;   // what the game has itself (its healing station, for one) or can't show

// ---------- places ----------

// where a copy stands, in the game's units and turns (65536 is a full circle). m: the 16 numbers of a three.js matrix
function place(m, scale) {
  const swap = (v) => [v[0], v[2], v[1]], col = (k) => swap([m[k * 4], m[k * 4 + 1], m[k * 4 + 2]]);
  const axes = swap([col(0), col(1), col(2)]), size = axes.map((a) => Math.hypot(...a));      // where the model's own axes go
  const [X, Y, Z] = axes.map((a, i) => a.map((v) => v / (size[i] || 1)));
  const cross = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]];
  if (cross[0] * Z[0] + cross[1] * Z[1] + cross[2] * Z[2] < 0) { size[2] = -size[2]; Z.forEach((v, i) => { Z[i] = -v; }); }   // a mirror image
  const pitch = Math.atan2(X[2], Math.hypot(X[0], X[1])), yaw = Math.abs(X[2]) > 0.999999 ? Math.atan2(-Y[0], Y[1]) : Math.atan2(X[1], X[0]);
  const side = [-Math.sin(yaw), Math.cos(yaw), 0], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return { pos: swap([m[12], m[13], m[14]]).map((v) => v * scale), turn: [pitch, yaw, Math.atan2(dot(Z, side), dot(Y, side))].map((v) => v * 65536 / 2 / Math.PI), scale: size };
}

// ---------- pieces: {p, n, c, u}, three corners for each triangle ----------

const SIZE = { p: 3, n: 3, c: 3, u: 2 };
const empty = () => ({ p: [], n: [], c: [], u: [] });
function put(to, from) { for (const k of Object.keys(SIZE)) for (let i = 0; i < from[k].length; i++) to[k].push(from[k][i]); return to; }

function bake(g, copies) {
  const out = empty();
  for (const { m, c } of copies) {
    const size = [0, 4, 8].map((k) => m[k] ** 2 + m[k + 1] ** 2 + m[k + 2] ** 2);       // a normal is divided by what its place is multiplied with
    for (let i = 0; i < g.p.length; i += 3) {
      const at = (r) => m[r] * g.p[i] + m[r + 4] * g.p[i + 1] + m[r + 8] * g.p[i + 2] + m[r + 12];
      const to = (r) => m[r] * g.n[i] / size[0] + m[r + 4] * g.n[i + 1] / size[1] + m[r + 8] * g.n[i + 2] / size[2];
      const n = [to(0), to(1), to(2)], l = Math.hypot(...n) || 1;
      out.p.push(at(0), at(1), at(2)); out.n.push(n[0] / l, n[1] / l, n[2] / l);
      out.c.push(g.c[i] * c[0], g.c[i + 1] * c[1], g.c[i + 2] * c[2]);
    }
    for (let i = 0; i < g.u.length; i++) out.u.push(g.u[i]);
  }
  return out;
}

function cut(g, most) {
  const n = g.p.length / 9;
  if (n <= most) return [g];
  const mid = (t, k) => g.p[t * 9 + k] + g.p[t * 9 + k + 3] + g.p[t * 9 + k + 6], lo = [Infinity, Infinity, Infinity], hi = lo.map((v) => -v);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) { const v = mid(t, k); lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); }
  const axis = [0, 1, 2].sort((a, b) => hi[b] - lo[b] - hi[a] + lo[a])[0], order = Array.from({ length: n }, (_, t) => t).sort((a, b) => mid(a, axis) - mid(b, axis));
  const some = (list) => {
    const out = empty();
    for (const t of list) for (const k of Object.keys(SIZE)) for (let i = 0; i < 3 * SIZE[k]; i++) out[k].push(g[k][t * 3 * SIZE[k] + i]);
    return out;
  };
  return [order.slice(0, n >> 1), order.slice(n >> 1)].flatMap((list) => cut(some(list), most));
}

function facing(g) {
  const out = empty();
  for (let i = 0; i < g.p.length; i += 9) {
    const p = (k, j) => g.p[i + k * 3 + j], u = [0, 1, 2].map((j) => p(1, j) - p(0, j)), v = [0, 1, 2].map((j) => p(2, j) - p(0, j));
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (Math.hypot(...n) < 1e-9) continue;
    const says = [0, 1, 2].reduce((s, j) => s + n[j] * (g.n[i + j] + g.n[i + 3 + j] + g.n[i + 6 + j]), 0);
    for (const k of says < 0 ? [0, 2, 1] : [0, 1, 2]) for (const key of Object.keys(SIZE)) for (let j = 0; j < SIZE[key]; j++) out[key].push(g[key][(i / 3 + k) * SIZE[key] + j]);
  }
  return out;
}

// at most so many triangles
function slim(g, most) {
  const n = g.p.length / 3;
  if (n / 3 <= most) return g;
  const seen = new Map(), mesh = { position: [], normal: [], uv: [], index: [] }, first = [], r = (v) => Math.round(v * 1e4);
  for (let i = 0; i < n; i++) {
    const key = [0, 1, 2].map((k) => r(g.p[i * 3 + k])).concat([0, 1, 2].map((k) => Math.round(g.n[i * 3 + k] * 50)), r(g.u[i * 2]), r(g.u[i * 2 + 1])).join();
    if (!seen.has(key)) {
      seen.set(key, first.length); first.push(i);
      mesh.position.push(...g.p.slice(i * 3, i * 3 + 3)); mesh.normal.push(...g.n.slice(i * 3, i * 3 + 3)); mesh.uv.push(g.u[i * 2], g.u[i * 2 + 1]);
    }
    mesh.index.push(seen.get(key));
  }
  let few = simplify(mesh, most);
  if (few.index.length / 3 > most * 1.15) few = simplify(mesh, most, true);       // too many seams to keep them all
  const out = empty();
  for (const v of few.index) {
    const i = first[few.from[v]];
    for (const key of Object.keys(SIZE)) for (let k = 0; k < SIZE[key]; k++) out[key].push(g[key][i * SIZE[key] + k]);
  }
  return out;
}

// A second layout for baked light: each of the six sides gets a sixth of the picture. Parts behind each other share a place,
// which is good enough for something small.
function lightbox(g) {
  const lo = [Infinity, Infinity, Infinity], hi = lo.map((v) => -v), out = [], edge = 0.12;
  g.p.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
  for (let i = 0; i < g.p.length; i += 9) {
    const n = [0, 1, 2].map((j) => g.n[i + j] + g.n[i + 3 + j] + g.n[i + 6 + j]), k = [0, 1, 2].sort((a, b) => Math.abs(n[b]) - Math.abs(n[a]))[0];
    const [a, b] = [[2, 1], [0, 2], [0, 1]][k], cell = [k, n[k] > 0 ? 1 : 0];
    for (let c = 0; c < 9; c += 3) [a, b].forEach((axis, j) => out.push((cell[j] + edge + (1 - 2 * edge) * (g.p[i + c + axis] - lo[axis]) / Math.max(1e-6, hi[axis] - lo[axis])) / [3, 2][j]));
  }
  return out;
}

// A banner, 1 wide and 1 long, hanging from y = 0. hem: how far down the cloth reaches from its left to its right rim;
// which: the picture shows two banners side by side.
function banner(hem, which) {
  const g = empty(), step = 1 / (hem.length - 1);
  const corner = (i, y) => { const x = i * step - 0.5; g.p.push(x, y); g.p.push(0); g.n.push(0, 0, 1); g.c.push(1, 1, 1); g.u.push((x + 0.5) / 2 + which / 2, 1 + y); };
  for (let i = 0; i + 1 < hem.length; i++) for (const [a, y] of [[i, -hem[i]], [i + 1, -hem[i + 1]], [i + 1, 0], [i, -hem[i]], [i + 1, 0], [i, 0]]) corner(a, y);
  return g;
}

// How many times its picture a flame glows. At 3 the game's haze turned every fire into a white blot.
const FLAME_GLOW = 1.15;

// Small bodies in the shape of a flame. list: the preview's [x, y, z, width, height, chance, kind, r, g, b]; kind 0 is a flame.
function flames(list) {
  const out = empty(), shape = [[0, 0], [0.5, 0.26], [0.34, 0.6], [0, 1]];
  for (const [x, y, z, w, h, chance, kind] of list) {
    if (kind) continue;
    const sides = w < 0.05 ? 3 : 6, line = sides === 3 ? [shape[0], shape[1], shape[3]] : shape, g = empty();
    const corner = ([r, up], a) => { g.p.push(x + Math.cos(a) * r * w, y + up * h, z + Math.sin(a) * r * w); g.n.push(Math.cos(a), 0, Math.sin(a)); g.c.push(1, 1, 1); g.u.push(0.5, up); };
    for (let s = 0; s < sides; s++) {
      const a = chance * 6.3 + s * 2 * Math.PI / sides, b = a + 2 * Math.PI / sides;
      for (let i = 0; i + 1 < line.length; i++) for (const [q, w2] of [[line[i], a], [line[i + 1], a], [line[i + 1], b], [line[i], a], [line[i + 1], b], [line[i], b]]) corner(q, w2);
    }
    put(out, facing(g));
  }
  return out;
}

// A fire of several tongues, or one wide tongue, burns with the game's own moving flame (tools/borrow.py). Torches and candles keep
// their bodies: there are hundreds, and a moving flame at each would halve the frame rate (measured in the game).
const FIRE = [0.05, 0.12];    // a tongue this wide is no candle; one wider than the second number is no torch either
const NEAR = [0.7, 0.3];      // tongues this close to each other, level and up, are one fire
const RACK = [0.9, 2, 3];     // the game's healing station has its own torches: this far from its middle, between these heights over its foot

// The same list, sorted: { still: what keeps its body (flames() makes them), fires: [{ pos, wide, high }] in the layout's metres
// (east, north, up) }. racks: the layout's healing stations; the flames of ours there are left out.
function burning(list, racks) {
  const round = (v) => Math.round(v * 1000) / 1000, gone = new Set(), groups = [];
  const taken = ([x, y, z]) => racks.some(({ pos: p }) => Math.hypot(x - p[0], -z - p[1]) <= RACK[0] && y - p[2] >= RACK[1] && y - p[2] <= RACK[2]);
  for (const q of list) {
    if (q[6] || q[3] < FIRE[0]) continue;
    if (taken(q)) { gone.add(q); continue; }
    const close = groups.filter((g) => g.some((o) => Math.hypot(o[0] - q[0], o[2] - q[2]) <= NEAR[0] && Math.abs(o[1] - q[1]) <= NEAR[1]));
    for (const c of close) groups.splice(groups.indexOf(c), 1);
    groups.push([q].concat(...close));
  }
  const fires = groups.filter((g) => g.length > 1 || g[0][3] > FIRE[1]).map((g) => {
    const span = (k) => Math.max(...g.map((q) => q[k])) - Math.min(...g.map((q) => q[k])), mean = (k) => g.reduce((t, q) => t + q[k], 0) / g.length;
    g.forEach((q) => gone.add(q));
    return { pos: [round(mean(0)), round(-mean(2)), round(Math.min(...g.map((q) => q[1])))],
      wide: round(Math.max(span(0), span(2)) + Math.max(...g.map((q) => q[3]))), high: round(Math.max(...g.map((q) => q[4]))) };
  });
  return { still: list.filter((q) => !gone.has(q)), fires };
}

// how many triangles a thing may have that reaches so many metres from where it stands
const budget = (reach) => Math.min(PROP[2], Math.max(PROP[0], Math.round(PROP[1] * reach)));
// how far a thing reaches, in metres, in the biggest of its copies. p: its corners
const far = (p, copies) => p.reduce((a, v) => Math.max(a, Math.abs(v)), 0) * Math.max(...copies.map((c) => Math.max(...place(c.m, 1).scale.map(Math.abs))));

const named = (name) => name.replace(/^castle-look-/, '').replace(/^castle-/, '').replace(/[^A-Za-z0-9]+/g, '_');

// Without the triangles whose front lies in stone. stone(x, y, z) says if a place does.
function seen(g, stone) {
  const out = empty(), off = 0.015;
  for (let i = 0; i < g.p.length; i += 9) {
    const n = [0, 1, 2].map((j) => g.n[i + j] + g.n[i + 3 + j] + g.n[i + 6 + j]), l = Math.hypot(...n) || 1, at = [0, 1, 2].map((k) => [0, 1, 2].map((j) => g.p[i + k * 3 + j]));
    const mid = [0, 1, 2].map((j) => (at[0][j] + at[1][j] + at[2][j]) / 3);
    // a little towards the middle, because corners often lie just on the surface of the wall
    const hidden = [mid, ...at.map((q) => q.map((v, j) => v + (mid[j] - v) * 0.06))].every((q) => stone(...q.map((v, j) => v + n[j] / l * off)));
    if (!hidden) for (const key of Object.keys(SIZE)) for (let j = 0; j < 3 * SIZE[key]; j++) out[key].push(g[key][i / 3 * SIZE[key] + j]);
  }
  return out;
}
// the stone of a castle from world.js, without its furniture, which the pieces themselves show
function stone(world) {
  return (x, y, z) => { const it = world.items[world.mass.ownerAt(x, -z, y)]; return !!it && it.kind !== 'solid'; };
}

// What the preview lightens by hand because its room lamps are weak: the game's baked light does that itself.
// The arches inside rooms have 2.9 times the light of the carvings outside there; here they keep only their warmth.
const BY_HAND = { 'castle-gothic-inside': 0.4 };
const lit = (name, color) => color.map((v) => v * (BY_HAND[name] || 1));

// The tints of everything that shows one picture: the brightest goes into the picture, because a corner can't be brighter than 1.
function share(pieces) {
  let most = 1e-6;
  for (const g of pieces) for (const v of g.c) if (v > most) most = v;
  for (const g of pieces) g.c = Array.from(g.c, (v) => v / most);
  return most;
}

// The editor makes normals itself: triangles that touch and share a group are rounded into each other.
// Two triangles belong together when they share an edge and have the same normals at both its ends.
function smoothing(g) {
  const n = g.p.length / 9, up = Array.from({ length: n }, (_, i) => i), top = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const spot = (i) => `${Math.round(g.p[i * 3] * 2000)},${Math.round(g.p[i * 3 + 1] * 2000)},${Math.round(g.p[i * 3 + 2] * 2000)}`;
  const way = (i) => `${Math.round(g.n[i * 3] * 25)},${Math.round(g.n[i * 3 + 1] * 25)},${Math.round(g.n[i * 3 + 2] * 25)}`;
  const spots = Array.from({ length: n * 3 }, (_, i) => spot(i)), keys = spots.map((s, i) => s + '/' + way(i)), edges = new Map();
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const a = keys[t * 3 + k], b = keys[t * 3 + (k + 1) % 3], e = a < b ? a + '|' + b : b + '|' + a;
    if (edges.has(e)) up[top(t)] = top(edges.get(e)); else edges.set(e, t);
  }
  const meet = new Map(), near = new Map();       // which groups come together in one place
  for (let i = 0; i < n * 3; i++) { const s = meet.get(spots[i]) || meet.set(spots[i], new Set()).get(spots[i]); s.add(top(Math.floor(i / 3))); }
  for (const s of meet.values()) if (s.size > 1) for (const a of s) { const l = near.get(a) || near.set(a, new Set()).get(a); for (const b of s) if (a !== b) l.add(b); }
  const bit = new Map();
  for (let t = 0; t < n; t++) {
    const a = top(t);
    if (bit.has(a)) continue;
    const taken = new Set([...(near.get(a) || [])].map((b) => bit.get(b)));
    let k = 0;
    while (taken.has(k) && k < 30) k++;
    bit.set(a, k);
  }
  return up.map((_, t) => 2 ** bit.get(top(t)));
}

// The text form the editor imports. It turns y round by itself, so y is north here.
function ase(name, g, scale, light) {
  const n = g.p.length / 9, f = (v) => v.toFixed(5), groups = smoothing(g), out = ['*3DSMAX_ASCIIEXPORT\t200', '*COMMENT "castle"', '*MATERIAL_LIST {', '\t*MATERIAL_COUNT 1', '\t*MATERIAL 0 {',
    '\t\t*MATERIAL_NAME "stone"', '\t\t*MATERIAL_CLASS "Standard"', '\t}', '}', '*GEOMOBJECT {', `\t*NODE_NAME "${name}"`, '\t*MESH {', '\t\t*TIMEVALUE 0',
    `\t\t*MESH_NUMVERTEX ${n * 3}`, `\t\t*MESH_NUMFACES ${n}`, '\t\t*MESH_VERTEX_LIST {'];
  for (let i = 0; i < n * 3; i++) out.push(`\t\t\t*MESH_VERTEX ${i}\t${(g.p[i * 3] * scale).toFixed(4)}\t${(-g.p[i * 3 + 2] * scale).toFixed(4)}\t${(g.p[i * 3 + 1] * scale).toFixed(4)}`);
  out.push('\t\t}', '\t\t*MESH_FACE_LIST {');
  for (let t = 0; t < n; t++) out.push(`\t\t\t*MESH_FACE ${t}: A: ${t * 3} B: ${t * 3 + 1} C: ${t * 3 + 2} AB: 1 BC: 1 CA: 1\t*MESH_SMOOTHING ${Math.log2(groups[t]) + 1}\t*MESH_MTLID 0`);
  out.push('\t\t}', `\t\t*MESH_NUMTVERTEX ${n * 3}`, '\t\t*MESH_TVERTLIST {');
  for (let i = 0; i < n * 3; i++) out.push(`\t\t\t*MESH_TVERT ${i}\t${f(g.u[i * 2])}\t${f(g.u[i * 2 + 1])}\t0.00000`);
  out.push('\t\t}', `\t\t*MESH_NUMTVFACES ${n}`, '\t\t*MESH_TFACELIST {');
  for (let t = 0; t < n; t++) out.push(`\t\t\t*MESH_TFACE ${t}\t${t * 3}\t${t * 3 + 1}\t${t * 3 + 2}`);
  out.push('\t\t}', `\t\t*MESH_NUMCVERTEX ${n * 3}`, '\t\t*MESH_CVERTLIST {');
  for (let i = 0; i < n * 3; i++) out.push(`\t\t\t*MESH_VERTCOL ${i}\t${f(g.c[i * 3])}\t${f(g.c[i * 3 + 1])}\t${f(g.c[i * 3 + 2])}`);
  out.push('\t\t}', `\t\t*MESH_NUMCVFACES ${n}`, '\t\t*MESH_CFACELIST {');
  for (let t = 0; t < n; t++) out.push(`\t\t\t*MESH_CFACE ${t}\t${t * 3}\t${t * 3 + 1}\t${t * 3 + 2}`);
  if (light) {
    out.push('\t\t}', '\t\t*MESH_MAPPINGCHANNEL 2 {', `\t\t\t*MESH_NUMTVERTEX ${n * 3}`, '\t\t\t*MESH_TVERTLIST {');
    for (let i = 0; i < n * 3; i++) out.push(`\t\t\t\t*MESH_TVERT ${i}\t${light[i * 2].toFixed(6)}\t${light[i * 2 + 1].toFixed(6)}\t0.00000`);
    out.push('\t\t\t}', `\t\t\t*MESH_NUMTVFACES ${n}`, '\t\t\t*MESH_TFACELIST {');
    for (let t = 0; t < n; t++) out.push(`\t\t\t\t*MESH_TFACE ${t}\t${t * 3}\t${t * 3 + 1}\t${t * 3 + 2}`);
    out.push('\t\t\t}');
  }
  out.push('\t\t}', '\t}', '\t*MATERIAL_REF 0', '}');
  return out.join('\r\n') + '\r\n';
}

// ---------- in the page ----------

// Lists everything and keeps it there; the numbers are fetched one by one.
function look(leftOut) {
  const out = window.OUT = { pieces: [], pictures: [] }, skip = new RegExp(leftOut), pictures = new Map(), skipped = {};
  function picture(m) {
    if (!pictures.has(m.map)) { pictures.set(m.map, out.pictures.length); out.pictures.push({ map: m.map, normal: m.normalMap || null }); }
    return pictures.get(m.map);
  }
  function piece(name, geometry, m, room, copies) {
    if (skip.test(name) || !m.map || m.transparent || (m.alphaTest && name !== 'castle-look-banner')) { skipped[name] = (skipped[name] || 0) + 1; return; }
    const g = geometry.index ? geometry.toNonIndexed() : geometry, a = g.attributes;
    out.pieces.push({ name, room, picture: picture(m), glow: m.type === 'MeshBasicMaterial', up: m.map.flipY !== false, color: m.color.toArray(), copies, n: a.position.count,
      parts: { p: a.position.array, n: a.normal.array, c: m.vertexColors && a.color ? a.color.array : null, u: a.uv ? a.uv.array : null } });
  }
  const { crowds, chunks, flames } = CastleLook.parts();
  chunks.forEach((c) => { if (c.mesh.isMesh && !c.mesh.isInstancedMesh && /^castle-/.test(c.mesh.name)) piece(c.mesh.name, c.mesh.geometry, c.mesh.material, c.room, null); });
  crowds.forEach((c) => c.near.meshes.forEach((mesh) => piece(mesh.name, mesh.geometry, mesh.material, -1, c.list.map((q) => ({ m: q.m.elements.slice(), c: q.tint, v: q.v || 0 })))));
  return { flames, skipped, pieces: out.pieces.map(({ parts, ...rest }) => ({ ...rest, has: Object.keys(parts).filter((k) => parts[k]) })),
    pictures: out.pictures.map((p) => ({ wide: p.map.image.width, normal: !!p.normal })) };
}
function hems(i, columns) {
  const image = window.OUT.pictures[i].map.image, c = document.createElement('canvas'), w = image.width, h = image.height;
  c.width = w; c.height = h; c.getContext('2d').drawImage(image, 0, 0);
  const a = c.getContext('2d').getImageData(0, 0, w, h).data;
  return [0, 1].map((half) => Array.from({ length: columns }, (_, k) => {
    const x = Math.round((half + 0.04 + 0.92 * k / (columns - 1)) * w / 2);
    let y = h - 1;
    while (y > 0 && a[(y * w + x) * 4 + 3] < 115) y--;
    return (y + 1) / h;
  }));
}
function flamePicture() {
  const c = document.createElement('canvas'), x = c.getContext('2d'), g = x.createLinearGradient(0, 64, 0, 0);
  c.width = c.height = 64;
  [[0, '#b04a10'], [0.12, '#ffb040'], [0.4, '#ffe9a8'], [0.65, '#ffa636'], [1, '#c8380a']].forEach(([at, colour]) => g.addColorStop(at, colour));
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return c.toDataURL('image/png').split(',')[1];
}
function numbers(i, key) {
  const a = Float32Array.from(window.OUT.pieces[i].parts[key]), bytes = new Uint8Array(a.buffer);
  let s = '';
  for (let k = 0; k < bytes.length; k += 32768) s += String.fromCharCode.apply(null, bytes.subarray(k, k + 32768));
  return btoa(s);
}
function png(i, key, most) {
  let image = window.OUT.pictures[i][key].image;
  if (image.data) {                     // a picture made of numbers
    const n = image.width * image.height, size = image.data.length / n, raw = new ImageData(image.width, image.height), own = document.createElement('canvas');
    for (let j = 0; j < n; j++) { for (let k = 0; k < 3; k++) raw.data[j * 4 + k] = image.data[j * size + (size < 3 ? 0 : k)]; raw.data[j * 4 + 3] = 255; }
    own.width = image.width; own.height = image.height; own.getContext('2d').putImageData(raw, 0, 0); image = own;
  }
  const c = document.createElement('canvas'), k = Math.min(1, most / image.width);
  c.width = Math.round(image.width * k); c.height = Math.round(image.height * k);
  const x = c.getContext('2d');
  x.drawImage(image, 0, 0, c.width, c.height);
  return c.toDataURL('image/png').split(',')[1];
}

// ---------- all of it ----------

async function main([layout, pictures, models, units]) {
  const plan = JSON.parse(fs.readFileSync(layout, 'utf8')), inside = stone(W.build(plan));
  const { page } = require('./chrome_page.js'), home = path.join(__dirname, '..', 'preview', 'castle.html');
  fs.mkdirSync(pictures, { recursive: true }); fs.mkdirSync(models, { recursive: true });
  await page(require('url').pathToFileURL(home) + '?few=1&mode=fly', async (run) => {
    const list = await run(look, LEFT_OUT.source), used = new Map();
    for (let i = 0; i < list.pieces.length; i++) {
      const q = list.pieces[i], get = async (k) => Array.from(new Float32Array(Uint8Array.from(Buffer.from(await run(numbers, i, k), 'base64')).buffer));
      const g = { p: await get('p'), n: await get('n'), u: q.has.includes('u') ? await get('u') : Array(q.n * 2).fill(0), c: q.has.includes('c') ? await get('c') : Array(q.n * 3).fill(1) };
      const colour = lit(q.name, q.color);
      for (let k = 0; k < g.c.length; k++) g.c[k] *= colour[k % 3];
      if (!q.up) for (let k = 1; k < g.u.length; k += 2) g.u[k] = 1 - g.u[k];
      const key = q.picture + (q.glow ? 'glow' : '');
      if (!used.has(key)) used.set(key, { name: 'p_' + named(q.name), picture: q.picture, glow: q.glow, things: [] });
      const things = used.get(key).things, base = named(q.name), small = q.copies && q.n / 3 <= SMALL && q.copies.length >= OFTEN;
      if (base === 'banner') {
        const cloth = await run(hems, q.picture, 33);
        for (const v of [0, 1]) things.push({ base, g: banner(cloth[v], v), copies: q.copies.filter((c) => c.v === v) });
      } else if (small) {
        const squares = new Map();
        for (const c of q.copies) { const k = [12, 14].map((j) => Math.floor(c.m[j] / CELL)).join() + (c.m[13] < -0.6); (squares.get(k) || squares.set(k, []).get(k)).push(c); }
        for (const some of squares.values()) things.push({ base: 'small', g: bake(g, some) });
      } else if (q.copies) {
        const tint = [0, 1, 2].map((k) => q.copies.reduce((s, c) => s + c.c[k], 0) / q.copies.length);
        for (let k = 0; k < g.c.length; k++) g.c[k] *= tint[k % 3];
        things.push({ base, g, copies: q.copies });
      } else things.push({ base, g });
    }
    const out = { pictures: {}, models: [] }, names = new Map();
    for (const { name, picture, glow, things } of used.values()) {
      const k = share(things.map((x) => x.g)), normal = list.pictures[picture].normal && !glow;
      fs.writeFileSync(path.join(pictures, name + '.png'), Buffer.from(await run(png, picture, 'map', 1024), 'base64'));
      if (normal) fs.writeFileSync(path.join(pictures, name + '_bumps.png'), Buffer.from(await run(png, picture, 'normal', 1024), 'base64'));
      out.pictures[name] = { bright: k, glow: glow ? 1 : 0, bumps: normal };
      for (const { base, g, copies } of things) for (const part of copies ? [slim(facing(g), budget(far(g.p, copies)))] : cut(seen(facing(g), inside), MOST)) {
        const i = names.get(base) || 0, model = `s_${base}_${i}`;
        if (!part.p.length) continue;
        names.set(base, i + 1);
        // a carving gets its light corner by corner, a copy from a small picture, or the corners of all copies would add up
        const big = copies ? far(part.p, copies) : 0;
        fs.writeFileSync(path.join(models, model + '.ase'), ase(model, part, units, copies && lightbox(part)));
        out.models.push({ name: model, stone: name, triangles: part.p.length / 9, scene: true, glow: glow || undefined, light: glow ? undefined : !copies ? 0 : big < 0.8 ? 16 : 32, reach: big, places: copies ? copies.map((c) => place(c.m, units)) : undefined });
      }
    }
    const squares = new Map(), every = [];
    for (let i = 0; i < list.flames.length; i += 10) every.push(list.flames.slice(i, i + 10));
    const { still, fires } = burning(every, plan.pickups || []);       // the fires burn with the game's own flame: tools/borrow.py places them
    for (const q of still) {
      const k = [q[0], q[2]].map((v) => Math.floor(v / CELL)).join() + (q[1] < -0.6);
      (squares.get(k) || squares.set(k, []).get(k)).push(q);
    }
    fs.writeFileSync(path.join(pictures, 'fires.json'), JSON.stringify(fires));
    fs.writeFileSync(path.join(pictures, 'p_flame.png'), Buffer.from(await run(flamePicture), 'base64'));
    out.pictures.p_flame = { bright: 1, glow: FLAME_GLOW, bumps: false };
    [...squares.values()].map(flames).filter((g) => g.p.length).forEach((g, i) => {
      fs.writeFileSync(path.join(models, `s_flames_${i}.ase`), ase(`s_flames_${i}`, g, units));
      out.models.push({ name: `s_flames_${i}`, stone: 'p_flame', triangles: g.p.length / 9, scene: true, glow: true });
    });
    fs.writeFileSync(path.join(pictures, 'scene.json'), JSON.stringify(out));
    const all = path.join(models, 'models.json');      // the list of every model of the map
    fs.writeFileSync(all, JSON.stringify([...(fs.existsSync(all) ? JSON.parse(fs.readFileSync(all, 'utf8')) : []).filter((m) => !m.scene), ...out.models], null, 1));
    const sum = (f) => out.models.reduce((s, m) => s + f(m), 0);
    console.log(`${fires.length} fires for the game's flame`);
    console.log(`${out.models.length} models with ${sum((m) => m.triangles)} triangles in ${sum((m) => (m.places || [1]).length)} places, ${Object.keys(out.pictures).length} pictures; left out: ${Object.keys(list.skipped).map(named).join(', ')}`);
  });
}

module.exports = { LEFT_OUT, FLAME_GLOW, lit, place, bake, cut, facing, seen, stone, slim, lightbox, banner, flames, burning, budget, far, named, share, smoothing, ase, empty, put };

if (require.main === module) {
  const args = process.argv.slice(2);
  if (!(Number(args[3]) > 0)) { console.error('usage: game_scene.js <loaded layout.json> <pictures folder> <models folder> <units in a metre>'); process.exit(2); }
  main([...args.slice(0, 3), Number(args[3])]).catch((e) => { console.error(e.message); process.exit(1); });
}
