// The detailed models, unpacked from models.js (tools/prep_models.py makes that file).
// window.CastleShelf: has(name), material(name), parts(name), box(name), tips(name), waiting()
(function (root) {
  'use strict';
  var DATA = root.CASTLE_MODELS || null, T = root.THREE, made = {}, pics = {}, boxes = {}, tipsOf = {}, left = 0;

  // the two leaves of a door are its left and right half
  var HALF = { doorLeafA: ['castleDoor', -1], doorLeafB: ['castleDoor', 1], gateLeafA: ['ironGate', -1], gateLeafB: ['ironGate', 1] };
  function has(name) { return !!(DATA && DATA.models[HALF[name] ? HALF[name][0] : name]); }
  function bytes(text) {
    var s = atob(text), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out.buffer;
  }
  function spread(text, box, w) {            // 16-bit steps inside a box -> numbers
    var a = new Uint16Array(bytes(text)), out = new Float32Array(a.length);
    for (var i = 0; i < a.length; i++) out[i] = box[0][i % w] + a[i] / 65535 * (box[1][i % w] - box[0][i % w]);
    return out;
  }
  function geometry(g) {
    var b = new T.BufferGeometry();
    b.setAttribute('position', new T.BufferAttribute(spread(g.position, g.box, 3), 3));
    b.setAttribute('uv', new T.BufferAttribute(spread(g.uv, g.uvBox, 2), 2));
    b.setAttribute('normal', new T.BufferAttribute(new Int8Array(bytes(g.normal)), 3, true));
    if (typeof g.color === 'string') {
      var c = new Uint8Array(bytes(g.color)), f = new Float32Array(c.length);
      for (var i = 0; i < c.length; i++) f[i] = c[i] * c[i] / 65025;
      b.setAttribute('color', new T.BufferAttribute(f, 3));
    }
    b.setIndex(new T.BufferAttribute(g.points < 65536 ? new Uint16Array(bytes(g.index)) : new Uint32Array(bytes(g.index)), 1));
    return b;
  }
  // up: the picture's top is up on the wall, as the engine counts; the models count from the top
  function picture(key, srgb, up) {
    if (!key) return null;
    if (pics[key]) return pics[key];
    var img = new Image(), t = pics[key] = new T.Texture(img);
    t.flipY = !!up;
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = 4;   // 8 costs a third more time per frame
    if (srgb) t.encoding = T.sRGBEncoding;
    left++;
    img.onload = function () { t.needsUpdate = true; left--; };
    img.onerror = function () { left--; };
    img.src = 'data:image/jpeg;base64,' + DATA.pictures[key];
    return t;
  }
  function half(geo, side) {
    var g = new T.BufferGeometry(), ix = geo.index.array, p = geo.attributes.position, out = [];
    Object.keys(geo.attributes).forEach(function (n) { g.setAttribute(n, geo.attributes[n]); });
    for (var i = 0; i < ix.length; i += 3) if ((p.getX(ix[i]) + p.getX(ix[i + 1]) + p.getX(ix[i + 2])) * side > 0) out.push(ix[i], ix[i + 1], ix[i + 2]);
    g.setIndex(out);
    return g;
  }
  // one entry per material: geo, light (the same with few triangles), and its pictures
  function parts(name) {
    if (!made[name] && HALF[name]) {
      made[name] = parts(HALF[name][0]).map(function (p) { return Object.assign({}, p, { geo: half(p.geo, HALF[name][1]), light: half(p.light, HALF[name][1]) }); });
    }
    if (!made[name]) {
      made[name] = DATA.models[name].groups.map(function (g) {
        return { geo: geometry(g), light: geometry(g.light), color: typeof g.color === 'string' ? null : g.color, own: typeof g.color === 'string', map: picture(g.look.map, true), normal: picture(g.look.normal), arm: picture(g.look.arm) };
      });
    }
    return made[name];
  }
  // a scan of stone, brick or wood: {map, nmap, arm (shade, roughness), metres, angle, gain, tone}
  var SCANS = {};
  function material(name) {
    if (!DATA || !DATA.materials || !DATA.materials[name]) return null;
    if (!SCANS[name]) SCANS[name] = Object.assign({ map: picture(name + '/map', true, true), nmap: picture(name + '/normal', false, true), arm: picture(name + '/arm', false, true) }, DATA.materials[name]);
    return SCANS[name];
  }
  function box(name) {
    if (!boxes[name] && HALF[name]) {
      var w = box(HALF[name][0]), left = HALF[name][1] < 0;
      boxes[name] = [[left ? w[0][0] : 0, w[0][1], w[0][2]], [left ? 0 : w[1][0], w[1][1], w[1][2]]];
    }
    if (!boxes[name]) {
      var b = [[1e9, 1e9, 1e9], [-1e9, -1e9, -1e9]];
      DATA.models[name].groups.forEach(function (g) {
        for (var k = 0; k < 3; k++) { b[0][k] = Math.min(b[0][k], g.box[0][k]); b[1][k] = Math.max(b[1][k], g.box[1][k]); }
      });
      boxes[name] = b;
    }
    return boxes[name];
  }
  // where flames go: the tops of the candles of a candlestick or chandelier
  function tips(name) {
    if (tipsOf[name]) return tipsOf[name];
    var b = box(name), from = b[1][1] - (b[1][1] - b[0][1]) * 0.42, all = [], out = [];
    parts(name).forEach(function (p) {
      var a = p.geo.attributes.position;
      for (var i = 0; i < a.count; i++) if (a.getY(i) > from) all.push([a.getX(i), a.getY(i), a.getZ(i)]);
    });
    all.sort(function (p, q) { return q[1] - p[1]; });
    all.forEach(function (p) {
      for (var i = 0; i < out.length; i++) if (Math.hypot(p[0] - out[i][0], p[2] - out[i][2]) < 0.075) return;
      out.push(p);
    });
    return (tipsOf[name] = out);
  }

  root.CastleShelf = {
    has: has, material: material, parts: parts, box: box, tips: tips,
    waiting: function () { return left; }
  };
})(window);
