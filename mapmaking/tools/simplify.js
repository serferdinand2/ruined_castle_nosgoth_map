// Fewer triangles for a model, keeping its shape and the way its picture lies on it.
//
//   simplify({ position, normal, uv, index }, triangles) -> the same, smaller; `from` says
//   which point of the old model each new one is
//
// Edge by edge, one end is moved onto the other, cheapest first. The cost is how far that
// moves the surface (quadric error). Points never move anywhere new, so normals and picture
// coordinates stay true. Along a seam of the picture, a hard edge or a rim, a point may only
// slide along that line; with `loose` it may leave it, for models seen from far away.
'use strict';

function weld(position) {           // points at the same place -> one number
  const seen = new Map(), home = new Int32Array(position.length / 3);
  for (let i = 0; i < home.length; i++) {
    const key = position[i * 3].toFixed(6) + ',' + position[i * 3 + 1].toFixed(6) + ',' + position[i * 3 + 2].toFixed(6);
    if (!seen.has(key)) seen.set(key, i);
    home[i] = seen.get(key);
  }
  return home;
}

function addPlane(Q, at, a, b, c, d, w) {
  const v = [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d];
  for (let k = 0; k < 10; k++) Q[at * 10 + k] += v[k] * w;
}
function errorAt(Q, i, j, x, y, z) {
  const q = k => Q[i * 10 + k] + Q[j * 10 + k];
  return q(0) * x * x + 2 * q(1) * x * y + 2 * q(2) * x * z + 2 * q(3) * x + q(4) * y * y + 2 * q(5) * y * z + 2 * q(6) * y +
    q(7) * z * z + 2 * q(8) * z + q(9);
}

