// The fallen stretches of wall. Where the plan has knocked a wide gap into a wall ("broken": true on a
// window or a door), the gap is dressed as a ruin and not as a doorway: courses of stone sticking out
// and missing along both jambs, a jagged edge where the wall above still hangs (over the widest gaps
// the stump of a relieving arch), rough stone on the cut faces, loose blocks at the foot on both sides.
// Plain script; gothic.js calls window.CastleBreach.build(kit, stoneFor) while it dresses the castle,
// and leaves the frames of these openings out.
//
// The gap itself is a clean rectangle in the stone: world.js digs it, and the game collides with it.
// The dressing has no collision, so it keeps out of the way of whoever walks or fights through: at most
// TOOTH metres in from each jamb and HANG down from the top, and on the floor within the walking width
// nothing higher than LOW. Where there is no floor beyond the wall (a drop), nothing lies there.
// Everything is seeded by the gap's id, so it looks the same on every load.
//
// Pure geometry; three.js only in build(). Each gap has a frame of its own: a along the wall (0 in the
// middle of the gap), z up from the gap's floor, d across the wall (0 in the middle of the wall; the
// side the plan names second lies at +d). The plan is in layout metres: x east, y north, z up.
(function (root) {
  'use strict';

  var TOOTH = 0.3, HANG = 0.4, LOW = 0.3;        // how far the dressing may reach into the gap
  var REACH = 2.6;                                // how far from the wall loose stones lie
  var IN = 0.012;                                 // what is kept back from those limits
  // linear colours: fresh breaks, the weathered face of the wall, stones that fell
  var TONE = { cut: [0.118, 0.113, 0.108], face: [0.096, 0.098, 0.103], loose: [0.088, 0.088, 0.092] };

  function world() { return (root && root.CastleWorld) || require('./world.js'); }
  function mulberry(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashStr(s) {
    var h = 2166136261;
    s = String(s);
    for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function smooth(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

  // ---------- the plan: where the gaps are, and what lies on either side ----------

  function signedArea(p) {
    var a = 0;
    for (var i = 0; i < p.length; i++) { var q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; }
    return a / 2;
  }
  function ccw(p) { p = p.map(function (v) { return [+v[0], +v[1]]; }); return signedArea(p) < 0 ? p.reverse() : p; }
  function inside(p, x, y) {
    var c = false;
    for (var i = 0, j = p.length - 1; i < p.length; j = i++) {
      var a = p[i], b = p[j];
      if (((a[1] > y) !== (b[1] > y)) && (x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0])) c = !c;
    }
    return c;
  }
  function segDist(ax, ay, bx, by, x, y) {
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-9, t = clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1);
    return { d: Math.hypot(ax + dx * t - x, ay + dy * t - y), t: t };
  }

  var SITE = null;
  function site(layout) {
    if (SITE && SITE.layout === layout) return SITE;
    var areas = [];
    (layout.areas || []).forEach(function (a) {
      var poly = a.polygon && a.polygon.length >= 3 ? a.polygon : a.path ? world().pathOutline(a.path, +a.width || 3) : null;
      if (poly) areas.push({ id: a.id, poly: ccw(poly), floor: +a.floor || 0, roof: !!a.roof });
    });
    SITE = { layout: layout, areas: areas, byId: {} };
    areas.forEach(function (A) { SITE.byId[A.id] = A; });
    return SITE;
  }
  // what one stands on at (x, y), no higher than top: an area, or the bare ground of the plateau (A null)
  function floorAt(st, x, y, top) {
    var best = null;
    st.areas.forEach(function (A) { if (A.floor <= top && (!best || A.floor > best.floor) && inside(A.poly, x, y)) best = A; });
    if (best) return { A: best, floor: best.floor };
    var pl = st.layout.plateau;
    return pl && pl.outline && top >= 0 && inside(pl.outline, x, y) ? { A: null, floor: 0 } : null;
  }
  // is this bit of floor there, with nothing standing on it? pts: places a stone covers, r: its size
  function freeOn(st, b, A, f) {
    var L = st.layout;
    function over(rect, x, y, r) { return x > rect[0] - r && x < rect[2] + r && y > rect[1] - r && y < rect[3] + r; }
    return function (pts, r) {
      return pts.every(function (p) {
        var x = p[0], y = p[1], q = floorAt(st, x, y, b.z0 + 0.3);
        if (!q || q.A !== A || Math.abs(q.floor - f) > 0.05) return false;
        if (!A && st.areas.some(function (B) { return b.ids.indexOf(B.id) < 0 && segNear(B.poly, x, y, r + 1.1); })) return false;
        if ((L.shafts || []).some(function (s) { return Math.abs(s.to - f) < 0.6 && over(s.rect, x, y, r); })) return false;
        if ((L.solids || []).some(function (s) { return s.floor < f + 1.2 && s.floor + s.height > f && over(s.rect, x, y, r); })) return false;
        if ((L.furniture || []).some(function (s) { return s.rect && s.pos[2] < f + 1.2 && s.pos[2] + s.height > f - 0.2 && over(s.rect, x, y, r + 0.1); })) return false;
        if ((L.pickups || []).some(function (s) { return Math.abs((s.pos[2] || 0) - f) < 1 && (s.rect ? over(s.rect, x, y, r + 0.2) : Math.hypot(s.pos[0] - x, s.pos[1] - y) < r + 0.9); })) return false;
        if ((L.spawns || []).some(function (s) { return Math.abs((s.pos[2] || 0) - f) < 1 && Math.hypot(s.pos[0] - x, s.pos[1] - y) < r + 0.8; })) return false;
        if ((L.towers || []).some(function (t) { return Math.hypot(t.center[0] - x, t.center[1] - y) < t.radius + r + 0.5; })) return false;
        if ((L.grapples || []).some(function (g) { return g.pos && Math.abs((g.pos[2] || 0) - f) < 1.5 && Math.hypot(g.pos[0] - x, g.pos[1] - y) < r + 0.8; })) return false;
        return !(L.links || []).some(function (k) {
          if (k.id === b.id || !k.points || k.points.length < 2) return false;
          var hw = (+k.width || 2) / 2, best = { d: 1e9, z: 0 };
          for (var i = 0; i + 1 < k.points.length; i++) {
            var a = k.points[i], c = k.points[i + 1], s = segDist(a[0], a[1], c[0], c[1], x, y);
            if (s.d < best.d) best = { d: s.d, z: (a[2] || 0) + ((c[2] || 0) - (a[2] || 0)) * s.t };
          }
          return best.d < hw + r + 0.2 && best.z > f - 1 && best.z < f + 2.6;
        });
      });
    };
  }
  function segNear(poly, x, y, r) {
    if (inside(poly, x, y)) return true;
    for (var i = 0; i < poly.length; i++) { var a = poly[i], c = poly[(i + 1) % poly.length]; if (segDist(a[0], a[1], c[0], c[1], x, y).d < r) return true; }
    return false;
  }

  // the frame of a gap and both its sides. ids: the areas the plan names on either side (or null)
  function frame(st, g) {
    var b = { id: g.id, kind: g.kind, x: g.x, y: g.y, n: g.n, u: [-g.n[1], g.n[0]], t: g.t, half: g.half, z0: g.z0, h: g.h, ids: g.ids.filter(Boolean), sides: [] };
    [0, 1].forEach(function (s) {
      var k = s ? 1 : -1, qx = b.x + b.n[0] * k * (b.t / 2 + 0.6), qy = b.y + b.n[1] * k * (b.t / 2 + 0.6);
      var A = g.ids[s] ? st.byId[g.ids[s]] : null, q = A && Math.abs(A.floor - b.z0) < 0.3 ? { A: A, floor: A.floor } : floorAt(st, qx, qy, b.z0 + 0.3);
      var S = { id: q && q.A ? q.A.id : null, roof: !!(q && q.A && q.A.roof), floor: q ? q.floor : null };
      S.drop = q ? q.floor < b.z0 - 0.5 : false;
      S.free = q ? freeOn(st, b, q.A, q.floor) : function () { return false; };
      b.sides.push(S);
    });
    return b;
  }

  // Every broken opening in the plan, as a frame (see the top of this file).
  function plan(layout) {
    var st = site(layout), out = [];
    (layout.windows || []).forEach(function (w) {
      var A = st.byId[w.area];
      if (!w.broken || !A || !(w.width > 0) || !(w.height > 0)) return;
      var e = null, i, p = A.poly;
      for (i = 0; i < p.length; i++) {
        var a = p[i], c = p[(i + 1) % p.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (l > 1e-6 && segDist(a[0], a[1], c[0], c[1], w.pos[0], w.pos[1]).d < 0.05) e = [(c[0] - a[0]) / l, (c[1] - a[1]) / l];
      }
      if (!e) return;
      var t = +w.depth || 1, n = [e[1], -e[0]];        // out of the room
      out.push(frame(st, { id: w.id, kind: 'window', x: w.pos[0] + n[0] * t / 2, y: w.pos[1] + n[1] * t / 2, n: n, t: t, half: w.width / 2, z0: A.floor + (+w.sill || 0), h: +w.height, ids: [A.id, null] }));
    });
    (layout.links || []).forEach(function (k) {
      if (!k.broken || !k.points || k.points.length < 2) return;
      var p = k.points[0], q = k.points[k.points.length - 1], dx = q[0] - p[0], dy = q[1] - p[1], t = Math.hypot(dx, dy);
      if (t < 0.05) return;
      out.push(frame(st, { id: k.id, kind: 'door', x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2, n: [dx / t, dy / t], t: t, half: (+k.width || 2) / 2, z0: +p[2] || 0, h: +k.height || 3.5, ids: [k.from, k.to] }));
    });
    return out;
  }

  // Openings that gothic.js frames as windows and doorways: not these. o: an entry of an edge's wins or open
  function framed(o) { return !(o && (o.broken || (o.link && o.link.k && o.link.k.broken))); }

  // ---------- stones ----------

  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  // a flat triangle, turned away from mid (the middle of its stone); light: darker the more it faces down
  function tri(g, a, b, c, mid, tone) {
    var n = cross(sub(b, a), sub(c, a)), l = Math.sqrt(dot(n, n));
    if (l < 1e-9) return;
    var m = [(a[0] + b[0] + c[0]) / 3 - mid[0], (a[1] + b[1] + c[1]) / 3 - mid[1], (a[2] + b[2] + c[2]) / 3 - mid[2]];
    if (dot(n, m) < 0) { var x = b; b = c; c = x; n = [-n[0], -n[1], -n[2]]; }
    n = [n[0] / l, n[1] / l, n[2] / l];
    var s = tone * (0.78 + 0.22 * n[1]);
    g.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    g.n.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    g.s.push(s, s, s);
  }
  // corner i of a stone: bit 1 towards +a, bit 2 up, bit 4 towards +d. The last item names the side,
  // so a side that lies in the wall can be left out.
  var SIDES = [[0, 4, 6, 2, 'a-'], [1, 3, 7, 5, 'a+'], [0, 1, 5, 4, 'z-'], [2, 6, 7, 3, 'z+'], [0, 2, 3, 1, 'd-'], [4, 5, 7, 6, 'd+']];
  function hexa(g, P, skip, tone) {
    var mid = [0, 0, 0], i;
    for (i = 0; i < 8; i++) { mid[0] += P[i][0] / 8; mid[1] += P[i][1] / 8; mid[2] += P[i][2] / 8; }
    SIDES.forEach(function (f) {
      if (skip && skip.indexOf(f[4]) >= 0) return;
      tri(g, P[f[0]], P[f[1]], P[f[2]], mid, tone);
      tri(g, P[f[0]], P[f[2]], P[f[3]], mid, tone);
    });
  }
  // A rough stone between a0..a1, z0..z1, d0..d1 (in the gap's frame), its corners moved about by up to
  // jit metres. o: turn (about the up axis), tilt (two angles), broken (one top corner knocked down),
  // end ([-1 or 1, metres]: the end towards -a or +a is broken off unevenly), under (metres: so is the
  // underside), skip (sides left out), fit (pulls corners back inside the limits).
  function stone(g, R, a0, a1, z0, z1, d0, d1, o) {
    o = o || {};
    var jit = o.jit === undefined ? 0.04 : o.jit, P = [], i;
    var ca = (a0 + a1) / 2, cz = (z0 + z1) / 2, cd = (d0 + d1) / 2, wa = (a1 - a0) / 2, wz = (z1 - z0) / 2, wd = (d1 - d0) / 2;
    var cy = Math.cos(o.turn || 0), sy = Math.sin(o.turn || 0), tx = (o.tilt && o.tilt[0]) || 0, tz = (o.tilt && o.tilt[1]) || 0;
    var knock = o.broken ? 2 + (R() < 0.5 ? 0 : 1) + (R() < 0.5 ? 0 : 4) : -1;
    for (i = 0; i < 8; i++) {
      var x = (i & 1 ? wa : -wa) + (R() - 0.5) * 2 * jit, y = (i & 2 ? wz : -wz) + (R() - 0.5) * 2 * jit, z = (i & 4 ? wd : -wd) + (R() - 0.5) * 2 * jit;
      if (i === knock) { y -= wz * (0.6 + R() * 0.5); x *= 0.75; z *= 0.75; }
      if (o.end && (i & 1 ? 1 : -1) === o.end[0]) { x += (R() - 0.5) * 2 * o.end[1]; y += (R() - 0.5) * o.end[1]; z += (R() - 0.5) * o.end[1]; }
      if (o.under && !(i & 2)) y += (R() - 0.5) * 2 * o.under;
      // tilt about the a axis, then the d axis, then turn about the up axis
      var y1 = y * Math.cos(tx) - z * Math.sin(tx), z1b = y * Math.sin(tx) + z * Math.cos(tx);
      var x2 = x * Math.cos(tz) - y1 * Math.sin(tz), y2 = x * Math.sin(tz) + y1 * Math.cos(tz);
      P.push([ca + x2 * cy + z1b * sy, cz + y2, cd - x2 * sy + z1b * cy]);
    }
    if (o.rest !== undefined) {         // lying on a floor: its lowest corner just under it
      var low = Math.min.apply(null, P.map(function (q) { return q[1]; }));
      P.forEach(function (q) { q[1] += o.rest - 0.02 - low; });
    }
    if (o.fit) P.forEach(o.fit);
    hexa(g, P, o.skip, o.tone === undefined ? 1 : o.tone);
    return P;
  }
  function shape() { return { p: [], n: [], s: [] }; }

  // ---------- one gap ----------

  // The dressing of gap b: parts, each {where, tone, g}: where 0 or 1 is the face (and floor) of that
  // side, 2 or 3 lies in the thickness of the wall, nearer side 0 or 1. g is in the gap's own frame.
  // lying: the big stones at the foot, as {side, a0, a1, d0, d1, z0, z1}.
  function dress(b) {
    var R = mulberry(hashStr(b.id) ^ 0x5bd1e995), H = b.h, half = b.half, t = b.t, w = t / 2;
    var parts = {}, lying = [];
    function part(where, tone) { var k = where + tone; return (parts[k] = parts[k] || { where: where, tone: tone, g: shape() }).g; }
    function wall(d) { return d < 0 ? 2 : 3; }
    // limits: corners that would reach too far into the gap are pulled back
    function jamb(k) { return function (q) { if (k * q[0] < half - TOOTH + IN) q[0] = k * (half - TOOTH + IN); }; }
    function hang(q) { if (q[1] < H - HANG + IN) q[1] = H - HANG + IN; }
    function low(f) { return function (q) { if (q[1] > f + LOW - IN) q[1] = f + LOW - IN; }; }
    var look = { top: ['stepped', 'ragged', 'sag'][Math.floor(R() * 3)], phase: R() < 0.5 ? 0 : 1, wide: half >= 4 };

    // the jambs: courses of the wall, every other one sticking out, some gone; near the top they step
    // in further, as if the courses above had been corbelled over the gap
    var courses = [];
    [-1, 1].forEach(function (k) {
      var z = 0, i = 0, list = [];
      while (z < H - 0.05) {
        var ch = Math.min(H - z, 0.36 + R() * 0.2);
        if (H - z - ch < 0.24) ch = H - z;
        var long = (i + look.phase + (k > 0 ? 1 : 0)) % 2 === 0, p = long ? 0.13 + R() * 0.17 : 0.02 + R() * 0.07;
        if (R() < 0.16) p = 0.015;
        if (z + ch > H - 0.9) p = Math.max(p, 0.1 + R() * 0.2);
        if (z < 0.4) p = Math.min(p, 0.12);
        p = Math.min(TOOTH - IN, p);
        list.push({ z: z, ch: ch, p: p, long: long });
        // across the wall: one stone, or two that stick out by different amounts
        var cuts = R() < 0.35 ? [-w, -w + t * (0.3 + R() * 0.4), w] : [-w, w];
        for (var j = 0; j + 1 < cuts.length; j++) {
          var pj = j ? clamp(p + (R() - 0.5) * 0.2, 0.015, TOOTH - IN) : p;
          var d0 = cuts[j] - (j === 0 ? R() * 0.06 : 0), d1 = cuts[j + 1] + (j === cuts.length - 2 ? R() * 0.06 : 0);
          var a0 = k > 0 ? half - pj : -half - 0.2, a1 = k > 0 ? half + 0.2 : -half + pj;
          stone(part(wall((d0 + d1) / 2), pj > 0.05 ? 'cut' : 'loose'), R, a0, a1, z + 0.006, z + ch - 0.006, d0, d1,
            { skip: [k > 0 ? 'a+' : 'a-'], fit: jamb(k), jit: 0.03, end: [-k, Math.min(0.08, pj * 0.6)], tone: 0.85 + R() * 0.3 });
        }
        z += ch; i++;
      }
      courses.push(list);
    });

    // the top: the wall above hangs on, stone by stone; how deep follows the gap's own look
    var a = -half, tops = [];
    while (a < half - 0.05) {
      var sw = Math.min(half - a, 0.5 + R() * 0.5);
      if (half - a - sw < 0.3) sw = half - a;
      var mid = a + sw / 2, edge = half - Math.abs(mid), dz;
      if (look.top === 'stepped') dz = 0.38 - 0.24 * smooth(0, Math.min(2.2, half * 0.6), edge) + (R() - 0.5) * 0.14;
      else if (look.top === 'sag') dz = 0.12 + 0.24 * smooth(0, half, edge) + (R() - 0.5) * 0.14;
      else dz = 0.08 + R() * 0.3;
      dz += (R() - 0.5) * 0.12;
      if (R() < 0.15) dz = 0.33 + R() * 0.06;          // about to fall
      else if (R() < 0.1) dz = 0.03;                    // already fallen
      dz = clamp(dz, 0.02, HANG - IN);
      tops.push({ a0: a, a1: a + sw, dz: dz });
      var two = R() < 0.5, cut = -w + t * (0.3 + R() * 0.4);
      [[-w - R() * 0.06, two ? cut : w + R() * 0.06, dz], [cut, w + R() * 0.06, clamp(dz + (R() - 0.5) * 0.2, 0.02, HANG - IN)]].forEach(function (q, j) {
        if (j && !two) return;
        stone(part(wall((q[0] + q[1]) / 2), q[2] > 0.06 ? 'cut' : 'loose'), R, a + 0.01, a + sw - 0.01, H - q[2], H + 0.2, q[0], q[1],
          { skip: ['z+'], fit: hang, jit: 0.03, under: 0.05, tone: 0.85 + R() * 0.3 });
      });
      a += sw;
    }

    // both faces: the broken facing along the edge of the gap, and over the widest gaps a relieving
    // arch whose middle has dropped out
    [0, 1].forEach(function (s) {
      var k0 = s ? 1 : -1, g = part(s, 'face'), face = k0 * w, skip = [s ? 'd-' : 'd+'];
      function out(o) { return s ? [face - 0.08, face + o] : [face - o, face + 0.08]; }
      [-1, 1].forEach(function (k, ki) {
        courses[ki].forEach(function (c) {
          if (R() < (c.long ? 0.45 : 0.7)) return;
          var len = c.long ? 0.45 + R() * 0.7 : 0.15 + R() * 0.35, dd = out(0.03 + R() * 0.07), q = Math.min(c.p, 0.1 + R() * 0.2);
          stone(g, R, k > 0 ? half - q : -half - len, k > 0 ? half + len : -half + q, c.z + 0.015, c.z + c.ch - 0.015, dd[0], dd[1],
            { skip: skip, fit: jamb(k), jit: 0.03, tone: 0.8 + R() * 0.35 });
        });
      });
      // over the gap, now and then a stone of the face, shorter or longer than the one behind it
      tops.forEach(function (q) {
        if (R() < (look.wide ? 0.75 : 0.55)) return;
        var up = 0.15 + R() * 0.3, dd = out(0.03 + R() * 0.06), dz = clamp(q.dz + (R() - 0.6) * 0.3, 0.02, HANG - IN), cut = (q.a1 - q.a0) * R() * 0.4;
        var a0 = R() < 0.5 ? q.a0 + cut : q.a0, a1 = a0 === q.a0 ? q.a1 - cut : q.a1;
        stone(g, R, a0 + 0.02, a1 - 0.02, H - dz, H + up, dd[0], dd[1], { skip: skip, fit: hang, jit: 0.03, under: 0.05, tone: 0.8 + R() * 0.35 });
      });
      if (look.wide) relieving(g, s, face, skip);
    });
    function relieving(g, s, face, skip) {
      var span = half + 0.5, rise = 0.65 + R() * 0.2, rad = (span * span + rise * rise) / (2 * rise), deep = 0.5, cz = H - 0.15 + rise - rad;
      var th = Math.asin(span / rad), n = Math.max(7, Math.round(2 * th * (rad + deep / 2) / 0.72)), gap = Math.floor(n / 2) - 1 + Math.floor(R() * 2), lost = 1 + Math.floor(R() * 2);
      var dd = s ? [face - 0.1, face + 0.07] : [face - 0.07, face + 0.1];
      for (var i = 0; i < n; i++) {
        if (i >= gap && i < gap + lost) continue;
        var slip = i === gap - 1 || i === gap + lost ? 0.05 + R() * 0.1 : 0, f0 = -th + 2 * th * i / n + 0.006 / rad, f1 = -th + 2 * th * (i + 1) / n - 0.006 / rad;
        var P = [], j;
        for (j = 0; j < 8; j++) {
          var ang = j & 1 ? f1 : f0, r = j & 2 ? rad + deep + (R() - 0.5) * 0.08 : rad, d = dd[j & 4 ? 1 : 0] + (R() - 0.5) * 0.02;
          P.push([Math.sin(ang) * r, cz + Math.cos(ang) * r - slip, d]);
        }
        hexa(g, P, skip.concat(i === 0 || i === gap + lost ? [] : ['a-'], i === n - 1 || i === gap - 1 ? [] : ['a+']), 0.85 + R() * 0.3);
      }
    }

    // loose stones at the foot, on both sides where there is a floor
    [0, 1].forEach(function (s) {
      var S = b.sides[s], k0 = s ? 1 : -1;
      if (S.floor === null || S.floor === undefined) return;
      var f = S.floor - b.z0, g = part(s, 'loose');
      function at(a, dd) { var d = k0 * (w + dd); return [b.x + b.u[0] * a + b.n[0] * d, b.y + b.u[1] * a + b.n[1] * d]; }
      // and none of it in the wall
      function off(fit) { return function (q) { if (k0 * q[2] < w + 0.01) q[2] = k0 * (w + 0.01); fit(q); }; }
      // a stone covering a0..a1 along the wall and dd0..dd1 out from it: is the floor there and free?
      function room(a0, a1, dd0, dd1) {
        var r = Math.max(a1 - a0, dd1 - dd0) / 2, am = (a0 + a1) / 2, dm = (dd0 + dd1) / 2;
        return S.free([at(am, dm), at(a0, dm), at(a1, dm), at(am, dd1), at(a0, dd1), at(a1, dd1)], Math.min(0.25, r * 0.5));
      }
      // heaps against the wall beside both jambs: the biggest blocks
      [-1, 1].forEach(function (k) {
        var n = 3 + Math.floor(R() * 3), placed = 0;
        for (var i = 0; i < n * 3 && placed < n; i++) {
          var sa = 0.4 + R() * 0.5, sd = 0.35 + R() * 0.35, sz = 0.25 + R() * 0.4;
          var from = half - TOOTH + 0.02 + R() * 1.4, a0 = k > 0 ? from : -from - sa, a1 = a0 + sa, dd0 = 0.04 + R() * (placed ? 0.7 : 0.15), dd1 = dd0 + sd;
          if (!room(a0, a1, dd0, dd1)) continue;
          var d0 = k0 * (w + dd0), d1 = k0 * (w + dd1);
          var P = stone(g, R, a0, a1, f, f + sz, Math.min(d0, d1), Math.max(d0, d1), { rest: f, turn: (R() - 0.5) * 0.5, tilt: [(R() - 0.5) * 0.3, (R() - 0.5) * 0.3], jit: 0.06, broken: R() < 0.6, fit: off(jamb(k)), tone: 0.75 + R() * 0.35 });
          lying.push(box(s, P));
          placed++;
          // a smaller one fallen on top of it, or leaning on the wall
          var ta = sa * (0.45 + R() * 0.3), ts = (a0 + a1) / 2 + (R() - 0.5) * sa * 0.4, top = Math.max.apply(null, P.map(function (q) { return q[1]; })), th = Math.min(0.15 + R() * 0.2, f + 0.9 - top);
          if (R() < 0.55 && th > 0.1) {
            stone(g, R, ts - ta / 2, ts + ta / 2, top, top + th, d0 + k0 * 0.05, d0 + k0 * (0.05 + sd * 0.7), { rest: top - 0.04, turn: (R() - 0.5) * 0.8, tilt: [(R() - 0.5) * 0.5, (R() - 0.5) * 0.5], jit: 0.05, broken: true, fit: off(jamb(k)), tone: 0.75 + R() * 0.35 });
          }
        }
      });
      // in the walking width only low stuff: chips, and flat stones that fell from the face
      var m = Math.round((4 + R() * 4) * clamp(half / 2.5, 0.8, 1.3)), wide = half - TOOTH - 0.1;
      for (var i = 0, tries = 0; i < m && tries < m * 4; tries++) {
        var flat = R() < 0.25, ca = (R() * 2 - 1) * wide, cdd = 0.06 + Math.pow(R(), 1.6) * (REACH - 0.3);
        if (R() < 0.4) ca = (ca < 0 ? -1 : 1) * (wide - R() * 1.2);          // most of it fell near the jambs
        var sa = flat ? 0.4 + R() * 0.4 : 0.16 + R() * 0.26, sd = flat ? 0.3 + R() * 0.3 : 0.14 + R() * 0.22, sz = flat ? 0.08 + R() * 0.06 : 0.08 + R() * 0.16;
        var a0 = clamp(ca - sa / 2, -wide, wide - sa), a1 = a0 + sa;
        if (!room(a0, a1, cdd, cdd + sd)) continue;
        var e0 = k0 * (w + cdd), e1 = k0 * (w + cdd + sd);
        stone(g, R, a0, a1, f, f + sz, Math.min(e0, e1), Math.max(e0, e1), { rest: f, turn: (R() - 0.5) * 2.5, tilt: [(R() - 0.5) * (flat ? 0.25 : 0.6), (R() - 0.5) * (flat ? 0.25 : 0.6)], jit: flat ? 0.04 : 0.05, broken: !flat, fit: off(low(f)), skip: ['z-'], tone: 0.7 + R() * 0.4 });
        i++;
      }
    });
    // a few chips on the floor of the gap itself, where there is one
    if (b.sides.some(function (S) { return !S.drop && S.floor !== null && Math.abs(S.floor - b.z0) < 0.3; })) {
      var nc = 2 + Math.floor(R() * 3);
      for (var c = 0; c < nc; c++) {
        var ca2 = (R() * 2 - 1) * (half - TOOTH - 0.3), cd2 = (R() * 2 - 1) * (w - 0.2), sz2 = 0.12 + R() * 0.2;
        stone(part(wall(cd2), 'loose'), R, ca2 - sz2 / 2, ca2 + sz2 / 2, 0, 0.05 + R() * 0.08, cd2 - sz2 / 2, cd2 + sz2 / 2, { rest: 0, turn: R() * 3, tilt: [(R() - 0.5) * 0.5, (R() - 0.5) * 0.5], jit: 0.03, broken: true, fit: low(0), tone: 0.7 + R() * 0.4 });
      }
    }
    var list = Object.keys(parts).sort().map(function (k) { return parts[k]; });
    return { parts: list, lying: lying, look: look, tris: list.reduce(function (n, q) { return n + q.g.p.length / 9; }, 0) };
  }
  function box(side, P) {
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    P.forEach(function (q) { for (var k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); } });
    return { side: side, a0: lo[0], a1: hi[0], z0: lo[1], z1: hi[1], d0: lo[2], d1: hi[2] };
  }

  // from the gap's frame to three.js (x, z, -y of the layout)
  function toWorld(b, g) {
    var out = { p: new Array(g.p.length), n: new Array(g.n.length), s: g.s.slice() }, ux = b.u[0], uy = b.u[1], nx = b.n[0], ny = b.n[1];
    for (var i = 0; i < g.p.length; i += 3) {
      var a = g.p[i], z = g.p[i + 1], d = g.p[i + 2];
      out.p[i] = b.x + ux * a + nx * d; out.p[i + 1] = b.z0 + z; out.p[i + 2] = -(b.y + uy * a + ny * d);
      a = g.n[i]; z = g.n[i + 1]; d = g.n[i + 2];
      out.n[i] = ux * a + nx * d; out.n[i + 1] = z; out.n[i + 2] = -(uy * a + ny * d);
    }
    return out;
  }

  // ---------- in the scene ----------

  // kit: what look.js hands to gothic.js. stoneFor(A): where carved stone goes that is seen from area A
  // (the stone of a closed room is lit by the room; null: out in the open).
  function build(kit, stoneFor) {
    var AN = kit.AN, I = new kit.T.Matrix4();
    plan(kit.layout).forEach(function (b) {
      // what gothic.js has put against the walls (buttresses, gates) is in the way as well; the gap's own hole is not
      function mine(h) {
        var x = h.x - b.x, y = h.y - b.y;
        return Math.abs(h.half - b.half) < 0.02 && Math.abs(x * b.u[0] + y * b.u[1]) < 0.1 && Math.abs(x * b.n[0] + y * b.n[1]) < b.t / 2 + 1.1;
      }
      b.sides.forEach(function (S) {
        var free = S.free;
        S.free = function (pts, r) {
          return free(pts, r) && !pts.some(function (p) {
            return (AN.holes || []).some(function (h) {
              return !mine(h) && S.floor + 1 > h.z0 && S.floor < h.z1 && Math.abs(p[0] - h.x) + Math.abs(p[1] - h.y) < r + h.half + 0.35 && Math.min(Math.abs(p[0] - h.x), Math.abs(p[1] - h.y)) < 1.3;
            });
          });
        };
      });
      var out = dress(b), A = b.sides.map(function (S) { return S.id ? AN.byId[S.id] || null : null; });
      out.parts.forEach(function (q) {
        var room = A[q.where % 2];
        stoneFor(room && room.roof ? room : null).add(toWorld(b, q.g), I, TONE[q.tone]);
      });
      // the big stones keep later props away; the wall beside a broken window stays bare
      out.lying.forEach(function (q) {
        var c = [[q.a0, q.d0], [q.a1, q.d0], [q.a0, q.d1], [q.a1, q.d1]].map(function (p) { return [b.x + b.u[0] * p[0] + b.n[0] * p[1], b.y + b.u[1] * p[0] + b.n[1] * p[1]]; });
        var xs = c.map(function (p) { return p[0]; }), ys = c.map(function (p) { return p[1]; });
        AN.standing.push({ rect: [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)], floor: b.z0 + q.z0, height: q.z1 - q.z0 });
      });
      AN.areas.forEach(function (B) {
        B.edges.forEach(function (e) {
          e.wins.forEach(function (o) {
            var px = e.ax + e.dx * o.s, py = e.ay + e.dy * o.s;
            if (o.broken && Math.abs((px - b.x) * b.u[0] + (py - b.y) * b.u[1]) < 0.1 && Math.abs(o.half - b.half) < 0.02) {
              kit.claim(e, o.s - o.half - 1.6, o.s + o.half + 1.6, 'in'); kit.claim(e, o.s - o.half - 1.6, o.s + o.half + 1.6, 'out');
            }
          });
        });
      });
    });
  }

  var api = { TOOTH: TOOTH, HANG: HANG, LOW: LOW, REACH: REACH, plan: plan, dress: dress, framed: framed, toWorld: toWorld, build: build };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.CastleBreach = api;
})(typeof window !== 'undefined' ? window : null);
