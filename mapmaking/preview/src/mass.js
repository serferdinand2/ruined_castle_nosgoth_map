// Solid boxes: fill some space, cut rooms out of it, and get the faces that are
// left between solid and empty. Everything is lined up with the axes, so a wall
// is as thick as the stone between two rooms. No three.js and no DOM here.
//
// Units are metres; x = east, y = north, z = up. A box is [x0, y0, z0, x1, y1, z1].
(function (root) {
  'use strict';

  var HIDDEN = 32767;   // owner of solid space that never shows a face (the ground under a ramp)

  function create() {
    var ops = [], built = null;

    // how: 'fill', 'carve' (empty it), 'dig' (empty only what is solid), 'harden' (new owner for
    // what is solid) or 'tag' (name empty space that has no name)
    function add(box, value, how) {
      if (box[3] - box[0] < 1e-6 || box[4] - box[1] < 1e-6 || box[5] - box[2] < 1e-6) return;
      ops.push({ b: box.map(function (v) { return Math.round(v * 1e4) / 1e4; }), v: value, how: how });
      built = null;
    }

    function axis(i) {
      var seen = {}, out = [];
      ops.forEach(function (o) { [o.b[i], o.b[i + 3]].forEach(function (v) { if (!seen['_' + v]) { seen['_' + v] = 1; out.push(v); } }); });
      out.sort(function (a, b) { return a - b; });
      return out;
    }

    function indexOf(list, v) {   // the cell that starts at v
      var lo = 0, hi = list.length - 1;
      while (lo < hi) { var m = (lo + hi) >> 1; if (list[m] < v - 1e-7) lo = m + 1; else hi = m; }
      return lo;
    }

    function build() {
      if (built) return built;
      var X = axis(0), Y = axis(1), Z = axis(2);
      var nx = Math.max(0, X.length - 1), ny = Math.max(0, Y.length - 1), nz = Math.max(0, Z.length - 1);
      var own = new Int16Array(nx * ny * nz), room = new Int16Array(nx * ny * nz);
      ops.forEach(function (o) {
        var x0 = indexOf(X, o.b[0]), x1 = indexOf(X, o.b[3]), y0 = indexOf(Y, o.b[1]), y1 = indexOf(Y, o.b[4]);
        var z0 = indexOf(Z, o.b[2]), z1 = indexOf(Z, o.b[5]), how = o.how;
        for (var z = z0; z < z1; z++) {
          for (var y = y0; y < y1; y++) {
            var i = (z * ny + y) * nx + x0;
            for (var x = x0; x < x1; x++, i++) {
              if (how === 'fill') { own[i] = o.v; room[i] = 0; }
              else if (how === 'carve' || (how === 'dig' && own[i])) { own[i] = 0; room[i] = o.v; }
              else if (how === 'harden' && own[i]) own[i] = o.v;
              else if (how === 'tag' && !own[i] && !room[i]) room[i] = o.v;
            }
          }
        }
      });
      built = { X: X, Y: Y, Z: Z, nx: nx, ny: ny, nz: nz, own: own, room: room };
      return built;
    }

    // Join equal neighbours of a layer into as few rectangles as a simple sweep finds.
    function join(nu, nv, key, emit) {
      var done = new Uint8Array(nu * nv);
      for (var v = 0; v < nv; v++) {
        for (var u = 0; u < nu; u++) {
          var i = v * nu + u, k = key[i];
          if (!k || done[i]) continue;
          var u1 = u + 1, v1 = v + 1, ok = true, t;
          while (u1 < nu && key[v * nu + u1] === k && !done[v * nu + u1]) u1++;
          while (v1 < nv && ok) {
            for (t = u; t < u1; t++) if (key[v1 * nu + t] !== k || done[v1 * nu + t]) { ok = false; break; }
            if (ok) v1++;
          }
          for (var b = v; b < v1; b++) for (t = u; t < u1; t++) done[b * nu + t] = 1;
          emit(u, v, u1, v1, k);
        }
      }
    }

    // Every face between solid and empty. `at` is the place along the normal and
    // `dir` points into the empty side; a..b and c..d are its two sides (for x
    // faces y and z, for y faces x and z, for up and down x and y).
    function faces() {
      var g = build(), X = g.X, Y = g.Y, Z = g.Z, nx = g.nx, ny = g.ny, nz = g.nz, own = g.own, room = g.room;
      var out = { x: [], y: [], up: [], down: [], core: [] };   // core: tops of hidden solids, for walking only
      var table = [null], ids = {};
      function idOf(owner, rm, dir, thick) {
        var k = owner + '/' + rm + '/' + dir + '/' + thick, id = ids[k];
        if (!id) { id = ids[k] = table.length; table.push({ owner: owner, room: rm, dir: dir, thick: thick }); }
        return id;
      }
      function pick(i, j, inI, inJ) {   // the face between cell i (low side) and cell j (high side)
        var a = inI ? own[i] : 0, b = inJ ? own[j] : 0;
        if (!a === !b) return 0;
        var o = a || b;
        if (o === HIDDEN) return 0;
        return a ? idOf(a, inJ ? room[j] : 0, 1, 0) : idOf(b, inI ? room[i] : 0, -1, 0);
      }
      var key, p, u, v;
      function emit(list, at, A, B) {
        return function (u0, v0, u1, v1, k) {
          var t = table[k];
          list.push({ at: at, dir: t.dir, a: A[u0], b: A[u1], c: B[v0], d: B[v1], owner: t.owner, room: t.room, thick: t.thick });
        };
      }
      for (p = 0; p <= nx; p++) {
        key = new Int32Array(ny * nz);
        for (v = 0; v < nz; v++) for (u = 0; u < ny; u++) {
          var c = (v * ny + u) * nx;
          key[v * ny + u] = pick(c + p - 1, c + p, p > 0, p < nx);
        }
        join(ny, nz, key, emit(out.x, X[p], Y, Z));
      }
      for (p = 0; p <= ny; p++) {
        key = new Int32Array(nx * nz);
        for (v = 0; v < nz; v++) for (u = 0; u < nx; u++) {
          key[v * nx + u] = pick((v * ny + p - 1) * nx + u, (v * ny + p) * nx + u, p > 0, p < ny);
        }
        join(nx, nz, key, emit(out.y, Y[p], X, Z));
      }
      for (p = 0; p <= nz; p++) {
        key = new Int32Array(nx * ny);
        var keyD = new Int32Array(nx * ny);
        for (v = 0; v < ny; v++) for (u = 0; u < nx; u++) {
          var lo = ((p - 1) * ny + v) * nx + u, hi = (p * ny + v) * nx + u;
          var a = p > 0 ? own[lo] : 0, b = p < nz ? own[hi] : 0;
          if (!a === !b) continue;
          if (a) {
            var q = p - 1;
            while (q > 0 && own[((q - 1) * ny + v) * nx + u]) q--;
            key[v * nx + u] = idOf(a, p < nz ? room[hi] : 0, 1, Math.round((Z[p] - Z[q]) * 1e4) / 1e4);
          } else if (b !== HIDDEN) keyD[v * nx + u] = idOf(b, p > 0 ? room[lo] : 0, -1, 0);
        }
        var up = emit(out.up, Z[p], X, Y), core = emit(out.core, Z[p], X, Y);
        join(nx, ny, key, function (u0, v0, u1, v1, k) { (table[k].owner === HIDDEN ? core : up)(u0, v0, u1, v1, k); });
        join(nx, ny, keyD, emit(out.down, Z[p], X, Y));
      }
      return out;
    }

    // The solid space as plain boxes that don't overlap, whoever owns it; hidden stone is left out. Each box grows from
    // its first free cell in the three directions one after the other; of the orders, the one with the fewest boxes wins.
    function boxes() {
      var g = build(), n = [g.nx, g.ny, g.nz], cut = [g.X, g.Y, g.Z], step = [1, g.nx, g.nx * g.ny], best = null;
      [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].forEach(function (order) {
        var done = new Uint8Array(g.own.length), out = [], i, at, end;
        function free(c) { return g.own[c] !== 0 && g.own[c] !== HIDDEN && !done[c]; }
        function all(lo, hi, f) {
          for (var z = lo[2]; z < hi[2]; z++) for (var y = lo[1]; y < hi[1]; y++) for (var x = lo[0]; x < hi[0]; x++) if (!f(x * step[0] + y * step[1] + z * step[2])) return false;
          return true;
        }
        for (i = 0; i < done.length; i++) {
          if (!free(i)) continue;
          at = [i % g.nx, Math.floor(i / g.nx) % g.ny, Math.floor(i / step[2])];
          end = at.map(function (v) { return v + 1; });
          order.forEach(function (d) {
            for (;;) {
              var lo = at.slice(), hi = end.slice();
              lo[d] = end[d]; hi[d] = end[d] + 1;
              if (hi[d] > n[d] || !all(lo, hi, free)) return;
              end[d]++;
            }
          });
          all(at, end, function (c) { done[c] = 1; return true; });
          out.push([0, 1, 2].map(function (d) { return cut[d][at[d]]; }).concat([0, 1, 2].map(function (d) { return cut[d][end[d]]; })));
        }
        if (!best || out.length < best.length) best = out;
      });
      return best;
    }

    function cellAt(list, v) {
      if (v < list[0] || v > list[list.length - 1]) return -1;
      var lo = 0, hi = list.length - 2;
      while (lo < hi) { var m = (lo + hi + 1) >> 1; if (list[m] <= v) lo = m; else hi = m - 1; }
      return lo;
    }
    function cell(x, y, z) {
      var g = build();
      if (!g.nx || !g.ny || !g.nz) return -1;
      var i = cellAt(g.X, x), j = cellAt(g.Y, y), k = cellAt(g.Z, z);
      return i < 0 || j < 0 || k < 0 ? -1 : (k * g.ny + j) * g.nx + i;
    }

    return {
      fill: function (box, owner) { add(box, owner, 'fill'); },
      carve: function (box, rm) { add(box, rm || 0, 'carve'); },
      dig: function (box, rm) { add(box, rm || 0, 'dig'); },
      harden: function (box, owner) { add(box, owner, 'harden'); },
      tag: function (box, rm) { add(box, rm, 'tag'); },
      faces: faces,
      boxes: boxes,
      solidAt: function (x, y, z) { var c = cell(x, y, z); return c >= 0 && built.own[c] !== 0; },
      ownerAt: function (x, y, z) { var c = cell(x, y, z); return c < 0 ? 0 : built.own[c]; },
      roomAt: function (x, y, z) { var c = cell(x, y, z); return c < 0 ? 0 : built.room[c]; },
      bounds: function () { var g = build(); return { x0: g.X[0], x1: g.X[g.nx], y0: g.Y[0], y1: g.Y[g.ny], z0: g.Z[0], z1: g.Z[g.nz] }; },
      size: function () { var g = build(); return [g.nx, g.ny, g.nz]; }
    };
  }

  var api = { create: create, HIDDEN: HIDDEN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.CastleMass = api;
})(typeof window !== 'undefined' ? window : null);
