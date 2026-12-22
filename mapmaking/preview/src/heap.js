// Fallen floors. Where a piece of a floor fell into the room below (a shaft marked "broken" in castle.json), a heap of what
// came down lies under the hole: slabs of the floor with their flags still on, blocks, splintered beams, and chips and dust
// round it. It fills the plain box that people stand on (a solid of kind "heap"). The hole gets a broken edge: a ragged lip of
// flags, the rubble of the cut, stubs of joists, ceiling boards that hang, and a few stones about to fall.
//
// Pure geometry, like carve.js: shapes {p, n, s} in the layout's metres (x east, y north, z up), separate triangles, and how
// light each corner is. draw(kit) makes the look's pieces of them; furnish.js calls it. Nothing here stops anyone: the box of
// a heap does that, and a hole's edge has to let vampires drop through.
(function (root) {
  'use strict';

  var SKIRT = 0.6;     // how far a heap spreads beyond its box, low on the floor
  var REACH = 0.5;     // how far a hole's edge reaches into the hole
  var LOW = 0.25;      // how high anything stands on the floor round a hole
  var DEG = Math.PI / 180;

  // ---------- numbers ----------

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function seedOf(text) { var h = 2166136261; for (var i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return h >>> 0; }
  function between(R, a, b) { return a + (b - a) * R(); }
  function smooth(a, b, v) { var t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); }
  // smooth noise between 0 and 1, on a lattice of unit cells
  function noise(seed) {
    function at(i, j) { var h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ seed; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
    return function (x, y) {
      var i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
      u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      return at(i, j) * (1 - u) * (1 - v) + at(i + 1, j) * u * (1 - v) + at(i, j + 1) * (1 - u) * v + at(i + 1, j + 1) * u * v;
    };
  }

  // ---------- points and turns ----------

  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function plus(a, b, k) { k = k === undefined ? 1 : k; return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function unit(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function centre(list) { var c = [0, 0, 0]; list.forEach(function (p) { c[0] += p[0] / list.length; c[1] += p[1] / list.length; c[2] += p[2] / list.length; }); return c; }
  // a turn about a unit axis
  function turn(axis, a) {
    var c = Math.cos(a), s = Math.sin(a), t = 1 - c, x = axis[0], y = axis[1], z = axis[2];
    return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
  }
  function then(a, b) {      // first b, then a
    var m = [];
    for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) m.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]);
    return m;
  }
  function apply(m, v) { return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]; }
  // turned about z by yaw, then tipped by up to `most` about a level axis
  function tumble(R, most) { var a = R() * 2 * Math.PI; return then(turn([Math.cos(a), Math.sin(a), 0], between(R, 0, most)), turn([0, 0, 1], R() * 2 * Math.PI)); }
  function moved(list, m, at) { return list.map(function (p) { return plus(apply(m, p), at); }); }
  function lift(list, dz) { return list.map(function (p) { return [p[0], p[1], p[2] + dz]; }); }
  function zs(list) { return list.map(function (p) { return p[2]; }); }

  // ---------- shapes ----------

  function shape() { return { p: [], n: [], s: [] }; }
  // one flat triangle; when `from` is given it faces away from that point, else the way its corners turn
  function tri(g, a, b, c, s, from) {
    var n = cross(sub(b, a), sub(c, a)), l = Math.hypot(n[0], n[1], n[2]), t;
    if (l < 1e-9) return;
    n = [n[0] / l, n[1] / l, n[2] / l];
    if (from && dot(n, sub(centre([a, b, c]), from)) < 0) { t = b; b = c; c = t; n = [-n[0], -n[1], -n[2]]; }
    g.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    g.n.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    var lit = 0.62 + 0.19 * (1 + n[2]);       // what faces down gets less light
    if (typeof s === 'number') g.s.push(s * lit, s * lit, s * lit); else g.s.push(s[0] * lit, s[1] * lit, s[2] * lit);
  }
  // A body between two rings of points (its foot and its head, or its two ends), which faces away from its middle.
  // The head goes to `cap` (the flags of a slab), the rest to `side`. o.tipLo, o.tipHi: a point the end runs out to (a splinter).
  function body(side, cap, lo, hi, s, o) {
    o = o || {};
    var n = lo.length, mid = centre(lo.concat(hi)), i, j;
    function end(g, ring, tip, sh) {
      if (tip || n > 4) { var c = tip || centre(ring); for (i = 0; i < n; i++) tri(g, c, ring[i], ring[(i + 1) % n], sh, mid); return; }
      tri(g, ring[0], ring[1], ring[2], sh, mid);
      if (n === 4) tri(g, ring[0], ring[2], ring[3], sh, mid);
    }
    end(cap, hi, o.tipHi, o.sCap === undefined ? s : o.sCap);
    end(side, lo, o.tipLo, s * 0.8);
    for (i = 0; i < n; i++) { j = (i + 1) % n; tri(side, lo[i], lo[j], hi[j], s, mid); tri(side, lo[i], hi[j], hi[i], s, mid); }
  }
  // a broken outline round the middle, anticlockwise: n corners, rx by ry at most
  function jag(R, rx, ry, n) {
    var out = [], a0 = R() * 2 * Math.PI;
    for (var i = 0; i < n; i++) { var a = a0 + (i + (R() - 0.5) * 0.5) * 2 * Math.PI / n, k = between(R, 0.72, 1); out.push([Math.cos(a) * rx * k, Math.sin(a) * ry * k]); }
    return out;
  }
  // is every point of a body (its corners and along its edges) under the roof, and not deep in the floor?
  function fits(lo, hi, roof, deep, extra) {
    var n = lo.length, pairs = [], i, k;
    for (i = 0; i < n; i++) pairs.push([lo[i], lo[(i + 1) % n]], [hi[i], hi[(i + 1) % n]], [lo[i], hi[i]]);
    (extra || []).forEach(function (p) { pairs.push([p, p]); });
    return pairs.every(function (e) {
      for (k = 0; k <= 6; k++) {
        var t = k / 6, p = plus(e[0], sub(e[1], e[0]), t);
        if (p[2] > roof(p[0], p[1]) || p[2] < deep) return false;
      }
      return true;
    });
  }
  // a beam from a to b, both ends snapped
  function beam(g, R, a, b, wide, high, s) {
    var ax = unit(sub(b, a)), up = Math.abs(ax[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], across = unit(cross(ax, up)), over = cross(across, ax);
    var roll = (R() - 0.5) * 0.5, c = Math.cos(roll), sn = Math.sin(roll), u = plus(across.map(function (v) { return v * c; }), over, sn), w = plus(over.map(function (v) { return v * c; }), across, -sn);
    function ring(p, back) { return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (q) { return plus(plus(plus(p, u, q[0] * wide / 2), w, q[1] * high / 2), ax, back * between(R, 0, 0.1)); }); }
    function tip(p, out) { return plus(plus(plus(p, ax, out * between(R, 0.05, 0.16)), u, (R() - 0.5) * wide * 0.6), w, (R() - 0.5) * high * 0.6); }
    var lo = ring(a, 1), hi = ring(b, -1), t0 = tip(a, -1), t1 = tip(b, 1);
    return { lo: lo, hi: hi, tips: [t0, t1], put: function () { body(g, g, lo, hi, s, { tipLo: t0, tipHi: t1 }); } };
  }

  // ---------- a heap ----------

  // How high a heap may reach at (x, y): over its box a little over the box, beyond it lower the further out.
  function roofOf(q) {
    var r = q.rect, top = q.floor + q.height;
    return function (x, y) {
      var d = Math.hypot(Math.max(r[0] - x, 0, x - r[2]), Math.max(r[1] - y, 0, y - r[3]));
      if (d <= 0) return top + 0.2;
      if (d > SKIRT - 0.02) return -Infinity;
      return q.floor + 0.45 * (1 - d / SKIRT) + 0.04;
    };
  }
  // the sides of a rect, anticlockwise: the rect is on the left of each
  function sides(r) {
    var c = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
    return c.map(function (a, i) {
      var b = c[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]), t = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      return { a: a, b: b, len: len, t: t, inward: [-t[1], t[0]], outward: [t[1], -t[0]] };
    });
  }

  // The heap on solid q: { core, stone, flags, wood }. core: the rubble and dust under everything; flags: the floor's own face on
  // slabs that fell. o.free(x, y): may something lie here (beyond the box)?
  function pile(q, o) {
    o = o || {};
    var R = rng(seedOf(q.id)), N = noise(seedOf(q.id + ' dust')), r = q.rect, z0 = q.floor, h = q.height, top = z0 + h;
    var w = r[2] - r[0], d = r[3] - r[1], roof = roofOf(q), deep = z0 - 0.15, free = o.free || function () { return true; };
    var out = { core: shape(), stone: shape(), flags: shape(), wood: shape() }, i, j, k, tries;
    var foot = Math.min(0.4, 0.45 * h);       // how high the rubble stands where the box ends
    function depth(x, y) { return Math.min(x - r[0], r[2] - x, y - r[1], r[3] - y); }
    function off(x, y) { return Math.hypot(Math.max(r[0] - x, 0, x - r[2]), Math.max(r[1] - y, 0, y - r[3])); }
    function clear(list) { return list.every(function (p) { return off(p[0], p[1]) <= 0 || free(p[0], p[1]); }); }
    // the rubble under everything: a bed a little under the top of the box, steep at its sides, and dust that runs out on the
    // floor round it
    function ground(x, y) {
      var e = depth(x, y), n = N(x * 1.3, y * 1.3);
      if (e >= 0) {
        var bed = top - 0.21 + 0.06 * (n - 0.5), back = 0.08 + 0.07 * N(x * 2.1 + 3.7, y * 2.1 + 1.3);     // the side, a little back behind the blocks
        return e >= back ? bed : z0 + foot + (bed - z0 - foot) * Math.pow(e / back, 0.4);
      }
      var far = off(x, y), reach = 0.3 + 0.28 * N(x * 1.7 + 9.3, y * 1.7 + 4.1);
      return far >= reach ? z0 - 0.04 : z0 + foot * Math.pow(1 - far / reach, 1.6) + 0.02 * (n - 0.5);
    }
    function lines(a, b) {
      var list = [a - 0.6, a - 0.4, a - 0.2, a, a + 0.1], n = Math.max(1, Math.round((b - a - 0.2) / 0.8));
      for (k = 1; k < n; k++) list.push(a + 0.1 + (b - a - 0.2) * k / n);
      return list.concat([b - 0.1, b, b + 0.2, b + 0.4, b + 0.6]);
    }
    var xs = lines(r[0], r[2]), ys = lines(r[1], r[3]), Z = [], below = [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2, z0 - 100];
    function dusty(p) { return depth(p[0], p[1]) > 0.05 ? 0.32 + 0.16 * N(p[0] * 3, p[1] * 3) : 1.2 + 0.45 * N(p[0] * 2.3 + 5, p[1] * 2.3); }
    for (j = 0; j < ys.length; j++) for (i = 0; i < xs.length; i++) Z.push(ground(xs[i], ys[j]));
    for (j = 0; j + 1 < ys.length; j++) for (i = 0; i + 1 < xs.length; i++) {
      var c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(function (q) { return [xs[q[0]], ys[q[1]], Z[q[1] * xs.length + q[0]]]; });
      if (Math.max.apply(null, zs(c)) < z0 + 0.001) continue;
      var cut = Math.abs(c[0][2] - c[2][2]) > Math.abs(c[1][2] - c[3][2]) ? 1 : 0;      // along the diagonal that bends least
      var A = c[cut], B = c[cut + 1], C = c[cut + 2], D = c[(cut + 3) % 4];
      tri(out.core, A, B, C, [dusty(A), dusty(B), dusty(C)], below); tri(out.core, A, C, D, [dusty(A), dusty(C), dusty(D)], below);
    }

    // a slab of the fallen floor, ring by ring round (x, y), tipped by up to `tilt`, its top at `high` (the middle of its top,
    // or its highest corner); most show their flags
    function slab(x, y, rx, ry, thick, tilt, high, highest, flagged) {
      var ring = jag(R, rx, ry, R() < 0.6 ? 5 : 6), m = tumble(R, tilt), at = [x, y, 0];
      var lo = moved(ring.map(function (p) { return [p[0], p[1], -thick / 2]; }), m, at), hi = moved(ring.map(function (p) { return [p[0], p[1], thick / 2]; }), m, at);
      var dz = high - (highest ? Math.max.apply(null, zs(lo.concat(hi))) : centre(hi)[2]);
      lo = lift(lo, dz); hi = lift(hi, dz);
      if (!fits(lo, hi, roof, deep)) return false;
      body(out.stone, R() < flagged ? out.flags : out.stone, lo, hi, between(R, 0.6, 1.3));
      return true;
    }
    // first big slabs that cover the top, nearly flat; then smaller pieces thrown on them, more tipped
    var nx = Math.max(1, Math.round((w - 0.2) / 1.2)), ny = Math.max(1, Math.round((d - 0.2) / 1.2)), cw = (w - 0.2) / nx, ch = (d - 0.2) / ny;
    for (i = 0; i < nx; i++) for (j = 0; j < ny; j++) {
      if (R() < 0.05) continue;
      for (tries = 0; tries < 8; tries++) {
        var k1 = 1 - tries * 0.08;
        if (slab(r[0] + 0.1 + cw * (i + 0.5 + (R() - 0.5) * 0.25), r[1] + 0.1 + ch * (j + 0.5 + (R() - 0.5) * 0.25), cw * between(R, 0.55, 0.72) * k1, ch * between(R, 0.55, 0.72) * k1,
          between(R, 0.18, 0.3), (13 - tries * 1.5) * DEG, top + between(R, -0.1, 0.02), false, 0.8)) break;
      }
    }
    var thrown = Math.max(3, Math.round(w * d / 3));
    for (i = 0; i < thrown; i++) {
      for (tries = 0; tries < 8; tries++) {
        if (slab(between(R, r[0] + 0.25, r[2] - 0.25), between(R, r[1] + 0.25, r[3] - 0.25), between(R, 0.22, 0.45), between(R, 0.18, 0.38), between(R, 0.1, 0.22),
          (35 - tries * 3) * DEG, top + between(R, 0.0, 0.17), true, 0.5)) break;
      }
    }
    // a block, its middle at (x, y, z), turned by yaw and tipped by up to `tilt`
    function block(x, y, z, sx, sy, sz, yaw, tilt) {
      var sq = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (c2) { return [c2[0] * sx / 2 * between(R, 0.8, 1.1), c2[1] * sy / 2 * between(R, 0.8, 1.1)]; });
      var a = R() * 2 * Math.PI, m = then(turn([Math.cos(a), Math.sin(a), 0], between(R, 0, tilt)), turn([0, 0, 1], yaw)), at = [x, y, z];
      return { lo: moved(sq.map(function (p) { return [p[0], p[1], -sz / 2 * between(R, 0.85, 1.1)]; }), m, at), hi: moved(sq.map(function (p) { return [p[0], p[1], sz / 2 * between(R, 0.85, 1.1)]; }), m, at) };
    }
    // along the sides blocks and broken ends heaped up on each other, so the heap stands steep but ragged
    sides(r).forEach(function (S) {
      var n = Math.max(2, Math.round(S.len / 0.4)), yaw = Math.atan2(S.t[1], S.t[0]);
      for (i = 0; i < n; i++) {
        var u = S.len * (i + 0.5 + (R() - 0.5) * 0.5) / n, row = R(), low = row < 0.4;
        for (tries = 0; tries < 8; tries++) {
          var k2 = 1 - tries * 0.07, sx = between(R, 0.3, 0.6) * k2, sy = between(R, 0.22, 0.42) * k2, sz = between(R, 0.2, 0.38) * k2;
          var zc = low ? z0 + sz * 0.45 : row < 0.66 ? between(R, z0 + 0.3, z0 + 0.3 + h * 0.4) : top - sz / 2 + between(R, -0.16, 0.1), e = low ? between(R, -0.22, 0.05) : between(R, 0.02, 0.2) + sy * 0.55;
          var B = block(S.a[0] + S.t[0] * u + S.inward[0] * e, S.a[1] + S.t[1] * u + S.inward[1] * e, zc, sx, sy, sz, yaw + between(R, -0.4, 0.4), 22 * DEG);
          if (!low) {      // pushed out until its face is (nearly) the side of the box: the blocks, not the rubble behind, make the side
            var most = Math.max.apply(null, B.lo.concat(B.hi).map(function (p) { return (p[0] - S.a[0]) * S.outward[0] + (p[1] - S.a[1]) * S.outward[1]; }));
            var push = [S.outward[0] * (-most - between(R, 0.0, 0.07)), S.outward[1] * (-most - between(R, 0.0, 0.07)), 0];
            B = { lo: B.lo.map(function (p) { return plus(p, push); }), hi: B.hi.map(function (p) { return plus(p, push); }) };
          }
          if (!fits(B.lo, B.hi, roof, deep) || !clear(B.lo.concat(B.hi))) continue;
          body(out.stone, R() < 0.25 ? out.flags : out.stone, B.lo, B.hi, between(R, 0.5, 1.3));
          break;
        }
      }
    });
    // slabs that slid down the sides and lean against the heap, their foot on the floor; some do not reach the top
    sides(r).forEach(function (S) {
      var n = Math.max(1, Math.round(S.len / 1.0));
      for (i = 0; i < n; i++) {
        if (R() < 0.15) continue;
        var u = S.len * (i + 0.5 + (R() - 0.5) * 0.45) / n, short = R() < 0.35;
        for (tries = 0; tries < 8; tries++) {
          var g2 = between(R, -0.5, 0.5), c2 = Math.cos(g2), s2 = Math.sin(g2), outward = [S.outward[0] * c2 - S.outward[1] * s2, S.outward[1] * c2 + S.outward[0] * s2], along = [-outward[1], outward[0], 0];
          var beta = between(R, 42, 76) * DEG, d0 = between(R, 0.02, 0.4 / Math.tan(beta)), wide = between(R, 0.4, 0.8) * (1 - tries * 0.08), th = between(R, 0.13, 0.24);
          var upward = [-outward[0] * Math.cos(beta), -outward[1] * Math.cos(beta), Math.sin(beta)], face = [outward[0] * Math.sin(beta), outward[1] * Math.sin(beta), Math.cos(beta)];
          var len = (h * (short ? between(R, 0.45, 0.75) : 1) - between(R, 0.02, 0.2) + 0.05) / Math.sin(beta), skew = (R() - 0.5) * 0.3;
          var base = [S.a[0] + S.t[0] * u + outward[0] * d0, S.a[1] + S.t[1] * u + outward[1] * d0, z0 - 0.05];
          var outline = R() < 0.5 ? [[-wide / 2, 0], [wide / 2, 0], [wide / 2 * between(R, 0.75, 1.05), len * between(R, 0.55, 1)], [-wide / 2 * between(R, 0.75, 1.05), len * between(R, 0.55, 1)]] :
            [[-wide / 2, 0], [wide / 2, 0], [wide / 2 * between(R, 0.75, 1.05), len * between(R, 0.55, 0.85)], [wide * skew, len], [-wide / 2 * between(R, 0.75, 1.05), len * between(R, 0.5, 0.85)]];
          var at2 = function (p, z) { return plus(plus(plus(base, along, p[0]), upward, p[1]), face, z); };
          var lo2 = outline.map(function (p) { return at2(p, -th); }), hi2 = outline.map(function (p) { return at2(p, 0); }), sink = z0 - 0.06 - Math.min.apply(null, zs(lo2.concat(hi2)));
          lo2 = lift(lo2, sink); hi2 = lift(hi2, sink);
          if (!fits(lo2, hi2, roof, deep) || !clear(lo2.concat(hi2))) continue;
          body(out.stone, R() < 0.45 ? out.flags : out.stone, lo2, hi2, between(R, 0.55, 1.25));
          break;
        }
      }
    });
    // more blocks: some thrown on top, some rolled off onto the floor
    var nb = Math.round((w + d) * 1.1);
    for (i = 0; i < nb; i++) {
      var onTop = R() < 0.4;
      for (tries = 0; tries < 8; tries++) {
        var k3 = 1 - tries * 0.07, sx3 = between(R, 0.2, 0.48) * k3, sy3 = between(R, 0.16, 0.36) * k3, sz3 = between(R, 0.13, 0.3) * k3, x, y;
        if (onTop) { x = between(R, r[0] + 0.2, r[2] - 0.2); y = between(R, r[1] + 0.2, r[3] - 0.2); } else {
          var S2 = sides(r)[(R() * 4) | 0], u2 = R() * S2.len, o2 = between(R, 0.05, 0.35);
          x = S2.a[0] + S2.t[0] * u2 + S2.outward[0] * o2; y = S2.a[1] + S2.t[1] * u2 + S2.outward[1] * o2;
        }
        var B3 = block(x, y, 0, sx3, sy3, sz3, R() * 2 * Math.PI, onTop ? 30 * DEG : 18 * DEG), all = B3.lo.concat(B3.hi);
        var dzb = onTop ? top + between(R, -0.1, 0.13) - Math.max.apply(null, zs(all)) : z0 - 0.03 - Math.min.apply(null, zs(all));
        var lb = lift(B3.lo, dzb), hb = lift(B3.hi, dzb);
        if (!fits(lb, hb, roof, deep) || !clear(lb.concat(hb))) continue;
        body(out.stone, out.stone, lb, hb, between(R, 0.5, 1.3));
        break;
      }
    }
    // splintered beams: across the top, and leaning from the floor up the heap
    var nbeams = Math.max(2, Math.round(w * d / 6));
    for (i = 0; i < nbeams; i++) {
      for (tries = 0; tries < 12; tries++) {
        var wide2 = between(R, 0.16, 0.24), high2 = wide2 * between(R, 1, 1.3), a, b;
        if (i % 2 === 0) {
          a = [between(R, r[0] + 0.25, r[2] - 0.25), between(R, r[1] + 0.25, r[3] - 0.25), top + between(R, -0.12, 0.02)];
          var ang = R() * 2 * Math.PI, L = between(R, 1.1, Math.max(1.2, Math.min(3, Math.hypot(w, d) * 0.7)));
          b = [a[0] + Math.cos(ang) * L, a[1] + Math.sin(ang) * L, top + between(R, -0.2, 0.0)];
        } else {
          var S3 = sides(r)[(R() * 4) | 0], u3 = between(R, 0.3, S3.len - 0.3), lean = (R() - 0.5) * 0.8, run = between(R, 0.7, 1.5);
          var out3 = between(R, 0.12, 0.28);
          a = [S3.a[0] + S3.t[0] * u3 + S3.outward[0] * out3, S3.a[1] + S3.t[1] * u3 + S3.outward[1] * out3, z0 + high2 / 2 - 0.05];
          b = [S3.a[0] + S3.t[0] * (u3 + lean) + S3.inward[0] * run, S3.a[1] + S3.t[1] * (u3 + lean) + S3.inward[1] * run, top - between(R, 0.02, 0.16)];
          if (!free(a[0], a[1])) continue;
        }
        var B = beam(out.wood, R, a, b, wide2, high2, between(R, 0.8, 1.15));
        if (!fits(B.lo, B.hi, roof, deep, B.tips)) continue;
        B.put();
        break;
      }
    }
    // chips, more of them close to the heap
    var nc = Math.round((w + d) * 2 * 2.6), S4 = sides(r);
    for (i = 0; i < nc; i++) {
      var S5 = S4[(R() * 4) | 0], u5 = R() * S5.len, far = 0.02 + 0.5 * Math.pow(R(), 1.4), x5 = S5.a[0] + S5.t[0] * u5 + S5.outward[0] * far, y5 = S5.a[1] + S5.t[1] * u5 + S5.outward[1] * far;
      if (!free(x5, y5)) continue;
      var size = between(R, 0.05, 0.16) * (1 - far * 0.8), z5 = Math.max(z0, ground(x5, y5)) - 0.01, m5 = turn([0, 0, 1], R() * 6.3);
      var feet = [0, 1, 2].map(function (k2) { var a5 = k2 * 2.1 + R() * 0.6; return [Math.cos(a5) * size * between(R, 0.6, 1), Math.sin(a5) * size * between(R, 0.6, 1), 0]; });
      var pts = moved(feet.concat([[(R() - 0.5) * size * 0.5, (R() - 0.5) * size * 0.5, size * between(R, 0.5, 1)]]), m5, [x5, y5, z5]);
      if (!fits([pts[0], pts[1], pts[2]], [pts[3], pts[3], pts[3]], roof, deep)) continue;
      var mid5 = centre(pts), s5 = between(R, 0.75, 1.25);
      tri(out.stone, pts[0], pts[1], pts[2], s5 * 0.7, mid5); tri(out.stone, pts[0], pts[1], pts[3], s5, mid5); tri(out.stone, pts[1], pts[2], pts[3], s5, mid5); tri(out.stone, pts[2], pts[0], pts[3], s5, mid5);
    }
    // darker low down, where the light hardly gets
    ['stone', 'flags', 'wood'].forEach(function (key) {
      var g = out[key];
      for (k = 0; k < g.s.length; k++) g.s[k] *= 0.5 + 0.5 * smooth(z0 - 0.05, z0 + h * 0.9, g.p[k * 3 + 2]);
    });
    return out;
  }

  // ---------- the edge of a hole ----------

  function broken(s) { return !!(s && s.broken); }

  // how one column of the break goes, from the floor above round to the ceiling below: [into the hole, height]
  function profile(R, top, bot) {
    var lip = R() < 0.3 ? between(R, 0.02, 0.08) : between(R, 0.1, 0.42), fall = between(R, 17, 38) * DEG, dip = 0.015 + lip * Math.tan(fall);
    var thick = between(R, 0.1, 0.2), hang = R() < 0.35 ? between(R, 0.03, 0.08) : between(R, 0.1, 0.4);
    return [
      [-between(R, 0, 0.24), top + 0.012],                                  // on the floor, a little back from the cut: the broken flag starts here
      [0, top + 0.006],
      [lip, top - dip],                                                      // the front of the broken flag
      [Math.max(0.03, lip - between(R, 0, 0.06)), top - dip - thick],
      [between(R, 0.04, 0.22), top - between(R, 0.35, 0.55)],               // rubble of the cut
      [between(R, 0.03, 0.24), bot + between(R, 0.15, 0.35)],
      [between(R, -0.02, 0.14), bot - hang],                                 // the ceiling below, torn
      [-between(R, 0.05, 0.3), bot]
    ];
  }
  // which shape and how light each band of the profile is: up (the floor above) or down (the room below)
  var BANDS = [['up', 'flags', 1], ['up', 'flags', 1], ['up', 'stone', 0.8], ['down', 'stone', 0.7], ['down', 'stone', 0.6], ['down', 'stone', 0.55], ['down', 'wood', 1.3]];

  // The broken edge round shaft s: { up: { flags, stone }, down: { stone, wood } }. up belongs to the floor above, down to the
  // room below. o.free(x, y): may a loose stone lie here on the floor above?
  function brink(s, o) {
    o = o || {};
    var R = rng(seedOf(s.id)), r = s.rect, top = s.to, bot = s.from, free = o.free || function () { return true; };
    var up = { flags: shape(), stone: shape() }, down = { stone: shape(), wood: shape() }, parts = { up: up, down: down };
    var w = r[2] - r[0], d = r[3] - r[1], round = 2 * (w + d), step = Math.max(0.4, round / 70), S = sides(r), cols = [], i, j, k;
    // the skin of the break, column by column round the hole
    S.forEach(function (e, n) {
      var before = S[(n + 3) % 4], m = Math.max(2, Math.round(e.len / step));
      for (i = 0; i < m; i++) {
        var u = i ? (i + (R() - 0.5) * 0.6) * e.len / m : 0, into = i ? e.inward : [e.inward[0] + before.inward[0], e.inward[1] + before.inward[1]];
        cols.push({ at: [e.a[0] + e.t[0] * u, e.a[1] + e.t[1] * u], into: into, prof: profile(R, top, bot), tone: between(R, 0.85, 1.12) });
      }
    });
    function at(c, j2) { var q = c.prof[j2]; return [c.at[0] + c.into[0] * q[0], c.at[1] + c.into[1] * q[0], q[1]]; }
    for (i = 0; i < cols.length; i++) {
      var c0 = cols[i], c1 = cols[(i + 1) % cols.length];
      for (j = 0; j < BANDS.length; j++) {
        var band = BANDS[j], g = parts[band[0]][band[1]], s0 = band[2] * c0.tone, s1 = band[2] * c1.tone;
        tri(g, at(c0, j), at(c1, j), at(c1, j + 1), [s0, s1, s1]); tri(g, at(c0, j), at(c1, j + 1), at(c0, j + 1), [s0, s1, s0]);
      }
    }
    // joists run across the hole's narrow way and stick out of the two long sides; the boards under them hang from the others
    var joisted = w <= d ? [1, 3] : [0, 2], boarded = w <= d ? [0, 2] : [1, 3];
    joisted.forEach(function (n) {
      var e = S[n], m = Math.max(1, Math.floor((e.len - 0.6) / between(R, 0.95, 1.2)));
      for (i = 0; i < m; i++) {
        if (R() < 0.3) continue;
        var u = 0.3 + (e.len - 0.6) * (i + 0.5) / m + (R() - 0.5) * 0.25, wide = between(R, 0.16, 0.22), high = between(R, 0.2, 0.28), sag = R() < 0.3 ? 0 : between(R, 4, 28) * DEG;
        var reach = between(R, 0.14, 0.36), pivot = bot + 0.05 + high / 2;
        for (k = 0; k < 6; k++) {
          var J = joist(R, e, u, wide, high, reach, sag, pivot, between(R, 1.0, 1.4));
          if (deepest(J.all, r) <= REACH - 0.03) { J.put(down.wood); break; }
          reach *= 0.8;
        }
      }
    });
    boarded.forEach(function (n) {
      var e = S[n], m = Math.max(1, Math.round(e.len / 1.6));
      for (i = 0; i < m; i++) {
        if (R() < 0.2) continue;
        var u = 0.35 + (e.len - 0.7) * (i + R()) / m, len = between(R, 0.45, 1.0), most = Math.acos(Math.min(1, 0.36 / len));
        var B = board(R, e, u, between(R, 0.13, 0.2), between(R, 0.022, 0.034), len, between(R, Math.max(42 * DEG, most), 84 * DEG), between(R, -0.06, 0.02), bot + 0.004, between(R, 1.0, 1.4));
        if (deepest(B.all, r) <= REACH - 0.03) B.put(down.wood);
      }
    });
    // flags broken loose on the floor round the hole, and a few that tip over its edge
    var loose = Math.max(3, Math.round(round / 5)), tipping = Math.max(1, Math.round(loose / 3));
    for (i = 0; i < loose; i++) {
      var e2 = S[(R() * 4) | 0], u2 = between(R, 0.25, e2.len - 0.25), th = between(R, 0.05, 0.08), along = [e2.t[0], e2.t[1], 0], inward = [e2.inward[0], e2.inward[1], 0];
      for (k = 0; k < 6; k++) {
        var lo, hi, ring;
        if (i < tipping) {           // pivots on the edge: its back is up off the floor, its front over the hole
          var back = between(R, 0.1, 0.2), front = between(R, 0.2, 0.36), half = between(R, 0.15, 0.25), fall = between(R, 18, 32) * DEG;
          ring = [[-half, -back], [half * between(R, 0.7, 1), -back * between(R, 0.6, 1)], [half, front * between(R, 0.5, 0.9)], [half * (R() - 0.5), front], [-half * between(R, 0.6, 1), front * between(R, 0.5, 0.9)]];
          var tip = turn(along, -fall), pivot = [e2.a[0] + e2.t[0] * u2, e2.a[1] + e2.t[1] * u2, top + 0.008];
          var put = function (p, z) { return plus(apply(tip, plus(plus([0, 0, z], along, p[0]), inward, p[1])), pivot); };
          lo = ring.map(function (p) { return put(p, 0); }); hi = ring.map(function (p) { return put(p, th); });
          if (deepest(lo.concat(hi), r) > REACH - 0.05) continue;
        } else {                     // lies on the floor, out of the way
          var o2 = between(R, -1.0, -0.32), mid = [e2.a[0] + e2.t[0] * u2 + e2.inward[0] * o2, e2.a[1] + e2.t[1] * u2 + e2.inward[1] * o2, 0];
          var m2 = tumble(R, 7 * DEG);
          ring = jag(R, between(R, 0.12, 0.28), between(R, 0.1, 0.22), 5);
          lo = moved(ring.map(function (p) { return [p[0], p[1], 0]; }), m2, mid); hi = moved(ring.map(function (p) { return [p[0], p[1], th]; }), m2, mid);
          var dz = top - 0.012 - Math.min.apply(null, zs(lo.concat(hi)));
          lo = lift(lo, dz); hi = lift(hi, dz);
          if (!lo.concat(hi).every(function (p) { return free(p[0], p[1]) && Math.min(p[0] - r[0], r[2] - p[0], p[1] - r[1], r[3] - p[1]) < -0.25; })) continue;
        }
        if (Math.max.apply(null, zs(lo.concat(hi))) > top + LOW - 0.03) continue;
        body(up.stone, up.flags, lo, hi, between(R, 0.75, 1.05), { sCap: between(R, 0.8, 1.05) });
        break;
      }
    }
    return parts;
  }
  // how far the deepest of these points lies inside the hole
  function deepest(list, r) { return Math.max.apply(null, list.map(function (p) { return Math.min(p[0] - r[0], r[2] - p[0], p[1] - r[1], r[3] - p[1]); })); }
  // A joist out of side e at u: it is cut at the side (o = 0) and sags from there; its end is snapped.
  function joist(R, e, u, wide, high, reach, sag, pivot, s) {
    var t = [e.t[0], e.t[1], 0], n = [e.inward[0], e.inward[1], 0], foot = [e.a[0] + e.t[0] * u, e.a[1] + e.t[1] * u, pivot];
    var c = Math.cos(sag), sn = Math.sin(sag);
    function put(o, a, z) { return plus(plus(plus(foot, t, a), n, o * c + z * sn), [0, 0, 1], -o * sn + z * c); }
    var lo = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (q) { return put(-0.15, q[0] * wide / 2, q[1] * high / 2); });
    var hi = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (q) { return put(reach - between(R, 0, 0.1), q[0] * wide / 2, q[1] * high / 2); });
    var tip = put(reach + between(R, 0.03, 0.1), (R() - 0.5) * wide * 0.6, (R() - 0.5) * high * 0.6);
    return { all: lo.concat(hi, [tip]), put: function (g) { body(g, g, lo, hi, s, { tipHi: tip }); } };
  }
  // a ceiling board torn off at side e: it hangs from the cut down into the room, its end splintered
  function board(R, e, u, wide, thick, len, fall, o0, z, s) {
    var t = [e.t[0], e.t[1], 0], n = [e.inward[0], e.inward[1], 0], way = plus(n.map(function (v) { return v * Math.cos(fall); }), [0, 0, -Math.sin(fall)]);
    var face = plus(n.map(function (v) { return v * Math.sin(fall); }), [0, 0, Math.cos(fall)]), hinge = [e.a[0] + e.t[0] * u + e.inward[0] * o0, e.a[1] + e.t[1] * u + e.inward[1] * o0, z];
    var skew = (R() - 0.5) * 0.25;
    function ring(l) { return [[-1, 0], [1, 0], [1, -1], [-1, -1]].map(function (q) { return plus(plus(plus(hinge, way, l - (l ? between(R, 0, 0.12) : 0)), t, q[0] * wide / 2 + skew * l), face, q[1] * thick); }); }
    var lo = ring(0), hi = ring(len), tip = plus(plus(plus(hinge, way, len + between(R, 0.04, 0.12)), t, skew * len + (R() - 0.5) * wide * 0.5), face, -thick / 2);
    return { all: lo.concat(hi, [tip]), put: function (g) { body(g, g, lo, hi, s, { tipHi: tip }); } };
  }

  // ---------- in the look ----------

  // what each shape is made of. color: of its corners; inside: times this in a room, where the lamps are weak
  var LOOK = {
    core: { name: 'heap-dust', stone: 'carved', scale: 1 / 0.9, color: [0.06, 0.058, 0.056], inside: [2.9, 2.6, 2.2] },
    stone: { name: 'heap', stone: 'carved', scale: 1 / 1.1, color: [0.072, 0.074, 0.078], inside: [2.9, 2.6, 2.2] },
    flags: { name: 'heap-flags', stone: 'flag', scale: 1 / 2.4, color: [0.85, 0.83, 0.8], inside: [1.35, 1.25, 1.1] },
    wood: { name: 'heap-timber', stone: 'timber', scale: 0.5, color: [0.5, 0.46, 0.42], inside: [1.5, 1.35, 1.2] }
  };
  // layout metres to the look's: x east, y up, z south
  function three(g) {
    var out = { p: new Array(g.p.length), n: new Array(g.n.length), s: g.s };
    for (var i = 0; i < g.p.length; i += 3) {
      out.p[i] = g.p[i]; out.p[i + 1] = g.p[i + 2]; out.p[i + 2] = -g.p[i + 1];
      out.n[i] = g.n[i]; out.n[i + 1] = g.n[i + 2]; out.n[i + 2] = -g.n[i + 1];
    }
    return out;
  }
  // a picture laid on from the side each triangle faces most
  function planar(g, scale) {
    for (var i = 0, j = 0; i < g.p.length; i += 9, j += 6) {
      var nx = Math.abs(g.n[i]), ny = Math.abs(g.n[i + 1]), nz = Math.abs(g.n[i + 2]);
      for (var k = 0; k < 3; k++) {
        var x = g.p[i + k * 3], y = g.p[i + k * 3 + 1], z = g.p[i + k * 3 + 2];
        g.u[j + k * 2] = (ny > nx && ny > nz ? x : nx > nz ? z : x) * scale;
        g.u[j + k * 2 + 1] = (ny > nx && ny > nz ? z : y) * scale;
      }
    }
  }
  function draw(K) {
    var AN = K.AN, groups = {}, I = new K.T.Matrix4();
    function areaAt(z, x, y, ceiling) {
      var best = null;
      AN.areas.forEach(function (A) { if ((!ceiling || A.roof) && Math.abs((ceiling ? A.floor + A.height : A.floor) - z) < 0.05 && K.inPoly(A.poly, x, y)) best = A; });
      return best;
    }
    function keep(parts, A, dark) {    // dark: how much darker the stone is (the cut of a hole lies in shadow)
      var room = A && A.roof ? A.idx : -1;
      Object.keys(parts).forEach(function (k) { var key = k + ' ' + room; (groups[key] = groups[key] || { kind: k, room: room, list: [] }).list.push({ g: parts[k], dark: k === 'stone' && dark || 1 }); });
    }
    function free(A) { return A ? function (x, y) { return K.floorFree(A, x, y, 0.02); } : null; }
    AN.solids.forEach(function (q) { if (q.kind === 'heap') keep(pile(q, { free: free(AN.solidHome[q.id]) }), AN.solidHome[q.id]); });
    AN.shafts.forEach(function (s) {
      if (!broken(s)) return;
      var x = (s.rect[0] + s.rect[2]) / 2, y = (s.rect[1] + s.rect[3]) / 2, above = areaAt(s.to, x, y), b = brink(s, { free: free(above) });
      keep(b.up, above, 0.7); keep(b.down, areaAt(s.from, x, y, true), 0.65);
    });
    Object.keys(groups).forEach(function (key) {
      var G = groups[key], L = LOOK[G.kind], g = new K.GB(), tint = G.room >= 0 ? L.inside : [1, 1, 1];
      G.list.forEach(function (sh) { if (sh.g.p.length) g.add(three(sh.g), I, L.color.map(function (v) { return v * sh.dark; })); });
      if (!g.p.length) return;
      planar(g, L.scale);
      var mat = K.scanMat(L.stone, { color: tint });
      if (G.room >= 0 && mat.defines) delete mat.defines.LK_WEATHER;      // no rain runs down a heap indoors
      K.pieces('castle-look-' + L.name, g, mat, G.room);
    });
  }

  var api = { pile: pile, brink: brink, broken: broken, draw: draw, SKIRT: SKIRT, REACH: REACH, LOW: LOW };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.CastleHeap = api;
})(typeof window !== 'undefined' ? window : null);
