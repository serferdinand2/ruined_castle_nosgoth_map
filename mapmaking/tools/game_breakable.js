#!/usr/bin/env node
// The walls a charging Tyrant breaks: a door marked "breakable" in the layout is filled with stone (the plug) until somebody
// runs into it fast enough; then the plug goes and rubble lies in the opening (tools/make_t3d.py places both, tools/kismet.py
// writes the rule). The plug is rough stone of another kind than the wall round it, set back a little from both faces, so it
// reads as a doorway that was walled up. The rubble is a low heap (preview/src/heap.js) without beams or floor slabs.
//
//   node tools/game_breakable.js <loaded layout.json> <models folder> <units in a metre>
//
// writes break_<k>_wall.ase and break_<k>_rubble.ase for the k-th breakable door. Each model lies round the middle of its
// door on the floor, in the layout's metres (x east, y north, z up), turned as its wall is: the thing that shows it stands there.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Heap = require('../preview/src/heap.js');
const { ase } = require('./game_mesh.js');

const RECESS = 0.1;      // how far the plug stands back from each face of the wall
const INTO = 0.05;       // how far it reaches into the stone beside and above the opening
const RUBBLE = 0.25;     // how high the heap stands
const STONE = 'rubble';  // assets/stones.json

function breakables(data) {
  return data.links.filter(l => l.type === 'door' && l.breakable).map((link, k) => {
    const a = link.points[0], b = link.points[link.points.length - 1], thick = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const across = [(b[0] - a[0]) / thick, (b[1] - a[1]) / thick].map(v => v + 0), along = [-across[1] + 0, across[0] + 0];
    return { name: `break_${k}`, link, centre: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, a[2]], across, along, width: link.width, thick, height: link.height };
  });
}

// a point given by how far through the wall (c), along it (s) and up (z), from the middle of the door on the floor
const put = (b, c, s, z) => [c * b.across[0] + s * b.along[0], c * b.across[1] + s * b.along[1], z];

function mesh(name, tris) {        // tris: [[a, b, c], ...] in metres; a picture laid on from the side each one faces most
  const points = [], faces = [], uvs = [];
  for (const t of tris) {
    const u = t[1].map((v, k) => v - t[0][k]), w = t[2].map((v, k) => v - t[0][k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]].map(Math.abs);
    const [i, j] = n[2] >= n[0] && n[2] >= n[1] ? [0, 1] : n[0] > n[1] ? [1, 2] : [0, 2];
    faces.push([points.length, points.length + 1, points.length + 2]);
    for (const p of t) { points.push(p); uvs.push([p[i], -p[j]]); }
  }
  return { name, stone: STONE, surface: 'wall', points, faces, uvs };
}

function plug(b) {
  const C = b.thick / 2 - RECESS, S = b.width / 2 + INTO, lo = -0.02, hi = b.height + INTO;
  const P = [[-C, -S, lo], [C, -S, lo], [C, S, lo], [-C, S, lo], [-C, -S, hi], [C, -S, hi], [C, S, hi], [-C, S, hi]].map(q => put(b, ...q));
  const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  return mesh(`${b.name}_wall`, quads.flatMap(([p, q, r, s]) => [[P[p], P[q], P[r]], [P[p], P[r], P[s]]]));
}

function rubble(b) {
  const inWall = (c, s) => Math.abs(c) < b.thick / 2 - 0.01 && Math.abs(s) > b.width / 2 + 0.01;   // the stone beside the opening
  const q = { id: b.link.id, rect: [-(b.thick / 2 + 0.7), -(b.width / 2 - 0.35), b.thick / 2 + 0.7, b.width / 2 - 0.35], floor: 0, height: RUBBLE };
  const out = Heap.pile(q, { free: (c, s) => !inWall(c, s) }), tris = [];
  for (const g of [out.core, out.stone, out.flags]) {
    for (let i = 0; i < g.p.length; i += 9) {
      const t = [0, 3, 6].map(k => [g.p[i + k], g.p[i + k + 1], g.p[i + k + 2]]);
      if (!t.some(p => inWall(p[0], p[1]))) tris.push(t.map(p => put(b, ...p)));
    }
  }
  return mesh(`${b.name}_rubble`, tris);
}

module.exports = { breakables, plug, rubble, RECESS, INTO };

if (require.main === module) {
  const [from, to, units] = process.argv.slice(2);
  if (!(units > 0)) { console.error('usage: game_breakable.js <loaded layout.json> <folder> <units in a metre>'); process.exit(2); }
  const list = breakables(JSON.parse(fs.readFileSync(from, 'utf8')));
  fs.mkdirSync(to, { recursive: true });
  const made = [];
  for (const b of list) for (const m of [plug(b), rubble(b)]) { fs.writeFileSync(path.join(to, `${m.name}.ase`), ase(m, +units)); made.push({ name: m.name }); }
  fs.writeFileSync(path.join(to, 'models.json'), JSON.stringify(made));     // for tools/upk.py: is each in the finished map?
  console.log(`${list.length} walls that break: ${list.map(b => b.link.id).join(', ') || 'none'}`);
}
