// The gothic architecture of the castle preview: spires, stepped gables, buttresses, pointed
// windows and doorways, arcades, vault ribs, carved bands and gargoyles. Plain script; look.js calls
// window.CastleGothic.build(kit) while it dresses the castle and hands over its tools.
//
// Everything here is drawn only. The solid shapes (steep roofs, the arcade of the tower room, the
// corner towers) come from layout/castle.json. Nothing may stand where people walk: pieces sit on
// walls, overhead, or against the outside of the castle.
//
// Positions are layout metres (x east, y north, z up); three.js gets (x, z, -y).
(function () {
  'use strict';

  var C = window.CastleCarve;        // mouldings, columns, leaves
  var K, T, V, M, R;                 // the kit, THREE, vector and matrix makers, seeded random
  var STONE, INNER, SLATE, GLASS, INST;   // what is being collected; INNER is stone inside closed rooms

  // linear colours
  var PALE = [0.108, 0.114, 0.122], WORN = [0.080, 0.084, 0.090], DARK = [0.030, 0.031, 0.034], TERRA = [0.085, 0.066, 0.058], RUBBLE = [0.080, 0.082, 0.086];
  var IRON = [0.03, 0.028, 0.03], VOID = [0.012, 0.010, 0.014], TIMBER = [0.085, 0.055, 0.036];

  function at(x, y, z) { return V(x, z, -y); }
  // flat: only a hand's width deep, so it may hang over a courtyard
  function clear(x, y, z0, z1, margin, skip, flat) { return !K.blocked(x, y, z0, z1, margin, skip || null, flat); }
  function inst(name, m) { (INST[name] = INST[name] || []).push(m); }
  // a place on a wall: local x along the wall, y up, z away from it. side: 'out' (the outer face) or 'in'
  function onWall(e, s, z, off, side) {
    var k = side === 'in' ? 1 : -1;
    off += 0.01;
    if (k < 0) off += e.t;
    return K.Mface(e.ax + e.dx * s + e.nx * off * k, e.ay + e.dy * s + e.ny * off * k, z, e.nx * k, e.ny * k);
  }
  function outOf(e, s, off) { off += e.t; return [e.ax + e.dx * s - e.nx * off, e.ay + e.dy * s - e.ny * off]; }

  // ---------- shapes ----------

  // outline of a pointed arch standing on y = 0, from its left foot over the point to its right foot
  function archPoints(w, h, rise) { return C.arch(w, h, rise); }
  // pieces made by fn stand in a closed room: no sun, only the room's own light
  function within(A, fn) {
    var outside = STONE;
    if (A.roof) STONE = INNER[A.idx] = INNER[A.idx] || new K.GB();
    fn();
    STONE = outside;
  }
  function shapeOf(pts) {
    var s = new T.Shape();
    pts.forEach(function (p, i) { if (i) s.lineTo(p[0], p[1]); else s.moveTo(p[0], p[1]); });
    return s;
  }
  function slabOf(pts, depth, z0) {
    var g = new T.ExtrudeGeometry(shapeOf(pts), { depth: depth, bevelEnabled: false, steps: 1 });
    g.translate(0, 0, z0 || 0);
    return g;
  }
  // a moulding of width t around a pointed arch and down its posts
  function ring(w, h, rise, t, depth, z0, kind) {
    var g = C.sweep(C.arch(w, h, rise, 0, w < 1.5 ? 7 : 12), C.MOULD[kind || 'frame'](t, depth));
    return z0 ? C.place(g, 0, 0, z0) : g;
  }
  // a moulding over the arch only, reaching `drop` below its springing
  function over(w, h, rise, t, depth, drop, kind) { return C.sweep(C.arch(w, h, rise, h - rise - drop, w < 1.6 ? 7 : 12), C.MOULD[kind || 'hood'](t, depth)); }
  // a moulding along a wall, w long, its lower edge at height y
  function run(m, y, w, h, d, kind, col) { stone(C.sweep([[-w / 2, y], [w / 2, y]], C.MOULD[kind](h, d)), m, col); }
  // what a pointed arch leaves of the rectangle above its springing
  function corners(w, h, rise, depth, z0) { return [C.spandrels(w, h, rise, depth, z0)]; }
  function leaf(m, x, y, z, size, turn) { stone(C.crocket(), K.mul(m, M(x, y, z, 0, turn, 0, size)), PALE); }
  // a slim column with foot and head
  function shaft(m, x, y, z, r, h) { stone(C.turned(C.MOULD.shaft(r, h), r < 0.07 ? 8 : 12), K.mul(m, M(x, y, z)), PALE); }
  function box(m, x, y, z, w, h, d, col, rx, ry, rz) { K.box(STONE, m, x, y, z, w, h, d, col, rx, ry, rz); }
  function stone(geo, m, col) { STONE.add(geo, m, col); }
  // a block with a sloping top, as on a buttress: high at the wall (z = 0), low in front (z = d)
  function weathering(m, x, y, w, h, d, col) {
    stone(slabOf([[0, 0], [d, 0], [0, h]], w, -w / 2), K.mul(m, M(x, y, 0, 0, -Math.PI / 2, 0)), col);
  }

  // slate: quads with texture coordinates in metres
  function slateTri(a, b, c, ua, ub, uc) {
    var n = new T.Vector3().subVectors(b, a).cross(new T.Vector3().subVectors(c, a)).normalize();
    [[a, ua], [b, ub], [c, uc]].forEach(function (q) {
      SLATE.p.push(q[0].x, q[0].y, q[0].z); SLATE.n.push(n.x, n.y, n.z); SLATE.u.push(q[1][0], q[1][1]);
    });
  }

  // A many-sided spire standing at (cx, cy, z). o.broken: share of slates missing (the timber frame
  // shows), o.turn: rotation, o.half: only the first half of the sides.
  function spire(cx, cy, z, radius, h, sides, o) {
    o = o || {};
    var turn = o.turn === undefined ? Math.PI / sides : o.turn, rows = o.rows || Math.max(4, Math.round(h / 1.6)), i, j;
    var rad = function (t) { return radius * ((1 - t) * 0.94 + 0.12 * Math.pow(1 - t, 5)) + 0.05; };
    var pt = function (i2, j2, k) {
      var t = i2 / rows, a = turn + j2 * 2 * Math.PI / sides, r = rad(t) * (k || 1);
      return at(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z + t * h);
    };
    for (j = 0; j < (o.half ? sides / 2 : sides); j++) {
      for (i = 0; i < rows; i++) {
        var gone = o.broken && R() < o.broken * (i < 1 ? 0.35 : i < rows * 0.65 ? 1.2 : 0.35);
        if (gone) continue;
        var a = pt(i, j), b = pt(i, j + 1), c = pt(i + 1, j + 1), d = pt(i + 1, j);
        var w0 = a.distanceTo(b) / 2, w1 = c.distanceTo(d) / 2, l = h / rows;
        slateTri(a, b, c, [-w0, i * l], [w0, i * l], [w1, (i + 1) * l]);
        slateTri(a, c, d, [-w0, i * l], [w1, (i + 1) * l], [-w1, (i + 1) * l]);
      }
      // ribs along the edges, carved leaves climbing them
      K.seg(STONE, new T.Matrix4(), pt(0, j), pt(rows, j), Math.max(0.05, radius * 0.035), 0.03, o.broken ? TIMBER : WORN, 8);
      if (radius > 1.6) for (i = 1; i < rows; i++) { var c0 = pt(i, j, 1.01), a0 = turn + j * 2 * Math.PI / sides; leaf(new T.Matrix4(), c0.x, c0.y, c0.z, 0.26 + radius * 0.05, Math.atan2(Math.cos(a0), -Math.sin(a0))); }
    }
    if (o.broken) for (i = 0; i <= rows; i++) for (j = 0; j < sides; j++) {
      K.seg(STONE, new T.Matrix4(), pt(i, j, 0.985), pt(i, j + 1, 0.985), 0.07, 0.07, TIMBER, 4);
    }
    finial(cx, cy, z + h, Math.max(0.6, radius * 0.5));
  }
  function finial(x, y, z, s) {
    var b = new T.Matrix4();
    stone(C.fleuron(), K.mul(b, M(x, z - 0.1, -y, 0, 0, 0, 1.15 * s)), PALE);
    K.seg(STONE, b, at(x, y, z + s), at(x, y, z + 2.5 * s), 0.045, 0.02, IRON, 8);
    K.seg(STONE, b, at(x - 0.32 * s, y, z + 1.9 * s), at(x + 0.32 * s, y, z + 1.9 * s), 0.028, 0.028, IRON, 6);
  }

  // ---------- pieces made once and repeated ----------

  var MAKE = {
    // a slim stone pinnacle, 3 m tall, foot at the origin
    pinnacle: function (g) {
      var m = new T.Matrix4(), i, k, t, a;
      g.add(C.turned([[0.36, 0], [0.36, 0.1], [0.31, 0.16], [0.31, 0.96], [0.34, 0.99], [0.40, 1.03], [0.41, 1.08], [0.37, 1.12], [0.33, 1.12]], 4, true), m, PALE);
      for (i = 0; i < 4; i++) {
        a = M(0, 0, 0, 0, i * Math.PI / 2, 0);
        g.add(C.sweep(C.arch(0.2, 0.66, 0.2), C.MOULD.frame(0.07, 0.05)), K.mul(a, M(0, 0.2, 0.215)), WORN);
        g.add(new T.ShapeGeometry(shapeOf(archPoints(0.2, 0.66, 0.2))), K.mul(a, M(0, 0.2, 0.222)), DARK);
        // a gablet on every side
        k = C.shape(); C.face(k, [[-0.27, 0], [0.27, 0], [0, 0.6]], 0.27, 1); g.add(k, K.mul(a, M(0, 1.1, 0)), WORN);
        g.add(C.sweep([[-0.3, 0], [0, 0.64], [0.3, 0]], C.MOULD.frame(0.07, 0.12)), K.mul(a, M(0, 1.06, 0.2)), PALE);
        g.add(C.crocket(), K.mul(a, M(0, 1.7, 0.24, 0, 0, 0, 0.14)), PALE);
      }
      g.add(C.turned([[0.36, 1.1], [0.04, 2.72]], 4, true), m, PALE);
      for (i = 0; i < 4; i++) for (k = 0; k < 5; k++) {
        t = (k + 0.6) / 5.4; a = i * Math.PI / 2 + Math.PI / 4;
        g.add(C.crocket(), K.mul(M(0, 0, 0, 0, a, 0), M(0, 1.12 + 1.6 * t, 0.36 - 0.33 * t, 0, 0, 0, 0.15 - 0.05 * t)), PALE);
      }
      g.add(C.fleuron(), M(0, 2.62, 0, 0, 0, 0, 0.42), PALE);
    },
    // one bay of the arched corbels that carry a parapet: 0.8 m wide, top at the origin, standing out 0.34 m
    corbel: function (g) {
      var m = new T.Matrix4();
      g.add(C.sweep([[-0.4, -0.16], [0.4, -0.16]], C.MOULD.ledge(0.15, 0.36), { caps: false }), m, PALE);
      g.add(C.spandrels(0.58, 0.36, 0.3, 0.26, 0), M(0, -0.52, 0), WORN);
      g.add(C.sweep(C.arch(0.58, 0.36, 0.3, 0.06, 6), C.MOULD.frame(0.06, 0.05), { caps: false }), M(0, -0.52, 0.25), PALE);
      [-0.345, 0.345].forEach(function (x) { K.box(g, m, x, -0.34, 0.13, 0.11, 0.36, 0.26, PALE); });
      [-0.4, 0.4].forEach(function (x) {
        g.add(C.turned([[0.02, -0.92], [0.05, -0.86], [0.05, -0.8], [0.035, -0.77], [0.08, -0.68], [0.12, -0.6], [0.13, -0.56], [0.13, -0.52], [0.15, -0.5]], 8), M(x, 0, 0.1, 0, 0, 0, 1, 1, 1.15), WORN);
      });
      g.add(new T.PlaneGeometry(0.6, 0.36), M(0, -0.34, 0.012), DARK);
    },
    // one bay of an open parapet: 0.7 m wide, 0.9 m high, two small arches under a rail
    rail: function (g) {
      var m = new T.Matrix4();
      g.add(C.sweep([[-0.35, 0], [0.35, 0]], C.MOULD.ledge(0.1, 0.15), { caps: false }), m, WORN);
      g.add(C.sweep([[0.35, 0], [-0.35, 0]].map(function (q) { return [q[0], 0]; }).reverse(), C.MOULD.ledge(0.1, 0.15), { caps: false }), M(0, 0, 0, 0, Math.PI, 0), WORN);
      [0, Math.PI].forEach(function (turn) {
        var q = M(0, 0, 0, 0, turn, 0);
        g.add(C.sweep([[-0.35, 0.74], [0.35, 0.74]], C.MOULD.ledge(0.16, 0.18), { caps: false }), q, PALE);
        [-0.175, 0.175].forEach(function (x) {
          var f = C.shape(), top = C.arch(0.23, 0.34, 0.2, 0.14, 6);
          C.face(f, top.concat([[0.175, 0.14], [0.175, 0.36], [-0.175, 0.36], [-0.175, 0.14]]), 0.07, 1);
          g.add(f, K.mul(q, M(x, 0.4, 0)), PALE);
          g.add(C.sweep(top, [[0, -0.07], [0, 0.07]], { caps: false }), K.mul(q, M(x, 0.4, 0)), WORN);
          g.add(C.sweep(C.arch(0.23, 0.34, 0.2, 0.14, 6), C.MOULD.frame(0.05, 0.03), { caps: false }), K.mul(q, M(x, 0.4, 0.07)), PALE);
        });
      });
      [-0.35, 0].forEach(function (x) { g.add(C.turned(C.MOULD.shaft(0.034, 0.48), 8), M(x, 0.08, 0), PALE); });
    },
    // a pair of tall chimneys on one foot
    chimney: function (g) {
      var m = new T.Matrix4();
      K.box(g, m, 0, 0.8, 0, 1.7, 1.6, 0.95, TERRA);
      K.box(g, m, 0, 1.65, 0, 1.9, 0.14, 1.15, PALE);
      [-0.42, 0.42].forEach(function (x) {
        g.add(new T.CylinderGeometry(0.3, 0.33, 3.6, 8), M(x, 3.5, 0, 0, Math.PI / 8, 0), TERRA);
        g.add(new T.CylinderGeometry(0.42, 0.32, 0.4, 8), M(x, 5.4, 0, 0, Math.PI / 8, 0), PALE);
        g.add(new T.CylinderGeometry(0.4, 0.42, 0.22, 8), M(x, 5.7, 0, 0, Math.PI / 8, 0), WORN);
        g.add(new T.CircleGeometry(0.28, 8), M(x, 5.82, 0, -Math.PI / 2, 0, 0), VOID);
      });
    }
  };
  // the same from far away
  var FAR = {
    pinnacle: function (g) { g.add(C.turned([[0.33, 0], [0.31, 0.98], [0.40, 1.04], [0.37, 1.12], [0.36, 1.2], [0.05, 2.75], [0.1, 2.85], [0, 3.02]], 4, true), new T.Matrix4(), PALE); },
    corbel: function (g) {
      g.add(new T.BoxGeometry(0.8, 0.16, 0.34), M(0, -0.08, 0.17), PALE);
      g.add(new T.BoxGeometry(0.18, 0.5, 0.2), M(0.4, -0.4, 0.1), WORN);
      g.add(new T.PlaneGeometry(0.62, 0.34), M(0, -0.34, 0.012), DARK);
    },
    rail: function (g) {
      g.add(new T.BoxGeometry(0.7, 0.16, 0.3), M(0, 0.82, 0), PALE); g.add(new T.BoxGeometry(0.7, 0.1, 0.26), M(0, 0.05, 0), WORN);
      [-0.35, 0].forEach(function (x) { g.add(new T.BoxGeometry(0.1, 0.66, 0.1), M(x, 0.4, 0), PALE); });
    }
  };

  // ---------- windows ----------

  // A pointed window: carved frame, sill, mullion with tracery drawn on the pane. lit: 0 dark, 1 glowing.
  var paneGeo = {};
  // the stone bars in a window, along the lines of its leaded glass: two lights and a round one
  function tracery(m, w, h) {
    var bar = C.MOULD.bar(0.07, 0.1), y = h * 0.484, q = K.mul(m, M(0, 0, 0.03));
    stone(C.sweep([[0, 0], [0, h * 0.6]], bar, { caps: false }), q, PALE);
    [-1, 1].forEach(function (k) { stone(C.sweep(C.arch(w / 2, h * 0.2, h * 0.2, 0, 6), bar, { caps: false }), K.mul(q, M(k * w / 4, y, 0)), PALE); });
    stone(C.sweep(C.circle(w * 0.17, 16), bar, { closed: true }), K.mul(q, M(0, h * 0.78, 0)), PALE);
  }
  // quiet: no glow in the air around it (seen from inside, the dusk only tints the glass)
  function windowAt(m, w, h, lit, plainFrame, quiet) {
    var rise = w * 0.95, t = Math.min(0.2, w * 0.17);
    stone(ring(w, h, rise, t, 0.14), m, PALE);
    if (!plainFrame) stone(over(w + 2 * t, h + t * 1.25, rise + t * 0.75, t * 0.6, 0.24, 0.22), m, WORN);
    run(m, -0.14, w + 4 * t, 0.14, 0.28, 'sill', PALE);
    if (w >= 0.7) tracery(m, w, h);
    var key = w.toFixed(2) + 'x' + h.toFixed(2);
    if (!paneGeo[key]) {
      var g = new T.ShapeGeometry(shapeOf(archPoints(w, h, rise, 6))), uv = g.attributes.uv, p = g.attributes.position;
      for (var i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h);
      paneGeo[key] = g;
    }
    GLASS[lit ? 'lit' : 'dim'].add(paneGeo[key], K.mul(m, M(0, 0, 0.035)), lit ? [0.8 + R() * 0.4, 0.8 + R() * 0.3, 0.75 + R() * 0.3] : [1, 1, 1]);
    if (lit && !quiet) {
      var c = V(0, h * 0.5, 0.5).applyMatrix4(m);
      K.FX.push([c.x, c.y, c.z, Math.max(w, h * 0.5) * 1.5, 0, R(), 1, 0.16, 0.065, 0.016]);
    }
  }
  // a group: 1 = one tall window, 2 = a pair under a round light, 3 = three, the middle one taller
  function windowGroup(m, kind, w, h, lit, quiet) {
    if (kind === 1) return windowAt(m, w, h, lit, false, quiet);
    if (kind === 2) {
      var pw = w * 0.42, ph = h * 0.74;
      [-1, 1].forEach(function (k) { windowAt(K.mul(m, M(k * w * 0.27, 0, 0)), pw, ph, lit, true, quiet); });
      stone(ring(w * 1.02, h, w * 0.8, 0.16, 0.22, 0, 'order'), m, PALE);
      stone(C.sweep(C.circle(w * 0.14, 24), C.MOULD.frame(0.09, 0.14), { closed: true }), K.mul(m, M(0, h * 0.82, 0)), PALE);
      GLASS[lit ? 'lit' : 'dim'].add(new T.CircleGeometry(w * 0.15, 24), K.mul(m, M(0, h * 0.82, 0.04)), [1, 1, 1]);
      return;
    }
    var tw = w * 0.27;
    [-1, 0, 1].forEach(function (k) { windowAt(K.mul(m, M(k * w * 0.36, 0, 0)), tw, k ? h * 0.84 : h, lit, true, quiet); });
    stone(over(w * 1.12, h + 0.35, w * 0.5, 0.14, 0.24, 0.1), m, WORN);
  }

  // ---------- walls ----------

  function topOf(A) { return A.floor + (A.a.arcade ? 0 : A.height) + (A.roof ? 0.5 : 0); }

  // Runs along a wall in short steps and calls fn(s0, s1) for every stretch where free(s) holds.
  function stretches(len, step, free, fn) {
    var n = Math.max(1, Math.round(len / step)), from = null;
    for (var i = 0; i <= n; i++) {
      var ok = i < n && free((i + 0.5) * len / n);
      if (ok && from === null) from = i;
      if (!ok && from !== null) { fn(from * len / n, i * len / n); from = null; }
    }
  }
  function freeOut(e, z0, z1, off, margin, flat) {
    return function (s) { var p = outOf(e, s, off), q = outOf(e, s, 0); return clear(p[0], p[1], z0, z1, margin || 0.05, e.A, flat) && !K.takenAt(q[0], q[1], z0, z1, 0.1); };
  }
  function band(e, z, h, d, col) {
    stretches(e.len, 0.8, freeOut(e, z - 0.05, z + h + 0.05, d + 0.1, 0.02, true), function (s0, s1) {
      var ext0 = s0 < 0.01 ? d + e.t : 0, ext1 = s1 > e.len - 0.01 ? d + e.t : 0, mid = (s0 - ext0 + s1 + ext1) / 2;
      var m = onWall(e, mid, z, 0, 'out'), w = s1 - s0 + ext0 + ext1;
      run(m, 0, w, h, d, 'ledge', col || PALE);
    });
  }
  function frieze(e, z) {
    stretches(e.len, 1, freeOut(e, z, z + 0.8, 0.25, 0.02, true), function (s0, s1) {
      var m = onWall(e, (s0 + s1) / 2, z, 0.03, 'out'), w = s1 - s0, g = new T.PlaneGeometry(w, 0.75), uv = g.attributes.uv;
      for (var i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(w / 0.75)), uv.getY(i));
      GLASS.frieze.add(g, K.mul(m, M(0, 0.4, 0)), [1, 1, 1]);
    });
  }
  function corbels(e, z) {
    var n = Math.max(1, Math.round(e.len / 0.8)), w = e.len / n, free = freeOut(e, z - 0.9, z + 0.1, 0.4, 0.02, true);
    for (var i = 0; i < n; i++) {
      var s = (i + 0.5) * w;
      if (free(s)) inst('corbel', K.mul(onWall(e, s, z, 0, 'out'), M(0, 0, 0, 0, 0, 0, w / 0.8, 1, 1)));
    }
  }
  // Pierced parapet with pinnacles along the edge of a flat roof or a walk.
  function parapet(e, z, spacing) {
    var free = freeOut(e, z - 0.2, z + 1.2, 0.25, 0.3);
    stretches(e.len, 0.8, free, function (s0, s1) {
      var w = s1 - s0, n = Math.max(1, Math.round(w / 0.7));
      for (var i = 0; i < n; i++) inst('rail', K.mul(onWall(e, s0 + (i + 0.5) * w / n, z, -0.2, 'out'), M(0, 0, 0, 0, 0, 0, w / n / 0.7, 1, 1)));
    });
    var k = Math.max(1, Math.round(e.len / spacing));
    for (var j = 0; j <= k; j++) {
      var s = Math.min(e.len - 0.1, Math.max(0.1, j * e.len / k));
      if (free(s)) inst('pinnacle', K.mul(onWall(e, s, z, -0.2, 'out'), M(0, 0, 0, 0, 0, 0, 0.62)));
    }
  }

  // A stepped buttress from height zt down to the ground, or to a corbel where something is in the way.
  function buttress(e, s, zt, depth, crown) {
    var zb = zt, w = 0.8, foot0 = outOf(e, s, 0), ok = function (z) {
      for (var d = 0.3; d <= depth + 0.31; d += 0.3) for (var t = -0.55; t <= 0.56; t += 0.55) { var p = outOf(e, s + t, d); if (!clear(p[0], p[1], z - 0.6, z, 0.02, e.A)) return false; }
      return !K.takenAt(foot0[0], foot0[1], z - 1.1, z, w / 2);
    };
    while (zb > 0.05 && ok(zb)) zb -= 0.5;
    zb = Math.max(0, zb);
    if (zt - zb < 3) return false;
    K.take(foot0[0], foot0[1], zb - 1.2, zt, w / 2);
    var m = onWall(e, s, 0, 0, 'out'), stages = zt - zb > 10 ? 3 : 2, h = (zt - zb) / stages, i;
    for (i = 0; i < stages; i++) {
      var d0 = depth * (1 - i * 0.3), z0 = zb + i * h, hh = h - 0.5;
      box(m, 0, z0 + hh / 2, d0 / 2, w - i * 0.08, hh, d0, i === 0 && zb < 0.1 ? WORN : PALE);
      var next = i < stages - 1 ? depth * (1 - (i + 1) * 0.3) : 0.1;
      box(m, 0, z0 + hh + 0.25, next / 2, w - i * 0.08, 0.5, next, PALE);
      weathering(K.mul(m, M(0, 0, next)), 0, z0 + hh, w - i * 0.08, 0.5, d0 - next, WORN);
      box(m, 0, z0 + hh - 0.06, d0 / 2 + 0.03, w + 0.1, 0.12, d0 + 0.06, WORN);
      // a blind lancet cut into the front
      if (h > 4) {
        stone(ring(0.34, Math.min(2.6, h * 0.5), 0.34, 0.09, 0.07, d0 - 0.01), K.mul(m, M(0, z0 + h * 0.22, 0)), PALE);
        stone(new T.ShapeGeometry(shapeOf(archPoints(0.34, Math.min(2.6, h * 0.5), 0.34))), K.mul(m, M(0, z0 + h * 0.22, d0 + 0.004)), DARK);
      }
    }
    if (zb < 0.1) {
      var foot = 1.5;
      box(m, 0, foot / 2, (depth + 0.18) / 2, w + 0.3, foot, depth + 0.18, RUBBLE);
      weathering(K.mul(m, M(0, 0, depth)), 0, foot, w + 0.3, 0.3, 0.18, WORN);
    }
    if (zb > 0.1) stone(C.turned([[0.04, 0], [0.12, 0.08], [0.13, 0.18], [0.08, 0.24], [0.2, 0.5], [0.34, 0.78], [0.38, 0.84], [0.38, 0.92], [0.34, 0.96], [0.5, 1.12], [0.56, 1.2]], 4, true), K.mul(m, M(0, zb - 1.2, depth * 0.45)), WORN);
    if (crown) inst('pinnacle', K.mul(m, M(0, zt - 0.35, 0.24, 0, 0, 0, 0.95, 1.25, 0.95)));
    return true;
  }
  // A flying buttress: a pier out in the open and arches from it up to the wall.
  function flyer(e, s, reach, zs) {
    var p = outOf(e, s, reach), top = zs[zs.length - 1];
    if (!clear(p[0], p[1], 0, top, 1.0)) return;
    var m = onWall(e, s, 0, 0, 'out');
    box(m, 0, (top - 3) / 2, reach, 0.95, top - 3, 1.7, PALE);
    box(m, 0, top - 2.2, reach, 0.8, 1.8, 1.3, PALE);
    box(m, 0, 1.0, reach, 1.15, 2.0, 2.0, WORN);
    weathering(K.mul(m, M(0, 0, reach + 0.65)), 0, top - 3, 0.95, 0.6, 0.2, WORN);
    inst('pinnacle', K.mul(m, M(0, top - 1.4, reach, 0, 0, 0, 1.5, 1.6, 1.5)));
    zs.forEach(function (zw) {
      var pts = [], i, n = 18, r = reach - 0.6, drop = reach * 0.62;
      for (i = 0; i <= n; i++) pts.push([r * i / n, -drop * (1 - Math.cos(i / n * Math.PI / 2)) - 0.45]);
      pts.push([r, -drop + 0.1]); pts.push([0, 0.35]);
      var q = outOf(e, s, reach * 0.5);
      if (clear(q[0], q[1], zw - drop, zw + 0.5, 0.3, e.A)) stone(slabOf(pts, 0.5, -0.25), K.mul(m, M(0, zw, 0, 0, -Math.PI / 2, 0)), PALE);
    });
  }

  // is there a room on top of this wall?
  function roomAbove(A, e, s) {
    var p = K.onEdge(e, s, 0.3), z = A.floor + A.height + 1;
    return K.AN.areas.some(function (B) { return B !== A && B.roof && B.floor <= z && B.floor + B.height > z && K.inPoly(B.poly, p[0], p[1]); });
  }
  // Buttresses on the topmost rooms, running down as far as nothing is in their way.
  function buttresses(A) {
    if (A.parent || !A.roof) return;
    var top = topOf(A), tall = top > 16;
    A.edges.forEach(function (e) {
      if (e.len < 5) return;
      var bays = Math.max(1, Math.round(e.len / (tall ? 5.6 : 5))), bw = e.len / bays;
      for (var k = 0; k <= bays; k++) {
        var s = Math.min(e.len - 0.1, Math.max(0.1, k * bw));
        if (!roomAbove(A, e, Math.min(e.len - 0.5, Math.max(0.5, s)))) buttress(e, s, top - 0.9, tall ? 1.15 : 0.85, k === 0 || k === bays || k % 2 === 0);
      }
    });
  }
  // Windows, bands and carved work on the outside of a room (and the same windows inside).
  function facade(A) {
    if (A.parent) return;
    var top = topOf(A), seed = K.hashStr(A.id), n = Math.max(1, Math.round(A.height / 5.5)), hh = A.height / n;
    A.edges.forEach(function (e, ei) {
      if (e.len < 2.2) return;
      band(e, A.floor > 1 ? A.floor - 0.45 : 1.0, 0.24, 0.16, A.floor > 1 ? PALE : WORN);
      if (A.height >= 7) frieze(e, top - 1.3);
      var bays = Math.max(1, Math.round(e.len / 4.4)), bw = e.len / bays;
      for (var ri = 0; ri < n; ri++) for (var b = 0; b < bays; b++) {
        var z = A.floor + ri * hh, s = (b + 0.5) * bw, pick = K.hh(seed + ri * 7, ei + 3), kind = bw < 2.6 || hh < 4 ? 1 : pick < 0.4 ? 3 : pick < 0.8 ? 2 : 1;
        var h = Math.min(kind === 1 ? 3.2 : 3.6, hh - 1.9), w = kind === 1 ? Math.min(1.05, h * 0.42) : Math.min(2.6, bw - 1.7);
        if (h < 1.2) { h = Math.min(1.6, hh - 1.4); w = 0.55; kind = 1; }
        var z0 = z + Math.min(1.5, hh - h - 0.5), half = w / 2 + 0.3, ok = true, o = outOf(e, s, 0);
        [-half, 0, half].forEach(function (q) {
          var p = outOf(e, s + q, 0.6);
          if (!clear(p[0], p[1], z0 - 0.2, z0 + h + 0.3, 0.02, A, true)) ok = false;
        });
        if (!ok || K.takenAt(o[0], o[1], z0 - 0.3, z0 + h + 0.4, half)) continue;
        var lit = R() < 0.62, shut = ri === 0 && !K.edgeFree(e, s - half + 0.2, s + half - 0.2, 'in');
        windowGroup(onWall(e, s, z0, 0, 'out'), kind, w, h, lit);
        K.take(o[0], o[1], z0 - 0.2, z0 + h + 0.3, half);
        if (shut || A.inner.some(function (B) { return Math.abs(B.floor - z0 - h / 2) < h / 2 + 0.7; })) continue;
        if (ri === 0) K.claim(e, s - half, s + half, 'in');
        (function (m) { within(A, function () { windowGroup(m, kind, w, h, lit, true); }); })(onWall(e, s, z0, 0, 'in'));
      }
    });
  }
  // The real openings: a pointed frame on both faces, the corners filled through the whole wall.
  function openings(A) {
    A.edges.forEach(function (e) {
      e.wins.forEach(function (o) {
        if (window.CastleBreach && !window.CastleBreach.framed(o)) return;     // a fallen stretch of wall: breach.js
        var w = o.half * 2, z = A.floor + o.sill, rise = w * 0.95;
        ['in', 'out'].forEach(function (side) {
          within(side === 'in' ? A : {}, function () {
            var m = onWall(e, o.s, z, 0, side);
            corners(w, o.height, rise, e.t / 2 + 0.08, -e.t / 2).forEach(function (g) { stone(g, m, PALE); });
            stone(ring(w, o.height, rise, 0.24, 0.16, 0, 'order'), m, PALE);
            run(m, -0.15, w + 0.8, 0.16, 0.28, 'sill', WORN);
            [-1, 1].forEach(function (k) { K.seg(STONE, m, V(k * w * 0.36, o.height * 0.62, -0.5), V(k * w * 0.3, o.height * 0.9, -0.5), 0.03, 0.02, IRON, 4); });
          });
        });
      });
    });
  }

  // A great gate around a real doorway: five pointed arches one inside the other, a raised
  // portcullis, a steep gablet over them and a rose window above. Nothing sticks out further than a
  // hand's width where people walk.
  function greatGate(e, s, w, h, zRose, rRose) {
    var m = onWall(e, s, 0, 0, 'out'), i, k, n = 5, rise = Math.min(w * 0.85, h - 1.95), x;
    var mid = outOf(e, s, 0), z = e.A.floor;
    K.take(mid[0], mid[1], z, zRose + rRose * 1.3, w / 2 + 1.9);
    for (i = 0; i < n; i++) stone(ring(w + i * 0.5, h + i * 0.3, rise + i * 0.2, 0.27, 0.12 + i * 0.07, 0, 'order'), m, i % 2 ? WORN : PALE);
    for (k = -1; k <= 1; k += 2) for (i = 0; i < n; i++) {
      x = k * (w / 2 + 0.13 + i * 0.25);
      shaft(m, x, 0.75, 0.16 + i * 0.07, 0.062, h - rise - 0.87);
      box(m, x, 0.37, 0.08 + i * 0.035, 0.27, 0.75, 0.16 + i * 0.07, RUBBLE);
      box(m, x, h - rise - 0.05, 0.11 + i * 0.035, 0.27, 0.14, 0.24 + i * 0.07, WORN);
    }
    // the portcullis hangs in its slot, its points just below the arch
    for (x = -w / 2 + 0.3; x < w / 2; x += 0.42) {
      K.seg(STONE, m, V(x, h - 0.75, -0.5), V(x, h + 0.3, -0.5), 0.045, 0.045, IRON, 4);
      stone(new T.ConeGeometry(0.06, 0.24, 4), K.mul(m, M(x, h - 0.86, -0.5, Math.PI, 0, 0)), IRON);
    }
    K.seg(STONE, m, V(-w / 2, h - 0.55, -0.5), V(w / 2, h - 0.55, -0.5), 0.04, 0.04, IRON, 4);
    var zf = 0.4, foot = h - rise * 0.35, tip = zRose - rRose + 0.35, half = w / 2 + n * 0.25 + 0.3;
    for (k = -1; k <= 1; k += 2) {
      K.seg(STONE, m, V(k * half, foot, zf * 0.6), V(0, tip + 0.9, zf * 0.6), 0.15, 0.12, PALE, 12);
      for (i = 1; i < 10; i++) leaf(m, k * half * (1 - i / 10) + k * 0.06, foot + (tip + 0.9 - foot) * i / 10 + 0.08, zf * 0.6, 0.34, k * Math.PI / 2);
      box(m, k * (half + 0.35), (foot + 0.2) / 2, zf * 0.45, 0.72, foot + 0.2, zf * 0.9, PALE);
      box(m, k * (half + 0.35), 0.5, zf * 0.5, 0.96, 1.0, zf + 0.05, RUBBLE);
      inst('pinnacle', K.mul(m, M(k * (half + 0.35), foot + 0.1, zf * 0.45, 0, 0, 0, 1.2, 1.35, 1.2)));
      inst('gargoyle', K.mul(m, M(k * (half + 0.35), foot + 0.25, zf * 0.85, 0, k * 0.2, 0, 1.2)));
    }
    inst('pinnacle', K.mul(m, M(0, tip + 0.7, zf * 0.6, 0, 0, 0, 0.6)));
    // the rose: a heavy ring, twelve spokes, glowing glass
    var c = K.mul(m, M(0, zRose, 0));
    stone(C.sweep(C.circle(rRose - 0.1, 48), C.MOULD.archivolt(0.5, 0.3), { closed: true }), c, PALE);
    stone(C.sweep(C.circle(rRose * 1.3, 48), C.MOULD.hood(0.16, 0.2), { closed: true }), c, WORN);
    stone(C.sweep(C.circle(rRose * 0.27, 24), C.MOULD.frame(0.14, 0.2), { closed: true }), c, PALE);
    for (i = 0; i < 12; i++) {
      var a = i * Math.PI / 6, q = a + Math.PI / 12;
      K.seg(STONE, c, V(Math.cos(a) * rRose * 0.3, Math.sin(a) * rRose * 0.3, 0.09), V(Math.cos(a) * rRose * 0.68, Math.sin(a) * rRose * 0.68, 0.09), 0.05, 0.045, PALE, 10);
      stone(C.sweep(C.circle(rRose * 0.17, 18), C.MOULD.bar(0.09, 0.14), { closed: true }), K.mul(c, M(Math.cos(q) * rRose * 0.74, Math.sin(q) * rRose * 0.74, 0.03)), PALE);
      stone(C.sweep(C.arch(rRose * 0.2, rRose * 0.2, rRose * 0.2, 0, 5), C.MOULD.bar(0.06, 0.12), { caps: false }), K.mul(c, M(Math.cos(q) * rRose * 0.4, Math.sin(q) * rRose * 0.4, 0.03, 0, 0, q - Math.PI / 2)), PALE);
    }
    GLASS.rose.add(new T.CircleGeometry(rRose, 48), K.mul(c, M(0, 0, 0.03)), [1, 1, 1]);
    var g = V(0, 0, 0.6).applyMatrix4(c);
    K.FX.push([g.x, g.y, g.z, rRose * 2.2, 0, R(), 1, 0.2, 0.05, 0.03]);
  }

  // ---------- doorways ----------

  // Every opening in a wall becomes a pointed doorway, seen from both sides.
  function doorways(A) {
    A.edges.forEach(function (e) {
      if (e.gate) return;
      e.open.forEach(function (o) {
        if (o.link.type === 'path') return;
        if (window.CastleBreach && !window.CastleBreach.framed(o)) return;     // a fallen stretch of wall: breach.js
        var w = o.half * 2, h = Math.min(A.roof ? A.height : 99, o.link.height), up = A.roof || A.height >= h + 0.35;
        if (h < 2.9 || (!up && !o.link.covered)) return;
        var rise = Math.min(w * 0.85, h - 1.95), stairs = o.link.type === 'stairs';
        within(A, function () {
          var m = onWall(e, o.s, A.floor, 0, 'in');
          corners(w, h, rise, stairs ? 0.5 : 0.62, stairs ? -0.4 : -0.5).forEach(function (g) { stone(g, m, PALE); });
          var t = 0.42, d = 0.28, hs = h - rise, line = C.arch(w, h, rise, hs), top = C.offset(line, t)[(line.length - 1) / 2][1];
          stone(C.sweep(line, C.MOULD.archivolt(t, d)), m, PALE);
          [-1, 1].forEach(function (k) {
            var x = k * (w / 2 + t / 2);
            box(m, x, hs / 2, 0.05, t - 0.02, hs, 0.12, WORN);                    // the post behind
            box(m, x, 0.16, 0.15, t + 0.04, 0.32, 0.32, WORN);
            shaft(m, x - k * 0.1, 0.32, 0.18, 0.052, hs - 0.42); shaft(m, x + k * 0.1, 0.32, 0.18, 0.052, hs - 0.42);
            box(m, x, hs - 0.05, 0.15, t + 0.06, 0.1, 0.33, PALE);
          });
          if (!A.roof || A.height - top > 0.55) stone(C.fleuron(), K.mul(m, M(0, top - 0.06, 0.13, 0, 0, 0, 0.5)), PALE);
        });
      });
    });
  }

  // ---------- roofs ----------

  function gableOf(A) {
    var x = A.poly.map(function (p) { return p[0]; }), y = A.poly.map(function (p) { return p[1]; });
    var x0 = Math.min.apply(null, x), x1 = Math.max.apply(null, x), y0 = Math.min.apply(null, y), y1 = Math.max.apply(null, y);   // on the inner side of the walls, as in world.js: their top is a ledge
    return window.CastleWorld.gable([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], topOf(A), A.a.roof_rise);
  }
  // Stepped gables, dormers, ridge and eaves of a steep roof.
  function steepRoof(A) {
    var g = gableOf(A), dx = (g.ridge[1][0] - g.ridge[0][0]) / g.length, dy = (g.ridge[1][1] - g.ridge[0][1]) / g.length;
    var rise = g.top - g.z, half = g.span / 2, slope = Math.atan2(rise, half), k;
    [[g.ridge[0], -1], [g.ridge[1], 1]].forEach(function (end, ei) {
      var ox = dx * end[1], oy = dy * end[1], m = K.Mface(end[0][0], end[0][1], g.z, ox, oy), steps = 5, i;
      // a gable against a taller building has no front of its own
      if (!clear(end[0][0] + ox * 0.8, end[0][1] + oy * 0.8, g.z + 1.5, g.z + rise * 0.7, 0.2, A)) return;
      for (i = 0; i < steps; i++) {
        var x0 = half * (1 - i / steps), x1 = half * (1 - (i + 1) / steps), ht = rise * (i + 1) / steps + 0.75, w = x0 - x1;
        [-1, 1].forEach(function (sd) {
          var cx = sd * (x0 + x1) / 2, lo = rise * i / steps - 0.3;
          box(m, cx, (ht + lo) / 2, 0.02, w + 0.02, ht - lo, 0.5, PALE);
          box(m, cx, ht + 0.07, 0.02, w + 0.14, 0.14, 0.66, WORN);
          stone(ring(Math.min(0.5, w * 0.45), 0.95, 0.4, 0.08, 0.08, 0.27), K.mul(m, M(cx, ht - 1.35, 0)), WORN);
          GLASS.dim.add(new T.PlaneGeometry(Math.min(0.5, w * 0.45), 0.8), K.mul(m, M(cx, ht - 0.95, 0.275)), [1, 1, 1]);
          inst('pinnacle', K.mul(m, M(sd * (x0 - 0.25), ht + 0.1, 0.02, 0, 0, 0, 0.72, i === 0 ? 1.1 : 0.8, 0.72)));
        });
      }
      box(m, 0, rise + 0.5, 0.02, half / steps * 1.1, 1.7, 0.55, PALE);
      inst('pinnacle', K.mul(m, M(0, rise + 1.3, 0.02, 0, 0, 0, 1.2, 1.5, 1.2)));
      // the great window of the gable
      var far = [end[0][0] + ox * 1.2, end[0][1] + oy * 1.2];
      if (clear(far[0], far[1], g.z, g.z + rise * 0.6, 0.6, A)) {
        var ww = half * 0.62, wh = rise * 0.52;
        windowGroup(K.mul(m, M(0, 0.5, 0)), 3, ww, wh, ei === 0 || R() < 0.5);
        inst('spout', K.mul(m, M(-half + 0.1, 0.1, 0.2, 0, -0.4, 0, 1.15)));
        inst('spout', K.mul(m, M(half - 0.1, 0.1, 0.2, 0, 0.4, 0, 1.15)));
      }
    });
    // dormers up both slopes, iron cresting along the ridge
    var n = Math.max(1, Math.floor((g.length - 3) / 4.6));
    for (k = 0; k < n; k++) {
      var along = (k + 0.5) * (g.length - 2) / n + 1;
      [1, -1].forEach(function (sd) {
        var nx = -dy * sd, ny = dx * sd, px = g.ridge[0][0] + dx * along + nx * half * 0.74, py = g.ridge[0][1] + dy * along + ny * half * 0.74;
        dormer(K.Mface(px, py, g.z + rise * 0.26, nx, ny), slope, (k + (sd > 0 ? 1 : 0)) % 2 === 0);
      });
    }
    var cr = Math.round(g.length / 0.7);
    for (k = 1; k < cr; k++) {
      var c = k * g.length / cr, x = g.ridge[0][0] + dx * c, y = g.ridge[0][1] + dy * c;
      K.seg(STONE, new T.Matrix4(), at(x, y, g.top - 0.05), at(x, y, g.top + (k % 3 ? 0.42 : 0.7)), 0.03, 0.008, IRON, 4);
    }
    return g;
  }
  function dormer(m, slope, lit) {
    var w = 1.5, h = 1.7, back = h / Math.tan(slope) + 0.9;
    box(m, 0, h / 2 - 0.2, -back / 2 + 0.1, w, h + 0.4, back, PALE);
    windowAt(K.mul(m, M(0, 0.1, 0.1)), 0.62, 1.5, lit, true);
    stone(slabOf([[-w / 2 - 0.18, h], [w / 2 + 0.18, h], [0, h + 1.75]], 0.22, -0.02), m, PALE);
    var p = function (x, y, z) { return V(x, y, z).applyMatrix4(m); }, d = -(h + 1.7) / Math.tan(slope) - 0.3, l = Math.hypot(w / 2 + 0.18, 1.75);
    [-1, 1].forEach(function (k) {
      var a = p(k * (w / 2 + 0.18), h, 0), b = p(0, h + 1.75, 0), c = p(0, h + 1.75, d), e = p(k * (w / 2 + 0.18), h, d * 0.6);
      slateTri(a, b, c, [0, 0], [0, l], [-d, l]); slateTri(a, c, e, [0, 0], [-d, l], [-d * 0.6, 0]);
    });
    inst('pinnacle', K.mul(m, M(0, h + 1.5, 0.08, 0, 0, 0, 0.42)));
  }

  // ---------- towers ----------

  // A slim eight-sided turret hung on a corner, with its own spire. skip(angle): sides left out
  // because they would stand inside the room.
  function turret(cx, cy, r, z0, z1, h, skip) {
    var m = M(cx, 0, -cy), i, q8 = Math.PI / 4, apothem = r * Math.cos(Math.PI / 8);
    stone(C.turned([[0.06, 0], [0.16, 0.1], [0.18, 0.26], [0.1, 0.36], [r * 0.35, 0.95], [r * 0.4, 1.02], [r * 0.4, 1.14], [r * 0.35, 1.2], [r * 0.66, 1.72], [r * 0.72, 1.8], [r * 0.72, 1.92], [r * 0.67, 1.98], [r, 2.4]], 8, true), K.mul(m, M(0, z0, 0, 0, Math.PI / 8, 0)), WORN);
    for (i = 0; i < 8; i++) {
      var mid = (i + 0.5) * q8;                              // three.js measures from +z towards +x
      if (skip(Math.sin(mid), -Math.cos(mid))) continue;
      stone(new T.CylinderGeometry(r + 0.12, r + 0.12, 0.22, 1, 1, false, i * q8, q8), K.mul(m, M(0, z0 + 2.45, 0)), PALE);
      stone(new T.CylinderGeometry(r, r, z1 - z0 - 2.4, 1, 1, false, i * q8, q8), K.mul(m, M(0, (z1 + z0 + 2.4) / 2, 0)), PALE);
      var q = K.mul(m, M(0, z1 - 3.1, 0, 0, mid, 0));
      stone(ring(r * 0.34, 2.2, r * 0.36, 0.1, 0.09, apothem), q, PALE);
      stone(new T.ShapeGeometry(shapeOf(archPoints(r * 0.34, 2.2, r * 0.36))), K.mul(q, M(0, 0, apothem + 0.02)), DARK);
    }
    stone(new T.CylinderGeometry(r + 0.2, r + 0.05, 0.4, 8), K.mul(m, M(0, z1, 0)), WORN);
    spire(cx, cy, z1 + 0.2, r + 0.22, h, 8, { turn: 0 });
  }

  // The room at the top: arches on all sides, carved piers, corner turrets, and over it a tall spire,
  // broken and hollow, so the sky (and whatever flies) comes in.
  function towerRoom(A) {
    var f = A.floor, z1 = f + A.a.arcade, zh = z1 - window.CastleWorld.ARCH_HEAD, P = window.CastleWorld.PIER, i;
    A.edges.forEach(function (e) {
      var holes = e.open.map(function (o) { return [o.s - o.half, o.s + o.half]; }), piers = window.CastleWorld.arcadePiers(e.len, holes);
      piers.forEach(function (p, pi) {
        var m = onWall(e, (p[0] + p[1]) / 2, f + A.height, -0.26, 'out'), h = zh - f - A.height, col;
        box(m, 0, h / 2, 0, P - 0.12, h, 0.3, PALE);
        for (col = -1; col <= 1; col += 2) shaft(m, 0, 0.2, col * 0.24, 0.1, h - 1.5);
        box(m, 0, 0.1, 0, P + 0.1, 0.2, 0.74, WORN);
        box(m, 0, h - 1.2, 0, P + 0.12, 0.22, 0.76, WORN);
        if (!pi) return;
        var a = piers[pi - 1][1], w = p[0] - a, door = holes.some(function (q) { return a >= q[0] - 0.01 && a < q[1]; });
        if (!door) {
          var mg = onWall(e, a + w / 2, f + A.height, -0.26, 'out');
          corners(w, h, Math.min(1.25, w * 0.85), 0.36, -0.18).forEach(function (g) { stone(g, mg, PALE); });
          [0, Math.PI].forEach(function (turn) { stone(over(w - 0.04, h - 0.02, Math.min(1.25, w * 0.85), 0.16, 0.1, 0.02, 'order'), K.mul(mg, K.mul(M(0, 0, 0, 0, turn, 0), M(0, 0, 0.17))), WORN); });
        }
      });
      box(onWall(e, e.len / 2, f + A.height, -0.26, 'out'), 0, -0.02, 0, e.len, 0.14, 0.62, WORN);
      frieze(e, z1 - 0.9);
      corbels(e, z1 + 0.1);
      box(onWall(e, e.len / 2, z1, -0.2, 'out'), 0, 0.12, 0.02, e.len + 1.6, 0.24, 0.9, PALE);
      // a steep open gablet over the middle of each side, beasts on its shoulders
      var mg2 = onWall(e, e.len / 2, z1 + 0.2, -0.2, 'out');
      stone(slabOf([[-2.0, 0], [2.0, 0], [0, 4.6]], 0.4, -0.2), mg2, PALE);
      windowGroup(K.mul(mg2, M(0, 0.35, 0.2)), 2, 1.5, 2.3, true);
      [-1, 1].forEach(function (k) {
        K.seg(STONE, mg2, V(k * 2.1, -0.02, 0), V(0, 4.75, 0), 0.16, 0.1, WORN, 12);
        for (i = 1; i < 9; i++) leaf(mg2, k * 2.12 * (1 - i / 9), 4.75 * i / 9 + 0.06, 0, 0.32, k * Math.PI / 2);
        inst('gargoyle', K.mul(mg2, M(k * 3.0, 0.05, 0.12, 0, k * 0.25, 0, 1.35)));
      });
      inst('pinnacle', K.mul(mg2, M(0, 4.4, 0, 0, 0, 0, 0.7)));
    });
    A.corners.forEach(function (c) {
      turret(c.x - (c.ePrev.nx + c.eNext.nx) * 0.5, c.y - (c.ePrev.ny + c.eNext.ny) * 0.5, 1.5, f - 4.2, z1 + 2.2, 6.6, function (dx, dy) { return dx * c.ePrev.nx + dy * c.ePrev.ny > 0.05 && dx * c.eNext.nx + dy * c.eNext.ny > 0.05; });
    });
    // solid ends behind the turrets
    A.edges.forEach(function (e) {
      [0.4, e.len - 0.4].forEach(function (s) {
        if (e.open.every(function (o) { return Math.abs(o.s - s) > o.half + 0.55; })) box(onWall(e, s, f + A.height, -0.26, 'out'), 0, (z1 - f - A.height) / 2, -0.03, 1.1, z1 - f - A.height, 0.16, PALE);
      });
    });
    var r = Math.min(A.edges[0].len, A.edges[1].len) / 2 / Math.cos(Math.PI / 8);
    spire(A.cx, A.cy, z1 + 0.2, r * 0.94, 23, 8, { broken: 0.42, rows: 13 });
    // the frame of the spire: crossed beams high above the floor
    for (i = 0; i < 2; i++) {
      var b = i ? [0, 1] : [1, 0], q = 4.3;
      K.seg(STONE, new T.Matrix4(), at(A.cx - b[0] * q, A.cy - b[1] * q, z1 + 1.2), at(A.cx + b[0] * q, A.cy + b[1] * q, z1 + 1.2), 0.16, 0.16, TIMBER, 5);
    }
  }

  function outerTower(t) {
    var x = t.center[0], y = t.center[1], r = t.radius, n = 16, i, j, m = M(x, 0, -y), big = r > 3;
    var hoop = function (z, d, h, col) { stone(new T.CylinderGeometry(r + d, r + d * 0.6, h, 24, 1), K.mul(m, M(0, z, 0)), col); };
    hoop(2.4, 0.2, 0.3, WORN);
    var rows = Math.max(1, Math.round((t.top - 4) / 5));
    for (j = 0; j < rows; j++) {
      var z0 = 3.6 + j * (t.top - 4.4) / rows, h = Math.min(2.7, (t.top - 4.4) / rows - 1.9), w = big ? 0.95 : 0.62, count = big ? 8 : 5;
      if (j) hoop(z0 - 1.0, 0.14, 0.2, PALE);
      for (i = 0; i < count; i++) {
        var a = (i + (j & 1) * 0.5) * 2 * Math.PI / count, nx = Math.cos(a), ny = Math.sin(a), face = r * Math.cos(Math.PI / n) + 0.04;
        if (!clear(x + nx * (r + 0.7), y + ny * (r + 0.7), z0, z0 + h, 0.2, t)) continue;
        windowAt(K.Mface(x + nx * face, y + ny * face, z0, nx, ny), w, h, R() < 0.22);
      }
    }
    var c = Math.round(2 * Math.PI * r / 0.8);
    for (i = 0; i < c; i++) {
      var b = i * 2 * Math.PI / c, cx = Math.cos(b), cy = Math.sin(b), f = r * 0.985;
      inst('corbel', K.Mface(x + cx * f, y + cy * f, t.top + 0.1, cx, cy));
      if (!t.spire && i % 2 === 0) box(K.Mface(x + cx * (f + 0.1), y + cy * (f + 0.1), t.top + 0.1, cx, cy), 0, 0.55, 0, 0.85, 1.1, 0.42, PALE);
    }
    hoop(t.top + 0.15, 0.36, 0.22, PALE);
    if (t.spire) spire(x, y, t.top + 0.25, r + 0.4, t.spire, 12, {});
    for (i = 0; i < (big ? 4 : 3); i++) {
      var ga = (i + 0.35) * 2 * Math.PI / (big ? 4 : 3), gx = Math.cos(ga), gy = Math.sin(ga);
      if (clear(x + gx * (r + 1), y + gy * (r + 1), t.top - 1.5, t.top + 1, 0.4, t)) inst('spout', K.mul(K.Mface(x + gx * r, y + gy * r, t.top - 0.75, gx, gy), M(0, 0, 0, 0, 0, 0, 1.2)));
    }
  }

  // a many-windowed bay hung on a wall, with its own little roof
  function oriel(e, s, z) {
    var p = outOf(e, s, 1.4);
    if (!clear(p[0], p[1], z - 2, z + 6.5, 1.1, e.A)) return;
    p = outOf(e, s, 0); K.take(p[0], p[1], z - 2, z + 6.5, 1.8);
    // half a hexagon with its flat side on the wall
    var m = onWall(e, s, z, 0.02, 'out'), r = 1.5, i;
    var half = function (top, foot, h, y, col) { stone(new T.CylinderGeometry(top, foot, h, 3, 1, false, -Math.PI / 2, Math.PI), K.mul(m, M(0, y, 0)), col); };
    half(r, 0.15, 2.2, -1.1, WORN);
    half(r + 0.12, r + 0.12, 0.24, 0, PALE);
    half(r, r, 3.7, 1.95, PALE);
    for (i = -1; i <= 1; i++) windowAt(K.mul(m, K.mul(M(0, 0.85, 0, 0, i * Math.PI / 3, 0), M(0, 0, r * Math.cos(Math.PI / 6)))), 0.8, 2.4, true, true);
    half(r + 0.22, r + 0.05, 0.3, 3.9, WORN);
    var q = V(0, 0, 0).applyMatrix4(m);
    spire(q.x, -q.z, z + 4.0, r + 0.2, 2.8, 6, { rows: 4, turn: Math.atan2(-e.ny, -e.nx) - Math.PI / 2, half: true });
    inst('gargoyle', K.mul(m, M(0, -2.7, 0.25, 0.3, 0, 0, 0.9)));
  }

  // ---------- inside ----------

  // Pointed ribs across a room or a hall, springing from corbels on both walls.
  function rib(p, q, z, spring, top) {
    var w = Math.hypot(q[0] - p[0], q[1] - p[1]), dx = (q[0] - p[0]) / w, dy = (q[1] - p[1]) / w, rise = top - spring, t = w > 5 ? 0.34 : 0.2;
    if (w > 14) t = 0.6;
    w -= 0.02;
    var m = K.Mface((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, z + spring, dy, -dx), c = Math.min(0.28, t * 0.8, rise * 0.35), line = C.arch(w, rise - c, rise - c, 0, w < 5 ? 7 : 12), col = w > 5 ? WORN : DARK, f = C.shape();
    var outer = C.offset(line, c).concat([[w / 2 + c, rise], [-w / 2 - c, rise]]);
    C.face(f, outer, t / 2, 1); C.face(f, outer, -t / 2, -1);
    stone(f, m, col);
    stone(C.sweep(line, C.MOULD.rib(c, t), { caps: false }), m, PALE);
    [-1, 1].forEach(function (k) {                    // each foot stands on a carved bracket
      stone(C.turned([[0.03, -0.62], [0.09, -0.56], [0.09, -0.48], [0.05, -0.43], [0.1, -0.3], [0.17, -0.18], [0.2, -0.12], [0.2, -0.06], [0.23, -0.03], [0.23, 0]], 12), K.mul(m, M(k * (w / 2 - 0.1), 0.01, 0, 0, 0, 0, 1, 1, Math.max(1, (t + 0.16) / 0.46))), PALE);
    });
  }
  function vaults(A) {
    var path = A.a.path, i, t;
    if (path) {
      for (i = 0; i + 1 < path.length; i++) {
        var a = path[i], b = path[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / len, dy = (b[1] - a[1]) / len, hw = A.a.width / 2;
        var n = Math.max(1, Math.round((len - 2) / 2.8));
        for (t = 0; t < n; t++) {
          var s = 1 + (t + 0.5) * (len - 2) / n, x = a[0] + dx * s, y = a[1] + dy * s, near = false;
          A.edges.forEach(function (e) { e.open.forEach(function (o) { var d = K.onEdge(e, o.s); if (Math.hypot(d[0] - x, d[1] - y) < hw + o.half + 0.25 && Math.abs((d[0] - x) * dx + (d[1] - y) * dy) < o.half + 0.3) near = true; }); });
          if (!near) rib([x - dy * hw, y + dx * hw], [x + dy * hw, y - dx * hw], A.floor, 1.95, A.height);
        }
      }
      return;
    }
    if (A.poly.length !== 4 || A.parent) return;
    var e0 = A.edges[0].len >= A.edges[1].len ? A.edges[0] : A.edges[1], e2 = A.edges[(e0.i + 2) % 4], k = Math.max(2, Math.round(e0.len / 4));
    for (i = 1; i < k; i++) {
      var s0 = i * e0.len / k, spring = A.height * 0.52, bad = false, from = K.onEdge(e0, s0), to = K.onEdge(e2, e0.len - s0), skip = false;
      [[e0, s0], [e2, e0.len - s0]].forEach(function (w) { w[0].wins.forEach(function (o) { if (Math.abs(o.s - w[1]) < o.half + 0.45) skip = true; }); });
      K.AN.links.forEach(function (L) {
        if (L.covered || L.type !== 'stairs' || Math.min(L.pts[0][2], L.pts[L.pts.length - 1][2]) > A.floor + A.height || Math.max(L.pts[0][2], L.pts[L.pts.length - 1][2]) < A.floor + 1) return;
        for (var q = 0; q <= 40; q++) if (K.linkDist(L, from[0] + (to[0] - from[0]) * q / 40, from[1] + (to[1] - from[1]) * q / 40).d < L.hw + 0.35) { skip = true; return; }
      });
      A.inner.forEach(function (B) { if (B.edges.some(function (w) { return !w.free && Math.hypot(w.ax + w.dx * Math.max(0, Math.min(w.len, (from[0] - w.ax) * w.dx + (from[1] - w.ay) * w.dy)) - from[0], w.ay + w.dy * Math.max(0, Math.min(w.len, (from[0] - w.ax) * w.dx + (from[1] - w.ay) * w.dy)) - from[1]) < 0.1; })) spring = Math.max(spring, B.floor - A.floor + 2.7); });
      K.AN.shafts.forEach(function (h) {   // nor across a hole in the ceiling
        if (Math.abs(h.from - A.floor - A.height) > 0.6) return;
        for (var q = 0; q <= 40; q++) { var x = from[0] + (to[0] - from[0]) * q / 40, y = from[1] + (to[1] - from[1]) * q / 40; if (x > h.rect[0] - 0.4 && x < h.rect[2] + 0.4 && y > h.rect[1] - 0.4 && y < h.rect[3] + 0.4) skip = true; }
      });
      if (skip) continue;
      [[e0, s0], [e2, e0.len - s0]].forEach(function (w) { w[0].open.forEach(function (o) { if (Math.abs(o.s - w[1]) < o.half + 0.4) bad = true; }); });
      rib(from, to, A.floor, bad ? Math.min(A.height - 0.9, 3.75) : spring, A.height);
    }
  }

  // ---------- textures drawn in code ----------

  var DRAW = {
    // leaded glass with two lights and a rose at the top
    glass: function () {
      var W = 256, H = 640, c = K.canvas(W, H), g = c.getContext('2d'), r = K.mulberry(515), x, y;
      g.fillStyle = '#1b0d08'; g.fillRect(0, 0, W, H);
      var cols = ['#ff9a3c', '#ffb75a', '#e8641e', '#d63a1a', '#b01818', '#ffcf86', '#f08a2a'], dark = ['#5c1010', '#3a0d18', '#2b1030'];
      for (y = -1; y < 22; y++) for (x = -1; x < 9; x++) {
        var cx = x * 32 + (y & 1) * 16, cy = y * 32;
        g.fillStyle = r() < 0.16 ? dark[(r() * 3) | 0] : cols[(r() * cols.length) | 0];
        g.globalAlpha = 0.55 + r() * 0.45;
        if (r() < 0.05) g.fillStyle = '#050304';
        g.beginPath(); g.moveTo(cx, cy - 31); g.lineTo(cx + 15, cy); g.lineTo(cx, cy + 31); g.lineTo(cx - 15, cy); g.closePath(); g.fill();
      }
      g.globalAlpha = 1;
      g.strokeStyle = '#0a0605'; g.lineWidth = 15;
      g.beginPath(); g.moveTo(W / 2, H); g.lineTo(W / 2, 250); g.stroke();
      g.lineWidth = 13;
      [[0, W / 2], [W / 2, W]].forEach(function (q) { g.beginPath(); g.moveTo(q[0], 330); g.quadraticCurveTo(q[0] + 4, 240, (q[0] + q[1]) / 2, 205); g.quadraticCurveTo(q[1] - 4, 240, q[1], 330); g.stroke(); });
      g.beginPath(); g.arc(W / 2, 140, 44, 0, 7); g.stroke();
      for (x = 0; x < 4; x++) { g.beginPath(); g.arc(W / 2 + Math.cos(x * 1.5708) * 24, 140 + Math.sin(x * 1.5708) * 24, 17, 0, 7); g.lineWidth = 5; g.stroke(); }
      g.lineWidth = 6;
      for (y = 420; y < H; y += 100) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      return K.canvasTex(c, true);
    },
    // a carved band: four-lobed flowers in squares, terracotta
    frieze: function () {
      var S = 128, c = K.canvas(S, S), g = c.getContext('2d'), i;
      g.fillStyle = '#4a4644'; g.fillRect(0, 0, S, S);
      g.fillStyle = '#6a6866'; g.fillRect(0, 0, S, 12); g.fillRect(0, S - 12, S, 12); g.fillRect(0, 0, 7, S); g.fillRect(S - 7, 0, 7, S);
      g.fillStyle = '#151415';
      for (i = 0; i < 4; i++) { g.beginPath(); g.arc(64 + Math.cos(i * 1.5708) * 19, 64 + Math.sin(i * 1.5708) * 19, 19, 0, 7); g.fill(); }
      g.strokeStyle = '#7a7876'; g.lineWidth = 5;
      for (i = 0; i < 4; i++) { g.beginPath(); g.arc(64 + Math.cos(i * 1.5708) * 19, 64 + Math.sin(i * 1.5708) * 19, 19, i * 1.5708 - 1.9, i * 1.5708 + 1.9); g.stroke(); }
      g.fillStyle = '#5c5956'; g.beginPath(); g.arc(64, 64, 9, 0, 7); g.fill();
      return K.canvasTex(c, true);
    }
  };

  // ---------- putting it in the scene ----------

  // texture coordinates in metres from the position, along whichever way a face points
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
  function mesh(name, g, mat, room) { if (g.p.length) K.pieces('castle-gothic-' + name, g, mat, room); }

  function build(kit) {
    K = kit; T = kit.T; V = kit.V; M = kit.M; R = kit.mulberry(9090);
    STONE = new kit.GB(); INNER = {}; SLATE = new kit.GB(); INST = {}; paneGeo = {};
    GLASS = { lit: new kit.GB(), dim: new kit.GB(), frieze: new kit.GB(), rose: new kit.GB() };
    var AN = kit.AN;

    // the wall behind a station stays plain
    (K.layout.pickups || []).forEach(function (p) {
      if (p.rect) K.take(p.pos[0] - 0.34 * Math.cos(p.yaw * Math.PI / 180), p.pos[1] - 0.34 * Math.sin(p.yaw * Math.PI / 180), p.pos[2], p.pos[2] + 3.4, 1.8);
    });
    function front(id, ny, fn) { var A = AN.byId[id]; if (A) A.edges.forEach(function (e) { if (e.ny * ny > 0.9) fn(e, A); }); }
    // great gates: into the castle, and into the palace
    front('south_road', -1, function (e) { e.gate = true; });
    front('gate_passage', 1, function (e) { greatGate(e, e.len / 2, 4, 3.5, 8.8, 1.5); });
    front('entrance_hall', 1, function (e) { greatGate(e, e.len / 2, 4, 4, 10.4, 2.1); });
    // oriels, where no window is planned
    AN.areas.forEach(function (A) { if (A.roof && A.kind !== 'crypt' && A.floor > -1) openings(A); });
    ['red_room', 'library'].forEach(function (id) { var A = AN.byId[id]; if (A) A.edges.forEach(function (e) { if (Math.abs(e.nx) > 0.9) oriel(e, e.len / 2, A.floor + 0.4); }); });
    AN.areas.forEach(function (A) { if (A.kind === 'safe' && A.floor > -1) buttresses(A); });
    AN.areas.forEach(function (A) {
      if (A.kind === 'outside') return;
      doorways(A);
      if (A.a.arcade) towerRoom(A);
      if (A.kind === 'safe') facade(A);
      if (A.roof) within(A, function () { vaults(A); });
      if (A.floor < -1) return;
      if (A.a.roof_rise) {
        A.edges.forEach(function (e) { corbels(e, topOf(A) - 0.05); band(e, topOf(A) - 0.08, 0.26, 0.4); });
        steepRoof(A);
      } else if (A.kind === 'safe' && !A.parent) {
        A.edges.forEach(function (e) { if (e.len > 1.5) { corbels(e, topOf(A) - 0.05); parapet(e, topOf(A), 4.2); } });
      } else if (A.kind === 'alley') {
        A.edges.forEach(function (e) {
          var z = A.floor + A.height, free = freeOut(e, z - 0.1, z + 0.6, 0.2);
          stretches(e.len, 0.8, function (q) { return free(q) && e.open.every(function (o) { return Math.abs(o.s - q) > o.half + 0.2; }); }, function (s0, s1) {
            box(onWall(e, (s0 + s1) / 2, z, -e.t / 2, 'out'), 0, 0.08, 0, s1 - s0, 0.2, e.t + 0.1, WORN);
            for (var i = s0 + 2; i < s1 - 1; i += 6) inst('pinnacle', K.mul(onWall(e, i, z + 0.15, -e.t / 2, 'out'), M(0, 0, 0, 0, 0, 0, 0.5)));
          });
        });
      } else if (A.kind === 'open' && !A.a.arcade && A.height > 0.5) {
        A.edges.forEach(function (e) { walkEdge(A, e); });
      }
    });
    (kit.AN.towers || []).forEach(outerTower);

    // one of a kind
    var hall = AN.byId.throne_room, chapel = AN.byId.chapel, gate = AN.byId.portcullis_room;
    if (hall) spire(hall.cx, hall.cy, topOf(hall) + (hall.a.roof_rise || 0) - 0.6, 1.5, 11, 8, {});
    if (chapel) {
      spire(chapel.cx, chapel.cy + 3, topOf(chapel) + (chapel.a.roof_rise || 0) - 0.6, 0.9, 6.5, 8, {});
      chapel.edges.forEach(function (e) { if (e.nx > 0.9) [0.12, 0.36, 0.6, 0.86].forEach(function (f) { flyer(e, e.len * f, 6.6, [9.6]); }); });
    }
    [hall, chapel, gate].forEach(function (A) {
      if (!A || !A.a.roof_rise) return;
      var g = gableOf(A), f = 0.22, rise = g.top - g.z, s = g.sides[A === gate ? 1 : 0];
      var dx = g.ridge[1][0] - g.ridge[0][0], dy = g.ridge[1][1] - g.ridge[0][1], k = A === hall ? 0.3 : 0.28;
      var px = s[0][0] + (s[1][0] - s[0][0]) * 0.55 + dx * k, py = s[0][1] + (s[1][1] - s[0][1]) * 0.55 + dy * k;
      inst('chimney', M(px, g.z + rise * 0.55 - 0.9 + f, -py, 0, Math.atan2(dy, dx), 0, 0.95, 1.15, 0.95));
    });
    // the fallen stretches of wall, their stone with the rest
    if (window.CastleBreach) window.CastleBreach.build(K, function (A) { return A ? (INNER[A.idx] = INNER[A.idx] || new K.GB()) : STONE; });

    planar(STONE, 0.35);
    mesh('stone', STONE, kit.scanMat('carved'));
    var inner = kit.scanMat('carved', { color: [2.9, 2.6, 2.2] });   // candle light makes the same stone warmer and lighter
    Object.keys(INNER).forEach(function (k) { planar(INNER[k], 0.35); mesh('inside', INNER[k], inner, +k); });
    mesh('slate', SLATE, kit.makeSurface({ tex: 'slate', color: [0.92, 0.96, 1.12], feature: null, interior: 0, P: [0, 0, 0, 0] }));
    var glass = DRAW.glass(), basic = function (map, col) { var m = kit.basicMat({ map: map, color: col }); m.vertexColors = true; return m; };
    mesh('glass-lit', GLASS.lit, basic(glass, [1.25, 1.0, 0.82]));
    mesh('rose', GLASS.rose, basic(K.ctex('rose'), [1.2, 0.95, 0.85]));
    mesh('glass-dim', GLASS.dim, kit.propMat({ map: glass, color: [0.10, 0.075, 0.10], roughness: 0.5, vertexColors: true }));
    mesh('frieze', GLASS.frieze, kit.propMat({ map: repeat(DRAW.frieze()), roughness: 0.9, vertexColors: true }));
    // beasts: detailed models, two kinds that take turns
    ['gargoyle', 'spout'].forEach(function (name) {
      (INST[name] || []).forEach(function (m, i) { K.put(name === 'gargoyle' && i % 3 === 1 ? 'gargoyle2' : name, m, 0); });
      delete INST[name];
    });
    Object.keys(INST).forEach(function (name) {
      var g = new kit.GB(), list = INST[name];
      MAKE[name](g);
      planar(g, 0.7);
      var far = null;
      if (FAR[name]) { far = new kit.GB(); FAR[name](far); planar(far, 0.7); far = far.geo(); }
      kit.instances('castle-gothic-' + name, g.geo(), kit.scanMat('carved'), list.map(function (m) { return { m: m }; }), far, 16);
    });
  }
  function repeat(t) { t.wrapS = t.wrapT = T.RepeatWrapping; t.needsUpdate = true; return t; }

  // the open edge of a walk: corbels below, beasts and pinnacles on the parapet
  function walkEdge(A, e) {
    var z = A.floor + A.height, free = freeOut(e, A.floor - 1, z + 1.5, 0.3, 0.3), n, i, s;
    if (A.floor >= 6) corbels(e, A.floor + 0.1);
    stretches(e.len, 0.8, function (q) { var p = outOf(e, q, -e.t / 2); return clear(p[0], p[1], z + 0.05, z + 0.4, 0, A, true) && e.open.every(function (o) { return Math.abs(o.s - q) > o.half + 0.35; }); }, function (s0, s1) {
      box(onWall(e, (s0 + s1) / 2, z, -e.t / 2, 'out'), 0, 0.05, 0, s1 - s0, 0.16, e.t + 0.12, PALE);
    });
    n = Math.max(1, Math.round(e.len / 5));
    for (i = 0; i <= n; i++) {
      s = Math.min(e.len - 0.25, Math.max(0.25, i * e.len / n));
      if (!free(s) || e.open.some(function (o) { return Math.abs(o.s - s) < o.half + 0.5; })) continue;
      if (A.under !== 'open' || i === 0 || i === n) inst('pinnacle', K.mul(onWall(e, s, z + 0.1, -e.t / 2, 'out'), M(0, 0, 0, 0, 0, 0, 0.8)));
      if (i < n) {
        var g = s + e.len / n / 2;
        if (e.len > 8 && free(g) && !e.open.some(function (o) { return Math.abs(o.s - g) < o.half + 0.8; })) inst('gargoyle', K.mul(onWall(e, g, z + 0.12, A.role === 'courtyard' ? -e.t / 2 : -0.2, A.role === 'courtyard' ? 'in' : 'out'), M(0, 0, 0, 0, 0, 0, 1.1)));
      }
    }
  }

  window.CastleGothic = { build: build, planar: planar };
})();
