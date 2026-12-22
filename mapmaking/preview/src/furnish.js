// Furniture, tombs, pillars, stations, grappling ropes and all the small things on and around them.
// What stands where comes from castle.json (tools/furnish.py); this draws it. look.js calls
// CastleFurnish.build(kit) before it hangs up torches and banners, so those keep clear of it.
(function (root) {
  'use strict';
  var K, T, V, M, S, R, AN;

  // solid things of the plan that get a model instead of plain stone
  var MODELLED = { tomb: 1, sarcophagus: 1, altar: 1, fountain: 1, horse: 1, crates: 1, barrels: 1, dais: 1, scaffold: 1, pillar: 1, canopy: 1, heap: 1 };
  function hides(solid) { return !!(root.CastleShelf && root.CastleShelf.has('table') && MODELLED[solid.kind]); }

  var PALE = [0.108, 0.114, 0.122], WORN = [0.080, 0.084, 0.090], WOOD = [0.085, 0.056, 0.036], IRON = [0.035, 0.032, 0.03], ROPE = [0.14, 0.11, 0.065];
  var PLINTH = 1.02;

  function dir(yaw) { var a = yaw * Math.PI / 180; return [Math.cos(a), Math.sin(a)]; }
  // a model with the middle of its foot at layout (x, y, z), facing yaw (degrees)
  function stand(name, x, y, z, yaw, inside, scale, color) {
    if (!S.has(name)) return;
    var d = dir(yaw), b = S.box(name), s = scale || [1, 1, 1];
    K.put(name, K.mul(K.Mface(x, y, z, d[0], d[1], s[0], s[1], s[2]), M(-(b[0][0] + b[1][0]) / 2, 0, -(b[0][2] + b[1][2]) / 2)), inside, color);
  }
  function local(p, across, along) {   // a place on a piece: across its width, along the way it faces
    var d = dir(p.yaw);
    return [p.pos[0] + d[0] * along + d[1] * across, p.pos[1] + d[1] * along - d[0] * across];
  }
  function light(name, x, y, z, yaw, inside, A, fire) {   // a candlestick with its flames
    stand(name, x, y, z, yaw, inside);
    if (!S.has(name)) return;
    var b = S.box(name), m = K.mul(K.Mface(x, y, z, dir(yaw)[0], dir(yaw)[1]), M(-(b[0][0] + b[1][0]) / 2, 0, -(b[0][2] + b[1][2]) / 2)), top = 0;
    S.tips(name).forEach(function (t) {
      var p = V(t[0], t[1], t[2]).applyMatrix4(m);
      top = Math.max(top, p.y);
      K.FX.push([p.x, p.y - 0.01, p.z, 0.026, 0.085, R(), 0, 1, 1, 1]);
    });
    K.FX.push([x, top, -y, 0.9, 0, R(), 1, 0.16, 0.07, 0.018]);
    if (fire) K.addFire(V(x, top + 0.25, -y), 'candles', A);
  }

  // ---------- things on and around a piece of furniture ----------

  var WITH = {
    table: function (p, z, inside, A) {
      var n = R(), q = local(p, -0.2 + R() * 0.4, 0);
      light(n < 0.6 ? 'candlesTall' : 'candlesRow', q[0], q[1], z + 0.8, p.yaw, inside, A, n < 0.75);
      q = local(p, -0.95 + R() * 0.2, (R() - 0.5) * 0.3); stand('goblets', q[0], q[1], z + 0.8, R() * 360, inside);
      q = local(p, 0.9 - R() * 0.2, (R() - 0.5) * 0.2);
      if (n < 0.4) stand('books', q[0], q[1], z + 0.8, p.yaw + 180 + R() * 20, inside); else if (n < 0.7) stand('candleOne', q[0], q[1], z + 0.8, 0, inside); else { K.bloodDecal(q[0], q[1], z + 0.8, 0.6, inside); stand('dagger', q[0], q[1], z + 0.8, 0, inside); }
    },
    commode: function (p, z, inside, A) {
      light('candlesRow', p.pos[0], p.pos[1], z + 1.21, p.yaw, inside, A, R() < 0.5);
      var q = local(p, 0, -0.27);
      if (A.roof && A.height > 4) stand('mirror', q[0], q[1], z + 2.35, p.yaw, inside, [0.85, 0.85, 0.85]);
    },
    tableLow: function (p, z, inside) { var q = local(p, 0.4, 0); stand('candlestick', q[0], q[1], z + 0.55, 0, inside); K.bloodDecal(p.pos[0], p.pos[1], z + 0.55, 0.7, inside); },
    lowTable: function (p, z, inside, A) { light('candlesTall', p.pos[0], p.pos[1], z + 0.56, p.yaw, inside, A, true); var q = local(p, 0.4, 0.3); stand('goblets', q[0], q[1], z + 0.56, 40, inside); },
    chest: function (p, z, inside) { if (R() < 0.4) stand('goblets', p.pos[0], p.pos[1], z + 0.71, p.yaw, inside); },
    rack: function (p, z, inside) { K.bloodDecal(p.pos[0], p.pos[1], z, 2.4, inside); },
    cart: function (p, z, inside) { if (R() < 0.6) { var q = local(p, 1.9, 0.3); if (K.floorFree(K.AN.byId[p.area], q[0], q[1], 0.4)) stand('sack', q[0], q[1], z, R() * 360, inside); } },
    coffin: function (p, z, inside, A) { if (R() < 0.5) { var q = local(p, 0.7, 0.75); if (K.floorFree(A, q[0], q[1], 0.15)) K.candles(q[0], q[1], z, 4, 0.16, inside, A, R() < 0.5); } },
    barrelOld: function (p, z, inside, A) { if (R() < 0.35) light('candleOne', p.pos[0], p.pos[1], z + 0.9, 0, inside, A, false); },
    crate: function (p, z, inside) { if (R() < 0.35) stand('crateSmall', p.pos[0], p.pos[1], z + 0.8, p.yaw + R() * 30, inside, [0.9, 0.9, 0.9]); },
    cauldron: function (p, z, inside, A) { glow(p.pos[0], p.pos[1], z + 0.25, 1.6, [0.3, 0.11, 0.025]); K.addFire(V(p.pos[0], z + 0.7, -p.pos[1]), 'brazier', A); flames(p.pos[0], p.pos[1], z + 0.12, 0.35); },
    firePit: function (p, z, inside, A) { glow(p.pos[0], p.pos[1], z + 0.6, 2.6, [0.36, 0.13, 0.03]); K.addFire(V(p.pos[0], z + 0.9, -p.pos[1]), 'brazier', A); flames(p.pos[0], p.pos[1], z + 0.12, 0.8); for (var k = 0; k < 16; k++) K.EMB.push([p.pos[0], z + 0.4, -p.pos[1], 0.6]); }
  };
  WITH.barrelDark = WITH.barrelOld;
  function glow(x, y, z, size, col) { K.FX.push([x, z, -y, size, 0, R(), 1, col[0], col[1], col[2]]); }
  function flames(x, y, z, size) { for (var k = 0; k < 3; k++) K.FX.push([x + (R() - 0.5) * size * 0.5, z, -y + (R() - 0.5) * size * 0.5, size * 0.4, size * (0.7 + R() * 0.5), R(), 0, 1, 1, 1]); }

  function furniture() {
    (K.layout.furniture || []).forEach(function (p) {
      var A = AN.byId[p.area], inside = A && A.roof ? 1 : 0, x = (p.rect[0] + p.rect[2]) / 2, y = (p.rect[1] + p.rect[3]) / 2, z = p.pos[2], yaw = p.yaw;
      if (p.model === 'bust') {
        K.put('plinth', K.Mface(x, y, z, dir(yaw)[0], dir(yaw)[1]), inside);
        stand('bust', x, y, z + PLINTH, yaw, inside);
      } else if (p.model === 'candelabra') light('candelabra', x, y, z, yaw, inside, A, true);
      else {
        if (!A.roof && /^(barrel|rock|rubble|grave|column)/.test(p.model)) yaw += (R() - 0.5) * 24;
        stand(p.model, x, y, z, yaw, inside);
      }
      if (WITH[p.model]) WITH[p.model](p, z, inside, A);
    });
  }

  // ---------- solid things ----------

  function solids() {
    AN.solids.forEach(function (q) {
      var b = q.rect, A = AN.solidHome[q.id], inside = A && A.roof ? 1 : 0, x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2, w = b[2] - b[0], d = b[3] - b[1], z = q.floor, top = z + q.height, i, j;
      var h = K.hh(K.hashStr(q.id), 3);
      if (q.kind === 'tomb' || q.kind === 'sarcophagus') {
        stand('sarcophagus', x, y, z, 270, inside, [w / 2.31, q.height / 1.08, d / 1.01]);
        if (h < 0.5 || inside) K.candles(b[0] - 0.25, y + d * 0.2, z, 4, 0.16, inside, A, h < 0.4);
        if (h > 0.6) K.bones([b[2] + 0.45, y], z, inside);
      } else if (q.kind === 'altar') {
        stand('altar', x, y, z, 270, inside, [w / 1.91, 1.05, d / 0.66]);
        light('candlesTall', b[0] + 0.45, y, z + 1.09, 270, inside, A, true); light('candlesTall', b[2] - 0.45, y, z + 1.09, 270, inside, A, false);
        K.bloodDecal(x, b[1] - 1, z, 1.8, inside);
      } else if (q.kind === 'crates') {
        for (i = 0; i < 2; i++) for (j = 0; j < 2; j++) for (var k = 0; k < 2; k++) {
          if (k && i + j === 2) continue;
          stand('crate', b[0] + w * (i + 0.5) / 2, b[1] + d * (j + 0.5) / 2, z + k * q.height / 2, 90 * ((i + j + k) % 4), inside, [w / 2 / 0.83, q.height / 2 / 0.81, d / 2 / 0.83]);
        }
        stand('crateSmall', b[0] + w * 0.75, b[1] + d * 0.75, z + q.height / 2, 80, inside);
      } else if (q.kind === 'barrels') {
        for (i = 0; i < 2; i++) for (j = 0; j < 5; j++) {
          var up = j > 2, r = d / 6, py = b[1] + r * (up ? 2 + (j - 3) * 2 : 1 + j * 2), pz = z + r + (up ? r * 1.72 : 0);
          K.put('barrelWine', K.mul(M(b[0] + w * (i + 0.5) / 2, pz, -py, 0, 0, Math.PI / 2), M(0, 0, 0, 0, R() * 6, 0, r / 0.37, 1.12, r / 0.37).multiply(M(0, -0.435, 0))), inside);
        }
      } else if (q.kind === 'dais') {
        K.put('step', M(x, z, -y, 0, 0, 0, w, 0.3, d), inside);
        K.put('step', M(x, z + 0.3, -(y + 0.1), 0, 0, 0, w - 0.5, 0.18, d - 0.5), inside);
        stand('throne', x, y + 0.25, z + 0.48, 270, inside, [1.5, 1.15, 1.25]);
        light('candelabra', b[0] - 0.7, b[1] + 0.5, z, 270, inside, A, true); light('candelabra', b[2] + 0.7, b[1] + 0.5, z, 270, inside, A, true);
        K.bloodDecal(x, b[1] - 1.2, z, 2.4, inside);
      } else if (q.kind === 'horse') stand('horse', x, y, z + 0.55, 250, 0, [1.4, 1.4, 1.4]);
      else if (q.kind === 'pillar') pillar(q, A, inside);
      else if (q.kind === 'planter') stand('tree' + (1 + (h * 3 | 0)), x, y, top - 0.15, h * 360, 0, [0.34, 0.34, 0.34]);
      else if (q.kind === 'ruin' && h < 0.75) {
        var lx = w > d, s = h < 0.4 ? -1 : 1;
        stand('rubble' + (1 + (h * 12 | 0) % 3), lx ? x + s * (w / 2 - 0.6) : x + 0.9 * s, lx ? y + 0.9 * s : y + s * (d / 2 - 0.6), z, h * 900, inside, [0.8, 0.8, 0.8]);
      } else if (q.kind === 'fountain') fountain(q);
      else if (q.kind === 'scaffold') scaffold(q);
      else if (q.kind === 'canopy') canopy(q);
      else if (q.kind === 'niche') {
        if (A && A.roof) { K.put('coping', M(x, top, -y, 0, 0, 0, w + 0.12, 1, d + 0.12), inside, A.kind === 'crypt' ? [1.9, 2.1, 1.7] : [3.8, 3.2, 2.55]); K.candles(x, y, top + 0.13, 2 + (h * 3 | 0), 0.18, inside, A, false); }
      }
    });
  }

  // a bundle of shafts on a moulded foot, opening into a square top
  var COLUMNS = {};
  function pillar(q, A, inside) {
    var key = (q.rect[2] - q.rect[0]).toFixed(2) + 'x' + q.height.toFixed(2);
    var tint = A && A.kind === 'crypt' ? [1.9, 2.1, 1.7] : inside ? [3.8, 3.2, 2.55] : [1, 1, 1];
    (COLUMNS[key] = COLUMNS[key] || { w: q.rect[2] - q.rect[0], h: q.height, list: [] }).list.push({
      m: M((q.rect[0] + q.rect[2]) / 2, q.floor, -(q.rect[1] + q.rect[3]) / 2), inside: inside, color: tint });
  }
  // a pier: a round core with four thick and four slim shafts around it, on one moulded foot and under one moulded head
  function pierGeo(w, h) {
    var C = root.CastleCarve, g = new K.GB(), m = new T.Matrix4(), foot = 0.34, head = Math.min(0.34, h * 0.07), i, a, r, n;
    g.add(C.turned([[0.54, 0], [0.54, 0.2 / w], [0.51, 0.24 / w], [0.5, 0.28 / w], [0.47, foot / w], [0.3, foot / w]], 8, true), M(0, 0, 0, 0, 0, 0, w), PALE);
    g.add(C.turned([[w * 0.31, foot], [w * 0.31, h - head]], 12), m, WORN);
    for (i = 0; i < 8; i++) {
      a = i * Math.PI / 4; r = w * (i % 2 ? 0.058 : 0.092);
      g.add(C.turned(C.MOULD.shaft(r, h - head - foot + 0.02), i % 2 ? 8 : 12), M(Math.sin(a) * w * 0.35, foot - 0.01, Math.cos(a) * w * 0.35), PALE);
      if (h > 4.5) g.add(C.crocket(), K.mul(M(0, 0, 0, 0, a + Math.PI / 8, 0), M(0, h - head - 0.42, w * 0.32, 0, 0, 0, 0.36)), PALE);
    }
    n = [[0.3, -head], [0.45, -head], [0.46, -head * 0.8], [0.49, -head * 0.55], [0.54, -head * 0.4], [0.54, 0]];
    g.add(C.turned(n.map(function (q) { return [q[0] * w, h + q[1]]; }), 8, true), m, PALE);
    if (h > 6) g.add(C.turned([[0.4, -0.12], [0.45, -0.09], [0.48, -0.03], [0.48, 0.03], [0.45, 0.09], [0.4, 0.12]].map(function (q) { return [q[0] * w, h * 0.5 + q[1]]; }), 16), m, PALE);
    root.CastleGothic.planar(g, 0.7);
    return g.geo();
  }
  // the same from far away
  function pierFar(w, h) {
    var g = new K.GB();
    g.add(root.CastleCarve.turned([[0.54, 0], [0.5, 0.3], [0.42, 0.4], [0.42, h - 0.5], [0.54, h - 0.2], [0.54, h]].map(function (q) { return [q[0] * w, q[1]]; }), 8, true), new T.Matrix4(), PALE);
    root.CastleGothic.planar(g, 0.7);
    return g.geo();
  }

  // The fountain of blood: an eight-sided basin with a moulded rim and pierced work around its sides,
  // and in the middle the pedestal of the horse, with four beasts that spit into the basin.
  function fountain(q) {
    var C = root.CastleCarve, g = new K.GB(), blood = new K.GB(), x = (q.rect[0] + q.rect[2]) / 2, y = (q.rect[1] + q.rect[3]) / 2, half = (q.rect[2] - q.rect[0]) / 2, z = q.floor;
    var plan = K.mul(M(x, z, -y), M(0, 0, 0, -Math.PI / 2, 0, 0)), RED = [1, 1, 1], i, k;
    function loop(r, cut) { var c = r * cut; return [[r, r - c], [r, c - r], [r - c, -r], [c - r, -r], [-r, c - r], [-r, r - c], [c - r, r], [r - c, r]]; }
    // fn(m, length, side): m stands on the middle of a side, x along it, y up, z outwards
    function sides(line, fn) {
      line.forEach(function (a, i) {
        var b = line[(i + 1) % 8], l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
        fn(K.Mface(x + (a[0] + b[0]) / 2, y + (a[1] + b[1]) / 2, z, nx, ny), l, i);
      });
    }
    // the basin
    var edge = loop(half - 0.12, 0.3), p = [[-0.5, 0.3], [-0.5, 0.84]];
    C.roll(p, -0.42, 0.86, 0.08, 180, 80, 3); p.push([-0.24, 0.98], [-0.06, 1.01]); C.roll(p, 0, 0.99, 0.1, 100, -60, 6);
    C.hollow(p, [0.03, 0.88], [-0.13, 0.72], 4); p.push([-0.16, 0.7], [-0.16, 0.36], [-0.13, 0.34]); C.roll(p, -0.1, 0.27, 0.06, 80, -50, 3); C.hollow(p, [-0.06, 0.2], [0.06, 0.12], 3, true); p.push([0.08, 0.1], [0.08, 0]);
    g.add(C.sweep(edge, p, { closed: true }), plan, PALE);
    var wall = C.offset(edge, -0.16, true), foil = C.join([0, 1, 2, 3].map(function (n) { return C.place(C.sweep(C.circle(0.052, 10), C.MOULD.bar(0.032, 0.04), { closed: true }), Math.cos(n * Math.PI / 2) * 0.062, Math.sin(n * Math.PI / 2) * 0.062, 0); })), rim = C.sweep(C.circle(0.14, 18), C.MOULD.frame(0.045, 0.06), { closed: true });
    sides(wall, function (m, l) {
      var n = Math.floor((l - 0.1) / 0.46);
      for (var j = 0; j < n; j++) {
        var at = K.mul(m, M((j + 0.5 - n / 2) * (l - 0.1) / n, 0.53, 0));
        g.add(new T.CircleGeometry(0.145, 18), K.mul(at, M(0, 0, 0.004)), [0.012, 0.011, 0.012]); g.add(rim, at, PALE); g.add(foil, at, WORN);
      }
    });
    wall.forEach(function (c) { g.add(C.turned(C.MOULD.shaft(0.045, 0.37), 10), M(x + c[0], z + 0.34, -(y + c[1])), PALE); });
    // blood: the pool, and where it runs over the rim
    var pool = new T.Shape(); C.offset(edge, -0.46, true).forEach(function (c, i) { if (i) pool.lineTo(c[0], c[1]); else pool.moveTo(c[0], c[1]); });
    blood.add(new T.ShapeGeometry(pool), K.mul(plan, M(0, 0, 0.9)), RED);
    sides(edge, function (m, l) {
      for (var n = 0; n < (l > 2 ? 6 : 2); n++) {
        var s = (R() - 0.5) * (l - 0.5), wide = 0.014 + R() * 0.022, end = R(), w = function (a) { return s + (R() - 0.5) * 0.03 * a; };
        var pts = [[s, 0.93, -0.4], [s, 0.985, -0.24], [s, 1.016, -0.07], [s, 1.094, 0.01], [s, 1.05, 0.086], [s, 0.97, 0.1], [s, 0.89, 0.045], [w(1), 0.8, -0.06], [w(1), 0.71, -0.135], [w(2), 0.71 - 0.16 * end, -0.158], [w(2), 0.69 - 0.32 * end, -0.156]];
        blood.add(C.tube(pts, pts.map(function (_, i) { return wide * (i < 2 ? 1.5 : i < 9 ? 1 : i < 10 ? 0.75 : 0.9); }), 6, 1.8), m, RED);
      }
    });
    // the pedestal
    var block = loop(0.82, 0.5), o = [[-0.6, 1.85], [0.02, 1.87]];
    C.roll(o, 0.02, 1.8, 0.07, 90, -50, 5); C.hollow(o, [0, 1.73], [-0.13, 1.62], 4); o.push([-0.15, 1.6], [-0.15, 1.12], [-0.11, 1.09]); C.roll(o, -0.07, 1.02, 0.06, 80, -50, 3); C.hollow(o, [-0.03, 0.96], [0.1, 0.84], 3, true); o.push([0.12, 0.82], [0.12, 0.3]);
    g.add(C.sweep(block, o, { closed: true }), plan, PALE);
    var top = new T.Shape(); C.offset(block, -0.59, true).forEach(function (c, i) { if (i) top.lineTo(c[0], c[1]); else top.moveTo(c[0], c[1]); });
    g.add(new T.ShapeGeometry(top), K.mul(plan, M(0, 0, 1.85)), WORN);
    sides(C.offset(block, -0.15, true), function (m, l, i) {
      if (i % 2) {                                  // the four cut corners: a pointed niche
        g.add(new T.CircleGeometry(0.12, 18), K.mul(m, M(0, 1.36, 0.004)), [0.012, 0.011, 0.012]); g.add(rim, K.mul(m, M(0, 1.36, 0, 0, 0, 0, 0.85)), PALE); g.add(foil, K.mul(m, M(0, 1.36, 0, 0, 0, 0, 0.85)), WORN);
        return;
      }
      K.put('spout', K.mul(m, M(0, 1.36, -0.02, 0, 0, 0, 0.5)), 0);
      var fall = [], n;
      for (n = 0; n <= 8; n++) fall.push([0, 1.4 - 0.54 * n * n / 64, 0.7 + 0.24 * n / 8]);
      blood.add(C.tube(fall, fall.map(function (_, i) { return 0.018 + 0.0022 * i; }), 7, 1.3), m, RED);
      blood.add(C.turned([[0.16, 0], [0.12, 0.012], [0.07, 0.03], [0, 0.034]], 12), K.mul(m, M(0, 0.9, 0.94)), RED);
    });
    K.pieces('castle-look-blood-pool', blood, K.propMat({ color: [0.034, 0.0012, 0.0016], roughness: 0.12, map: null }));
    stoneware(g);
    for (k = 0; k < 4; k++) K.bloodDecal(x + (k & 1 ? 1 : -1) * (half + 0.5), y + (k & 2 ? 1 : -1) * 1.4, z, 1.5, 0);
  }
  function stoneware(g) { root.CastleGothic.planar(g, 0.6); K.pieces('castle-look-stoneware', g, K.scanMat('carved')); }

  // the gallows: a platform of planks on posts, and a beam with two who were hanged
  function scaffold(q) {
    var g = new K.GB(), b = q.rect, x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2, w = b[2] - b[0], d = b[3] - b[1], h = q.height, I = M(x, q.floor, -y), i, n = 22;
    for (i = 0; i < n; i++) { var t = 0.8 + R() * 0.5; K.box(g, I, -w / 2 + w * (i + 0.5) / n, h - 0.04 + R() * 0.015, (R() - 0.5) * 0.06, w / n - 0.015, 0.07, d - R() * 0.15, WOOD.map(function (c) { return c * t; })); }
    [-1, 1].forEach(function (s) {
      K.box(g, I, 0, h - 0.2, s * (d / 2 - 0.2), w, 0.24, 0.2, WOOD); K.box(g, I, s * (w / 2 - 0.2), h - 0.2, 0, 0.2, 0.24, d, WOOD);
      for (i = 0; i < 9; i++) {                                    // boards close the sides
        K.box(g, I, -w / 2 + w * (i + 0.5) / 9, (h - 0.3) / 2, s * (d / 2 - 0.08), w / 9 - 0.05, h - 0.3, 0.05, WOOD.map(function (c) { return c * (0.6 + R() * 0.5); }), 0, 0, (R() - 0.5) * 0.03);
        K.box(g, I, s * (w / 2 - 0.08), (h - 0.3) / 2, -d / 2 + d * (i + 0.5) / 9, 0.05, h - 0.3, d / 9 - 0.05, WOOD.map(function (c) { return c * (0.6 + R() * 0.5); }), (R() - 0.5) * 0.03, 0, 0);
      }
      K.box(g, I, s * 2.2, h + 1.9, 0, 0.24, 3.8, 0.24, WOOD); K.box(g, I, s * 1.75, h + 3.25, 0, 0.14, 1.3, 0.14, WOOD, 0, 0, -s * 0.78);
    });
    K.box(g, I, 0, h + 3.75, 0, 5.4, 0.26, 0.24, WOOD);
    K.pieces('castle-look-gallows', g, K.scanMat('timber', { color: [8.5, 9.5, 10.5] }));
    K.hangCorpse(V(x - 0.8, q.floor + h + 3.62, -y), 0.4, 0); if (S.has('corpse2')) K.put('corpse2', M(x + 0.9, q.floor + h + 3.62, -y, 0, 2, 0), 0);
    K.bloodDecal(x + 0.9, y, q.floor + h, 1.5, 0);
  }

  // ---------- stations and ropes ----------

  var SUPPLIES = [], CANOPIES = {};
  function stations() {
    (K.layout.pickups || []).forEach(function (p) {
      if (!p.rect) return;
      var f = dir(p.yaw), x = p.pos[0] - f[0] * 0.39, y = p.pos[1] - f[1] * 0.39, z = p.pos[2], A = AN.byId[p.area], inside = A && A.roof ? 1 : 0;
      function at(side, out) { return [x + f[0] * out - f[1] * side, y + f[1] * out + f[0] * side]; }
      SUPPLIES.push({ m: K.Mface(x, y, z, f[0], f[1]), inside: inside, color: A && A.kind === 'crypt' ? [1.5, 1.4, 1.2] : inside ? [1.5, 1.3, 1.1] : [1, 1, 1] });
      [-0.62, 0.62].forEach(function (k) {
        var q = at(k, 0.2); flames(q[0], q[1], z + 2.42, 0.34); flames(q[0], q[1], z + 2.5, 0.22);
        glow(q[0], q[1], z + 2.6, 1.5, [0.3, 0.12, 0.03]);
      });
      var c = at(0, 0.9); K.addFire(V(c[0], z + 2.2, -c[1]), 'torch', A);
      c = at(-0.7, 0.85); K.candles(c[0], c[1], z, 4, 0.16, inside, A, false);
      c = at(0.8, 0.8); K.candles(c[0], c[1], z, 3, 0.12, inside, A, false);
    });
  }
  // The supply rack: a frame of rough timber with quivers, pots, bottles, a sack and a banner between two torches.
  // It stands with its back to local z = 0, 2 m wide.
  function rack(wood, rest) {
    var C = root.CastleCarve, I = new T.Matrix4(), i, k, W = [1, 1, 1], D = [0.55, 0.52, 0.5], HIDE = [0.075, 0.04, 0.022], BAND = [0.16, 0.09, 0.04], CLOTH = [0.42, 0.13, 0.025], CLAY = [0.19, 0.075, 0.038];
    function pole(a, b, r, col, n) { K.seg(wood, I, V(a[0], a[1], a[2]), V(b[0], b[1], b[2]), r, r * 0.88, col || W, n || 9); }
    function cord(pts, r) { rest.add(C.tube(pts, pts.map(function () { return r || 0.013; }), 6, 1), I, ROPE); }
    [-0.9, 0.9].forEach(function (x) { pole([x, 0, 0.14], [x * 0.98, 1.92, 0.12], 0.055); });
    pole([-1.02, 1.78, 0.2], [1.02, 1.83, 0.2], 0.052); pole([-0.98, 0.42, 0.2], [0.98, 0.4, 0.2], 0.045);
    pole([0, 0, 0.14], [0.02, 3.12, 0.13], 0.062, D); pole([-0.36, 2.98, 0.2], [0.38, 3.0, 0.2], 0.026);
    for (i = 0; i < 8; i++) K.box(wood, I, -0.77 + i * 0.22, 1.02 + 0.05 * Math.sin(i * 9), 0.075, 0.185, 1.5 + 0.14 * Math.sin(i * 5.3), 0.04, i % 3 ? W : D, 0, 0, 0.012 * Math.sin(i * 7));
    K.box(wood, I, 0, 0.36, 0.34, 1.86, 0.05, 0.46, W); K.box(wood, I, 0, 0.1, 0.36, 1.7, 0.16, 0.4, D);
    [-0.62, 0.62].forEach(function (x) {                                   // the torches
      pole([x, 1.5, 0.2], [x, 2.34, 0.2], 0.034);
      rest.add(C.turned([[0.03, 2.22], [0.06, 2.28], [0.062, 2.34], [0.05, 2.42], [0.0, 2.46]], 10), M(x, 0, 0.2), [0.02, 0.014, 0.01]);
      [2.2, 2.24].forEach(function (y) { rest.add(new T.TorusGeometry(0.037, 0.009, 6, 12), M(x, y, 0.2, Math.PI / 2, 0, 0), IRON); });
    });
    for (i = 0; i < 6; i++) rest.add(new T.TorusGeometry(0.07, 0.016, 6, 14), M(0.01, 1.74 + i * 0.03, 0.15, Math.PI / 2 + 0.06 * Math.sin(i * 4), 0, 0), ROPE);
    cord([[-0.05, 2.1, 0.18], [-0.3, 1.95, 0.22], [-0.42, 1.82, 0.26], [-0.43, 1.6, 0.25]]); cord([[0.05, 2.1, 0.18], [0.26, 1.98, 0.22], [0.4, 1.82, 0.26], [0.42, 1.62, 0.25]]);
    for (i = 0; i < 4; i++) rest.add(new T.TorusGeometry(0.068, 0.014, 6, 14), M(0.01, 2.06 + i * 0.027, 0.13, Math.PI / 2, 0, 0), ROPE);
    // the banner: a hanging cloth with folds and a torn hem
    var P = [], X = 10, Y = 12, hem = [0, 0.06, -0.05, 0.09, 0.02, -0.08, 0.05, 0.1, -0.03, 0.04, 0];
    function cloth(a, b) { var t = b / Y, w = 0.25 - 0.05 * t; return V(-w + 2 * w * a / X + 0.01, 2.97 - t * (0.86 + hem[a]), 0.235 + 0.022 * Math.sin(a * 1.9 + t * 2) * (0.3 + t)); }
    for (i = 0; i < X; i++) for (k = 0; k < Y; k++) [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]].forEach(function (q) { P.push(cloth(i + q[0], k + q[1])); });
    var g = new T.BufferGeometry().setFromPoints(P); g.computeVertexNormals(); rest.add(g, I, CLOTH);
    [[0.0, 2.62, 0.1], [0.0, 2.62, 0.055]].forEach(function (q) { rest.add(new T.TorusGeometry(q[2], 0.01, 5, 20), M(q[0] + 0.01, q[1], 0.262), [0.5, 0.33, 0.07]); });
    K.box(rest, I, 0.01, 2.6, 0.262, 0.018, 0.42, 0.012, [0.5, 0.33, 0.07]);
    // two quivers full of arrows
    [[-0.72, 0.1], [-0.42, -0.06]].forEach(function (q, n) {
      var B = M(q[0], 0.42, 0.34, -0.1, 0, q[1]), a;
      rest.add(C.turned([[0.09, 0], [0.1, 0.02], [0.105, 0.1], [0.1, 0.12], [0.125, 0.66], [0.135, 0.68], [0.135, 0.76], [0.12, 0.77], [0.11, 0.7]], 14), B, HIDE);
      [0.14, 0.4, 0.71].forEach(function (y) { rest.add(new T.TorusGeometry(0.108 + 0.028 * y, 0.014, 6, 18), K.mul(B, M(0, y, 0, Math.PI / 2, 0, 0)), BAND); });
      for (a = 0; a < 11; a++) {
        var t = a * 2.4, r = 0.085 * Math.sqrt((a + 0.5) / 11), x = Math.cos(t) * r, d = Math.sin(t) * r, h = 0.98 + 0.07 * Math.sin(a * 3 + n);
        K.seg(rest, B, V(x * 0.8, 0.4, d * 0.8), V(x * 1.25, h, d * 1.25), 0.006, 0.006, [0.2, 0.13, 0.07], 5);
        for (var v = 0; v < 2; v++) K.box(rest, B, x * 1.22, h - 0.07, d * 1.22, 0.042, 0.11, 0.003, a % 3 ? [0.28, 0.25, 0.2] : [0.3, 0.03, 0.02], 0, t + v * Math.PI / 2, 0);
      }
    });
    // pots and gourds on strings, herbs, rolled bandages
    [[-0.12, 1.36, 1.0], [0.16, 1.2, 1.1], [-0.1, 0.92, 1.2], [0.2, 0.74, 1.0], [0.1, 1.5, 0.8]].forEach(function (q, n) {
      rest.add(C.turned([[0.03, 0], [0.065, 0.02], [0.082, 0.07], [0.07, 0.13], [0.048, 0.155], [0.062, 0.175], [0.05, 0.18], [0.04, 0.15]], 14), M(q[0], q[1], 0.25, 0.12, 0, 0, q[2]), n === 1 ? [0.035, 0.07, 0.03] : n === 3 ? [0.11, 0.06, 0.035] : CLAY);
      cord([[q[0] - 0.05, q[1] + 0.17, 0.25], [q[0] - 0.01, q[1] + 0.27, 0.22], [q[0], 1.8, 0.24]], 0.006);
    });
    [[-0.22, 1.12], [0.28, 1.0], [0.02, 0.62]].forEach(function (q, n) { for (k = 0; k < 14; k++) { var a = k * 2.4; rest.add(new T.SphereGeometry(0.02, 6, 4), M(q[0] + 0.05 * Math.cos(a), q[1] - k * 0.013, 0.24 + 0.03 * Math.sin(a), 0, 0, a, 1.7, 0.6, 1), n === 2 ? [0.16, 0.14, 0.03] : [0.06, 0.1, 0.025]); } });
    [0, 1, 2].forEach(function (n) { rest.add(new T.CylinderGeometry(0.06, 0.06, 0.16, 14), M(-0.12 + n * 0.02, 0.45 + (n > 1 ? 0.11 : 0), 0.3 + (n % 2) * 0.125, 0, 0.1 * n, Math.PI / 2), [0.3, 0.26, 0.19]); });
    // the sack that hangs open on the right, with bottles in it
    var sack = [[0.0, 0], [0.1, 0.03], [0.19, 0.13], [0.21, 0.27], [0.17, 0.48], [0.09, 0.72], [0.035, 0.94], [0.02, 1.05]];
    rest.add(C.turned(sack, 16), M(0.64, 0.72, 0.28, 0, 0, 0.05, 1, 1, 0.62), HIDE); cord([[0.6, 1.74, 0.28], [0.58, 1.8, 0.22], [0.6, 1.86, 0.18]], 0.016);
  }
  // bottles shine a little: blue against wounds, red for the weapons
  function bottles(g) {
    var C = root.CastleCarve, BLUE = [0.02, 0.09, 0.75], SKY = [0.1, 0.5, 0.72], RED = [0.62, 0.04, 0.02];
    [[0.55, 1.02, 0.42, BLUE], [0.67, 1.1, 0.42, RED], [0.6, 1.2, 0.4, SKY], [0.72, 0.95, 0.42, BLUE], [0.62, 0.9, 0.43, RED],
      [0.3, 0.39, 0.44, BLUE], [0.4, 0.39, 0.5, RED], [0.5, 0.39, 0.42, SKY], [0.18, 0.39, 0.5, SKY], [0.62, 0.39, 0.5, BLUE], [0.74, 0.39, 0.42, RED]].forEach(function (b, i) {
      var tip = i < 5 ? 0.5 * Math.sin(i * 3) : 0;
      g.add(C.turned(i % 3 === 1 ? [[0.0, 0], [0.04, 0.005], [0.055, 0.045], [0.04, 0.085], [0.016, 0.1], [0.016, 0.13], [0.022, 0.135], [0, 0.14]] : [[0.0, 0], [0.034, 0.004], [0.036, 0.1], [0.028, 0.125], [0.013, 0.14], [0.013, 0.175], [0.018, 0.18], [0, 0.185]], 12), M(b[0], b[1], b[2], 0, 0, tip), b[3]);
    });
  }
  // the roof over a station in a yard: slates on rafters, sloping away from the wall; q is the plain block it stands for
  function canopy(q) {
    var b = q.rect, x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2, best = null;
    (K.layout.pickups || []).forEach(function (p) { if (p.rect && Math.hypot(p.pos[0] - x, p.pos[1] - y) < 2) best = p; });
    if (!best) return;
    var f = dir(best.yaw), w = f[0] ? b[3] - b[1] : b[2] - b[0], d = f[0] ? b[2] - b[0] : b[3] - b[1], key = w.toFixed(2);
    (CANOPIES[key] = CANOPIES[key] || { w: w, d: d, list: [] }).list.push({ m: K.Mface(x - f[0] * d / 2, y - f[1] * d / 2, q.floor, f[0], f[1]), inside: 0 });
  }
  function canopyGeo(w, d, slate, wood) {
    var I = new T.Matrix4(), W = [1, 1, 1], tilt = Math.atan2(0.42, d), l = Math.hypot(0.42, d) + 0.16, rows = 6, i, k;
    var R0 = M(0, 0.6, 0, tilt, 0, 0);
    for (i = 0; i < rows; i++) {                                           // slates in rows, each lapping over the one below
      var n = Math.round(w / 0.3), shift = i % 2 ? 0.5 : 0;
      for (k = 0; k < n + (i % 2 ? 1 : 0); k++) {
        var x0 = Math.max(-w / 2 - 0.08, -w / 2 + (k - shift) * w / n), x1 = Math.min(w / 2 + 0.08, -w / 2 + (k + 1 - shift) * w / n);
        K.box(slate, R0, (x0 + x1) / 2, 0.02 + 0.012 * Math.sin(i * 5 + k * 3), (i + 0.5) * l / rows + 0.03, x1 - x0 - 0.012, 0.045, l / rows + 0.09, [0.85 + 0.3 * Math.abs(Math.sin(i * 7 + k * 5)), 1, 1], 0.07, 0, 0);
      }
    }
    for (i = 0; i <= 4; i++) K.box(wood, R0, -w / 2 + 0.12 + i * (w - 0.24) / 4, -0.07, l / 2 - 0.02, 0.1, 0.12, l, W);
    K.box(wood, I, 0, 0.07, d - 0.22, w + 0.12, 0.15, 0.15, W); K.box(wood, I, 0, 0.45, 0.07, w, 0.14, 0.12, W);
  }
  function ropes() {
    (K.layout.grapples || []).forEach(function (g) {
      var h = g.hook, dx = h[0] - g.land[0], dy = h[1] - g.land[1], l = Math.hypot(dx, dy), low = -1e9;
      dx /= l; dy /= l;
      AN.areas.forEach(function (A) { if (A.floor < h[2] - 2 && K.inPoly(A.poly, h[0] + dx * 0.5, h[1] + dy * 0.5)) low = Math.max(low, A.roof ? A.floor + A.height + 0.5 : A.floor); });
      if (low < -100) low = 0;
      K.put('arm', K.Mface(h[0] - dx * 0.95, h[1] - dy * 0.95, h[2] + 0.06, dx, dy, 1, 1, 0.73), 0);
      K.put('hookring', K.Mface(h[0], h[1], h[2], dx, dy), 0);
      K.put('rope', M(h[0], h[2] - 0.12, -h[1], 0, 0, 0, 1, h[2] - low - 2.5, 1), 0);
      glow(h[0], h[1], h[2], 1.3, [0.3, 0.16, 0.04]);
    });
  }

  // ---------- walls, doors, bones ----------

  var ARMED = { guard_room: 1, armoury: 1, barracks: 1, barracks_loft: 1, gatehouse: 1, trophy_room: 1, great_hall: 1, entrance_hall: 1, tower_base: 1, throne_room: 1, smithy: 1 };
  var OSSUARY = { bone_hall: 1, burial_hall: 1, plague_pit: 1, kings_tomb: 2, vault: 2 };
  function walls() {
    AN.areas.forEach(function (A) {
      if (!A.roof) return;
      if (OSSUARY[A.id]) K.series(A, OSSUARY[A.id] === 1 ? 4.2 : 7, 1.05, 'in', 3, function (e, s) {
        var p = K.onEdge(e, s, 0.01);
        K.put('boneWall', K.Mface(p[0], p[1], A.floor, e.nx, e.ny), 1);
        if (OSSUARY[A.id] === 1) K.put('boneWall', K.Mface(p[0], p[1], A.floor + 2, e.nx, e.ny, 1, 0.95, 1), 1);
        else { [-0.5, 0.5].forEach(function (o) { var q = K.onEdge(e, s + o, 0.13); K.put('skullRow', K.Mface(q[0], q[1], A.floor + 2, e.nx, e.ny), 1); }); }
      }, {});
      if (ARMED[A.id]) K.series(A, 6, 0.75, 'in', 4, function (e, s) {
        var p = K.onEdge(e, s, 0.05), m = K.Mface(p[0], p[1], A.floor + 2.6, e.nx, e.ny);
        K.put('sword', K.mul(m, M(0, 0, 0.0, 0, 0, 2.4)), 1); K.put('sword', K.mul(m, M(0, 0, 0.02, 0, 0, -2.4)), 1); K.put('shield', K.mul(m, M(0, 0, 0.04)), 1);
      }, {});
      if (A.kind === 'crypt' || A.role === 'hall') {
        K.series(A, A.kind === 'crypt' ? 6 : 11, 0.5, 'in', 2.6, function (e, s) { var p = K.onEdge(e, s, 0.02); K.put('skeleton', K.Mface(p[0], p[1], A.floor, e.nx, e.ny), 1); }, {});
        for (var k = 0; k < (A.kind === 'crypt' ? 5 : 2); k++) {
          var e = A.edges[(R() * A.edges.length) | 0], q = K.onEdge(e, 0.6 + R() * Math.max(0.1, e.len - 1.2), 0.35 + R() * 1.2);
          if (K.floorFree(A, q[0], q[1], 0.3)) stand('ratReal', q[0], q[1], A.floor, R() * 360, 1);
          if (A.kind === 'crypt' && k < 2) { q = K.onEdge(e, e.len * R(), 1.6 + R() * 2); if (K.floorFree(A, q[0], q[1], 1.1)) { stand('skeletonLying', q[0], q[1], A.floor, R() * 360, 1); K.bloodDecal(q[0], q[1], A.floor, 1.2, 1); } }
        }
      }
    });
  }
  // open door leaves against the wall, on both sides of a way out of doors
  function leaves() {
    AN.areas.forEach(function (A) {
      A.edges.forEach(function (e) {
        e.open.forEach(function (o) {
          if (!o.other || !o.link.covered || o.link.k.breakable || o.half > 1.6 || o.half < 1.1 || A.kind === 'crypt') return;   // a walled-up door has none
          var gate = !A.roof && !o.other.roof && A.id < o.other.id && /garden|yard/.test(A.id + o.other.id), doors = A.roof && !o.other.roof;
          if (!gate && !doors) return;
          [-1, 1].forEach(function (k) {
            var wide = gate ? 1.4 : 1.15, s0 = o.s + k * (o.half + 0.42), s1 = s0 + k * wide, lo = Math.min(s0, s1), hi = Math.max(s0, s1);
            if (lo < 0.2 || hi > e.len - 0.2) return;
            function hit(q) { return hi > q[0] && lo < q[1]; }
            if (e.usedIn.some(hit) || e.shut.some(hit) || e.open.some(function (q) { return q !== o && hit([q.s - q.half - 0.4, q.s + q.half + 0.4]); })) return;
            K.claim(e, lo, hi, 'in');
            var p = K.onEdge(e, (s0 + s1) / 2, 0.14), name = (gate ? 'gateLeaf' : 'doorLeaf') + (k < 0 ? 'A' : 'B');
            stand(name, p[0], p[1], A.floor + 0.02, Math.atan2(e.ny, e.nx) * 180 / Math.PI, A.roof ? 1 : 0);
          });
        });
      });
    });
  }

  // ---------- the few shapes made here ----------

  function simple(fn) { var g = new K.GB(); fn(g, M(0, 0, 0)); return g.geo(); }
  var SHAPES = {
    plinth: function (g, I) { [[0.6, 0, 0.14], [0.54, 0.14, 0.2], [0.46, 0.2, 0.86], [0.52, 0.86, 0.92], [0.58, 0.92, PLINTH]].forEach(function (b, i) { K.box(g, I, 0, (b[1] + b[2]) / 2, 0, b[0], b[2] - b[1], b[0], i === 2 ? WORN : PALE); }); },
    coping: function (g, I) { K.box(g, I, 0, 0.035, 0, 1, 0.07, 1, PALE); K.box(g, I, 0, 0.1, 0, 0.88, 0.06, 0.94, PALE); },
    step: function (g, I) { K.box(g, I, 0, 0.5, 0, 1, 1, 1, PALE); },
    rope: function (g, I) {
      g.add(new T.CylinderGeometry(0.024, 0.024, 1, 7), M(0, -0.5, 0), ROPE);
      g.add(new T.SphereGeometry(0.05, 8, 6), M(0, -1, 0, 0, 0, 0, 1, 0.12, 1), ROPE);
    },
    hookring: function (g) { g.add(new T.TorusGeometry(0.16, 0.028, 8, 24), M(0, -0.04, 0), IRON); g.add(new T.TorusGeometry(0.07, 0.02, 6, 14), M(0, 0.14, 0, 0, Math.PI / 2, 0), IRON); }
  };

  function build(kit) {
    K = kit; T = kit.T; V = kit.V; M = kit.M; AN = kit.AN; S = root.CastleShelf; R = kit.mulberry(777); COLUMNS = {}; SUPPLIES = []; CANOPIES = {};
    if (!S || !S.has('table')) return;
    furniture(); solids(); stations(); ropes(); leaves(); walls();
    if (root.CastleHeap) root.CastleHeap.draw(kit);       // heaps under fallen floors, and the broken edges of their holes (heap.js)
  }
  // the dark where a thing meets the floor: one soft patch under each
  function shades() {
    if (!S || !S.has('table')) return null;
    var soft = 0.5, pos = [], at = [], half = [], idx = [];
    function under(b, z) {
      var w = (b[2] - b[0]) / 2, d = (b[3] - b[1]) / 2, x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2, n = pos.length / 3;
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c) {
        var px = c[0] * (w + soft), py = c[1] * (d + soft);
        pos.push(x + px, z + 0.014, -(y + py)); at.push(px, py); half.push(w, d);
      });
      idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
    (K.layout.furniture || []).forEach(function (f) { under(f.rect, f.pos[2]); });
    AN.solids.forEach(function (q) { if (MODELLED[q.kind]) under(q.rect, q.floor); });
    (K.layout.pickups || []).forEach(function (p) { if (p.rect) under(p.rect, p.pos[2]); });
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('aAt', new T.Float32BufferAttribute(at, 2));
    g.setAttribute('aHalf', new T.Float32BufferAttribute(half, 2));
    g.setIndex(idx);
    var m = new T.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: 'attribute vec2 aAt; attribute vec2 aHalf; varying vec2 vAt; varying vec2 vHalf; varying float vFar;\n' +
        'void main() { vAt = aAt; vHalf = aHalf; vec4 mv = modelViewMatrix * vec4( position, 1.0 ); vFar = exp( - 0.0006 * dot( mv.xyz, mv.xyz ) ); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec2 vAt; varying vec2 vHalf; varying float vFar;\n' +
        'void main() { float d = length( max( abs( vAt ) - vHalf + 0.12, 0.0 ) ); float a = 1.0 - smoothstep( 0.0, 0.55, d ); gl_FragColor = vec4( 0.0, 0.0, 0.0, 0.78 * a * a * vFar ); }'
    });
    var mesh = new T.Mesh(g, m);
    mesh.name = 'castle-look-shades'; mesh.frustumCulled = false; mesh.renderOrder = 2;
    return mesh;
  }
  // after everything has been placed: the shapes of this file
  function finish(INST) {
    if (!S || !S.has('table')) return;
    var stone = K.scanMat('carved');
    Object.keys(SHAPES).forEach(function (n) { if (INST[n]) K.instances('castle-look-' + n, simple(SHAPES[n]), stone, INST[n]); });
    Object.keys(COLUMNS).forEach(function (k) { var c = COLUMNS[k]; K.instances('castle-look-pillar', pierGeo(c.w, c.h), stone, c.list, pierFar(c.w, c.h), 18); });
    if (SUPPLIES.length) {
      var wood = new K.GB(), rest = new K.GB(), glass = new K.GB(), timber = K.scanMat('timber');
      rack(wood, rest); bottles(glass); root.CastleGothic.planar(wood, 0.5);
      K.instances('castle-look-rack', wood.geo(), timber, SUPPLIES);
      K.instances('castle-look-supplies', rest.geo(), K.propMat({ vertexColors: true, roughness: 0.8 }), SUPPLIES);
      K.instances('castle-look-bottles', glass.geo(), K.propMat({ vertexColors: true, roughness: 0.15, emissive: [0.05, 0.06, 0.09] }), SUPPLIES);
      Object.keys(CANOPIES).forEach(function (k) {
        var c = CANOPIES[k], slate = new K.GB(), beams = new K.GB();
        canopyGeo(c.w, c.d, slate, beams); root.CastleGothic.planar(slate, 0.4); root.CastleGothic.planar(beams, 0.5);
        K.instances('castle-look-canopy', slate.geo(), K.scanMat('slate'), c.list); K.instances('castle-look-canopy-beams', beams.geo(), timber, c.list);
      });
    }
  }
  root.CastleFurnish = { build: build, finish: finish, shades: shades, hides: hides };
})(window);
