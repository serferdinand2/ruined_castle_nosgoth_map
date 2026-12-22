// Stone-carving tools for the castle preview: mouldings that follow an arch or a wall, turned
// columns, blocks with worn edges, leaves. Pure geometry, no three.js: every shape comes back as
// {p, n, s}, flat lists for separate triangles: places, normals and how light each corner is (the
// hollows of a moulding are dark, because the preview has no shadows).
//
// A moulding is a list of [out, up] points. "Out" is away from the opening of an arch (or up, along a
// wall), "up" is out of the wall. It starts at the opening and ends at the outer edge.
(function (root) {
  'use strict';

  var CREASE = Math.cos(50 * Math.PI / 180);   // flatter than this: rounded, sharper: an edge

  function shape() { return { p: [], n: [], s: [] }; }
  function unit(v) { var l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + (v[2] || 0) * (v[2] || 0)) || 1; return v.map(function (c) { return c / l; }); }
  function add(g, a, na, sa, b, nb, sb, c, nc, sc) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    var x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = x * x + y * y + z * z;
    if (l < 1e-18) return;
    if (x * (na[0] + nb[0] + nc[0]) + y * (na[1] + nb[1] + nc[1]) + z * (na[2] + nb[2] + nc[2]) < 0) { var t = b; b = c; c = t; t = nb; nb = nc; nc = t; t = sb; sb = sc; sc = t; }
    g.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    g.n.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]);
    g.s.push(sa, sb, sc);
  }
  function quad(g, a, b, c, d, na, nb, nc, nd, sa, sb, sc, sd) { add(g, a, na, sa, b, nb, sb, c, nc, sc); add(g, a, na, sa, c, nc, sc, d, nd, sd); }
  function join(list) {
    var g = shape();
    list.forEach(function (q) { ['p', 'n', 's'].forEach(function (k) { for (var i = 0; i < q[k].length; i++) g[k].push(q[k][i]); }); });
    return g;
  }
  // move, turn (around y, then x) and scale a shape
  function place(g, x, y, z, ry, rx, size) {
    var cy = Math.cos(ry || 0), sy = Math.sin(ry || 0), cx = Math.cos(rx || 0), sx = Math.sin(rx || 0), k = size === undefined ? 1 : size, out = { p: [], n: [], s: g.s.slice() };
    function turn(a, i, f, to, ox, oy, oz) {
      var X = a[i], Y = a[i + 1] * cx - a[i + 2] * sx, Z = a[i + 1] * sx + a[i + 2] * cx;
      to.push((X * cy + Z * sy) * f + ox, Y * f + oy, (Z * cy - X * sy) * f + oz);
    }
    for (var i = 0; i < g.p.length; i += 3) { turn(g.p, i, k, out.p, x, y, z); turn(g.n, i, 1, out.n, 0, 0, 0); }
    return out;
  }

  // Fewer triangles, for the game: mouldings keep their strong points only, round things have fewer sides,
  // blocks have sharp edges.
  var FEW = false;
  function fewer(on) { FEW = on; LEAF = BUD = FLOWER = null; }
  // which points of a line matter: none of the others lies further than `near` from the line that's left
  function strong(line, near) {
    var keep = [0, line.length - 1];
    (function look(a, b) {
      var far = near, at = -1, dx = line[b][0] - line[a][0], dy = line[b][1] - line[a][1], l = Math.sqrt(dx * dx + dy * dy);
      for (var i = a + 1; i < b; i++) {
        var x = line[i][0] - line[a][0], y = line[i][1] - line[a][1], d = l < 1e-9 ? Math.sqrt(x * x + y * y) : Math.abs(x * dy - y * dx) / l;
        if (d > far) { far = d; at = i; }
      }
      if (at >= 0) { keep.push(at); look(a, at); look(at, b); }
    })(0, line.length - 1);
    return keep.sort(function (a, b) { return a - b; });
  }
  function plain(prof, share) {
    if (!FEW || prof.length < 4) return prof;
    if (!prof.plain) {
      var all = light(prof), span = function (k) { var v = prof.map(function (q) { return q[k]; }); return Math.max.apply(null, v) - Math.min.apply(null, v); };
      var keep = strong(prof, share * Math.min(span(0), span(1)));
      prof.plain = keep.map(function (i) { return prof[i]; });
      prof.plain.light = keep.map(function (i) { return all[i]; });
    }
    return prof.plain;
  }

  // for every stretch of a line its left side; at every point the mitre and the rounded normals
  function frames(path, closed) {
    var n = path.length, m = closed ? n : n - 1, seg = [], at = [], i;
    for (i = 0; i < m; i++) { var a = path[i], b = path[(i + 1) % n]; seg.push(unit([a[1] - b[1], b[0] - a[0]])); }
    for (i = 0; i < n; i++) {
      var p = closed ? seg[(i + m - 1) % m] : seg[Math.max(0, i - 1)], q = seg[closed ? i : Math.min(m - 1, i)], mid = unit([p[0] + q[0], p[1] + q[1]]), dot = p[0] * q[0] + p[1] * q[1];
      var k = 1 / Math.max(0.35, mid[0] * p[0] + mid[1] * p[1]);
      at.push({ mitre: [mid[0] * k, mid[1] * k], before: dot > CREASE ? mid : p, after: dot > CREASE ? mid : q });
    }
    return { count: m, at: at };
  }
  // how much of the sky each point of a moulding sees
  function light(prof) {
    if (prof.light) return prof.light;
    var f = frames(prof, false).at, big = 0;
    prof.forEach(function (p) { big = Math.max(big, Math.abs(p[0] - prof[0][0]), Math.abs(p[1] - prof[0][1])); });
    prof.light = prof.map(function (p, i) {
      var n = unit([f[i].before[0] + f[i].after[0], f[i].before[1] + f[i].after[1]]), open = 0, all = 0;
      for (var k = -4; k <= 4; k++) {
        var a = k * 0.33, c = Math.cos(a), s = Math.sin(a), d = [n[0] * c - n[1] * s, n[0] * s + n[1] * c], hit = 0;
        for (var j = 0; j + 1 < prof.length; j++) {
          var q = prof[j], e = [prof[j + 1][0] - q[0], prof[j + 1][1] - q[1]], det = e[0] * d[1] - e[1] * d[0];
          if (Math.abs(det) < 1e-12) continue;
          var ox = p[0] + n[0] * big * 0.004 - q[0], oy = p[1] + n[1] * big * 0.004 - q[1], u = (ox * d[1] - oy * d[0]) / det, t = (ox * e[1] - oy * e[0]) / det;
          if (u >= 0 && u <= 1 && t > 1e-6 && t < big * 1.5) { hit = 1; break; }
        }
        all += c; if (!hit) open += c;
      }
      return Math.pow(open / all, 1.3) * 0.75 + 0.25;
    });
    return prof.light;
  }
  // a flat outline cut into triangles
  function fill(poly) {
    var left = poly.map(function (_, i) { return i; }), out = [], area = 0, i, guard = 0;
    for (i = 0; i < poly.length; i++) { var a = poly[i], b = poly[(i + 1) % poly.length]; area += a[0] * b[1] - b[0] * a[1]; }
    if (area < 0) left.reverse();
    function cross(a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }
    i = 0;
    while (left.length > 3 && guard++ < 20000) {
      var n = left.length, p = left[(i + n - 1) % n], q = left[i % n], r = left[(i + 1) % n], A = poly[p], B = poly[q], D = poly[r], turn = cross(A, B, D);
      var ear = turn > -1e-12 && !left.some(function (v) { return v !== p && v !== q && v !== r && turn > 1e-12 && cross(A, B, poly[v]) > 1e-12 && cross(B, D, poly[v]) > 1e-12 && cross(D, A, poly[v]) > 1e-12; });
      if (ear) { if (turn > 1e-12) out.push([p, q, r]); left.splice(i % n, 1); i = Math.max(0, i % n - 1); } else i = (i + 1) % n;
    }
    if (left.length === 3) out.push(left.slice());
    return out;
  }
  // a flat face at height z, facing up (dir 1) or down (-1)
  function face(g, poly, z, dir, shade) {
    var n = [0, 0, dir], s = shade === undefined ? 1 : shade;
    fill(poly).forEach(function (t) { var q = t.map(function (i) { return [poly[i][0], poly[i][1], z]; }); add(g, q[0], n, s, q[1], n, s, q[2], n, s); });
  }

  // a moulding drawn along a line in the xy plane, which keeps its opening on the right
  function sweep(path, prof, o) {
    o = o || {}; prof = plain(prof, 0.2);
    var g = shape(), F = frames(path, o.closed), G = frames(prof, false), S = light(prof), n = path.length, m = prof.length - 1, i, j;
    function pt(i, j) { var a = path[i], k = F.at[i].mitre, q = prof[j]; return [a[0] + k[0] * q[0], a[1] + k[1] * q[0], q[1]]; }
    function nm(f, h) { return unit([f[0] * h[0], f[1] * h[0], h[1]]); }
    for (i = 0; i < F.count; i++) {
      var e = (i + 1) % n, f0 = F.at[i].after, f1 = F.at[e].before;
      for (j = 0; j < m; j++) {
        var h0 = G.at[j].after, h1 = G.at[j + 1].before;
        quad(g, pt(i, j), pt(e, j), pt(e, j + 1), pt(i, j + 1), nm(f0, h0), nm(f1, h0), nm(f1, h1), nm(f0, h1), S[j], S[j], S[j + 1], S[j + 1]);
      }
    }
    if (!o.closed && o.caps !== false) {
      var tri = fill(prof);
      [[0, -1], [n - 1, 1]].forEach(function (q) {
        var s = F.at[q[0]][q[1] < 0 ? 'after' : 'before'], d = [s[1] * q[1], -s[0] * q[1], 0];
        tri.forEach(function (t) { add(g, pt(q[0], t[0]), d, 0.9, pt(q[0], t[1]), d, 0.9, pt(q[0], t[2]), d, 0.9); });
      });
    }
    return g;
  }
  // a line moved outwards by d
  function offset(path, d, closed) { var f = frames(path, closed); return path.map(function (p, i) { var k = f.at[i].mitre; return [p[0] + k[0] * d, p[1] + k[1] * d]; }); }

  // turned on a lathe: prof is [radius, height] from the bottom up. flat: a prism with that many sides
  function turned(prof, sides, flat) {
    prof = plain(prof, 0.2); if (FEW && !flat) sides = Math.max(5, Math.round(sides * 0.5));
    var g = shape(), G = frames(prof.map(function (q) { return [-q[0], q[1]]; }), false), L = light(prof.map(function (q) { return [-q[0], q[1]]; })), i, j;
    for (i = 0; i < sides; i++) {
      var a = (i + 0.5) * 2 * Math.PI / sides, b = (i + 1.5) * 2 * Math.PI / sides, c = (a + b) / 2;
      for (j = 0; j + 1 < prof.length; j++) {
        var h0 = G.at[j].after, h1 = G.at[j + 1].before;
        var pt = function (t, q) { return [Math.sin(t) * q[0], q[1], Math.cos(t) * q[0]]; }, nm = function (t, h) { return unit([-Math.sin(t) * h[0], h[1], -Math.cos(t) * h[0]]); };
        var ta = flat ? c : a, tb = flat ? c : b;
        quad(g, pt(a, prof[j]), pt(b, prof[j]), pt(b, prof[j + 1]), pt(a, prof[j + 1]), nm(ta, h0), nm(tb, h0), nm(tb, h1), nm(ta, h1), L[j], L[j], L[j + 1], L[j + 1]);
      }
    }
    return g;
  }

  // a box whose edges have worn round
  function block(w, h, d, worn) {
    var g = shape(), H = [w / 2, h / 2, d / 2], c = worn === undefined ? Math.max(0.004, Math.min(0.03, Math.min(w, h, d) * 0.14)) : worn, I = H.map(function (v) { return v - c; }), a, s, t, r;
    function corner(k, sx, sy, sz) { var q = [sx * I[0], sy * I[1], sz * I[2]]; q[k] = [sx, sy, sz][k] * H[k]; return q; }
    function nor(k, v) { var n = [0, 0, 0]; n[k] = v; return n; }
    var S = [-1, 1];
    if (FEW) { c = 0; I = H; }
    for (a = 0; a < 3; a++) {
      var b = (a + 1) % 3, e = (a + 2) % 3;
      for (s = 0; s < 2; s++) {
        var q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (v) { var x = [0, 0, 0]; x[a] = S[s]; x[b] = v[0]; x[e] = v[1]; return corner(a, x[0], x[1], x[2]); }), n = nor(a, S[s]);
        quad(g, q[0], q[1], q[2], q[3], n, n, n, n, 1, 1, 1, 1);
        for (t = 0; t < 2 && c; t++) {       // the edge between this side and the next one round
          var y0 = [0, 0, 0], y1; y0[a] = S[s]; y0[b] = S[t]; y0[e] = -1; y1 = y0.slice(); y1[e] = 1;
          var m = nor(b, S[t]);
          quad(g, corner(a, y0[0], y0[1], y0[2]), corner(a, y1[0], y1[1], y1[2]), corner(b, y1[0], y1[1], y1[2]), corner(b, y0[0], y0[1], y0[2]), n, n, m, m, 1, 1, 1, 1);
        }
      }
    }
    for (a = 0; a < 2 && c; a++) for (s = 0; s < 2; s++) for (r = 0; r < 2; r++) {
      add(g, corner(0, S[a], S[s], S[r]), nor(0, S[a]), 1, corner(1, S[a], S[s], S[r]), nor(1, S[s]), 1, corner(2, S[a], S[s], S[r]), nor(2, S[r]), 1);
    }
    return g;
  }

  // a round, tapering limb along points in space; wide: how much wider than deep it is
  function tube(pts, radii, sides, wide) {
    var g = shape(), rings = [], i, k, up = null;
    wide = wide || 1;
    if (FEW) {                                        // every second ring, and the ends
      var ends = function (_, i, a) { return i % 2 === 0 || i === a.length - 1; };
      pts = pts.filter(ends); radii = radii.filter(ends); sides = Math.max(3, Math.round(sides * 0.5));
    }
    pts.forEach(function (p, i) {
      var a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], t = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      if (!up) up = Math.abs(t[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
      var d = up[0] * t[0] + up[1] * t[1] + up[2] * t[2], x = unit([up[0] - t[0] * d, up[1] - t[1] * d, up[2] - t[2] * d]), y = [t[1] * x[2] - t[2] * x[1], t[2] * x[0] - t[0] * x[2], t[0] * x[1] - t[1] * x[0]], ring = [];
      up = x;
      for (k = 0; k < sides; k++) {
        var w = k * 2 * Math.PI / sides, c = Math.cos(w), s = Math.sin(w), r = radii[i];
        ring.push({ p: [0, 1, 2].map(function (v) { return p[v] + (x[v] * c * wide + y[v] * s) * r; }), n: unit([0, 1, 2].map(function (v) { return x[v] * c / wide + y[v] * s; })) });
      }
      rings.push({ ring: ring, p: p, t: t });
    });
    for (i = 0; i + 1 < rings.length; i++) for (k = 0; k < sides; k++) {
      var A = rings[i].ring[k], B = rings[i].ring[(k + 1) % sides], C = rings[i + 1].ring[(k + 1) % sides], D = rings[i + 1].ring[k];
      quad(g, A.p, B.p, C.p, D.p, A.n, B.n, C.n, D.n, 1, 1, 1, 1);
    }
    [rings[0], rings[rings.length - 1]].forEach(function (q, e) {
      var n = q.t.map(function (v) { return e ? v : -v; });
      for (k = 0; k < sides; k++) add(g, q.p, n, 1, q.ring[k].p, n, 1, q.ring[(k + 1) % sides].p, n, 1);
    });
    return g;
  }

  // ---------- lines ----------

  // A pointed arch standing on y = 0: up the left post, over the point, down the right post. A flat one
  // still rises straight from its posts. from: height where the line starts (the springing: no posts)
  function arch(w, h, rise, from, n) {
    var out = [], hs = h - rise, i, t, half = w / 2;
    n = n || 12; from = from || 0; if (FEW) n = Math.max(3, Math.round(n * 0.34));
    if (hs - from > 1e-6) out.push([-half, from]);
    if (rise >= half) {                               // two circles
      var r = (half * half + rise * rise) / w, a = Math.asin(Math.min(1, rise / r));
      for (i = 0; i <= n; i++) { t = a * i / n; out.push([-half + r - r * Math.cos(t), hs + r * Math.sin(t)]); }
    } else {                                          // two ovals that meet just before they are level
      var wide = half * 1.16, end = Math.acos(1 - half / wide), top = Math.sin(end);
      for (i = 0; i <= n; i++) { t = end * Math.pow(i / n, 1 + 0.5 * Math.min(1, half / rise - 1)); out.push([-half + wide * (1 - Math.cos(t)), hs + rise * Math.sin(t) / top]); }
    }
    out[out.length - 1] = [0, h];
    for (i = out.length - 2; i >= 0; i--) out.push([-out[i][0], out[i][1]]);
    return out;
  }
  function circle(r, n, x, y) { var out = []; if (FEW) n = Math.max(8, Math.round(n / 2)); for (var i = 0; i < n; i++) { var a = -i * 2 * Math.PI / n; out.push([(x || 0) + Math.cos(a) * r, (y || 0) + Math.sin(a) * r]); } return out; }
  // what an arch leaves of the rectangle above its springing: from the wall (z0) forward, the underside rounded
  function spandrels(w, h, rise, depth, z0) {
    var g = shape(), line = arch(w, h, rise, h - rise), mid = (line.length - 1) / 2, left = line.slice(0, mid + 1).concat([[-w / 2, h]]), right = left.map(function (p) { return [-p[0], p[1]]; });
    [left, right].forEach(function (q) { face(g, q, z0 + depth, 1); face(g, q, z0, -1); });
    return join([g, sweep(line, [[0, z0], [0, z0 + depth]], { caps: false })]);
  }

  // ---------- mouldings ----------

  function roll(prof, cx, cz, r, from, to, n) { for (var i = 0; i <= n; i++) { var a = (from + (to - from) * i / n) * Math.PI / 180; prof.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); } }
  function hollow(prof, a, b, n, steep) {            // a quarter hollow from a to b; steep: starts steep, ends flat
    for (var i = 0; i <= n; i++) { var t = i / n * Math.PI / 2, s = Math.sin(t), c = 1 - Math.cos(t); prof.push([a[0] + (b[0] - a[0]) * (steep ? c : s), a[1] + (b[1] - a[1]) * (steep ? s : c)]); }
  }
  var KEEP = {};
  function drawn(name, draw) {                        // drawn in a unit square, stretched to width and depth, made once
    return function (t, d) {
      var key = name + t.toFixed(3) + 'x' + d.toFixed(3);
      if (!KEEP[key]) {
        var p = []; draw(p);
        KEEP[key] = p.map(function (q) { return [q[0] * t, q[1] * d]; }).filter(function (q, i, a) { return !i || Math.abs(q[0] - a[i - 1][0]) + Math.abs(q[1] - a[i - 1][1]) > 1e-7; });
      }
      return KEEP[key];
    };
  }
  var MOULD = {
    // around a window: a slope and one roll
    frame: drawn('frame', function (p) { p.push([0, 0], [0, 0.38], [0.36, 0.7]); roll(p, 0.66, 0.68, 0.3, 170, 10, 3); p.push([1, 0.55], [1, 0]); }),
    // one of several arches inside each other: a roll between two hollows
    order: drawn('order', function (p) { p.push([0, 0], [0, 0.5]); hollow(p, [0.04, 0.55], [0.3, 0.72], 2, true); roll(p, 0.52, 0.78, 0.22, 190, -10, 4); hollow(p, [0.76, 0.72], [0.94, 0.62], 2); p.push([1, 0.62], [1, 0]); }),
    // the raised rim that keeps rain off
    hood: drawn('hood', function (p) { p.push([0, 0], [0, 0.4]); hollow(p, [0.05, 0.42], [0.4, 0.86], 2); roll(p, 0.62, 0.78, 0.22, 150, 0, 3); p.push([1, 0.4], [1, 0]); }),
    // the whole band around a door: roll, deep hollow, step, outer roll
    archivolt: drawn('archivolt', function (p) {
      p.push([0, 0], [0, 0.34]); roll(p, 0.15, 0.4, 0.15, 180, 0, 4); p.push([0.31, 0.3]); hollow(p, [0.33, 0.3], [0.56, 0.68], 3); p.push([0.62, 0.68], [0.62, 0.78]); roll(p, 0.79, 0.82, 0.17, 180, 0, 4); p.push([1, 0.72], [1, 0]);
    }),
    // along a wall, from below: a hollow, a step, a roll, and a top that sheds water
    ledge: drawn('ledge', function (p) { p.push([0, 0], [0, 0.2]); hollow(p, [0.04, 0.22], [0.42, 0.7], 4, false); p.push([0.46, 0.7], [0.46, 0.82]); roll(p, 0.66, 0.82, 0.18, -180 + 360, 60, 5); p.push([1, 0.5], [1.12, 0]); }),
    sill: drawn('sill', function (p) { p.push([0, 0], [0, 0.45]); hollow(p, [0.05, 0.5], [0.4, 0.82], 3); p.push([0.42, 0.95], [0.5, 1], [0.8, 1], [0.88, 0.96], [1.1, 0]); }),
    // a thin bar in a window, the line in its middle
    bar: drawn('bar', function (p) { p.push([-0.5, 0], [-0.5, 0.35], [-0.16, 1], [0.16, 1], [0.5, 0.35], [0.5, 0]); }),
    // under a vault: centred on z = 0, its sides start at [1, +-1]
    rib: drawn('rib', function (p) { p.push([1, -0.5]); hollow(p, [0.92, -0.5], [0.34, -0.24], 3, true); p.push([0.28, -0.24]); roll(p, 0.2, 0, 0.2, -120, -240, 4); p.push([0.28, 0.24]); hollow(p, [0.34, 0.24], [0.92, 0.5], 3); p.push([1, 0.5]); }),
    // a slim column, r thick and h high, with a foot and a head of its own, on a square plinth's top
    shaft: function (r, h) {
      var key = 'shaft' + r.toFixed(3) + 'x' + h.toFixed(3);
      if (KEEP[key]) return KEEP[key];
      var p = [[r * 1.95, 0], [r * 1.95, r * 0.5]], q = [];
      roll(q, r * 1.6, r * 0.85, r * 0.36, -40, 100, 3); roll(q, r * 1.25, r * 1.65, r * 0.26, -50, 90, 2);
      p = p.concat(q, [[r, r * 2.1], [r, h - r * 4.4]]);
      q = []; roll(q, r * 1.02, h - r * 4.1, r * 0.26, -60, 70, 2);
      p = p.concat(q, [[r * 1.04, h - r * 3.7], [r * 1.14, h - r * 2.8], [r * 1.4, h - r * 1.9], [r * 1.86, h - r * 1.2], [r * 1.98, h - r * 1.0], [r * 1.8, h - r * 0.7], [r * 2.1, h - r * 0.5], [r * 2.1, h]]);
      return (KEEP[key] = p);
    }
  };

  // ---------- leaves ----------

  var LEAF = null, BUD = null, FLOWER = null;
  // a curled leaf climbing an edge: foot at the origin, growing up and forward (+z), about 1 high
  function crocket() {
    if (LEAF) return LEAF;
    var body = tube([[0, -0.1, -0.1], [0, 0.12, 0.28], FEW ? [0, 0.5, 0.73] : [0, 0.4, 0.6], [0, 0.72, 0.78], FEW ? [0, 1.08, 0.66] : [0, 1.0, 0.72], [0, 1.1, 0.5], [0, 1.02, 0.32]], [0.16, 0.2, FEW ? 0.28 : 0.24, 0.26, 0.22, 0.15, 0.05], 6, 1.45);
    var side = [-1, 1].map(function (k) { return tube([[0, 0.1, 0.2], [k * 0.26, 0.34, 0.46], [k * 0.46, 0.56, 0.5], [k * 0.5, 0.66, 0.36]], [0.09, 0.14, 0.13, 0.03], 4, 1.2); });
    BUD = body;
    return (LEAF = join([body].concat(side)));
  }
  // the flower on top of a gable or a door: foot at the origin, about 1 high
  function fleuron() {
    if (FLOWER) return FLOWER;
    crocket();
    var parts = [turned([[0.17, -0.06], [0.15, 0.05], [0.09, 0.16], [0.085, 0.3], [0.17, 0.35], [0.17, 0.4], [0.09, 0.45], [0.08, 0.62], [0.13, 0.72], [0.17, 0.82], [0.13, 0.93], [0.04, 1.02], [0, 1.04]], 8)];
    for (var i = 0; i < 4; i++) parts.push(place(BUD, Math.sin(i * Math.PI / 2) * 0.05, 0.42, Math.cos(i * Math.PI / 2) * 0.05, i * Math.PI / 2, 0, 0.34));
    return (FLOWER = join(parts));
  }

  var api = { fewer: fewer, shape: shape, join: join, place: place, face: face, sweep: sweep, offset: offset, turned: turned, block: block, tube: tube, arch: arch, circle: circle, spandrels: spandrels, roll: roll, hollow: hollow, MOULD: MOULD, crocket: crocket, fleuron: fleuron };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root && root.location && /[?&]few=1/.test(root.location.search)) fewer(true);      // castle.html?few=1 shows what the game gets
  if (root) root.CastleCarve = api;
})(typeof window !== 'undefined' ? window : null);
