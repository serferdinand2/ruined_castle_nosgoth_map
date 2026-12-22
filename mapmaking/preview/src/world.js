// Walking model of the castle preview: floor pieces, wall segments and how the
// player moves among them. No three.js and no DOM here, so it also runs under
// node (module.exports) as well as in the page (window.CastleWorld).
//
// Units are metres; x = east, y = north, z = up; the ground is z = 0.
(function (root) {
  'use strict';

  var PLAYER = {
    radius: 0.4, height: 1.8, eye: 1.7, stepUp: 0.5, stepDown: 0.5,
    walk: 5, run: 8, vampireWalk: 6.5, vampireRun: 10, vampireAir: 10,
    fly: 12, flyRun: 30, flyUp: 8, flyUpRun: 20,
    gravity: 20, jump: 6, vampireJump: 10, climb: 4, maxFall: 50
  };
  var Mass = typeof module !== 'undefined' && module.exports ? require('./mass.js') : root.CastleMass;
  var WALL = 1;            // thickness of a wall
  var PARAPET = 0.5;       // thickness of a low wall
  var RAIL_T = 0.25;       // thickness of a rail
  var SLAB = 0.5;          // thickness of roofs, link floors and open-under slabs
  var RAIL = 1;            // height of the rail on uncovered links
  var LINK_HEIGHT = 3.5;   // default clear height of a link
  var TOL = 0.05;          // a floor piece holds you up this far past its edge
  var CELL = 4;            // grid cell size for looking up walls and pieces
  var PIER = 0.5;          // width of an arcade pier
  var BAY = 2;             // distance between arcade piers
  var ARCH_HEAD = 1;       // solid band above the arches of an arcade
  var SUB = 0.15;          // longest move in one sub-step (well under the radius)
  var GRAPPLE_RANGE = 30;  // how far the Scout's hook reaches
  var GRAPPLE_SPEED = 18;  // and how fast it pulls

  // ---------- plain geometry ----------

  function signedArea(poly) {
    var s = 0;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      s += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
    }
    return s / 2;
  }

  function insidePoly(poly, x, y) {
    var hit = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  }

  function segDist2(px, py, ax, ay, bx, by) {
    var ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey;
    var t = l2 > 0 ? ((px - ax) * ex + (py - ay) * ey) / l2 : 0;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    var dx = px - ax - ex * t, dy = py - ay - ey * t;
    return dx * dx + dy * dy;
  }

  function edgeDist(poly, x, y) {
    var best = Infinity;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var d = segDist2(x, y, poly[j][0], poly[j][1], poly[i][0], poly[i][1]);
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  function round6(v) { return Math.round(v * 1e6) / 1e6; }

  // A strip `width` wide along a centre line, cut into one quad per segment with
  // mitre corners. Each quad knows its corners (sl, sr = start left/right,
  // el, er = end left/right) and how to find the share s (0..1) of the way
  // from its start edge to its end edge, so a sloped quad meets its neighbours
  // without a step.
  function strip(points, width) {
    var n = points.length - 1, half = width / 2;
    var dirs = [], norms = [], lens = [], i;
    for (i = 0; i < n; i++) {
      var dx = points[i + 1][0] - points[i][0], dy = points[i + 1][1] - points[i][1];
      var len = Math.sqrt(dx * dx + dy * dy) || 1e-9;
      dirs.push([dx / len, dy / len]);
      norms.push([-dy / len, dx / len]);
      lens.push(len);
    }
    var mitre = [], jl = [], jr = [];
    for (i = 1; i < n; i++) {
      var mx = norms[i - 1][0] + norms[i][0], my = norms[i - 1][1] + norms[i][1];
      var ml = Math.sqrt(mx * mx + my * my);
      if (ml < 1e-6) { mx = norms[i][0]; my = norms[i][1]; ml = 1; }
      mx /= ml; my /= ml;
      var c = Math.max(0.25, mx * norms[i][0] + my * norms[i][1]);
      var k = half / c, px = points[i][0], py = points[i][1];
      mitre[i] = [mx, my];
      jl[i] = [px + mx * k, py + my * k];
      jr[i] = [px - mx * k, py - my * k];
    }
    var segs = [];
    for (i = 0; i < n; i++) {
      var a = points[i], b = points[i + 1], d = dirs[i], nm = norms[i];
      var k0 = 0, k1 = 0, m;
      if (i > 0) { m = mitre[i]; k0 = (m[0] * d[0] + m[1] * d[1]) / (m[0] * nm[0] + m[1] * nm[1]); }
      if (i < n - 1) { m = mitre[i + 1]; k1 = (m[0] * d[0] + m[1] * d[1]) / (m[0] * nm[0] + m[1] * nm[1]); }
      segs.push({
        ax: a[0], ay: a[1], za: a[2] || 0, bx: b[0], by: b[1], zb: b[2] || 0,
        dx: d[0], dy: d[1], nx: nm[0], ny: nm[1], len: lens[i], k0: k0, k1: k1,
        sl: i === 0 ? [a[0] + nm[0] * half, a[1] + nm[1] * half] : jl[i],
        sr: i === 0 ? [a[0] - nm[0] * half, a[1] - nm[1] * half] : jr[i],
        el: i === n - 1 ? [b[0] + nm[0] * half, b[1] + nm[1] * half] : jl[i + 1],
        er: i === n - 1 ? [b[0] - nm[0] * half, b[1] - nm[1] * half] : jr[i + 1]
      });
    }
    return segs;
  }

  // Share of the way (0..1) from a strip quad's start edge to its end edge.
  function segS(seg, x, y) {
    var rx = x - seg.ax, ry = y - seg.ay;
    var u = rx * seg.dx + ry * seg.dy, w = rx * seg.nx + ry * seg.ny;
    var den = seg.len + (seg.k1 - seg.k0) * w;
    if (den < 1e-6) den = 1e-6;
    var s = (u - seg.k0 * w) / den;
    return s < 0 ? 0 : s > 1 ? 1 : s;
  }

  // Outline of a hall or alley: mitre corners, flat ends, counter-clockwise.
  function pathOutline(path, width) {
    var segs = strip(path, width);
    var right = [segs[0].sr], left = [segs[0].sl];
    for (var i = 0; i < segs.length; i++) { right.push(segs[i].er); left.push(segs[i].el); }
    var poly = right.concat(left.reverse()).map(function (p) { return [round6(p[0]), round6(p[1])]; });
    if (signedArea(poly) < 0) poly.reverse();
    return poly;
  }

  // ---------- building the world ----------
  //
  // The castle is one solid mass (mass.js): every area and covered link puts stone
  // around itself, then all rooms, doors, stairwells and windows are cut out. So a
  // wall is as thick as the stone between two spaces. Slopes (ramps, steep roofs)
  // and round towers are added as pieces of their own.

  function linkHeight(link) { return link.height != null ? link.height : LINK_HEIGHT; }
  function isCovered(link) { return link.covered != null ? !!link.covered : link.type === 'door'; }

  function bbox(obj, xs, ys) {
    obj.minx = Math.min.apply(null, xs); obj.maxx = Math.max.apply(null, xs);
    obj.miny = Math.min.apply(null, ys); obj.maxy = Math.max.apply(null, ys);
  }

  // A floor piece: a polygon seen from above with a top that is flat (z) or
  // follows a strip quad (seg, plus off). It is solid from top - thick to top.
  function addPiece(world, poly, role, z, seg, off, thick, area, link) {
    var pc = {
      poly: poly, role: role, z: z, seg: seg || null, off: off || 0, thick: thick,
      area: area || null, link: link || null, mark: 0, rect: false
    };
    bbox(pc, poly.map(function (p) { return p[0]; }), poly.map(function (p) { return p[1]; }));
    world.pieces.push(pc);
    return pc;
  }

  function pieceTop(pc, x, y) {
    if (!pc.seg) return pc.z;
    return pc.seg.za + segS(pc.seg, x, y) * (pc.seg.zb - pc.seg.za) + pc.off;
  }

  // One face of a wall: a vertical strip above the segment a-b, from lo to hi
  // (which may differ at the two ends, for stairs). side = 1 when the open side
  // is along (nx, ny), -1 when it is the other one.
  function addWall(world, ax, ay, bx, by, alo, ahi, blo, bhi, climb, role, area, link, u0, side) {
    if (ahi - alo < 1e-6 && bhi - blo < 1e-6) return null;
    var ex = bx - ax, ey = by - ay, len = Math.sqrt(ex * ex + ey * ey);
    if (len < 1e-6) return null;
    var w = {
      ax: ax, ay: ay, bx: bx, by: by, alo: alo, ahi: ahi, blo: blo, bhi: bhi,
      ex: ex, ey: ey, len: len, len2: len * len, nx: -ey / len, ny: ex / len,
      climb: !!climb, role: role, area: area || null, link: link || null, u0: u0 || 0, side: side || 1, mark: 0
    };
    bbox(w, [ax, bx], [ay, by]);
    world.walls.push(w);
    return w;
  }

  // Where the piers of an arcade stand along an edge: [from, to] along it. Holes
  // are doorways [from, to]: they stay free and get a pier on each side.
  function arcadePiers(len, holes) {
    var n = Math.max(1, Math.round((len - PIER) / BAY)), step = (len - PIER) / n, out = [], i;
    for (i = 0; i <= n; i++) out.push([i * step, i * step + PIER]);
    (holes || []).forEach(function (h) {
      var jambs = [[h[0] - PIER, h[0]], [h[1], h[1] + PIER]];
      out = out.filter(function (p) {
        if (p[0] < 1e-6 || p[1] > len - 1e-6) return p[1] <= h[0] + 1e-6 || p[0] >= h[1] - 1e-6;
        return p[1] < h[0] - PIER - 0.9 || p[0] > h[1] + PIER + 0.9;
      });
      jambs.forEach(function (j) { if (j[0] >= PIER && j[1] <= len - PIER) out.push(j); });
    });
    return out.sort(function (a, b) { return a[0] - b[0]; });
  }

  // A steep roof: two slopes meeting in a ridge along the rectangle's long side,
  // and a triangular wall at each end. Returns what the look needs to dress it.
  function gable(poly, z, rise) {
    var d01 = Math.hypot(poly[1][0] - poly[0][0], poly[1][1] - poly[0][1]);
    var d12 = Math.hypot(poly[2][0] - poly[1][0], poly[2][1] - poly[1][1]);
    var p = d01 >= d12 ? poly : [poly[1], poly[2], poly[3], poly[0]];
    var mid = function (a, b) { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
    var r0 = mid(p[3], p[0]), r1 = mid(p[1], p[2]), m = mid(r0, r1);
    return { eaves: p, ridge: [r0, r1], mid: m, z: z, top: z + rise, length: Math.max(d01, d12), span: Math.min(d01, d12),
      sides: [[mid(p[0], p[1]), m], [mid(p[2], p[3]), m]] };
  }

  // Thickness of the wall around an area.
  function wallOf(area) { return area.height > 1.5 || area.roof ? WALL : area.height > 0 ? PARAPET : 0; }

  // A polygon with square corners, cut into rectangles [x0, y0, x1, y1].
  function rectsOf(poly, id) {
    var i, n = poly.length, xs = [], ys = [], out = [];
    for (i = 0; i < n; i++) {
      var q = poly[(i + 1) % n];
      if (Math.abs(q[0] - poly[i][0]) > 1e-6 && Math.abs(q[1] - poly[i][1]) > 1e-6) throw new Error(id + ': every side must run along x or y');
      xs.push(poly[i][0]); ys.push(poly[i][1]);
    }
    var sorted = function (l) { return l.sort(function (a, b) { return a - b; }).filter(function (v, k) { return !k || v - l[k - 1] > 1e-6; }); };
    xs = sorted(xs); ys = sorted(ys);
    for (var r = 0; r + 1 < ys.length; r++) {
      var open = null;
      for (var c = 0; c + 1 < xs.length; c++) {
        if (insidePoly(poly, (xs[c] + xs[c + 1]) / 2, (ys[r] + ys[r + 1]) / 2)) {
          if (open) open[2] = xs[c + 1]; else out.push(open = [xs[c], ys[r], xs[c + 1], ys[r + 1]]);
        } else open = null;
      }
    }
    return out;
  }

  // The footprint of a strip quad between the shares s0 and s1 of its length.
  function sliceBox(seg, s0, s1) {
    var xs = [], ys = [];
    [s0, s1].forEach(function (s) {
      [[seg.sl, seg.el], [seg.sr, seg.er]].forEach(function (e) {
        xs.push(e[0][0] + (e[1][0] - e[0][0]) * s); ys.push(e[0][1] + (e[1][1] - e[0][1]) * s);
      });
    });
    return [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)];
  }

  // The spaces a link needs: one box for a level stretch, a row of them for a slope.
  function linkBoxes(link, segs) {
    var out = [];
    segs.forEach(function (seg, si) {
      var dz = seg.zb - seg.za, n = Math.abs(dz) < 1e-6 ? 1 : Math.max(1, Math.ceil(Math.abs(dz) / 0.75));
      for (var i = 0; i < n; i++) {
        var z0 = seg.za + dz * i / n, z1 = seg.za + dz * (i + 1) / n;
        out.push({ r: sliceBox(seg, i / n, (i + 1) / n), lo: Math.min(z0, z1), hi: Math.max(z0, z1), flat: Math.abs(dz) < 1e-6,
          seg: seg, s0: i / n, s1: (i + 1) / n, first: si === 0 && i === 0, last: si === segs.length - 1 && i === n - 1 });
      }
    });
    return out;
  }

  function onEdgeOf(area, x, y) { return edgeDist(area.polygon, x, y) < 0.05; }

  function buildMass(world) {
    var mass = Mass.create(), items = [null, { earth: true, id: 'earth' }], EARTH = 1;
    var idOf = {};
    function item(kind, obj) { items.push({ kind: kind, obj: obj }); return items.length - 1; }
    world.areaList.forEach(function (a) { idOf['a' + a.id] = item('area', a); a.rects = rectsOf(a.polygon, a.id); });
    world.linkList.forEach(function (l) { idOf['l' + l.id] = item('link', l); });
    world.solids.forEach(function (s) { idOf['s' + s.id] = item('solid', s); });
    var A = function (a) { return idOf['a' + a.id]; }, K = function (l) { return idOf['l' + l.id]; };
    world.items = items;
    world.mass = mass;

    // the ground
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, low = 0;
    world.areaList.forEach(function (a) {
      a.polygon.forEach(function (p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
      low = Math.min(low, a.floor);
    });
    world.linkList.forEach(function (l) {
      l.points.forEach(function (p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); low = Math.min(low, p[2]); });
    });
    world.towers.forEach(function (t) { x0 = Math.min(x0, t.center[0] - t.radius); x1 = Math.max(x1, t.center[0] + t.radius); y0 = Math.min(y0, t.center[1] - t.radius); y1 = Math.max(y1, t.center[1] + t.radius); });
    if (!(x0 < x1)) { x0 = y0 = -1; x1 = y1 = 1; }
    world.bounds = { x0: x0 - 6, y0: y0 - 6, x1: x1 + 6, y1: y1 + 6, low: low };
    mass.fill([x0 - 6, y0 - 6, low - 1, x1 + 6, y1 + 6, 0], EARTH);

    // stone around every space: yards first, then links, then rooms, so a room's wall wins
    var shells = world.areaList.filter(function (a) { return !a.within && a.kind !== 'outside' && (a.floor > 0 || a.height > 0) && !(a.floor < 0 && a.roof); });
    function shell(a) {
      var t = wallOf(a), base = a.under === 'open' ? a.floor - SLAB : Math.min(0, a.floor), top = a.floor + a.height + (a.roof ? SLAB : 0);
      a.rects.forEach(function (r) { mass.fill([r[0] - t, r[1] - t, base, r[2] + t, r[3] + t, top], A(a)); });
    }
    shells.filter(function (a) { return !a.roof; }).sort(function (a, b) { return a.floor - b.floor; }).forEach(shell);
    var boxes = {};
    world.linkList.forEach(function (l) {
      var b = boxes[l.id] = linkBoxes(l, world.linkSegs[l.id]);
      if (!l.covered) return;
      b.forEach(function (q) {
        if (q.hi + l.height < 0) return;
        var d = q.seg, r = q.r, along = Math.abs(d.dx) > 0.5 ? 0 : 1, g = [r[0] - WALL, r[1] - WALL, r[2] + WALL, r[3] + WALL];
        var fwd = along === 0 ? d.dx > 0 : d.dy > 0;
        if (q.first) g[fwd ? along : along + 2] = r[fwd ? along : along + 2];   // nothing sticks out past its two ends
        if (q.last) g[fwd ? along + 2 : along] = r[fwd ? along + 2 : along];
        mass.fill([g[0], g[1], l.under === 'open' ? q.lo - SLAB : Math.min(0, q.lo), g[2], g[3], q.hi + l.height + SLAB], K(l));
      });
    });
    shells.filter(function (a) { return a.roof; }).sort(function (a, b) { return a.floor - b.floor; }).forEach(shell);

    // cut out the spaces
    world.areaList.forEach(function (a) {
      if (a.within || !(a.height > 0)) return;
      a.rects.forEach(function (r) { mass.carve([r[0], r[1], a.floor, r[2], r[3], a.floor + a.height], A(a)); });
    });
    world.areaList.forEach(function (a) {   // galleries: a slab inside a tall room
      if (!a.within) return;
      a.rects.forEach(function (r) {
        mass.fill([r[0], r[1], a.floor - SLAB, r[2], r[3], a.floor], A(a));
        mass.carve([r[0], r[1], a.floor, r[2], r[3], a.floor + a.height], A(a));
      });
    });
    var rails = [];
    world.linkList.forEach(function (l) {
      var id = K(l), upper = null, F = -Infinity, ends = [[l.from, l.points[0]], [l.to, l.points[l.points.length - 1]]];
      ends.forEach(function (e) { if (e[1][2] > F) { F = e[1][2]; upper = [world.areas[e[0]], e[1]]; } });
      var low = ends[0][1][2] <= ends[1][1][2] ? ends[0] : ends[1], at = world.areas[low[0]];
      // what a solid staircase stands on: the floor it starts from, or the ground when it starts outside
      l.base = !l.covered && at && !onEdgeOf(at, low[1][0], low[1][1]) ? low[1][2] : Math.min(0, low[1][2]);
      l.through = l.type === 'stairs' && !l.covered && !!upper[0] && !onEdgeOf(upper[0], upper[1][0], upper[1][1]);   // it comes up inside its upper area
      l.top = F;
      boxes[l.id].forEach(function (q) {
        var hi = q.hi + l.height, r = q.r;
        if (l.through && hi > F - holeDepth(F)) hi = Math.max(hi, F);
        mass.dig([r[0], r[1], q.lo, r[2], r[3], hi], id);
      });
      // level stretches in the open get a slab (or stone down to the ground) and rails
      if (!l.covered) {
        boxes[l.id].forEach(function (q) {
          if (!q.flat || q.lo < 0.01) return;
          mass.fill([q.r[0], q.r[1], l.type === 'stairs' && l.under === 'solid' && l.base < q.lo - SLAB ? l.base : q.lo - SLAB, q.r[2], q.r[3], q.lo], id);
          [[q.seg.sl, q.seg.el, 1], [q.seg.sr, q.seg.er, -1]].forEach(function (e) { rails.push({ a: e[0], b: e[1], n: [q.seg.nx * e[2], q.seg.ny * e[2]], z: q.lo, id: id }); });
        });
      }
      if (l.through) holeRails(l, boxes[l.id], F, id, rails);
    });
    // what lies right under a slope shows no faces of its own: the slope covers it
    world.linkList.forEach(function (l) {
      boxes[l.id].forEach(function (q) {
        var r = q.r;
        if (q.flat) return;
        if (l.covered) {
          if (l.under === 'open') mass.fill([r[0], r[1], q.lo - SLAB, r[2], r[3], q.lo], K(l));
          mass.harden([r[0], r[1], l.under === 'open' ? q.lo - SLAB + 0.1 : Math.max(l.base, q.lo - 0.8), r[2], r[3], q.lo], Mass.HIDDEN);
        } else if (l.under === 'solid') mass.fill([r[0], r[1], l.base, r[2], r[3], q.lo], Mass.HIDDEN);
      });
    });
    world.windows.forEach(function (w) {
      var a = world.areas[w.area], at = windowBox(a, w);
      mass.dig(at, A(a));
    });
    world.shafts.forEach(function (s) {
      mass.dig([s.rect[0], s.rect[1], s.from, s.rect[2], s.rect[3], s.to], 0);
      var t = 0.5, r = s.rect, h = s.rim == null ? RAIL : s.rim;
      if (h > 0) {
        mass.fill([r[0] - t, r[1] - t, s.to, r[2] + t, r[1], s.to + h], EARTH); mass.fill([r[0] - t, r[3], s.to, r[2] + t, r[3] + t, s.to + h], EARTH);
        mass.fill([r[0] - t, r[1], s.to, r[0], r[3], s.to + h], EARTH); mass.fill([r[2], r[1], s.to, r[2] + t, r[3], s.to + h], EARTH);
      }
    });
    // rails of galleries, with gaps where links arrive
    world.areaList.forEach(function (a) {
      if (!a.within) return;
      var parent = world.areas[a.within], n = a.polygon.length;
      for (var i = 0; i < n; i++) {
        var p = a.polygon[i], q = a.polygon[(i + 1) % n], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (edgeDist(parent.polygon, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2) < 0.05) continue;
        var ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len, from = 0;
        var pt = function (d) { return [p[0] + ux * d, p[1] + uy * d]; };
        openingsOn(world, a, p, ux, uy, len).concat([[len, len]]).forEach(function (h) {
          if (h[0] - from > 0.05) rails.push({ a: pt(from), b: pt(h[0]), n: [-uy, ux], z: a.floor, id: A(a) });
          from = h[1];
        });
      }
    });
    rails.forEach(function (r) {
      var xs = [r.a[0], r.b[0], r.a[0] + r.n[0] * RAIL_T, r.b[0] + r.n[0] * RAIL_T], ys = [r.a[1], r.b[1], r.a[1] + r.n[1] * RAIL_T, r.b[1] + r.n[1] * RAIL_T];
      mass.fill([Math.min.apply(null, xs), Math.min.apply(null, ys), r.z, Math.max.apply(null, xs), Math.max.apply(null, ys), r.z + RAIL], r.id);
    });
    // the open arches of a tower room
    world.areaList.forEach(function (a) {
      if (!(a.arcade > a.height)) return;
      var n = a.polygon.length, top = a.floor + a.arcade, t = wallOf(a) || PARAPET;
      for (var i = 0; i < n; i++) {
        var p = a.polygon[i], q = a.polygon[(i + 1) % n], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        var ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len;
        var put = function (d0, d1, lo, hi) {
          var xs = [p[0] + ux * d0, p[0] + ux * d1 + uy * t], ys = [p[1] + uy * d0, p[1] + uy * d1 - ux * t];
          mass.fill([Math.min(xs[0], xs[1]), Math.min(ys[0], ys[1]), lo, Math.max(xs[0], xs[1]), Math.max(ys[0], ys[1]), hi], A(a));
        };
        arcadePiers(len, openingsOn(world, a, p, ux, uy, len)).forEach(function (s) { put(s[0] < 1e-6 ? -t : s[0], s[1], a.floor + a.height, top - ARCH_HEAD); });
        put(-t, len, top - ARCH_HEAD, top);
      }
    });
    world.solids.forEach(function (s) { mass.fill([s.rect[0], s.rect[1], s.floor, s.rect[2], s.rect[3], s.floor + s.height], idOf['s' + s.id]); });
    // name the air just over open floors, so floor and walls know whose they are
    world.areaList.forEach(function (a) {
      if (a.roof) return;
      a.rects.forEach(function (r) { mass.tag([r[0], r[1], a.floor, r[2], r[3], a.floor + Math.max(a.height, 2.6)], A(a)); });
    });
  }

  // Openings [from, to] that links make along the edge that starts at p.
  function openingsOn(world, area, p, ux, uy, len) {
    var out = [];
    (world.ends[area.id] || []).forEach(function (e) {
      var rx = e.x - p[0], ry = e.y - p[1], along = rx * ux + ry * uy;
      if (Math.abs(rx * uy - ry * ux) > 0.05 || along < 0 || along > len) return;
      out.push([Math.max(0, along - e.link.width / 2), Math.min(len, along + e.link.width / 2)]);
    });
    return out.sort(function (a, b) { return a[0] - b[0]; });
  }

  // The hole of a window: from the area's edge out through its wall.
  function windowBox(area, w) {
    var n = area.polygon.length, best = null, bd = 0.1;
    for (var i = 0; i < n; i++) {
      var p = area.polygon[i], q = area.polygon[(i + 1) % n], d = Math.sqrt(segDist2(w.pos[0], w.pos[1], p[0], p[1], q[0], q[1]));
      if (d < bd) { bd = d; best = [p, q]; }
    }
    if (!best) throw new Error((w.id || 'window') + ': is not on an edge of ' + area.id);
    var len = Math.hypot(best[1][0] - best[0][0], best[1][1] - best[0][1]), ux = (best[1][0] - best[0][0]) / len, uy = (best[1][1] - best[0][1]) / len;
    var t = w.depth || WALL, h = w.width / 2, z = area.floor + w.sill;
    var xs = [w.pos[0] - ux * h, w.pos[0] + ux * h + uy * t], ys = [w.pos[1] - uy * h, w.pos[1] + uy * h - ux * t];
    return [Math.min(xs[0], xs[1]), Math.min(ys[0], ys[1]), z, Math.max(xs[0], xs[1]), Math.max(ys[0], ys[1]), z + w.height];
  }

  // A stairwell that ends this close under the upper floor is opened all the way.
  function holeDepth(F) { return F > 0 ? 2 * SLAB + 0.01 : SLAB; }

  // Rails around the hole a staircase makes in the floor it comes up through.
  function holeRails(link, boxes, F, id, rails) {
    var hole = boxes.filter(function (q) { return q.hi + link.height > F - holeDepth(F) && q.lo < F - 1e-6; });
    if (!hole.length) return;
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    hole.forEach(function (q) { x0 = Math.min(x0, q.r[0]); y0 = Math.min(y0, q.r[1]); x1 = Math.max(x1, q.r[2]); y1 = Math.max(y1, q.r[3]); });
    var seg = hole[0].seg, up = seg.zb > seg.za ? 1 : -1, d = [seg.dx * up, seg.dy * up];   // the way up
    if (Math.abs(d[0]) > 0.5) {
      rails.push({ a: [x0, y0], b: [x1, y0], n: [0, -1], z: F, id: id }, { a: [x0, y1], b: [x1, y1], n: [0, 1], z: F, id: id });
      var bx = d[0] > 0 ? x0 : x1;
      rails.push({ a: [bx, y0 - RAIL_T], b: [bx, y1 + RAIL_T], n: [-d[0], 0], z: F, id: id });
    } else {
      rails.push({ a: [x0, y0], b: [x0, y1], n: [-1, 0], z: F, id: id }, { a: [x1, y0], b: [x1, y1], n: [1, 0], z: F, id: id });
      var by = d[1] > 0 ? y0 : y1;
      rails.push({ a: [x0 - RAIL_T, by], b: [x1 + RAIL_T, by], n: [0, -d[1]], z: F, id: id });
    }
  }

  // Turn the faces of the mass into walls and floor pieces that know what they are.
  function readFaces(world) {
    var items = world.items, f = world.mass.faces();
    function roofed(it) { return it && it.kind === 'area' && (it.obj.roof || it.obj.within); }
    // the outside of the block of earth everything is cut from: buried, or hidden by the cliff
    var B = world.bounds;
    function buried(q, lo, hi) { return items[q.owner].earth && !q.room && (q.at === lo || q.at === hi); }
    function wallFace(q, alongX) {
      var rm = items[q.room], ow = items[q.owner], role, it = ow, climb = true;
      if (roofed(rm)) { role = 'wall'; it = rm; climb = rm.obj.climbable; }
      else if (rm && rm.kind === 'link' && (rm.obj.covered || ow.earth)) { role = 'linkwall'; it = rm; climb = false; }
      else if (rm && rm.kind === 'link' && ow.kind === 'area' && rm.obj.type === 'stairs' && world.areas[rm.obj.from].roof) { role = 'linkwall'; it = rm; climb = ow.obj.climbable; }   // the sides of a stair opening in a ceiling
      else if (ow.earth) { role = 'under'; it = rm || null; }
      else if (ow.kind === 'solid') role = 'solid';
      else if (ow.kind === 'link') role = 'linkslab';
      else { role = !ow.obj.roof && rm === ow ? 'wall' : 'under'; climb = ow.obj.climbable; }
      var w = alongX ? addWall(world, q.a, q.at, q.b, q.at, q.c, q.d, q.c, q.d, climb, role, null, null, q.a, q.dir)
        : addWall(world, q.at, q.a, q.at, q.b, q.c, q.d, q.c, q.d, climb, role, null, null, q.a, -q.dir);
      if (!w) return;
      claim(w, it);
      if (ow.kind === 'solid') w.body = ow.obj;   // indoors it counts as the room's wall, but it is this thing's side
    }
    function claim(o, it) {
      if (!it) return;
      if (it.kind === 'area') o.area = it.obj; else if (it.kind === 'link') o.link = it.obj; else if (it.kind === 'solid') o.solid = it.obj;
    }
    f.x.forEach(function (q) { if (!buried(q, B.x0, B.x1)) wallFace(q, false); });
    f.y.forEach(function (q) { if (!buried(q, B.y0, B.y1)) wallFace(q, true); });
    function flat(q, role, it) {
      var pc = addPiece(world, [[q.a, q.c], [q.b, q.c], [q.b, q.d], [q.a, q.d]], role, q.at, null, 0, q.thick, null, null);
      pc.rect = true;
      claim(pc, it);
      if (roofed(items[q.room])) pc.indoors = items[q.room].obj;   // the top of something inside a room
      return pc;
    }
    f.up.forEach(function (q) {
      var rm = items[q.room], ow = items[q.owner];
      if (rm && rm.kind === 'area' && Math.abs(rm.obj.floor - q.at) < 1e-4 && (ow.kind !== 'solid')) return flat(q, 'floor', rm);
      if (rm && rm.kind === 'link' && ow.kind !== 'solid') return flat(q, 'linkfloor', rm);
      if (ow.earth) return flat(q, 'ground', null);
      if (ow.kind === 'solid') return flat(q, 'solid', ow);
      if (ow.kind === 'link') return flat(q, 'linktop', ow);
      return flat(q, ow.obj.roof ? 'roof' : 'walltop', ow);
    });
    f.core.forEach(function (q) { flat(q, 'core', null); });
    world.soffits = f.down.filter(function (q) { return !buried(q, B.low - 1); }).map(function (q) {
      var rm = items[q.room], ow = items[q.owner], o = { poly: [[q.a, q.c], [q.b, q.c], [q.b, q.d], [q.a, q.d]], z: q.at, role: 'under' };
      if (roofed(rm)) { o.role = 'ceiling'; claim(o, rm); } else if (rm && rm.kind === 'link' && rm.obj.covered) { o.role = 'ceiling'; claim(o, rm); } else claim(o, ow.earth ? rm : ow);
      return o;
    });
  }

  function roofParts(world, area) {
    if (!(area.roof && area.roof_rise > 0)) return;
    var r = area.rects[0], z = area.floor + area.height + SLAB;
    if (area.rects.length !== 1) throw new Error(area.id + ': a steep roof needs a rectangle');
    // The roof stands on the inner side of the walls, so their top is a ledge a metre wide all round: a vampire who climbs
    // the wall has somewhere to arrive. With the roof out to the outer face no wall under a steep roof could be climbed.
    var g = gable([[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], z, area.roof_rise);
    g.sides.forEach(function (s) {
      var seg = strip([[s[0][0], s[0][1], g.z], [s[1][0], s[1][1], g.top]], g.length)[0];
      addPiece(world, [seg.sr, seg.er, seg.el, seg.sl], 'gable', g.z, seg, 0, SLAB, area, null);
    });
    [[g.eaves[3], g.ridge[0]], [g.ridge[0], g.eaves[0]], [g.eaves[1], g.ridge[1]], [g.ridge[1], g.eaves[2]]].forEach(function (e, i) {
      var up = i % 2 === 0;   // from an eave up to the ridge, or down again
      addWall(world, e[0][0], e[0][1], e[1][0], e[1][1], g.z, up ? g.z : g.top, g.z, up ? g.top : g.z,
        area.climbable, 'gablewall', area, null, up ? 0 : g.span / 2, -1);
    });
  }

  function ringOf(center, radius, n) {
    var out = [];
    for (var i = 0; i < n; i++) {
      var a = (i + 0.5) * 2 * Math.PI / n;
      out.push([center[0] + Math.cos(a) * radius, center[1] + Math.sin(a) * radius]);
    }
    return out;
  }

  // A solid tower outside the rooms. It stands in for an area (kind 'tower'), so
  // the drawing and the on-screen name work the same way.
  function towerParts(world, t) {
    var item = { id: t.id, name: t.name, kind: 'tower', floor: t.top, height: 0, roof: false, climbable: false,
      polygon: ringOf(t.center, t.radius, 16) };
    addPiece(world, item.polygon, 'tower', t.top, null, 0, t.top, item, null);
    item.polygon.forEach(function (a, i) {
      var b = item.polygon[(i + 1) % 16], u = i * 2 * t.radius * Math.sin(Math.PI / 16);
      addWall(world, a[0], a[1], b[0], b[1], 0, t.top, 0, t.top, false, 'under', item, null, u, -1);
    });
  }

  // Furniture: a box to bump into, hide behind and stand on. Its model is drawn elsewhere.
  function furnitureParts(world, f) {
    var r = f.rect, z0 = f.pos[2], z1 = z0 + f.height, a = world.areas[f.area];
    var pc = addPiece(world, [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], 'furniture', z1, null, 0, f.height, a, null);
    pc.rect = true;
    addWall(world, r[0], r[1], r[2], r[1], z0, z1, z0, z1, false, 'furniture', a, null, 0, -1);
    addWall(world, r[0], r[3], r[2], r[3], z0, z1, z0, z1, false, 'furniture', a, null, 0, 1);
    addWall(world, r[0], r[1], r[0], r[3], z0, z1, z0, z1, false, 'furniture', a, null, 0, 1);
    addWall(world, r[2], r[1], r[2], r[3], z0, z1, z0, z1, false, 'furniture', a, null, 0, -1);
  }

  // The sloped parts of a staircase: the walking surface, its flanks and its rails.
  function rampParts(world, link) {
    var mass = world.mass, u = 0;
    world.linkSegs[link.id].forEach(function (s) {
      var dz = s.zb - s.za;
      if (Math.abs(dz) < 1e-6) { u += s.len; return; }
      addPiece(world, [s.sr, s.er, s.el, s.sl], 'strip', s.za, s, 0, SLAB, null, link);
      if (link.covered) { u += s.len; return; }
      // is there air beside the block under this slope, from its foot up to z? (above a ceiling there is
      // none, but the room below still sees the block)
      var bare = function (x, y, z) {
        for (var h = link.base + 0.05; h < z; h += 0.25) if (!mass.solidAt(x, y, h)) return true;
        return false;
      };
      if (link.under === 'solid') [[s.sr, s.sl, s.za, -1], [s.er, s.el, s.zb, 1]].forEach(function (e) {   // its back, and its front on a landing
        if (e[2] - link.base < 0.05) return;
        for (var k = 1; k < 8; k++) if (bare(e[0][0] + (e[1][0] - e[0][0]) * k / 8 + s.dx * e[3] * 0.1, e[0][1] + (e[1][1] - e[0][1]) * k / 8 + s.dy * e[3] * 0.1, e[2])) {
          addWall(world, e[0][0], e[0][1], e[1][0], e[1][1], link.base, e[2], link.base, e[2], true, 'linkslab', null, link, 0, -e[3]);
          return;
        }
      });
      var n = Math.max(2, Math.ceil(Math.abs(dz) / 0.5)), lerp = function (p, q, t) { return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; };
      [[s.sl, s.el, 1], [s.sr, s.er, -1]].forEach(function (side) {
        var ox = s.nx * side[2], oy = s.ny * side[2], run = null, runs = [];
        var beside = function (t, h) { var m = lerp(side[0], side[1], t); return mass.solidAt(m[0] + ox * 0.12, m[1] + oy * 0.12, s.za + dz * t + h); };
        // The ceiling beside a step, if a rail would reach it: where a flight comes up through a floor, its rail is cut
        // off along the ceiling. (Left out there, it leaves a three-cornered hole between the last steps and the ceiling.)
        var ceiling = function (t) {
          if (!link.through || beside(t, 0.05)) return Infinity;
          for (var h = 0.1; h < RAIL + 0.01; h += 0.05) if (beside(t, h)) {
            for (var lo = h - 0.05, hi = h, k = 0; k < 24; k++) { var mid = (lo + hi) / 2; if (beside(t, mid)) hi = mid; else lo = mid; }
            return Math.round((s.za + dz * t + hi) * 1e4) / 1e4;
          }
          return Infinity;
        };
        var ts = [], i;
        for (i = 0; i <= n; i++) ts.push(i / n);
        for (i = 0; i < n; i++) {
          var c0 = ceiling((i + 0.5) / n);
          if (c0 < Infinity) [c0, c0 - RAIL].forEach(function (z) { var t = (z - s.za) / dz; if (t > 1e-6 && t < 1 - 1e-6) ts.push(t); });
        }
        ts.sort(function (x, y) { return x - y; });
        for (i = 0; i + 1 < ts.length; i++) {
          if (ts[i + 1] - ts[i] < 1e-6) continue;
          var t = (ts[i] + ts[i + 1]) / 2, m = lerp(side[0], side[1], t), z = s.za + dz * t, low = Math.min(s.za + dz * ts[i], s.za + dz * ts[i + 1]);
          var shut = beside(t, -0.05) && beside(t, 0.5), c = shut ? Infinity : ceiling(t);
          // 2: up to the ceiling. None in the opening of the floor above: that has rails of its own
          var rail = shut ? 0 : c < Infinity ? 2 : link.through && low > link.top - 1 - 1e-6 ? 0 : 1;
          if (shut && link.under === 'solid' && bare(m[0] + ox * 0.12, m[1] + oy * 0.12, z)) shut = false;
          if (shut) { run = null; continue; }
          if (run && run.rail === rail && run.c === c && Math.abs(run.t1 - ts[i]) < 1e-6) run.t1 = ts[i + 1];
          else runs.push(run = { t0: ts[i], t1: ts[i + 1], rail: rail, c: c });
        }
        runs.forEach(function (r, k) {
          var p = lerp(side[0], side[1], r.t0), q = lerp(side[0], side[1], r.t1), za = s.za + dz * r.t0, zb = s.za + dz * r.t1;
          var pu = u + s.len * r.t0, lo = link.under === 'solid' ? link.base : null;
          addWall(world, p[0], p[1], q[0], q[1], lo === null ? za - SLAB : lo, za, lo === null ? zb - SLAB : lo, zb, true, 'linkslab', null, link, pu, side[2]);
          if (!r.rail) return;
          var top = function (z) { return r.rail === 2 ? r.c : z + RAIL; };
          var joins = function (o, t) { return !!o && o.rail > 0 && Math.abs((o === runs[k - 1] ? o.t1 : o.t0) - t) < 1e-6; };
          addWall(world, p[0], p[1], q[0], q[1], za, top(za), zb, top(zb), true, 'rail', null, link, pu, -side[2]);
          var p2 = [p[0] + ox * RAIL_T, p[1] + oy * RAIL_T], q2 = [q[0] + ox * RAIL_T, q[1] + oy * RAIL_T], d = lo === null ? SLAB : 0.3;
          addWall(world, p2[0], p2[1], q2[0], q2[1], za - d, top(za), zb - d, top(zb), true, 'rail', null, link, pu, side[2]);
          if (r.rail === 1) world.copings.push({ link: link, p: [[p[0], p[1], za + RAIL], [q[0], q[1], zb + RAIL], [q2[0], q2[1], zb + RAIL], [p2[0], p2[1], za + RAIL]], up: true });
          world.copings.push({ link: link, p: [[p[0], p[1], za - d], [q[0], q[1], zb - d], [q2[0], q2[1], zb - d], [p2[0], p2[1], za - d]], up: false });
          [[p, p2, za, joins(runs[k - 1], r.t0) ? 0 : -1], [q, q2, zb, joins(runs[k + 1], r.t1) ? 0 : 1]].forEach(function (e) {      // its ends
            if (e[3]) addWall(world, e[0][0], e[0][1], e[1][0], e[1][1], e[2] - d, top(e[2]), e[2] - d, top(e[2]), true, 'rail', null, link, 0, side[2] * -e[3]);
          });
        });
      });
      u += s.len;
    });
  }

  function buildGrid(world) {
    var minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    world.pieces.concat(world.walls).forEach(function (o) {
      minx = Math.min(minx, o.minx); miny = Math.min(miny, o.miny);
      maxx = Math.max(maxx, o.maxx); maxy = Math.max(maxy, o.maxy);
    });
    if (minx > maxx) { minx = miny = -1; maxx = maxy = 1; }
    var g = { x0: minx - 2, y0: miny - 2 };
    g.cols = Math.ceil((maxx + 2 - g.x0) / CELL) + 1;
    g.rows = Math.ceil((maxy + 2 - g.y0) / CELL) + 1;
    g.walls = []; g.pieces = [];
    for (var i = 0; i < g.cols * g.rows; i++) { g.walls.push([]); g.pieces.push([]); }
    function put(list, o, pad) {
      var c0 = Math.max(0, Math.floor((o.minx - pad - g.x0) / CELL));
      var c1 = Math.min(g.cols - 1, Math.floor((o.maxx + pad - g.x0) / CELL));
      var r0 = Math.max(0, Math.floor((o.miny - pad - g.y0) / CELL));
      var r1 = Math.min(g.rows - 1, Math.floor((o.maxy + pad - g.y0) / CELL));
      for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) list[r * g.cols + c].push(o);
    }
    world.walls.forEach(function (w) { put(g.walls, w, 0); });
    world.pieces.forEach(function (p) { put(g.pieces, p, TOL); });
    world.grid = g;
  }

  function build(layout) {
    var world = {
      areas: {}, links: {}, areaList: [], linkList: [], pieces: [], walls: [], soffits: [], copings: [],
      adjacent: {}, ends: {}, linkSegs: {}, middles: {}, clear: {}, grid: null, mass: null,
      spawns: (layout.spawns || []).slice(), pickups: (layout.pickups || []).slice(),
      towers: (layout.towers || []).slice(), windows: (layout.windows || []).slice(),
      solids: (layout.solids || []).slice(), shafts: (layout.shafts || []).slice(),
      furniture: (layout.furniture || []).slice(), grapples: (layout.grapples || []).slice(), plateau: layout.plateau || null
    };
    (layout.areas || []).forEach(function (a) {
      var poly = a.polygon ? a.polygon.map(function (p) { return [p[0], p[1]]; }) : pathOutline(a.path, a.width);
      if (signedArea(poly) < 0) poly.reverse();
      var area = Object.assign({}, a, { polygon: poly });
      world.areas[area.id] = area;
      world.areaList.push(area);
      world.adjacent[area.id] = [];
      world.ends[area.id] = [];
    });
    (layout.links || []).forEach(function (l, i) {
      var link = Object.assign({}, l, {
        id: l.id || 'link' + i, covered: isCovered(l), height: linkHeight(l), under: l.under || 'solid',
        points: l.points.map(function (p) { return [p[0], p[1], p[2] || 0]; })
      });
      world.links[link.id] = link;
      world.linkList.push(link);
      world.linkSegs[link.id] = strip(link.points, link.width);
      var first = link.points[0], last = link.points[link.points.length - 1];
      if (world.ends[link.from]) world.ends[link.from].push({ x: first[0], y: first[1], link: link });
      if (world.ends[link.to]) world.ends[link.to].push({ x: last[0], y: last[1], link: link });
      if (world.adjacent[link.from]) world.adjacent[link.from].push({ link: link, other: link.to });
      if (world.adjacent[link.to]) world.adjacent[link.to].push({ link: link, other: link.from });
    });
    buildMass(world);
    readFaces(world);
    world.areaList.forEach(function (a) { roofParts(world, a); });
    world.linkList.forEach(function (l) { rampParts(world, l); });
    world.towers.forEach(function (t) { towerParts(world, t); });
    world.furniture.concat(world.pickups.filter(function (p) { return p.rect; })).forEach(function (f) { furnitureParts(world, f); });
    // the rim of the cliff: nobody gets past it, at any height, and it can't be climbed
    if (world.plateau) world.plateau.outline.forEach(function (a, i, rim) {
      var b = rim[(i + 1) % rim.length];
      addWall(world, a[0], a[1], b[0], b[1], -1e3, 1e3, -1e3, 1e3, false, 'edge');
    });
    buildGrid(world);
    return world;
  }

  // ---------- lookups (no allocation: they fill shared buffers) ----------

  var stamp = 0;
  var wallBuf = [];
  var wallCount = 0;
  var supPiece = null;

  function cellIndex(g, x, y) {
    var c = Math.floor((x - g.x0) / CELL), r = Math.floor((y - g.y0) / CELL);
    if (c < 0 || r < 0 || c >= g.cols || r >= g.rows) return -1;
    return r * g.cols + c;
  }

  function gatherWalls(world, minx, miny, maxx, maxy) {
    var g = world.grid;
    stamp++;
    wallCount = 0;
    var c0 = Math.max(0, Math.floor((minx - g.x0) / CELL)), c1 = Math.min(g.cols - 1, Math.floor((maxx - g.x0) / CELL));
    var r0 = Math.max(0, Math.floor((miny - g.y0) / CELL)), r1 = Math.min(g.rows - 1, Math.floor((maxy - g.y0) / CELL));
    for (var r = r0; r <= r1; r++) {
      for (var c = c0; c <= c1; c++) {
        var list = g.walls[r * g.cols + c];
        for (var k = 0; k < list.length; k++) {
          var w = list[k];
          if (w.mark === stamp) continue;
          w.mark = stamp;
          wallBuf[wallCount++] = w;
        }
      }
    }
    return wallCount;
  }

  function holds(pc, x, y) {
    if (x < pc.minx - TOL || x > pc.maxx + TOL || y < pc.miny - TOL || y > pc.maxy + TOL) return false;
    return pc.rect || insidePoly(pc.poly, x, y) || edgeDist(pc.poly, x, y) < TOL;
  }

  // Highest floor top at or below feet + stepUp (around the castle the ground is 0).
  function supportAt(world, x, y, feet) {
    supPiece = null;
    var b = world.bounds;
    if (x <= b.x0 || x >= b.x1 || y <= b.y0 || y >= b.y1) return 0;
    var best = b.low - 1, limit = feet + PLAYER.stepUp + 1e-9;
    var i = cellIndex(world.grid, x, y);
    if (i < 0) return best;
    var list = world.grid.pieces[i];
    for (var k = 0; k < list.length; k++) {
      var pc = list[k];
      if (!holds(pc, x, y)) continue;
      var top = pieceTop(pc, x, y);
      if (top <= limit && (top > best || (supPiece === null && top >= best))) { best = top; supPiece = pc; }
    }
    return best;
  }

  // True when a floor piece or slab sits between feet + stepUp and feet + height.
  function blocked(world, x, y, feet) {
    var i = cellIndex(world.grid, x, y);
    if (i < 0) return false;
    var lo = feet + PLAYER.stepUp + 1e-6, hi = feet + PLAYER.height - 1e-6;
    var list = world.grid.pieces[i];
    for (var k = 0; k < list.length; k++) {
      var pc = list[k];
      if (x < pc.minx || x > pc.maxx || y < pc.miny || y > pc.maxy || !(pc.rect || insidePoly(pc.poly, x, y))) continue;
      var top = pieceTop(pc, x, y);
      if (top > lo && top - pc.thick < hi) return true;
    }
    return false;
  }

  // Lowest underside between head heights `from` and `to` (Infinity if none).
  function ceilingAt(world, x, y, from, to) {
    var i = cellIndex(world.grid, x, y);
    if (i < 0) return Infinity;
    var best = Infinity, list = world.grid.pieces[i];
    for (var k = 0; k < list.length; k++) {
      var pc = list[k];
      if (x < pc.minx || x > pc.maxx || y < pc.miny || y > pc.maxy || !(pc.rect || insidePoly(pc.poly, x, y))) continue;
      var bottom = pieceTop(pc, x, y) - pc.thick;
      if (bottom >= from - 1e-6 && bottom < to && bottom < best) best = bottom;
    }
    return best;
  }

  function standingOn(world, x, y, z) {
    supportAt(world, x, y, z);
    return supPiece;
  }

  function areaAt(world, x, y, z) {
    var pc = standingOn(world, x, y, z);
    return pc && pc.role === 'floor' ? pc.area : null;
  }

  // ---------- moving ----------

  var outX = 0, outY = 0;

  // Does wall w, at share t of its length, block a body standing at feet?
  // lift is how much of it can be stepped over: stepUp on the ground, 0 in the air.
  function wallSpan(w, t, feet, lift) {
    var lo = w.alo + t * (w.blo - w.alo), hi = w.ahi + t * (w.bhi - w.ahi);
    return lo < feet + PLAYER.height - 1e-6 && hi > feet + lift + 1e-6;
  }

  // Push the circle at (nx, ny) out of every wall it overlaps, keeping it on
  // the side of the wall it came from (ox, oy). Leaves the result in outX/outY.
  function pushOut(world, feet, lift, ox, oy, nx, ny) {
    var r = PLAYER.radius, x = nx, y = ny;
    var n = gatherWalls(world, Math.min(ox, nx) - r - 0.1, Math.min(oy, ny) - r - 0.1,
      Math.max(ox, nx) + r + 0.1, Math.max(oy, ny) + r + 0.1);
    for (var it = 0; it < 6; it++) {
      var moved = false;
      for (var k = 0; k < n; k++) {
        var w = wallBuf[k];
        var t = ((x - w.ax) * w.ex + (y - w.ay) * w.ey) / w.len2;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        if (!wallSpan(w, t, feet, lift)) continue;
        var cx = w.ax + w.ex * t, cy = w.ay + w.ey * t;
        var dx = x - cx, dy = y - cy, d2 = dx * dx + dy * dy;
        if (d2 >= r * r - 1e-9) continue;
        if (t > 0 && t < 1) {
          var so = (ox - w.ax) * w.nx + (oy - w.ay) * w.ny;
          var sn = (x - w.ax) * w.nx + (y - w.ay) * w.ny;
          var side = so > 1e-7 ? 1 : so < -1e-7 ? -1 : (sn >= 0 ? 1 : -1);
          var push = r - side * sn;
          if (push > 0) { x += side * w.nx * push; y += side * w.ny * push; moved = true; }
        } else {
          var d = Math.sqrt(d2);
          if (d < 1e-7) {
            dx = ox - cx; dy = oy - cy; d = Math.sqrt(dx * dx + dy * dy);
            if (d < 1e-7) { dx = w.nx; dy = w.ny; d = 1; }
          }
          x = cx + dx / d * r; y = cy + dy / d * r; moved = true;
        }
      }
      if (!moved) break;
    }
    outX = x; outY = y;
  }

  function penetrates(world, feet, lift, x, y) {
    var r = PLAYER.radius - 0.01;
    var n = gatherWalls(world, x - r, y - r, x + r, y + r);
    for (var k = 0; k < n; k++) {
      var w = wallBuf[k];
      var t = ((x - w.ax) * w.ex + (y - w.ay) * w.ey) / w.len2;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      if (!wallSpan(w, t, feet, lift)) continue;
      var dx = x - w.ax - w.ex * t, dy = y - w.ay - w.ey * t;
      if (dx * dx + dy * dy < r * r) return true;
    }
    return false;
  }

  // Feet height after stepping onto (x, y), or NaN if the spot is blocked.
  function standFeet(world, x, y, feet) {
    var sup = supportAt(world, x, y, feet);
    var f = sup > feet ? sup : feet;
    return blocked(world, x, y, f) ? NaN : f;
  }

  // Try to move from (ox, oy) to (nx, ny); leaves the place in outX/outY.
  function tryMove(world, feet, lift, ox, oy, nx, ny) {
    pushOut(world, feet, lift, ox, oy, nx, ny);
    if (penetrates(world, feet, lift, outX, outY)) return false;
    return !isNaN(standFeet(world, outX, outY, feet));
  }

  // Is a vampire pressing into a climbable wall? On the ground the wall must
  // block the body; once on the wall, the climb goes on until the feet are
  // just above its top.
  function climbContact(world, x, y, feet, ix, iy, grounded) {
    var il = Math.sqrt(ix * ix + iy * iy);
    if (il < 1e-6) return false;
    var r = PLAYER.radius + 0.06;
    var n = gatherWalls(world, x - r, y - r, x + r, y + r);
    for (var k = 0; k < n; k++) {
      var w = wallBuf[k];
      if (!w.climb) continue;
      var t = ((x - w.ax) * w.ex + (y - w.ay) * w.ey) / w.len2;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      var lo = w.alo + t * (w.blo - w.alo), hi = w.ahi + t * (w.bhi - w.ahi);
      if (!(lo < feet + PLAYER.height && hi > (grounded ? feet + PLAYER.stepUp : feet - 0.1))) continue;
      var tx = w.ax + w.ex * t - x, ty = w.ay + w.ey * t - y, d = Math.sqrt(tx * tx + ty * ty);
      if (d > r) continue;
      if (d < 1e-6) return true;
      if ((tx * ix + ty * iy) / (d * il) > 0.4) return true;
    }
    return false;
  }

  function subStep(world, p, ix, iy, input, h, speed) {
    if (p.mode === 'fly') {
      p.x += ix * speed * h;
      p.y += iy * speed * h;
      var v = ((input.up || input.jump) ? 1 : 0) - (input.down ? 1 : 0);
      p.z += v * (input.run ? PLAYER.flyUpRun : PLAYER.flyUp) * h;
      var low = world.plateau ? 3 - world.plateau.drop : world.bounds.low;
      if (p.z < low) p.z = low;
      p.vz = 0;
      p.onGround = false;
      return;
    }
    var feet = p.z, ox = p.x, oy = p.y, lift = p.onGround ? PLAYER.stepUp : 0;
    // Move, sliding along walls; if that fails try each axis alone. With no
    // input this still pushes the player out of a wall it fell or rose into.
    // A player put somewhere blocked (no headroom) moves freely until out.
    var nx = ox + ix * speed * h, ny = oy + iy * speed * h;
    if (isNaN(standFeet(world, ox, oy, feet))) {
      p.x = nx; p.y = ny;
    } else if (tryMove(world, feet, lift, ox, oy, nx, ny) || tryMove(world, feet, lift, ox, oy, nx, oy) ||
        tryMove(world, feet, lift, ox, oy, ox, ny)) {
      p.x = outX; p.y = outY;
      var f = standFeet(world, p.x, p.y, feet);
      if (f > feet) p.z = f;   // step up
    }
    var climbing = p.mode === 'vampire' && climbContact(world, p.x, p.y, p.z, ix, iy, p.onGround);
    var head;
    if (climbing) {
      var nz = p.z + PLAYER.climb * h;
      head = ceilingAt(world, p.x, p.y, p.z + PLAYER.height, nz + PLAYER.height);
      p.z = head < Infinity ? head - PLAYER.height : nz;
      p.vz = 0;
      p.onGround = false;
      return;
    }
    var sup = supportAt(world, p.x, p.y, p.z);
    if (p.onGround) {
      if (input.jump) {
        p.vz = p.mode === 'vampire' ? PLAYER.vampireJump : PLAYER.jump;
        p.onGround = false;
      } else if (sup >= p.z - PLAYER.stepDown) {
        p.z = sup;
        p.vz = 0;
        return;
      } else {
        p.onGround = false;
        p.vz = 0;
      }
    }
    p.vz -= PLAYER.gravity * h;
    if (p.vz < -PLAYER.maxFall) p.vz = -PLAYER.maxFall;
    var z = p.z + p.vz * h;
    if (p.vz <= 0 && z <= sup) {
      p.z = sup; p.vz = 0; p.onGround = true;
      return;
    }
    if (p.vz > 0) {
      head = ceilingAt(world, p.x, p.y, p.z + PLAYER.height, z + PLAYER.height);
      if (head < Infinity) { z = head - PLAYER.height; p.vz = 0; }
    }
    p.z = z;
  }

  // ---------- the grappling hook ----------
  // Only humans have one, and it only holds on to the points the map gives it. The
  // range is a guess until it is measured in the game.

  // The point a human who looks along (dx, dy, dz) would hit, or null.
  function aimGrapple(world, p, dx, dy, dz) {
    if (p.mode !== 'human' || p.pull) return null;
    var best = null, bestCos = Math.cos(8 * Math.PI / 180), ez = p.z + PLAYER.eye;
    world.grapples.forEach(function (g) {
      var x = g.hook[0] - p.x, y = g.hook[1] - p.y, z = g.hook[2] - ez, l = Math.sqrt(x * x + y * y + z * z);
      if (l < 3 || l > GRAPPLE_RANGE || (x * dx + y * dy + z * dz) / l < bestCos) return;
      for (var s = 0.4; s < l - 0.8; s += 0.25) if (world.mass.solidAt(p.x + x * s / l, p.y + y * s / l, ez + z * s / l)) return;
      best = g; bestCos = (x * dx + y * dy + z * dz) / l;
    });
    return best;
  }
  function pull(p, g) { p.pull = { to: [[g.hook[0], g.hook[1], g.hook[2]], g.land], leg: 0 }; p.vz = 0; p.onGround = false; }
  function pulled(p, dt) {
    var left = GRAPPLE_SPEED * dt;
    while (left > 0 && p.pull) {
      var t = p.pull.to[p.pull.leg], x = t[0] - p.x, y = t[1] - p.y, z = t[2] - p.z, l = Math.sqrt(x * x + y * y + z * z);
      if (l > left) { p.x += x * left / l; p.y += y * left / l; p.z += z * left / l; return; }
      p.x = t[0]; p.y = t[1]; p.z = t[2]; left -= l;
      if (++p.pull.leg === p.pull.to.length) { p.pull = null; p.onGround = true; }
    }
  }

  // Move the player by one frame. input = {dx, dy, jump, up, down, run}; dx/dy
  // is the wanted direction in layout x/y, length 0..1.
  function step(world, p, input, dt) {
    if (!(dt > 0)) return p;
    if (dt > 1) dt = 1;
    if (p.pull) { pulled(p, dt); return p; }
    var ix = input.dx || 0, iy = input.dy || 0, il = Math.sqrt(ix * ix + iy * iy);
    if (il > 1) { ix /= il; iy /= il; }
    var speed;
    if (p.mode === 'fly') speed = input.run ? PLAYER.flyRun : PLAYER.fly;
    else if (p.mode === 'vampire') speed = !p.onGround ? PLAYER.vampireAir : input.run ? PLAYER.vampireRun : PLAYER.vampireWalk;
    else speed = input.run ? PLAYER.run : PLAYER.walk;
    var n = Math.max(1, Math.ceil(dt * 60 - 1e-9));
    if (p.mode !== 'fly') n = Math.max(n, Math.ceil(dt * Math.max(speed, PLAYER.vampireAir) / SUB));
    var h = dt / n;
    for (var i = 0; i < n; i++) subStep(world, p, ix, iy, input, h, speed);
    return p;
  }

  // ---------- places and routes ----------

  function centroid(poly) {
    var a = 0, cx = 0, cy = 0;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var c = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
      a += c; cx += (poly[j][0] + poly[i][0]) * c; cy += (poly[j][1] + poly[i][1]) * c;
    }
    if (Math.abs(a) < 1e-12) return [poly[0][0], poly[0][1]];
    return [cx / (3 * a), cy / (3 * a)];
  }

  // A good point to stand in the middle of an area.
  function middle(world, id) {
    if (world.middles[id]) return world.middles[id];
    var area = world.areas[id], poly = area.polygon, best;
    if (area.path && area.path.length >= 2) {
      var total = 0, i;
      for (i = 1; i < area.path.length; i++) {
        total += Math.hypot(area.path[i][0] - area.path[i - 1][0], area.path[i][1] - area.path[i - 1][1]);
      }
      var want = total / 2;
      for (i = 1; i < area.path.length; i++) {
        var a = area.path[i - 1], b = area.path[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (want <= l || i === area.path.length - 1) {
          var t = l > 0 ? Math.min(1, want / l) : 0;
          best = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          break;
        }
        want -= l;
      }
    }
    if (!best || !insidePoly(poly, best[0], best[1])) {
      best = centroid(poly);
      if (!insidePoly(poly, best[0], best[1]) || edgeDist(poly, best[0], best[1]) < 1) {
        var xs = poly.map(function (p) { return p[0]; }), ys = poly.map(function (p) { return p[1]; });
        var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
        var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys), bestD = -1;
        for (var gx = 0; gx <= 24; gx++) {
          for (var gy = 0; gy <= 24; gy++) {
            var x = x0 + (x1 - x0) * gx / 24, y = y0 + (y1 - y0) * gy / 24;
            if (!insidePoly(poly, x, y)) continue;
            var d = edgeDist(poly, x, y);
            if (d > bestD) { bestD = d; best = [x, y]; }
          }
        }
      }
    }
    if (!standsFree(world, area, best[0], best[1])) {   // a pillar or a hole is there: the nearest free spot
      var g = clearGrid(world, area), near = Infinity, spot = best;
      for (var c = 0; c < g.free.length; c++) {
        if (!g.free[c]) continue;
        var px = g.x0 + (c % g.n) * CELL_W, py = g.y0 + Math.floor(c / g.n) * CELL_W, far = Math.hypot(px - best[0], py - best[1]);
        if (far < near) { near = far; spot = [px, py]; }
      }
      best = spot;
    }
    world.middles[id] = best;
    return best;
  }

  function spawn(world, areaId) {
    var area = world.areas[areaId];
    if (!area) throw new Error('no area called ' + areaId);
    var m = middle(world, areaId);
    return { x: m[0], y: m[1], z: area.floor, vz: 0, onGround: true, mode: 'human' };
  }

  function route(world, fromId, toId, opts) {
    if (!world.areas[fromId] || !world.areas[toId]) return null;
    if (fromId === toId) return [];
    var stairsOnly = !!(opts && opts.stairsOnly);
    var prev = Object.create(null), queue = [fromId], head = 0;
    prev[fromId] = null;
    while (head < queue.length) {
      var at = queue[head++], adj = world.adjacent[at];
      for (var k = 0; k < adj.length; k++) {
        var e = adj[k];
        if (stairsOnly && e.link.type !== 'stairs') continue;
        if (e.other in prev || !world.areas[e.other]) continue;
        prev[e.other] = { from: at, link: e.link.id };
        if (e.other === toId) {
          var out = [], id = toId;
          while (prev[id]) { out.unshift(prev[id].link); id = prev[id].from; }
          return out;
        }
        queue.push(e.other);
      }
    }
    return null;
  }

  // Where a person can stand in an area, on a grid 0.5 m apart: 1 = free. Rails,
  // pillars and stair holes are left out.
  var CELL_W = 0.5;
  function clearGrid(world, area) {
    if (world.clear[area.id]) return world.clear[area.id];
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    area.polygon.forEach(function (p) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
    var g = { x0: x0, y0: y0, n: Math.floor((x1 - x0) / CELL_W) + 1, m: Math.floor((y1 - y0) / CELL_W) + 1 };
    g.free = new Uint8Array(g.n * g.m);
    for (var j = 0; j < g.m; j++) for (var i = 0; i < g.n; i++) g.free[j * g.n + i] = standsFree(world, area, x0 + i * CELL_W, y0 + j * CELL_W) ? 1 : 0;
    world.clear[area.id] = g;
    return g;
  }
  // a hole in this floor (a shaft that ends in it) nearer than r
  function holeNear(world, floor, x, y, r) {
    return world.shafts.some(function (s) { return Math.abs(s.to - floor) < 0.01 && x > s.rect[0] - r && x < s.rect[2] + r && y > s.rect[1] - r && y < s.rect[3] + r; });
  }
  function standsFree(world, area, x, y) {
    if (Math.abs(supportAt(world, x, y, area.floor) - area.floor) > 1e-3) return false;
    if (holeNear(world, area.floor, x, y, PLAYER.radius + 0.1)) return false;   // a fallen floor has no rail: nobody plans a step on its edge
    if (!supPiece || supPiece.role !== 'floor' || supPiece.area !== area) return false;
    return !penetrates(world, area.floor, PLAYER.stepUp, x, y) && !blocked(world, x, y, area.floor);
  }

  // Waypoints for walking inside one area from (fx, fy) to (tx, ty), or null.
  function areaPath(world, area, fx, fy, tx, ty) {
    var g = clearGrid(world, area), n = g.n, total = n * g.m;
    function nearest(x, y) {
      var best = -1, bd = 2.25;
      var ci = Math.round((x - g.x0) / CELL_W), cj = Math.round((y - g.y0) / CELL_W);
      for (var j = Math.max(0, cj - 3); j <= Math.min(g.m - 1, cj + 3); j++) for (var i = Math.max(0, ci - 3); i <= Math.min(n - 1, ci + 3); i++) {
        if (!g.free[j * n + i]) continue;
        var dx = g.x0 + i * CELL_W - x, dy = g.y0 + j * CELL_W - y, d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = j * n + i; }
      }
      return best;
    }
    var from = nearest(fx, fy), to = nearest(tx, ty);
    if (from < 0 || to < 0) return null;
    // the shortest way over the grid (Dijkstra with a ring of buckets), searched from the target back
    var dist = new Int32Array(total).fill(1 << 30), next = new Int32Array(total).fill(-1), buckets = [[to]];
    dist[to] = 0;
    for (var b = 0; b < buckets.length && dist[from] >= b; b++) {
      var list = buckets[b] || [];
      for (var k = 0; k < list.length; k++) {
        var c = list[k];
        if (dist[c] !== b) continue;
        var ci = c % n, cj = (c - ci) / n;
        for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          var i = ci + di, j = cj + dj, q = j * n + i;
          if (i < 0 || j < 0 || i >= n || j >= g.m || !g.free[q]) continue;
          if (di && dj && !(g.free[cj * n + i] && g.free[j * n + ci])) continue;
          var d = b + (di && dj ? 7 : 5);
          if (d < dist[q]) { dist[q] = d; next[q] = c; (buckets[d] = buckets[d] || []).push(q); }
        }
      }
    }
    if (dist[from] === 1 << 30) return null;
    var out = [], at = from, lx = 0, ly = 0;
    while (at >= 0) {
      var nx = next[at], x = g.x0 + (at % n) * CELL_W, y = g.y0 + Math.floor(at / n) * CELL_W;
      var sx = nx < 0 ? 0 : (nx % n) - (at % n), sy = nx < 0 ? 0 : Math.floor(nx / n) - Math.floor(at / n);
      if (sx !== lx || sy !== ly || nx < 0) out.push([x, y]);
      lx = sx; ly = sy; at = nx;
    }
    out.push([tx, ty]);
    return out;
  }

  function fmt(v) { return (Math.round(v * 10) / 10).toFixed(1); }

  // Walk a human player from the middle of fromId to the middle of toId along
  // route(), steering with step() only, and report where it ended.
  function walkRoute(world, fromId, toId, opts) {
    opts = opts || {};
    var dt = opts.dt || 1 / 30;
    var res = { ok: false, reached: null, at: null, steps: 0, why: '', route: null };
    if (!world.areas[fromId]) { res.why = 'no area called ' + fromId; return res; }
    if (!world.areas[toId]) { res.why = 'no area called ' + toId; return res; }
    var p = spawn(world, fromId);
    var finish = function (why) {
      var here = areaAt(world, p.x, p.y, p.z);
      res.reached = here ? here.id : null;
      res.at = [p.x, p.y, p.z];
      res.ok = !why && res.reached === toId && p.onGround;
      res.why = why || (res.ok ? '' : 'ended ' + (here ? 'in ' + here.id : 'on no area') +
        ' at (' + fmt(p.x) + ', ' + fmt(p.y) + ', ' + fmt(p.z) + '), not in ' + toId);
      return res;
    };
    var ids = route(world, fromId, toId, opts);
    res.route = ids;
    if (!ids) return finish('no route from ' + fromId + ' to ' + toId + (opts.stairsOnly ? ' using only stairs' : ''));
    var input = { dx: 0, dy: 0, jump: false, up: false, down: false, run: false };
    var speed = PLAYER.walk;
    var goTo = function (tx, ty, where) {
      var best = Infinity, since = 0;
      var limit = (Math.hypot(tx - p.x, ty - p.y) / speed + 10) / dt;
      for (var n = 0; n < limit; n++) {
        var dx = tx - p.x, dy = ty - p.y, d = Math.sqrt(dx * dx + dy * dy);
        if (d < 0.2) return '';
        if (d < best - 0.05) { best = d; since = 0; } else since += dt;
        if (since > 1.5) break;
        input.dx = dx / d; input.dy = dy / d;
        step(world, p, input, dt);
        res.steps++;
      }
      return 'stuck at (' + fmt(p.x) + ', ' + fmt(p.y) + ', ' + fmt(p.z) + ') ' + where + ', ' +
        fmt(Math.hypot(tx - p.x, ty - p.y)) + ' m short of (' + fmt(tx) + ', ' + fmt(ty) + ')';
    };
    var walkIn = function (area, tx, ty, where) {
      var way = areaPath(world, area, p.x, p.y, tx, ty);
      if (!way) return 'no free way ' + where + ' from (' + fmt(p.x) + ', ' + fmt(p.y) + ') to (' + fmt(tx) + ', ' + fmt(ty) + ')';
      for (var k = 0; k < way.length; k++) {
        var err = goTo(way[k][0], way[k][1], where);
        if (err) return err;
      }
      return '';
    };
    var at = fromId, err;
    for (var i = 0; i < ids.length; i++) {
      var link = world.links[ids[i]], fwd = link.from === at;
      var pts = fwd ? link.points : link.points.slice().reverse();
      var next = fwd ? link.to : link.from;
      var a = pts[0], b = pts[1], dl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      err = walkIn(world.areas[at], a[0] - (b[0] - a[0]) / dl, a[1] - (b[1] - a[1]) / dl,
        'in ' + at + ' on the way to link ' + link.id);
      if (err) return finish(err);
      for (var k = 0; k < pts.length; k++) {
        err = goTo(pts[k][0], pts[k][1], 'on link ' + link.id);
        if (err) return finish(err);
      }
      var y = pts[pts.length - 1], x = pts[pts.length - 2], dy = Math.hypot(y[0] - x[0], y[1] - x[1]) || 1;
      err = goTo(y[0] + (y[0] - x[0]) / dy, y[1] + (y[1] - x[1]) / dy, 'leaving link ' + link.id + ' into ' + next);
      if (err) return finish(err);
      var here = areaAt(world, p.x, p.y, p.z);
      if (!here || here.id !== next) {
        return finish('after link ' + link.id + ' expected to stand in ' + next + ' but ' +
          (here ? 'in ' + here.id : 'on no area') + ' at (' + fmt(p.x) + ', ' + fmt(p.y) + ', ' + fmt(p.z) + ')');
      }
      at = next;
    }
    var m = middle(world, toId);
    err = walkIn(world.areas[toId], m[0], m[1], 'in ' + toId + ' on the way to its middle');
    if (err) return finish(err);
    input.dx = 0; input.dy = 0;
    for (var s = 0; s < 0.5 / dt; s++) { step(world, p, input, dt); res.steps++; }
    return finish('');
  }

  var api = {
    PLAYER: PLAYER, SLAB: SLAB, RAIL: RAIL, aimGrapple: aimGrapple, pull: pull,
    build: build, spawn: spawn, step: step, areaAt: areaAt, route: route, walkRoute: walkRoute,
    blocked: blocked, standingOn: standingOn, supportAt: supportAt, middle: middle,
    strip: strip, segS: segS, pieceTop: pieceTop, insidePoly: insidePoly, edgeDist: edgeDist,
    signedArea: signedArea, pathOutline: pathOutline, arcadePiers: arcadePiers, gable: gable,
    PIER: PIER, ARCH_HEAD: ARCH_HEAD
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.CastleWorld = api;
})(typeof window !== 'undefined' ? window : null);
