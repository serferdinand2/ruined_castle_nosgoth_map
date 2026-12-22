// Draws the castle from window.CASTLE_LAYOUT with three.js r128, lets you walk
// it with CastleWorld, and shows the on-screen text and the map from above.
// Uses window.CastleLook for the mood when it is there. Exposes
// window.CastlePreview. Layout (x, y, z) is three.js (x, z, -y).
(function () {
  'use strict';

  var COLORS = { safe: '#d9a441', open: '#4f8fd9', hall: '#9a6bd1', alley: '#5fae6e', outside: '#6b7280', link: '#b8b0a0',
    crypt: '#c2556b', solid: '#8d8577' };
  var TAGS = { safe: 'SAFE', open: 'OPEN', hall: 'HALLWAY', alley: 'ALLEY', outside: 'OUTSIDE', crypt: 'CATACOMBS' };
  var TEAM = { human: '#5ec8ff', vampire: '#e0413a' };
  var PICKUP = { station: '#4ade80' };
  var TERRAIN = '#34352d';
  var MODES = { human: 'Human', vampire: 'Vampire', fly: 'Flying' };
  var HOOK = '#ff9d3c';
  var DEG = Math.PI / 180;
  var STEP_RISE = 0.2;     // height of one drawn step
  var SURFACE = {          // world wall role -> surface
    wall: 'wall', under: 'under', gablewall: 'under', linkslab: 'under', rail: 'rail', linkwall: 'wall', solid: 'wall'
  };
  var SHADE = { floor: 1, stairs: 0.95, terrain: 1, wall: 0.86, rail: 0.8, roof: 0.72, ceiling: 0.62, under: 0.6 };
  var KEYS = [
    ['W A S D', 'walk'], ['Mouse', 'look around'], ['Space', 'jump'], ['Shift', 'run'],
    ['V', 'vampire: climbs walls, jumps far'], ['E', 'grappling hook, when the cross turns orange (humans only)'], ['F', 'fly (Space up, Ctrl or Q down)'],
    ['1 - 7', 'jump to a level (1 = catacombs)'], ['M', 'map from above (arrows or 1 - 7 change its level)'], ['C', 'mood or plain colours'],
    ['R', 'back to the courtyard'], ['Esc', 'free the mouse']
  ];
  var HELP = 'WASD walk \u00b7 Mouse look \u00b7 Space jump \u00b7 Shift run \u00b7 V vampire \u00b7 E grappling hook \u00b7 ' +
    'F fly (Space up, Q down) \u00b7 1-7 levels \u00b7 M map \u00b7 C colours \u00b7 R courtyard';
  var CSS = [
    '#cp-hud{position:fixed;left:14px;top:12px;z-index:3;pointer-events:none;color:#f3efe6;',
    'font:600 16px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;text-shadow:0 1px 2px #000,0 0 8px #000}',
    '#cp-hud .tag{display:inline-block;margin-left:9px;padding:1px 7px;border-radius:4px;font-size:11px;',
    'letter-spacing:.08em;color:#14110c;text-shadow:none;vertical-align:2px}',
    '#cp-hud .info{font-weight:500;font-size:13px;opacity:.92}',
    '#cp-help{position:fixed;left:0;right:0;bottom:10px;z-index:3;text-align:center;pointer-events:none;',
    'color:#ece5d5;font:500 12px/1.4 system-ui,-apple-system,sans-serif;text-shadow:0 1px 2px #000,0 0 6px #000}',
    '#cp-cross{position:fixed;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;border-radius:2px;',
    'background:rgba(255,255,255,.75);box-shadow:0 0 2px #000;z-index:3;pointer-events:none}',
    '#cp-cross.hook{width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:7px;background:none;border:2px solid '+HOOK+'}',
    '#cp-toast{position:fixed;left:0;right:0;top:22%;z-index:3;text-align:center;pointer-events:none;',
    'color:#fff4d6;font:600 20px/1.3 system-ui,-apple-system,sans-serif;text-shadow:0 1px 3px #000,0 0 10px #000;',
    'opacity:0;transition:opacity .3s}',
    '#cp-overlay{position:fixed;left:0;top:0;right:0;bottom:0;z-index:5;display:flex;align-items:center;',
    'justify-content:center;background:rgba(6,6,10,.42);cursor:pointer}',
    '#cp-overlay .box{background:rgba(18,16,22,.9);border:1px solid #7a6440;border-radius:10px;padding:22px 30px;',
    'color:#efe8d8;font:15px/1.55 system-ui,-apple-system,sans-serif;box-shadow:0 8px 40px rgba(0,0,0,.6)}',
    '#cp-overlay h1{margin:0 0 4px;font-size:26px;color:#f5d58a;font-weight:700}',
    '#cp-overlay p{margin:0 0 12px;opacity:.8}',
    '#cp-overlay td{padding:1px 0}#cp-overlay td:first-child{color:#f5d58a;padding-right:18px;font-weight:600;white-space:nowrap}',
    '#cp-map{position:fixed;left:0;top:0;width:100%;height:100%;z-index:4;display:none;pointer-events:none}',
    '#cp-error{position:fixed;left:20px;top:20px;right:20px;z-index:9;padding:16px;background:#3a1212;color:#ffd9d9;',
    'font:15px/1.5 system-ui,sans-serif;border-radius:8px}'
  ].join('');

  function el(tag, id, parent) {
    var e = document.createElement(tag);
    if (id) e.id = id;
    (parent || document.body).appendChild(e);
    return e;
  }

  function fail(message) {
    console.error('PREVIEW ERROR ' + message);
    var box = el('div', 'cp-error');
    box.textContent = 'The preview could not start: ' + message;
  }

  function flag(params, name) {
    var v = params.get(name);
    return v !== null && v !== '0' && v !== 'false';
  }

  function num(v, fallback) {
    var n = parseFloat(v);
    return isFinite(n) ? n : fallback;
  }

  function start() {
    var style = el('style');
    style.textContent = CSS;
    if (!window.THREE) return fail('three.js did not load. It comes from cdnjs.cloudflare.com, so the first start needs the internet.');
    if (!window.CastleWorld) return fail('world.js is missing from the page.');
    if (!window.CASTLE_LAYOUT) return fail('the page has no layout.');
    try {
      run(window.THREE, window.CastleWorld, window.CASTLE_LAYOUT);
    } catch (e) {
      fail(e && e.stack ? e.stack : String(e));
    }
  }

  function run(THREE, W, layout) {
    var params = new URLSearchParams(location.search);
    var shot = flag(params, 'shot');
    var world = W.build(layout);
    var SLAB = W.SLAB, EYE = W.PLAYER.eye;

    // ---------- renderer, scene, camera ----------
    var renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    document.body.appendChild(renderer.domElement);
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 600);
    camera.rotation.order = 'YXZ';
    var mine = new Set();   // what the engine itself put in the scene
    function own(obj) { mine.add(obj); scene.add(obj); return obj; }
    own(camera);

    var view = { yaw: 90, pitch: 0 };

    // ---------- the look ----------
    // Any error from the look drops it: the engine goes on with its own flat
    // colours and a simple light, and says so once.
    var Look = window.CastleLook || null;
    var lookFailed = false;
    var meshes = [];
    var moodSky = new THREE.Color(0x9aabbd);
    function ownLights() {
      scene.background = moodSky;
      own(new THREE.HemisphereLight(0xe4ecf7, 0x9a8e7e, 0.8));
      var sun = own(new THREE.DirectionalLight(0xffffff, 0.7));
      sun.position.set(60, 110, 40);
    }
    function lookError(e) {
      if (!lookFailed) console.error('LOOK ERROR ' + (e && e.message ? e.message : String(e)));
      lookFailed = true;
      if (!Look) return;
      Look = null;
      scene.children.slice().forEach(function (o) { if (!mine.has(o)) scene.remove(o); });
      camera.children.slice().forEach(function (o) { camera.remove(o); });
      scene.fog = null;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.toneMappingExposure = 1;
      ownLights();
      meshes.forEach(function (m) {
        m.userData.mood = m.userData.flat;
        if (!plain) m.material = m.userData.flat;
      });
    }
    var normalLayout = { areas: world.areaList, links: world.linkList, spawns: world.spawns, pickups: world.pickups,
      towers: world.towers, windows: world.windows, solids: world.solids, shafts: world.shafts, furniture: world.furniture, grapples: world.grapples , plateau: world.plateau};
    var ctx = {
      THREE: THREE, scene: scene, camera: camera, renderer: renderer, layout: normalLayout, colors: COLORS,
      toThree: function (x, y, z) { return new THREE.Vector3(x, z, -y); }
    };
    var plain = false;
    if (Look) {
      try { Look.init(ctx); } catch (e) { lookError(e); }
    } else {
      console.log('LOOK none: flat colours');
      ownLights();
    }

    var linear = renderer.outputEncoding === THREE.sRGBEncoding;
    function colour(hex, f) {
      var c = new THREE.Color(hex);
      if (f != null) c.multiplyScalar(f);
      if (linear) c.convertSRGBToLinear();
      return c;
    }

    // ---------- geometry, one mesh per (kind, surface, material) ----------
    var buckets = {};
    var bucketList = [];
    function bucket(kind, surface, item) {
      var key = kind + '/' + surface;
      var b = buckets[key];
      if (!b) {
        b = buckets[key] = { kind: kind, surface: surface, subs: [], byItem: new Map() };
        bucketList.push(b);
      }
      var sub = b.byItem.get(item);
      if (sub) return sub;
      var mat = null;
      if (Look) {
        try {
          mat = Look.material(kind, surface, item);
          if (!mat || !mat.isMaterial) throw new Error('material(' + kind + ', ' + surface + ') gave no material');
        } catch (e) { lookError(e); mat = null; }
      }
      for (var i = 0; i < b.subs.length; i++) if (b.subs[i].mat === mat) sub = b.subs[i];
      if (!sub) {
        sub = { mat: mat, pos: [], nrm: [], uv: [], col: [], surface: surface, room: null };
        if (world.areas[item.id] === item && item.roof && /^(wall|floor|ceiling)$/.test(surface)) sub.room = item.id;
        b.subs.push(sub);
      } else sub.room = null;
      b.byItem.set(item, sub);
      return sub;
    }

    var LX = 0.76, LY = -0.65;   // where the plain view's light comes from, seen from above
    function tri(sub, a, b, c, ua, ub, uc, hx, hy, hz) {
      var e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
      var e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
      var nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      var nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (nl < 1e-12) return;
      nx /= nl; ny /= nl; nz /= nl;
      if (nx * hx + ny * hy + nz * hz < 0) {
        var t = b; b = c; c = t; t = ub; ub = uc; uc = t;
        nx = -nx; ny = -ny; nz = -nz;
      }
      var lit = Math.abs(nz) > 0.5 ? (nz > 0 ? 1 : 0.5) : 0.45 + 0.55 * Math.abs(nx * LX + ny * LY);
      var shade = (SHADE[sub.surface] || 0.85) * (0.68 + 0.32 * lit);
      var pts = [a, b, c], uvs = [ua, ub, uc];
      for (var i = 0; i < 3; i++) {
        var p = pts[i];
        sub.pos.push(p[0], p[2], -p[1]);
        sub.nrm.push(nx, nz, -ny);
        sub.uv.push(uvs[i][0], uvs[i][1]);
        sub.col.push(shade, shade, shade);
      }
    }
    function quad(sub, p0, p1, p2, p3, u0, u1, u2, u3, hx, hy, hz) {
      tri(sub, p0, p1, p2, u0, u1, u2, hx, hy, hz);
      tri(sub, p0, p2, p3, u0, u2, u3, hx, hy, hz);
    }
    function flatPoly(sub, poly, z, up) {
      var contour = poly.map(function (p) { return new THREE.Vector2(p[0], p[1]); });
      var faces = THREE.ShapeUtils.triangulateShape(contour, []);
      faces.forEach(function (f) {
        var a = poly[f[0]], b = poly[f[1]], c = poly[f[2]];
        tri(sub, [a[0], a[1], z], [b[0], b[1], z], [c[0], c[1], z], a, b, c, 0, 0, up ? 1 : -1);
      });
    }
    function lerp2(p, q, s) { return [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s]; }
    // A strip quad whose top follows the segment's slope, offset by off; cut
    // into n slices across so the slope bends as the walking surface does.
    function slopedFace(sub, seg, off, up) {
      var n = Math.abs(seg.zb - seg.za) < 1e-6 ? 1 : Math.max(2, Math.round(Math.abs(seg.zb - seg.za) / STEP_RISE));
      for (var i = 0; i < n; i++) {
        var s0 = i / n, s1 = (i + 1) / n;
        var z0 = seg.za + (seg.zb - seg.za) * s0 + off, z1 = seg.za + (seg.zb - seg.za) * s1 + off;
        var l0 = lerp2(seg.sl, seg.el, s0), r0 = lerp2(seg.sr, seg.er, s0);
        var l1 = lerp2(seg.sl, seg.el, s1), r1 = lerp2(seg.sr, seg.er, s1);
        quad(sub, [r0[0], r0[1], z0], [r1[0], r1[1], z1], [l1[0], l1[1], z1], [l0[0], l0[1], z0],
          r0, r1, l1, l0, 0, 0, up ? 1 : -1);
      }
    }
    // Drawn steps: the walking slope runs through the middle of each tread.
    function steps(sub, seg) {
      var dz = seg.zb - seg.za, n = Math.max(2, Math.round(Math.abs(dz) / STEP_RISE)), prev = seg.za;
      for (var i = 0; i <= n; i++) {
        var s = i / n, next = i < n ? seg.za + dz * (i + 0.5) / n : seg.zb;
        var l = lerp2(seg.sl, seg.el, s), r = lerp2(seg.sr, seg.er, s);
        if (Math.abs(next - prev) > 1e-6) {
          var w = Math.hypot(l[0] - r[0], l[1] - r[1]), back = next > prev ? -1 : 1;
          quad(sub, [r[0], r[1], prev], [l[0], l[1], prev], [l[0], l[1], next], [r[0], r[1], next],
            [0, prev], [w, prev], [w, next], [0, next], back * seg.dx, back * seg.dy, 0);
        }
        if (i < n) {
          var l1 = lerp2(seg.sl, seg.el, (i + 1) / n), r1 = lerp2(seg.sr, seg.er, (i + 1) / n);
          quad(sub, [r[0], r[1], next], [r1[0], r1[1], next], [l1[0], l1[1], next], [l[0], l[1], next],
            r, r1, l1, l, 0, 0, 1);
        }
        prev = next;
      }
    }

    // Furniture and the solid things that have a model are plain boxes here; the look hides those.
    var furnished = Look && window.CastleFurnish && window.CastleShelf.has('table') ? window.CastleFurnish : null;
    var boxes = { surface: 'box', pos: [], nrm: [], uv: [], col: [] };
    function boxed(o) { return o.role === 'furniture' || !!(furnished && (o.body || o.solid) && furnished.hides(o.body || o.solid)); }
    // where such a thing touches floor, ceiling or wall, the stone behind it shows again
    function behind(s) {
      var r = s.rect, top = s.floor + s.height, x = (r[0] + r[2]) / 2, y = (r[1] + r[3]) / 2, room = null;
      world.areaList.forEach(function (a) { if (a.floor <= s.floor + 0.01 && W.insidePoly(a.polygon, x, y) && (!room || a.floor > room.floor)) room = a; });
      if (!room) return;
      var corners = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
      if (Math.abs(room.floor - s.floor) < 0.01) flatPoly(bucket(room.kind, 'floor', room), corners, s.floor, true);
      if (room.roof && world.mass.solidAt(x, y, top + 0.1)) flatPoly(bucket(room.kind, 'ceiling', room), corners, top, false);
      corners.forEach(function (a, i) {
        var b = corners[(i + 1) % 4], nx = (b[1] - a[1]), ny = (a[0] - b[0]), l = Math.hypot(nx, ny), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        nx /= l; ny /= l;
        if (!world.mass.solidAt(mx + nx * 0.1, my + ny * 0.1, s.floor + 0.1) || !world.mass.solidAt(mx + nx * 0.1, my + ny * 0.1, top - 0.1)) return;
        var u = Math.abs(nx) > 0.5 ? 1 : 0;
        quad(bucket(room.kind, 'wall', room), [a[0], a[1], s.floor], [b[0], b[1], s.floor], [b[0], b[1], top], [a[0], a[1], top],
          [a[u], s.floor], [b[u], s.floor], [b[u], top], [a[u], top], -nx, -ny, 0);
      });
    }
    function kindOf(o) { return o.solid ? 'solid' : o.area ? o.area.kind : 'link'; }
    function itemOf(o) { return o.solid || o.area || o.link || groundItem; }
    var groundItem = { id: 'ground', kind: 'terrain' };
    world.walls.forEach(function (w) {
      if (w.role === 'edge') return;   // the rim stops people, but can't be seen
      var sub = boxed(w) ? boxes : bucket(kindOf(w), SURFACE[w.role] || 'wall', itemOf(w));
      quad(sub, [w.ax, w.ay, w.alo], [w.bx, w.by, w.blo], [w.bx, w.by, w.bhi], [w.ax, w.ay, w.ahi],
        [w.u0, w.alo], [w.u0 + w.len, w.blo], [w.u0 + w.len, w.bhi], [w.u0, w.ahi], w.side * w.nx, w.side * w.ny, 0);
    });

    // Rooms, doorways and the tops of things; the ground itself is drawn below.
    // Crags that stand alone in the valley: x, y, height of the point above the plateau, radius.
    var SPIRES = [[-158, -118, 4, 9], [-186, -60, -14, 14], [-128, -168, -8, 11], [-62, -176, 6, 8], [40, -190, -6, 12], [142, -128, 8, 10],
      [196, -30, -8, 15], [168, 92, 3, 8], [92, 186, -4, 13], [-40, 198, 7, 9], [-172, 128, 0, 12], [-206, 34, 5, 8]];
    // The ground ends at the rim of the cliff.
    var cliff = world.plateau;
    function ground(poly, z) {
      var piece = cliff ? window.CastleCliff.clip(cliff.outline, [poly[0][0], poly[0][1], poly[2][0], poly[2][1]]) : poly;
      if (piece.length > 2) flatPoly(bucket('terrain', 'terrain', groundItem), piece, z, true);
    }
    var TOPS = { floor: 'floor', linkfloor: 'floor', roof: 'roof', walltop: 'under', linktop: 'under', solid: 'wall', tower: 'roof' };
    world.pieces.forEach(function (pc) {
      var link = pc.link, seg = pc.seg;
      if (pc.role === 'core') return;
      if (boxed(pc)) { flatPoly(boxes, pc.poly, pc.z, true); return; }
      if (pc.role === 'gable') slopedFace(bucket(pc.area.kind, 'roof', pc.area), seg, 0, true);
      else if (pc.role === 'strip') {
        steps(bucket('link', 'stairs', link), seg);
        if (!link.covered && link.under === 'open') slopedFace(bucket('link', 'under', link), seg, -SLAB, false);
      } else if (pc.role === 'ground') ground(pc.poly, pc.z);
      else if (pc.indoors && (pc.role === 'linktop' || pc.role === 'walltop')) flatPoly(bucket(pc.indoors.kind, 'wall', pc.indoors), pc.poly, pc.z, true);
      else flatPoly(bucket(kindOf(pc), TOPS[pc.role] || 'floor', itemOf(pc)), pc.poly, pc.z, true);
    });
    if (furnished) world.solids.forEach(function (s) { if (furnished.hides(s)) behind(s); });
    world.soffits.forEach(function (f) { flatPoly(bucket(kindOf(f), f.role, itemOf(f)), f.poly, f.z, false); });
    world.copings.forEach(function (c) {
      var p = c.p;
      quad(bucket('link', 'rail', c.link), p[0], p[1], p[2], p[3], p[0], p[1], p[2], p[3], 0, 0, c.up ? 1 : -1);
    });

    // The ground around the castle: four big pieces that leave out the castle's own ground.
    var B = world.bounds, G = 600;
    [[B.x0 - G, B.y0 - G, B.x1 + G, B.y0], [B.x0 - G, B.y1, B.x1 + G, B.y1 + G], [B.x0 - G, B.y0, B.x0, B.y1], [B.x1, B.y0, B.x1 + G, B.y1]].forEach(function (r) {
      ground([[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], 0);
    });
    if (cliff) {   // the rock face, and the valley far below
      flatPoly(bucket('terrain', 'valley', groundItem), [[-900, -900], [900, -900], [900, 900], [-900, 900]], -cliff.drop, true);
      var face = bucket('terrain', 'cliff', groundItem), rockAt = function (rock, x, y, z) {
        rock.index.forEach(function (v) {
          face.pos.push(rock.pos[v * 3] + x, rock.pos[v * 3 + 2] + z, -rock.pos[v * 3 + 1] - y);
          face.nrm.push(rock.nrm[v * 3], rock.nrm[v * 3 + 2], -rock.nrm[v * 3 + 1]);
          face.uv.push(rock.uv[v * 2], rock.uv[v * 2 + 1]);
          var lit = 0.5 + 0.25 * Math.abs(rock.nrm[v * 3] * LX + rock.nrm[v * 3 + 1] * LY) + 0.25 * Math.max(0, rock.nrm[v * 3 + 2]);
          face.col.push(lit, lit, lit);
        });
      };
      rockAt(window.CastleCliff.build(cliff.outline, cliff.drop), 0, 0, 0);
      SPIRES.forEach(function (p, k) { rockAt(window.CastleCliff.spire(k + 1, p[3], cliff.drop + p[2]), p[0], p[1], p[2]); });
    }

    bucketList.push({ kind: 'solid', surface: 'box', subs: [boxes] });
    bucketList.forEach(function (b) {
      var hex = b.kind === 'terrain' ? TERRAIN : (b.kind === 'link' ? COLORS.link : COLORS[b.kind] || '#888888');
      var plainMat = new THREE.MeshBasicMaterial({ color: colour(hex), vertexColors: true, side: THREE.DoubleSide, fog: false });
      var flat = new THREE.MeshLambertMaterial({ color: colour(hex, SHADE[b.surface] || 0.85), side: THREE.DoubleSide,
        emissive: colour(hex, 0.16) });
      b.subs.forEach(function (sub) {
        var g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(sub.pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(sub.nrm, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(sub.uv, 2));
        g.setAttribute('color', new THREE.Float32BufferAttribute(sub.col, 3));
        var mood = Look && sub.mat ? sub.mat : flat;
        var mesh = own(new THREE.Mesh(g, mood));
        mesh.name = b.kind + '/' + b.surface;
        if (sub === boxes) { boxes.mesh = mesh; mesh.visible = !furnished; }
        mesh.userData.mood = mood;
        mesh.userData.flat = flat;
        mesh.userData.plain = plainMat;
        mesh.userData.room = sub.room;   // the look may leave out rooms that can't be seen
        mesh.userData.kind = b.kind;
        mesh.userData.surface = b.surface;
        meshes.push(mesh);
      });
    });

    // ---------- markers: start points and pickups ----------
    var markers = own(new THREE.Group());
    markers.name = 'markers';
    var column = new THREE.CylinderGeometry(0.4, 0.4, 1.8, 18, 1, true);
    var ring = new THREE.RingGeometry(0.42, 0.62, 28);
    var arrowGeo = new THREE.BufferGeometry();
    arrowGeo.setAttribute('position', new THREE.Float32BufferAttribute([0.95, 0, 0, 0.25, 0, 0.32, 0.25, 0, -0.32], 3));
    var teamMats = {};
    Object.keys(TEAM).forEach(function (t) {
      teamMats[t] = {
        solid: new THREE.MeshBasicMaterial({ color: colour(TEAM[t]), side: THREE.DoubleSide, fog: false }),
        glass: new THREE.MeshBasicMaterial({ color: colour(TEAM[t]), transparent: true, opacity: 0.28,
          depthWrite: false, side: THREE.DoubleSide, fog: false })
      };
    });
    world.spawns.forEach(function (s) {
      var m = teamMats[s.team] || teamMats.human;
      var g = new THREE.Group();
      g.position.set(s.pos[0], (s.pos[2] || 0) + 0.04, -s.pos[1]);
      g.rotation.y = (s.yaw || 0) * DEG;
      var c = new THREE.Mesh(column, m.glass);
      c.position.y = 0.9;
      var r = new THREE.Mesh(ring, m.solid);
      r.rotation.x = -Math.PI / 2;
      g.add(c, r, new THREE.Mesh(arrowGeo, m.solid));
      markers.add(g);
    });
    var spinning = [];
    var crossA = new THREE.BoxGeometry(0.5, 0.16, 0.16), crossB = new THREE.BoxGeometry(0.16, 0.5, 0.16);
    var pickMats = {};
    Object.keys(PICKUP).forEach(function (k) {
      pickMats[k] = new THREE.MeshBasicMaterial({ color: colour(PICKUP[k]), fog: false });
    });
    world.pickups.forEach(function (p) {
      var g = new THREE.Group(), m = pickMats.station;
      g.add(new THREE.Mesh(crossA, m), new THREE.Mesh(crossB, m));
      g.position.set(p.pos[0], (p.pos[2] || 0) + 0.7, -p.pos[1]);
      g.visible = !furnished;
      markers.add(g);
      spinning.push(g);
    });

    var hookMat = new THREE.MeshBasicMaterial({ color: colour(HOOK), fog: false }), hookGeo = new THREE.TorusGeometry(0.2, 0.05, 8, 20);
    world.grapples.forEach(function (g) {
      var m = new THREE.Mesh(hookGeo, hookMat);
      m.position.set(g.hook[0], g.hook[2], -g.hook[1]);
      m.visible = !furnished;
      markers.add(m);
      spinning.push(m);
    });
    var ropeGeo = new THREE.BufferGeometry();
    ropeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    var rope = own(new THREE.Line(ropeGeo, new THREE.LineBasicMaterial({ color: colour('#c9ad72') })));
    rope.visible = false; rope.frustumCulled = false;

    if (Look) {
      try { Look.dress(ctx); } catch (e) { lookError(e); }
    }

    // ---------- on-screen text ----------
    var hud = el('div', 'cp-hud');
    var hudLine = el('div', null, hud);
    var hudName = el('span', null, hudLine);
    var hudTag = el('span', null, hudLine);
    hudTag.className = 'tag';
    var hudInfo = el('div', null, hud);
    hudInfo.className = 'info';
    var cross = el('div', 'cp-cross');
    var toastEl = el('div', 'cp-toast');
    var help = el('div', 'cp-help');
    help.textContent = HELP;
    var overlay = el('div', 'cp-overlay');
    var box = el('div', null, overlay);
    box.className = 'box';
    el('h1', null, box).textContent = 'Click to walk';
    el('p', null, box).textContent = 'Walk through the castle and say what feels wrong.';
    var table = el('table', null, box);
    KEYS.forEach(function (k) {
      var tr = el('tr', null, table);
      el('td', null, tr).textContent = k[0];
      el('td', null, tr).textContent = k[1];
    });
    if (shot) { help.style.display = 'none'; overlay.style.display = 'none'; toastEl.style.display = 'none'; }

    var toastLeft = 0;
    function toast(text) {
      toastEl.textContent = text;
      toastEl.style.opacity = '1';
      toastLeft = 1.8;
    }

    function linkLabel(link) {
      var a = world.areas[link.from], b = world.areas[link.to];
      var what = link.type === 'stairs' ? 'Stairs' : link.type === 'door' ? 'Door' : 'Path';
      return what + ': ' + (a ? a.name : link.from) + ' to ' + (b ? b.name : link.to);
    }

    var hudKey = '';
    function updateHud() {
      var pc = W.standingOn(world, player.x, player.y, player.z);
      var name, tag, hex;
      if (!pc || pc.role === 'ground' || (!pc.area && !pc.link)) {
        name = pc && pc.solid ? pc.solid.name : 'Open ground'; tag = TAGS.outside; hex = COLORS.outside;
      }
      else if (pc.area) {
        name = pc.role === 'roof' || pc.role === 'gable' ? 'Roof of ' + pc.area.name : pc.role === 'walltop' ? 'Wall of ' + pc.area.name : pc.area.name;
        tag = TAGS[pc.area.kind] || pc.area.kind.toUpperCase();
        hex = COLORS[pc.area.kind] || '#888';
      } else {
        name = linkLabel(pc.link); tag = pc.link.type.toUpperCase(); hex = COLORS.link;
      }
      var info = 'Height ' + (Math.round(player.z * 10) / 10).toFixed(1) + ' m \u00b7 ' + MODES[player.mode];
      var key = name + '|' + tag + '|' + info;
      if (key === hudKey) return;
      hudKey = key;
      hudName.textContent = name;
      hudTag.textContent = tag;
      hudTag.style.background = hex;
      hudInfo.textContent = info;
    }

    // ---------- the player ----------
    var LEVEL_KINDS = { safe: 1, open: 1, crypt: 1 }, levels = [];
    world.areaList.forEach(function (a) {
      if (LEVEL_KINDS[a.kind] && levels.indexOf(a.floor) < 0) levels.push(a.floor);
    });
    levels.sort(function (a, b) { return a - b; });
    var home = world.areas.courtyard ? 'courtyard' : (world.areaList[0] && world.areaList[0].id);
    var player = home ? W.spawn(world, home) : { x: 0, y: 0, z: 0, vz: 0, onGround: true, mode: 'human' };
    var walkMode = 'human';

    function teleport(id) {
      if (!world.areas[id]) { toast('No area called ' + id); return false; }
      var p = W.spawn(world, id);
      player.x = p.x; player.y = p.y; player.z = p.z; player.vz = 0;
      player.onGround = player.mode !== 'fly';
      return true;
    }
    function setView(v) {
      v = v || {};
      if (v.pos) {
        player.x = num(v.pos[0], player.x); player.y = num(v.pos[1], player.y); player.z = num(v.pos[2], 0);
        player.vz = 0; player.onGround = false;
      }
      if (v.yaw != null) view.yaw = num(v.yaw, view.yaw);
      if (v.pitch != null) view.pitch = Math.max(-89, Math.min(89, num(v.pitch, view.pitch)));
      placeCamera();
    }
    function setMode(mode) {
      if (!MODES[mode] || mode === player.mode) return;
      if (mode !== 'fly') walkMode = mode;
      player.mode = mode;
      player.vz = 0;
      player.onGround = false;
      toast(MODES[mode]);
    }
    function level(n) {
      var f = levels[n - 1];
      if (f == null) { toast('There is no level ' + n); return; }
      var best = null, size = -1;
      world.areaList.forEach(function (a) {
        if (!LEVEL_KINDS[a.kind] || a.floor !== f) return;
        var s = Math.abs(W.signedArea(a.polygon));
        if (s > size) { size = s; best = a; }
      });
      teleport(best.id);
      toast('Level ' + n + ' \u00b7 ' + f + ' m \u00b7 ' + best.name);
    }

    var camPos = camera.position;
    function placeCamera() {
      camPos.set(player.x, player.z + EYE, -player.y);
      camera.rotation.y = (view.yaw - 90) * DEG;
      camera.rotation.x = view.pitch * DEG;
    }

    // ---------- the grappling hook ----------
    var hook = null;   // the point the cross is on
    function aim() {
      var c = Math.cos(view.pitch * DEG);
      hook = W.aimGrapple(world, player, Math.cos(view.yaw * DEG) * c, Math.sin(view.yaw * DEG) * c, Math.sin(view.pitch * DEG));
      cross.className = hook ? 'hook' : '';
    }
    function grapple() {
      aim();
      if (player.mode === 'vampire') toast('Only humans have a grappling hook');
      else if (hook) W.pull(player, hook);
      else if (!player.pull) toast('No hook point in sight: look for an iron arm with a rope');
    }
    function drawRope() {
      rope.visible = !!player.pull;
      if (!player.pull) return;
      var h = player.pull.to[0], a = ropeGeo.attributes.position;
      a.setXYZ(0, player.x + Math.sin(view.yaw * DEG) * 0.25, player.z + 1.2, -player.y + Math.cos(view.yaw * DEG) * 0.25);
      a.setXYZ(1, h[0], h[2], -h[1]);
      a.needsUpdate = true;
    }

    // ---------- plain view ----------
    var plainSky = new THREE.Color(0xc9d2dc);
    function setPlain(on) {
      plain = !!on;
      for (var i = 0; i < meshes.length; i++) meshes[i].material = plain ? meshes[i].userData.plain : meshes[i].userData.mood;
      if (Look) {
        try { Look.setPlain(plain); } catch (e) { lookError(e); }
      }
      var simple = plain || !Look || !furnished;
      if (boxes.mesh) boxes.mesh.visible = simple;
      spinning.forEach(function (m) { m.visible = simple; });
      if (!Look) scene.background = plain ? plainSky : moodSky;
    }

    // ---------- map from above ----------
    var mapCanvas = el('canvas', 'cp-map');
    var map2d = mapCanvas.getContext('2d');
    var mapStatic = document.createElement('canvas');
    var mapOn = false, mapDirty = true, mapAt = 0;
    function levelOf(z) { var best = 0; levels.forEach(function (f, i) { if (z >= f - 2.9) best = i; }); return best; }
    function mapLevel(i) { mapAt = Math.max(0, Math.min(levels.length - 1, i)); mapDirty = true; if (mapOn) drawMap(); }
    var mt = { s: 1, ox: 0, oy: 0, dpr: 1 };
    function mx(x) { return mt.ox + x * mt.s; }
    function my(y) { return mt.oy - y * mt.s; }
    function tracePoly(g, poly) {
      g.beginPath();
      for (var i = 0; i < poly.length; i++) {
        if (i === 0) g.moveTo(mx(poly[i][0]), my(poly[i][1])); else g.lineTo(mx(poly[i][0]), my(poly[i][1]));
      }
      g.closePath();
    }
    function drawMapStatic() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
      mapCanvas.width = w; mapCanvas.height = h;
      mapStatic.width = w; mapStatic.height = h;
      var g = mapStatic.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      var W2 = window.innerWidth, H2 = window.innerHeight;
      g.fillStyle = 'rgba(10,10,14,0.93)';
      g.fillRect(0, 0, W2, H2);
      // fit everything in, leaving room for the title and the key
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      function grow(x, y) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      world.areaList.forEach(function (a) { a.polygon.forEach(function (p) { grow(p[0], p[1]); }); });
      world.linkList.forEach(function (l) { l.points.forEach(function (p) { grow(p[0], p[1]); }); });
      world.spawns.forEach(function (s) { grow(s.pos[0], s.pos[1]); });
      if (!(x0 < x1)) { x0 = y0 = -10; x1 = y1 = 10; }
      var top = 50, bottom = 56, side = 30;
      mt.s = Math.min((W2 - 2 * side) / (x1 - x0 + 4), (H2 - top - bottom) / (y1 - y0 + 4));
      mt.ox = W2 / 2 - (x0 + x1) / 2 * mt.s;
      mt.oy = top + (H2 - top - bottom) / 2 + (y0 + y1) / 2 * mt.s;
      mt.dpr = dpr;

      // lower things first; a link sorts by its highest point
      var F = levels[mapAt];
      function zs(l) { return l.points.map(function (p) { return p[2]; }); }
      function here(l) { return Math.min.apply(null, zs(l)) === F || Math.max.apply(null, zs(l)) === F; }
      // what lies just below, as a faint shadow to find your way by
      world.areaList.forEach(function (a) {
        if (a.floor >= F || a.kind === 'outside' && F > 0) return;
        if (F > 0 && a.floor < 0) return;
        tracePoly(g, a.polygon);
        g.fillStyle = 'rgba(160,150,140,0.10)'; g.fill();
        g.strokeStyle = 'rgba(200,190,175,0.16)'; g.lineWidth = 1; g.stroke();
      });
      if (F < 0) world.areaList.forEach(function (a) {
        if (a.floor !== 0 || a.kind === 'outside') return;
        tracePoly(g, a.polygon);
        g.strokeStyle = 'rgba(200,190,175,0.16)'; g.lineWidth = 1; g.stroke();
      });
      var shown = world.areaList.filter(function (a) { return a.floor === F; });
      var items = shown.map(function (a) { return { z: a.floor, area: a }; })
        .concat(world.linkList.filter(here).map(function (l) { return { z: F + 0.01, link: l }; }));
      items.sort(function (a, b) { return a.z - b.z; });
      // the solid towers: nothing to walk in, only something to run around
      world.towers.forEach(function (t) {
        g.beginPath();
        g.arc(mt.ox + t.center[0] * mt.s, mt.oy - t.center[1] * mt.s, t.radius * mt.s, 0, 7);
        g.fillStyle = 'rgba(150,140,130,0.35)'; g.fill();
        g.strokeStyle = 'rgba(220,210,195,0.6)'; g.lineWidth = 1.5; g.stroke();
      });
      items.forEach(function (it) {
        if (it.area) {
          var a = it.area;
          tracePoly(g, a.polygon);
          g.globalAlpha = 0.92;
          g.fillStyle = COLORS[a.kind] || '#888';
          g.fill();
          g.globalAlpha = 1;
          g.strokeStyle = 'rgba(0,0,0,0.55)';
          g.lineWidth = 1;
          g.stroke();
        } else {
          var l = it.link, segs = world.linkSegs[l.id];
          segs.forEach(function (s) {
            tracePoly(g, [s.sr, s.er, s.el, s.sl]);
            g.fillStyle = COLORS.link;
            g.fill();
            g.strokeStyle = l.covered ? '#4a443a' : 'rgba(0,0,0,0.4)';
            g.lineWidth = l.covered ? 2 : 1;
            g.stroke();
            if (Math.abs(s.zb - s.za) > 1e-6) {
              var upward = (s.za + s.zb) / 2 > F;
              g.fillStyle = upward ? 'rgba(120,200,120,0.55)' : 'rgba(90,120,220,0.5)'; g.fill();
              // stairs: lines across, closer together toward the top
              var n = Math.max(2, Math.round(Math.abs(s.zb - s.za) / 0.5));
              g.strokeStyle = 'rgba(40,34,26,0.75)';
              g.lineWidth = 1;
              for (var i = 1; i < n; i++) {
                var f = i / n, p = lerp2(s.sl, s.el, f), q = lerp2(s.sr, s.er, f);
                g.beginPath(); g.moveTo(mx(p[0]), my(p[1])); g.lineTo(mx(q[0]), my(q[1])); g.stroke();
              }
            }
          });
        }
      });

      // start points and pickups
      world.solids.forEach(function (s) {
        if (s.floor !== F) return;
        g.fillStyle = 'rgba(30,26,22,0.75)';
        g.fillRect(mx(s.rect[0]), my(s.rect[3]), (s.rect[2] - s.rect[0]) * mt.s, (s.rect[3] - s.rect[1]) * mt.s);
      });
      world.furniture.forEach(function (s) {
        if (s.pos[2] !== F) return;
        g.fillStyle = 'rgba(30,26,22,0.4)';
        g.fillRect(mx(s.rect[0]), my(s.rect[3]), (s.rect[2] - s.rect[0]) * mt.s, (s.rect[3] - s.rect[1]) * mt.s);
      });
      world.shafts.forEach(function (s) {
        if (F !== s.to && F !== levels[0]) return;
        g.strokeStyle = '#ffd166'; g.lineWidth = 2; g.setLineDash([4, 3]);
        g.strokeRect(mx(s.rect[0]), my(s.rect[3]), (s.rect[2] - s.rect[0]) * mt.s, (s.rect[3] - s.rect[1]) * mt.s);
        g.setLineDash([]);
      });
      world.windows.forEach(function (w) {
        if (world.areas[w.area].floor !== F) return;
        g.fillStyle = '#ffe9a8'; g.beginPath(); g.arc(mx(w.pos[0]), my(w.pos[1]), 3, 0, 7); g.fill();
      });
      world.spawns.forEach(function (s) {
        if ((s.pos[2] || 0) !== F) return;
        var x = mx(s.pos[0]), y = my(s.pos[1]), a = -(s.yaw || 0) * DEG;
        g.strokeStyle = '#fff';
        g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 10, y + Math.sin(a) * 10); g.stroke();
        g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2);
        g.fillStyle = TEAM[s.team] || '#fff';
        g.fill(); g.stroke();
      });
      world.pickups.forEach(function (p) {
        if ((p.pos[2] || 0) !== F) return;
        var x = mx(p.pos[0]), y = my(p.pos[1]);
        g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.closePath();
        g.fillStyle = PICKUP[p.type] || '#fff';
        g.fill();
        g.strokeStyle = '#111'; g.lineWidth = 1; g.stroke();
      });

      world.grapples.forEach(function (p) {
        if (p.land[2] !== F) return;
        g.beginPath(); g.arc(mx(p.hook[0]), my(p.hook[1]), 5, 0, 7); g.strokeStyle = HOOK; g.lineWidth = 2.5; g.stroke();
      });

      // labels: biggest areas first, each where it isn't under a higher area or another label
      var placed = [];
      g.font = '600 12px system-ui,-apple-system,sans-serif';
      var order = shown.slice().sort(function (a, b) {
        return Math.abs(W.signedArea(b.polygon)) - Math.abs(W.signedArea(a.polygon));
      });
      order.forEach(function (a) {
        var lines = [a.name];
        var bw = g.measureText(lines[0]).width + 6, bh = 16;
        var cands = [W.middle(world, a.id)];
        var xs = a.polygon.map(function (p) { return p[0]; }), ys = a.polygon.map(function (p) { return p[1]; });
        var ax0 = Math.min.apply(null, xs), ax1 = Math.max.apply(null, xs);
        var ay0 = Math.min.apply(null, ys), ay1 = Math.max.apply(null, ys);
        var grid = [];
        for (var i = 1; i < 12; i++) {
          for (var j = 1; j < 12; j++) {
            var px = ax0 + (ax1 - ax0) * i / 12, py = ay0 + (ay1 - ay0) * j / 12;
            if (W.insidePoly(a.polygon, px, py)) grid.push([px, py, W.edgeDist(a.polygon, px, py)]);
          }
        }
        grid.sort(function (p, q) { return q[2] - p[2]; });
        cands = cands.concat(grid);
        var best = null;
        for (var pass = 0; pass < 2 && !best; pass++) {
          for (var k = 0; k < cands.length; k++) {
            var c = cands[k];
            // the first spot is the area's middle, where the player starts: sit just above it
            var r = { x: mx(c[0]) - bw / 2, y: my(c[1]) - (k === 0 ? bh + 7 : bh / 2), w: bw, h: bh };
            var hit = placed.some(function (o) {
              return r.x < o.x + o.w && o.x < r.x + r.w && r.y < o.y + o.h && o.y < r.y + r.h;
            });
            if (!hit || pass === 1) { best = r; break; }
          }
        }
        if (!best) return;
        placed.push(best);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineJoin = 'round';
        lines.forEach(function (t, i) {
          var x = best.x + best.w / 2, y = best.y + 8 + i * 14;
          g.font = (i === 0 ? '600 12px ' : '500 11px ') + 'system-ui,-apple-system,sans-serif';
          g.strokeStyle = 'rgba(0,0,0,0.85)'; g.lineWidth = 3.5; g.strokeText(t, x, y);
          g.fillStyle = '#fff'; g.fillText(t, x, y);
        });
      });

      // title and key
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.font = '700 17px system-ui,-apple-system,sans-serif';
      g.fillStyle = '#f5d58a';
      g.fillText('Level ' + (mapAt + 1) + ' of ' + levels.length + ': ' + (F < 0 ? 'catacombs' : F === 0 ? 'ground' : F + ' m up'), 20, 24);
      g.font = '500 12px system-ui,-apple-system,sans-serif';
      g.fillStyle = '#cfc8b8';
      g.fillText('Up and down arrows or 1 - ' + levels.length + ' change the level. M closes it. Green stairs go up, blue ones down. Yellow dots are windows.', 250, 25);
      var keyItems = [['SAFE', COLORS.safe], ['OPEN', COLORS.open], ['HALLWAY', COLORS.hall], ['ALLEY', COLORS.alley],
        ['CATACOMBS', COLORS.crypt], ['OUTSIDE', COLORS.outside], ['DOOR', COLORS.link], ['HUMAN START', TEAM.human], ['VAMPIRE START', TEAM.vampire],
        ['AMMO AND HEALTH', PICKUP.station], ['HOOK POINT', HOOK]];
      var kx = 20, ky = H2 - 26;
      g.font = '600 11px system-ui,-apple-system,sans-serif';
      keyItems.forEach(function (k) {
        g.fillStyle = k[1];
        g.fillRect(kx, ky - 6, 14, 12);
        g.fillStyle = '#e8e2d4';
        g.fillText(k[0], kx + 19, ky);
        kx += 19 + g.measureText(k[0]).width + 16;
      });
      mapDirty = false;
    }
    function drawMap() {
      if (mapDirty) drawMapStatic();
      map2d.setTransform(1, 0, 0, 1, 0, 0);
      map2d.clearRect(0, 0, mapCanvas.width, mapCanvas.height);
      map2d.drawImage(mapStatic, 0, 0);
      map2d.setTransform(mt.dpr, 0, 0, mt.dpr, 0, 0);
      if (levelOf(player.z) !== mapAt) return;
      map2d.translate(mx(player.x), my(player.y));
      map2d.rotate(-view.yaw * DEG);
      map2d.beginPath();
      map2d.moveTo(13, 0); map2d.lineTo(-8, 8); map2d.lineTo(-3, 0); map2d.lineTo(-8, -8);
      map2d.closePath();
      map2d.fillStyle = '#ffffff';
      map2d.fill();
      map2d.lineWidth = 2;
      map2d.strokeStyle = '#000000';
      map2d.stroke();
    }
    function showMap(on) {
      mapOn = !!on;
      if (mapOn && mapAt !== levelOf(player.z)) { mapAt = levelOf(player.z); mapDirty = true; }
      mapCanvas.style.display = mapOn ? 'block' : 'none';
      hud.style.display = cross.style.display = mapOn ? 'none' : '';
      if (mapOn) drawMap();
    }

    // ---------- keys and mouse ----------
    var keys = Object.create(null);
    var input = { dx: 0, dy: 0, jump: false, up: false, down: false, run: false };
    var canvas = renderer.domElement;
    function locked() { return document.pointerLockElement === canvas; }
    function lock() {
      try {
        var r = canvas.requestPointerLock();
        if (r && r.catch) r.catch(function () {});
      } catch (e) { /* the page still works with the keys */ }
    }
    overlay.addEventListener('click', lock);
    canvas.addEventListener('click', function () { if (!locked()) lock(); });
    document.addEventListener('pointerlockchange', function () {
      overlay.style.display = locked() || shot ? 'none' : 'flex';
    });
    document.addEventListener('mousemove', function (e) {
      if (!locked()) return;
      view.yaw = (view.yaw - e.movementX * 0.12) % 360;
      view.pitch = Math.max(-89, Math.min(89, view.pitch - e.movementY * 0.12));
    });
    window.addEventListener('keydown', function (e) {
      keys[e.code] = true;
      if (e.code === 'Space' || e.code.indexOf('Arrow') === 0) e.preventDefault();
      if (e.repeat || e.metaKey || e.altKey) return;
      switch (e.code) {
        case 'KeyV': setMode(player.mode === 'vampire' ? 'human' : 'vampire'); break;
        case 'KeyF': setMode(player.mode === 'fly' ? walkMode : 'fly'); break;
        case 'KeyE': grapple(); break;
        case 'KeyM': showMap(!mapOn); break;
        case 'KeyC': setPlain(!plain); toast(plain ? 'Plain colours' : 'Mood view'); break;
        case 'KeyR': if (home) { teleport(home); toast('Back to the ' + world.areas[home].name.toLowerCase()); } break;
        default:
          if (/^Digit[1-7]$/.test(e.code)) { if (mapOn) mapLevel(+e.code.slice(5) - 1); else level(+e.code.slice(5)); }
          else if (mapOn && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) mapLevel(mapAt + (e.code === 'ArrowUp' ? 1 : -1));
      }
    });
    window.addEventListener('keyup', function (e) { keys[e.code] = false; });
    window.addEventListener('blur', function () { for (var k in keys) keys[k] = false; });
    window.addEventListener('resize', function () {
      renderer.setSize(window.innerWidth, window.innerHeight);
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      mapDirty = true;
      if (mapOn) drawMap();
    });

    function readInput(dt) {
      var f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
      var s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
      var turn = (keys.ArrowLeft ? 1 : 0) - (keys.ArrowRight ? 1 : 0);
      if (turn) view.yaw = (view.yaw + turn * 100 * dt) % 360;
      var c = Math.cos(view.yaw * DEG), n = Math.sin(view.yaw * DEG);
      var dx = f * c + s * n, dy = f * n - s * c, l = Math.sqrt(dx * dx + dy * dy);
      if (l > 1) { dx /= l; dy /= l; }
      input.dx = dx; input.dy = dy;
      input.jump = !!keys.Space;
      input.up = !!keys.Space;
      input.down = !!(keys.ControlLeft || keys.ControlRight || keys.KeyQ);
      input.run = !!(keys.ShiftLeft || keys.ShiftRight);
    }

    // ---------- the address ----------
    var at = params.get('at');
    if (at && !teleport(at)) console.warn('PREVIEW no area called ' + at);
    if (params.get('mode') && MODES[params.get('mode')]) {
      player.mode = params.get('mode');
      if (player.mode !== 'fly') walkMode = player.mode;
    }
    var pos = params.get('pos');
    if (pos) {
      var parts = pos.split(',');
      setView({ pos: [parts[0], parts[1], parts[2] != null ? parts[2] : 0] });
    }
    setView({ yaw: num(params.get('yaw'), 90), pitch: num(params.get('pitch'), 0) });
    if (flag(params, 'plain')) setPlain(true);

    // ---------- the frame loop ----------
    var api = {
      ready: false, world: world, player: player, scene: scene, camera: camera, renderer: renderer,
      teleport: teleport, setView: setView, setMode: setMode, setPlain: setPlain, showMap: showMap, level: level
    };
    window.CastlePreview = api;

    var last = 0, clock = 0, hudWait = 0;
    function frame(now) {
      var dt = last ? (now - last) / 1000 : 0;
      last = now;
      if (!(dt > 0)) dt = 0;
      if (dt > 0.1) dt = 0.1;
      clock += dt;
      readInput(dt);
      W.step(world, player, input, dt);
      placeCamera();
      drawRope();
      for (var i = 0; i < spinning.length; i++) spinning[i].rotation.y = clock * 1.6;
      if (Look) {
        try { Look.update(dt, clock, camera); } catch (e) { lookError(e); }
      }
      var whole = !window.CastleShelf || !window.CastleShelf.waiting();   // every picture is here
      renderer.render(scene, camera);
      hudWait -= dt;
      if (hudWait <= 0) { hudWait = 0.1; updateHud(); aim(); }
      if (mapOn) drawMap();
      if (toastLeft > 0) {
        toastLeft -= dt;
        if (toastLeft <= 0) toastEl.style.opacity = '0';
      }
      if (!api.ready && whole) {
        api.ready = true;
        console.log('PREVIEW READY');
      }
      requestAnimationFrame(frame);
    }
    if (params.get('map')) { showMap(true); if (/^[1-7]$/.test(params.get('map')) && params.get('level')) mapLevel(+params.get('level') - 1); }
    updateHud();
    frame(performance.now());
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