function simplify(mesh, budget, loose) {
  const P = mesh.position, count = P.length / 3, home = weld(P);
  let index = [];
  for (let t = 0; t < mesh.index.length; t += 3) {
    const [a, b, c] = [mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]];
    if (home[a] !== home[b] && home[b] !== home[c] && home[a] !== home[c]) index.push(a, b, c);
  }
  const sub = (a, b) => [P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]];
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const Q = new Float64Array(count * 10);

  function edges() {                // every edge with the sides that use it
    const E = new Map();
    for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = index[t + k], b = index[t + (k + 1) % 3], x = home[a], y = home[b];
      const key = x < y ? x * count + y : y * count + x;
      let e = E.get(key);
      if (!e) E.set(key, e = { x: Math.min(x, y), y: Math.max(x, y), n: 0, a, b, t, split: false });
      else if (!((e.a === a && e.b === b) || (e.a === b && e.b === a))) e.split = true;
      e.n++;
    }
    return E;
  }

  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]], n = cross(sub(b, a), sub(c, a)), len = Math.hypot(...n);
    if (!len) continue;
    const u = n.map(v => v / len), d = -(u[0] * P[a * 3] + u[1] * P[a * 3 + 1] + u[2] * P[a * 3 + 2]);
    for (const v of [a, b, c]) addPlane(Q, home[v], u[0], u[1], u[2], d, len / 2);
  }
  for (const e of edges().values()) {          // rims and seams hold their line
    if (e.n === 2 && !e.split) continue;
    const t = e.t, along = sub(e.b, e.a), n = cross(cross(sub(index[t + 1], index[t]), sub(index[t + 2], index[t])), along), len = Math.hypot(...n);
    if (!len) continue;
    const u = n.map(v => v / len), d = -(u[0] * P[e.a * 3] + u[1] * P[e.a * 3 + 1] + u[2] * P[e.a * 3 + 2]);
    const w = (along[0] ** 2 + along[1] ** 2 + along[2] ** 2) * (e.n === 1 ? 4 : 1);
    addPlane(Q, e.x, u[0], u[1], u[2], d, w); addPlane(Q, e.y, u[0], u[1], u[2], d, w);
  }

  for (let pass = 0; pass < 60 && index.length / 3 > budget; pass++) {
    const E = edges(), around = new Map(), rim = new Uint8Array(count), tris = index.length / 3;
    for (const e of E.values()) if (e.n !== 2) { rim[e.x]++; rim[e.y]++; }
    for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
      const h = home[index[t + k]]; let l = around.get(h); if (!l) around.set(h, l = []); l.push(t);
    }
    const tries = [];
    for (const e of E.values()) for (const [from, to] of [[e.x, e.y], [e.y, e.x]]) {
      if (!loose && rim[from] && (e.n === 2 || rim[from] > 2)) continue;
      tries.push({ from, to, cost: Math.max(0, errorAt(Q, from, to, P[to * 3], P[to * 3 + 1], P[to * 3 + 2])) });
    }
    tries.sort((p, q) => p.cost - q.cost || p.from - q.from || p.to - q.to);
    const locked = new Uint8Array(count), moved = new Map();
    let gone = 0, done = 0;
    const most = tries.length ? tries[Math.min(tries.length - 1, Math.floor(tries.length * 0.35))].cost : 0;
    for (const { from, to, cost } of tries) {
      if (tris - gone <= budget || (cost > most && done)) break;
      if (locked[from] || locked[to]) continue;
      const mine = around.get(from), pair = new Map(); let ok = true, lost = 0;
      for (const t of mine) {                    // each side of a seam needs its own partner on the other end
        const at = [0, 1, 2].map(k => index[t + k]), a = at.find(v => home[v] === from), b = at.find(v => home[v] === to);
        if (b === undefined) continue;
        lost++;
        if (pair.has(a) && pair.get(a) !== b) { if (!loose) ok = false; } else pair.set(a, b);
      }
      for (const t of mine) {
        if (!ok) break;
        const at = [0, 1, 2].map(k => index[t + k]), k = at.findIndex(v => home[v] === from);
        if (!pair.has(at[k])) { if (!loose || !pair.size) { ok = false; break; } pair.set(at[k], pair.values().next().value); }
        if (at.some(v => home[v] === to)) continue;
        const b = at[(k + 1) % 3], c = at[(k + 2) % 3], was = cross(sub(b, at[k]), sub(c, at[k])), now = cross(sub(b, to), sub(c, to));
        const l0 = Math.hypot(...was), l1 = Math.hypot(...now), longest = Math.max(...sub(b, to).map(Math.abs), ...sub(c, to).map(Math.abs), ...sub(b, c).map(Math.abs));
        if (l1 < 1e-3 * longest * longest || was[0] * now[0] + was[1] * now[1] + was[2] * now[2] < (loose ? -0.2 : 0.35) * l0 * l1) ok = false;
      }
      if (!ok) continue;
      for (const [a, b] of pair) moved.set(a, b);
      for (let k = 0; k < 10; k++) Q[to * 10 + k] += Q[from * 10 + k];
      for (const t of mine) for (let k = 0; k < 3; k++) locked[home[index[t + k]]] = 1;
      for (const t of around.get(to) || []) for (let k = 0; k < 3; k++) locked[home[index[t + k]]] = 1;
      gone += lost; done++;
    }
    if (!done) break;
    const next = [];
    for (let t = 0; t < index.length; t += 3) {
      const at = [0, 1, 2].map(k => moved.has(index[t + k]) ? moved.get(index[t + k]) : index[t + k]);
      if (home[at[0]] !== home[at[1]] && home[at[1]] !== home[at[2]] && home[at[0]] !== home[at[2]]) next.push(...at);
    }
    index = next;
  }

  const place = new Map(), out = { position: [], normal: [], uv: [], index: [], from: [] };
  for (const v of index) {
    if (!place.has(v)) {
      place.set(v, place.size);
      out.from.push(v);
      for (let k = 0; k < 3; k++) { out.position.push(P[v * 3 + k]); out.normal.push(mesh.normal[v * 3 + k]); }
      out.uv.push(mesh.uv[v * 2], mesh.uv[v * 2 + 1]);
    }
    out.index.push(place.get(v));
  }
  return out;
}

module.exports = { simplify };
