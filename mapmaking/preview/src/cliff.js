// The rock the castle stands on: a ragged face from the rim of the plateau down
// into the valley, and the cut that ends the ground at the rim. Plain numbers
// only, no three.js, so the same shape can go into the game.
//
// Units are metres; x = east, y = north, z = up; the plateau is z = 0.
(function (root) {
  'use strict';

  var STEP = 1.25;      // metres between two columns along the rim
  var BIG = 0.5;        // the rock picture is drawn twice its size: a cliff is seen from far off
  var TILE = 4 / BIG;   // it repeats this often, so its seam closes

  function hash(i, j, k) {
    var h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647 ^ 0x5bd1e995);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function soft(t) { return t * t * (3 - 2 * t); }
  function noise(x, y, z) {   // smooth, 0..1
    var i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = soft(x - i), v = soft(y - j), w = soft(z - k);
    function mix(a, b, t) { return a + (b - a) * t; }
    function layer(kk) { return mix(mix(hash(i, j, kk), hash(i + 1, j, kk), u), mix(hash(i, j + 1, kk), hash(i + 1, j + 1, kk), u), v); }
    return mix(layer(k), layer(k + 1), w);
  }
  function ease(a, b, x) { x = (x - a) / (b - a); return soft(x < 0 ? 0 : x > 1 ? 1 : x); }

  // Points along the rim: { x, y, nx, ny (smoothed, pointing out), s }, the first one again at the end.
  function rim(outline) {
    var pts = [], s = 0;
    outline.forEach(function (a, i) {
      var b = outline[(i + 1) % outline.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(len / STEP));
      for (var k = 0; k < n; k++) pts.push({ x: a[0] + (b[0] - a[0]) * k / n, y: a[1] + (b[1] - a[1]) * k / n, ex: (b[1] - a[1]) / len, ey: (a[0] - b[0]) / len, s: s + len * k / n });
      s += len;
    });
    var N = pts.length;
    pts.forEach(function (p, i) {
      var x = 0, y = 0;
      for (var k = -5; k <= 5; k++) { var q = pts[(i + k + N) % N], w = 6 - Math.abs(k); x += q.ex * w; y += q.ey * w; }
      var l = Math.hypot(x, y); p.nx = x / l; p.ny = y / l;
    });
    pts.push(Object.assign({}, pts[0], { s: s }));
    var fit = Math.max(1, Math.round(s / TILE)) * TILE / s;
    pts.forEach(function (p) { p.u = p.s * fit; });
    return pts;
  }

  // How far the rock stands out from the rim at a place along it, `down` metres below.
  function out(p, down) {
    var x = p.x, y = p.y, lip = 1.5 + 1.5 * noise(x * 0.21, y * 0.21, 3.3);
    var pillar = (noise(x * 0.07, y * 0.07, down * 0.016) - 0.4) * 9 * ease(1, 16, down);           // great buttresses and gullies
    var crag = Math.abs(noise(x * 0.24 + 9, y * 0.24, down * 0.07 + 5) * 2 - 1) * -3 * ease(0.5, 5, down);   // sharp clefts
    var bed = (down + 5 * noise(x * 0.05, y * 0.05, 7.7)) / 6.5, shelf = (bed - Math.floor(bed)) * 1.3 * ease(1, 6, down);   // beds of rock, one over the other
    var chips = (noise(x * 0.9, y * 0.9, down * 0.8) - 0.5) * 0.9 * ease(0, 2, down);
    return lip + down * 0.15 + pillar + crag + shelf + chips;
  }

  // The face as one mesh: rows of `columns` points from the rim down to -drop.
  function build(outline, drop) {
    var pts = rim(outline), columns = pts.length, downs = [0, 0.06, 0.5], d = 0.5, i, j;
    while (d < drop - 2.4) { d += 0.8 + 1.4 * ease(2, 30, d); downs.push(d); }
    downs[downs.length - 1] = drop;
    var rows = downs.length, m = grid(rows, columns);
    for (j = 0; j < rows; j++) for (i = 0; i < columns; i++) {
      var p = pts[i], far = j === 0 ? 0 : j === 1 ? out(p, 0) * 0.55 : out(p, downs[j]), at = j * columns + i;
      m.pos[at * 3] = p.x + p.nx * far; m.pos[at * 3 + 1] = p.y + p.ny * far; m.pos[at * 3 + 2] = -downs[j];
      m.uv[at * 2] = p.u * BIG; m.uv[at * 2 + 1] = (-downs[j] - far) * BIG;
    }
    return shade(m);
  }

  // Normals of a grid mesh whose last column is the first one again.
  function shade(m) {
    var pos = m.pos, nrm = m.nrm, index = m.index, columns = m.columns, i, j;
    for (i = 0; i < index.length; i += 3) {
      var A = index[i] * 3, B = index[i + 1] * 3, C = index[i + 2] * 3;
      var ux = pos[B] - pos[A], uy = pos[B + 1] - pos[A + 1], uz = pos[B + 2] - pos[A + 2], vx = pos[C] - pos[A], vy = pos[C + 1] - pos[A + 1], vz = pos[C + 2] - pos[A + 2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      [A, B, C].forEach(function (q) { nrm[q] += nx; nrm[q + 1] += ny; nrm[q + 2] += nz; });
    }
    for (j = 0; j < m.rows; j++) {
      var f = j * columns * 3, g = f + (columns - 1) * 3;
      for (i = 0; i < 3; i++) nrm[f + i] = nrm[g + i] = nrm[f + i] + nrm[g + i];
    }
    for (i = 0; i < nrm.length; i += 3) {
      var l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]);
      if (l > 0) { nrm[i] /= l; nrm[i + 1] /= l; nrm[i + 2] /= l; } else nrm[i + 2] = 1;
    }
    return m;
  }
  function grid(rows, columns) {
    var m = { pos: new Float32Array(rows * columns * 3), nrm: new Float32Array(rows * columns * 3), uv: new Float32Array(rows * columns * 2), index: [], rows: rows, columns: columns };
    for (var j = 0; j + 1 < rows; j++) for (var i = 0; i + 1 < columns; i++) { var a = j * columns + i, c = a + columns; m.index.push(a, c, a + 1, a + 1, c, c + 1); }
    return m;
  }

  // A lone crag in the valley, `drop` metres high, around (0, 0) with its broken point at z = 0.
  function spire(seed, radius, drop) {
    var columns = 41, rows = Math.ceil(drop / 1.5) + 1, m = grid(rows, columns), lean = (hash(seed, 1, 1) - 0.5) * 0.3, turn = (hash(seed, 2, 1) - 0.5) * 0.3;
    for (var j = 0; j < rows; j++) for (var i = 0; i < columns; i++) {
      var t = (i % (columns - 1)) / (columns - 1) * 2 * Math.PI, d = drop * j / (rows - 1), c = Math.cos(t), n = Math.sin(t), at = j * columns + i;
      var r = radius * (0.12 + 0.95 * (1 - Math.exp(-d / (radius * 1.7)))) + d * 0.07;
      r *= 0.45 + noise(c * 1.4 + seed * 9, n * 1.4, d * 0.035) * 1.1;                                           // ribs and gullies
      r *= 1 - 0.3 * Math.abs(noise(c * 3 + seed * 5, n * 3, d * 0.12) * 2 - 1);                                  // clefts
      var bed = (d + 4 * noise(c + seed, n, 2)) / 5; r += (bed - Math.floor(bed)) * 0.12 * radius;                // beds of rock
      m.pos[at * 3] = c * r + lean * (drop - d) * ease(0, drop, drop - d); m.pos[at * 3 + 1] = n * r + turn * (drop - d) * ease(0, drop, drop - d);
      m.pos[at * 3 + 2] = -d - (j ? 0 : 3 * (1 - noise(c * 2 + seed, n * 2, 1)));                                 // the point is broken off
      m.uv[at * 2] = i / (columns - 1) * Math.max(1, Math.round(radius * 5 / TILE)) * TILE * BIG; m.uv[at * 2 + 1] = -d * BIG;
    }
    return shade(m);
  }

  // The part of the outline inside a box [x0, y0, x1, y1]: what is left of a piece of ground.
  function clip(outline, box) {
    var poly = outline;
    [[0, box[0], 1], [0, box[2], -1], [1, box[1], 1], [1, box[3], -1]].forEach(function (side) {
      var ax = side[0], at = side[1], keep = side[2], next = [];
      poly.forEach(function (p, i) {
        var q = poly[(i + 1) % poly.length], a = (p[ax] - at) * keep, b = (q[ax] - at) * keep;
        if (a >= 0) next.push(p);
        if ((a < 0) !== (b < 0)) { var t = a / (a - b); next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
      });
      poly = next;
    });
    return poly.filter(function (p, i) { var q = poly[(i + 1) % poly.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-7; });
  }

  var api = { build: build, spire: spire, clip: clip, rim: rim };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.CastleCliff = api;
})(typeof window !== 'undefined' ? window : null);
