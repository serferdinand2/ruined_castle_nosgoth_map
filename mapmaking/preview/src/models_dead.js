// Bodies, bones and beasts for the castle preview, as plain meshes (no three.js in here, so the same code
// runs in the page and under node). Anything that was alive or carved is a signed distance field: smooth
// unions, meshed with surface nets, thinned to its triangle budget, then pushed back onto the field so the
// normals and the crease shadows come from the true shape. Horns, ribs, ropes, rags and wings are swept.
// Units metres, +y up, +z forward. Colours are linear and dark.
(function (root) {
  'use strict';

  // ---------- numbers, noise, matrices ----------
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function mix(a, b, t) { return a + (b - a) * t; }
  function smooth(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function hash(x, y, z) {
    var h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function noise(x, y, z) {
    var i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = x - i, v = y - j, w = z - k;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
    return mix(mix(mix(hash(i, j, k), hash(i + 1, j, k), u), mix(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v),
      mix(mix(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), mix(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v), w);
  }
  function fbm(x, y, z) { return noise(x, y, z) * 0.62 + noise(x * 2.3 + 7, y * 2.3 + 3, z * 2.3 + 11) * 0.38; }
  function V(x, y, z) { return [x, y, z]; }
  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function mulS(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function len(a) { return Math.sqrt(dot(a, a)); }
  function norm(a) { var l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function lerp(a, b, t) { return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]; }
  // 3x4 matrix, row by row; angles turn like three.js 'XYZ'
  function M(x, y, z, rx, ry, rz, s, sy, sz) {
    var a = Math.cos(rx || 0), b = Math.sin(rx || 0), c = Math.cos(ry || 0), d = Math.sin(ry || 0), e = Math.cos(rz || 0), f = Math.sin(rz || 0);
    if (s === undefined) s = 1;
    if (sy === undefined) sy = s;
    if (sz === undefined) sz = s;
    return [c * e * s, -c * f * sy, d * sz, x, (a * f + b * e * d) * s, (a * e - b * f * d) * sy, -b * c * sz, y,
      (b * f - a * e * d) * s, (b * e + a * f * d) * sy, a * c * sz, z];
  }
  var ID = M(0, 0, 0);
  function mul(a, b) {
    var o = [], r, c;
    for (r = 0; r < 3; r++) {
      for (c = 0; c < 4; c++) {
        o.push(a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0));
      }
    }
    return o;
  }
  function pt(m, p) {
    return [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]];
  }
  function vec(m, p) {
    return [m[0] * p[0] + m[1] * p[1] + m[2] * p[2], m[4] * p[0] + m[5] * p[1] + m[6] * p[2], m[8] * p[0] + m[9] * p[1] + m[10] * p[2]];
  }
  // frame with its y axis from a to b and its z axis towards hint
  function frame(a, b, hint, sx, sy, sz) {
    var y = norm(sub(b, a)), z = hint || [0, 0, 1];
    z = sub(z, mulS(y, dot(z, y)));
    if (len(z) < 1e-4) { z = [1, 0, 0]; z = sub(z, mulS(y, dot(z, y))); }
    z = norm(z);
    var x = cross(y, z);
    sx = sx || 1; sy = sy || 1; sz = sz || sx;
    return [x[0] * sx, y[0] * sy, z[0] * sz, a[0], x[1] * sx, y[1] * sy, z[1] * sz, a[1], x[2] * sx, y[2] * sy, z[2] * sz, a[2]];
  }
  var MIRROR = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

  // ---------- mesh builder ----------
  function Build() { this.p = []; this.n = []; this.c = []; this.i = []; }
  Build.prototype.v = function (p, n, c) {
    this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.c.push(c[0], c[1], c[2]);
    return this.p.length / 3 - 1;
  };
  Build.prototype.tri = function (a, b, c) { this.i.push(a, b, c); };
  // copy a part in, moved by m; tint is a colour factor or a function (colour, point, normal) that changes the colour
  Build.prototype.put = function (g, m, tint) {
    m = m || ID;
    var base = this.p.length / 3, i, n = g.p.length, c = [0, 0, 0], p, q, l;
    var a = m[0], b = m[1], d = m[2], e = m[4], f = m[5], h = m[6], j = m[8], k = m[9], o = m[10];
    // normals go by the cofactors, so stretched bones still shade right
    var A = f * o - h * k, B = h * j - e * o, C = e * k - f * j, D = d * k - b * o, E = a * o - d * j, F = b * j - a * k, G = b * h - d * f, H = d * e - a * h, I = a * f - b * e;
    var flip = a * A + b * B + d * C < 0, s = flip ? -1 : 1, fn = typeof tint === 'function';
    for (i = 0; i < n; i += 3) {
      var x = g.p[i], y = g.p[i + 1], z = g.p[i + 2], u = g.n[i], v = g.n[i + 1], w = g.n[i + 2];
      p = [a * x + b * y + d * z + m[3], e * x + f * y + h * z + m[7], j * x + k * y + o * z + m[11]];
      q = [(A * u + B * v + C * w) * s, (D * u + E * v + F * w) * s, (G * u + H * v + I * w) * s];
      l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2]) || 1;
      q[0] /= l; q[1] /= l; q[2] /= l;
      c[0] = g.c[i]; c[1] = g.c[i + 1]; c[2] = g.c[i + 2];
      if (fn) tint(c, p, q);
      else if (tint) { c[0] *= tint[0]; c[1] *= tint[1]; c[2] *= tint[2]; }
      this.p.push(p[0], p[1], p[2]); this.n.push(q[0], q[1], q[2]); this.c.push(c[0], c[1], c[2]);
    }
    for (i = 0; i < g.i.length; i += 3) {
      if (flip) this.i.push(base + g.i[i], base + g.i[i + 2], base + g.i[i + 1]);
      else this.i.push(base + g.i[i], base + g.i[i + 1], base + g.i[i + 2]);
    }
    return this;
  };
  Build.prototype.both = function (g, m, tint) { this.put(g, m, tint); return this.put(g, mul(MIRROR, m || ID), tint); };
  // normals of the vertices from v0 on, from the faces from i0 on
  Build.prototype.normals = function (v0, i0) {
    var p = this.p, n = this.n, q = this.i, i, k;
    for (i = v0 * 3; i < p.length; i++) n[i] = 0;
    for (i = i0; i < q.length; i += 3) {
      var a = q[i] * 3, b = q[i + 1] * 3, c = q[i + 2] * 3;
      var f = cross([p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]);
      for (k = 0; k < 3; k++) { n[a + k] += f[k]; n[b + k] += f[k]; n[c + k] += f[k]; }
    }
    for (i = v0 * 3; i < p.length; i += 3) {
      var l = Math.sqrt(n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2]);
      if (l < 1e-14) { n[i] = 0; n[i + 1] = 1; n[i + 2] = 0; } else { n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
    }
  };
  // change every vertex: fn(point, normal, colour) edits them in place
  Build.prototype.each = function (fn) {
    for (var i = 0; i < this.p.length; i += 3) {
      var p = [this.p[i], this.p[i + 1], this.p[i + 2]], n = [this.n[i], this.n[i + 1], this.n[i + 2]], c = [this.c[i], this.c[i + 1], this.c[i + 2]];
      fn(p, n, c);
      n = norm(n);
      for (var k = 0; k < 3; k++) { this.p[i + k] = p[k]; this.n[i + k] = n[k]; this.c[i + k] = c[k]; }
    }
    return this;
  };
  Build.prototype.done = function () {
    var p = this.p, q = this.i, map = new Int32Array(p.length / 3).fill(-1), idx = [], vs = [], i, k, n = 0;
    for (i = 0; i < q.length; i += 3) {
      var a = q[i] * 3, b = q[i + 1] * 3, c = q[i + 2] * 3;
      var f = cross([p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]);
      if (dot(f, f) < 1e-16) continue;
      for (k = 0; k < 3; k++) {
        if (map[q[i + k]] < 0) { map[q[i + k]] = n++; vs.push(q[i + k]); }
        idx.push(map[q[i + k]]);
      }
    }
    var o = { position: new Float32Array(n * 3), normal: new Float32Array(n * 3), color: new Float32Array(n * 3), uv: new Float32Array(n * 2), index: new Uint32Array(idx) };
    for (i = 0; i < n; i++) {
      var s = vs[i] * 3, N = norm([this.n[s], this.n[s + 1], this.n[s + 2]]);
      for (k = 0; k < 3; k++) {
        o.position[i * 3 + k] = p[s + k]; o.normal[i * 3 + k] = N[k];
        o.color[i * 3 + k] = clamp(this.c[s + k], 0.0015, 1);
      }
      // one slanted projection for everything: no seams, about one unit per metre
      o.uv[i * 2] = (p[s] + p[s + 2]) * 0.8; o.uv[i * 2 + 1] = p[s + 1] + (p[s] - p[s + 2]) * 0.35;
    }
    return o;
  };

  // ---------- thinning a mesh (edge collapse by quadric error, after Garland and Heckbert) ----------
  // lam keeps triangles from growing too long on flat parts, so the baked colours still have points to sit on
  function thin(P, T, target, lam, imp) {
    var nt = T.length / 3, nv = P.length / 3, i, j, k, it;
    var E = new Float64Array(nt * 4), N = new Float64Array(nt * 3), del = new Uint8Array(nt), dirty = new Uint8Array(nt);
    var Q = new Float64Array(nv * 10), ts = new Int32Array(nv), tc = new Int32Array(nv), edge = new Uint8Array(nv);
    var cap = nt * 3 * 5, R = new Int32Array(cap), nr = 0, alive = nt, W = null;
    var out = [0, 0, 0], d0 = new Uint8Array(512), d1 = new Uint8Array(512);
    if (imp) { W = new Float64Array(nv); for (i = 0; i < nv; i++) W[i] = imp(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); }
    function err(a, x, y, z, b) {
      var q = a * 10, r = b * 10;
      return (Q[q] + Q[r]) * x * x + 2 * (Q[q + 1] + Q[r + 1]) * x * y + 2 * (Q[q + 2] + Q[r + 2]) * x * z + 2 * (Q[q + 3] + Q[r + 3]) * x +
        (Q[q + 4] + Q[r + 4]) * y * y + 2 * (Q[q + 5] + Q[r + 5]) * y * z + 2 * (Q[q + 6] + Q[r + 6]) * y +
        (Q[q + 7] + Q[r + 7]) * z * z + 2 * (Q[q + 8] + Q[r + 8]) * z + Q[q + 9] + Q[r + 9];
    }
    function cost(a, b) {
      var q = a * 10, r = b * 10, A = a * 3, B = b * 3;
      var m0 = Q[q] + Q[r], m1 = Q[q + 1] + Q[r + 1], m2 = Q[q + 2] + Q[r + 2], m3 = Q[q + 3] + Q[r + 3], m4 = Q[q + 4] + Q[r + 4];
      var m5 = Q[q + 5] + Q[r + 5], m6 = Q[q + 6] + Q[r + 6], m7 = Q[q + 7] + Q[r + 7], m8 = Q[q + 8] + Q[r + 8];
      var mx = (P[A] + P[B]) / 2, my = (P[A + 1] + P[B + 1]) / 2, mz = (P[A + 2] + P[B + 2]) / 2;
      var dx = P[A] - P[B], dy = P[A + 1] - P[B + 1], dz = P[A + 2] - P[B + 2], l2 = dx * dx + dy * dy + dz * dz;
      var det = m0 * (m4 * m7 - m5 * m5) - m1 * (m1 * m7 - m5 * m2) + m2 * (m1 * m5 - m4 * m2), e = -1;
      if (!(edge[a] && edge[b]) && Math.abs(det) > 1e-3) {
        var x = -(m3 * (m4 * m7 - m5 * m5) - m1 * (m6 * m7 - m5 * m8) + m2 * (m6 * m5 - m4 * m8)) / det;
        var y = -(m0 * (m6 * m7 - m8 * m5) - m3 * (m1 * m7 - m5 * m2) + m2 * (m1 * m8 - m6 * m2)) / det;
        var z = -(m0 * (m4 * m8 - m5 * m6) - m1 * (m1 * m8 - m6 * m2) + m3 * (m1 * m5 - m4 * m2)) / det;
        if ((x - mx) * (x - mx) + (y - my) * (y - my) + (z - mz) * (z - mz) < l2) { out[0] = x; out[1] = y; out[2] = z; e = Math.max(0, err(a, x, y, z, b)); }
      }
      if (e < 0) {
        var e1 = err(a, P[A], P[A + 1], P[A + 2], b), e2 = err(a, P[B], P[B + 1], P[B + 2], b), e3 = err(a, mx, my, mz, b);
        e = Math.max(0, Math.min(e1, e2, e3));
        if (e3 <= e1 && e3 <= e2) { out[0] = mx; out[1] = my; out[2] = mz; }
        else if (e1 <= e2) { out[0] = P[A]; out[1] = P[A + 1]; out[2] = P[A + 2]; }
        else { out[0] = P[B]; out[1] = P[B + 1]; out[2] = P[B + 2]; }
      }
      e += lam * l2;
      return W ? e * Math.max(W[a], W[b]) : e;
    }
    function costs(t) {
      var a = E[t * 4] = cost(T[t * 3], T[t * 3 + 1]), b = E[t * 4 + 1] = cost(T[t * 3 + 1], T[t * 3 + 2]), c = E[t * 4 + 2] = cost(T[t * 3 + 2], T[t * 3]);
      E[t * 4 + 3] = Math.min(a, b, c);
    }
    function face(t) {
      var a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3;
      var ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      var x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z) || 1;
      N[t * 3] = x / l; N[t * 3 + 1] = y / l; N[t * 3 + 2] = z / l;
    }
    function refs() {
      var n = 0, t, c;
      for (t = 0; t < nt; t++) {
        if (del[t]) continue;
        if (n !== t) {
          for (c = 0; c < 3; c++) { T[n * 3 + c] = T[t * 3 + c]; N[n * 3 + c] = N[t * 3 + c]; }
          for (c = 0; c < 4; c++) E[n * 4 + c] = E[t * 4 + c];
        }
        del[n] = 0; n++;
      }
      nt = n;
      tc.fill(0);
      for (t = 0; t < nt * 3; t++) tc[T[t]]++;
      for (t = 0, n = 0; t < nv; t++) { ts[t] = n; n += tc[t]; tc[t] = 0; }
      for (t = 0; t < nt * 3; t++) { R[ts[T[t]] + tc[T[t]]++] = t; }
      nr = nt * 3;
    }
    function flips(a, b, d) {
      for (var k2 = 0; k2 < tc[a]; k2++) {
        var r = R[ts[a] + k2], t = (r / 3) | 0, s = r - t * 3;
        if (del[t]) continue;
        var i1 = T[t * 3 + (s + 1) % 3], i2 = T[t * 3 + (s + 2) % 3];
        if (i1 === b || i2 === b) { d[k2] = 1; continue; }
        d[k2] = 0;
        var ax = P[i1 * 3] - out[0], ay = P[i1 * 3 + 1] - out[1], az = P[i1 * 3 + 2] - out[2];
        var bx = P[i2 * 3] - out[0], by = P[i2 * 3 + 1] - out[1], bz = P[i2 * 3 + 2] - out[2];
        var x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = Math.sqrt(x * x + y * y + z * z);
        var la = Math.sqrt(ax * ax + ay * ay + az * az), lb = Math.sqrt(bx * bx + by * by + bz * bz);
        if (l < 0.06 * la * lb) return true;
        if ((x * N[t * 3] + y * N[t * 3 + 1] + z * N[t * 3 + 2]) / l < 0.25) return true;
      }
      return false;
    }
    function move(a, b, d) {
      for (var k3 = 0, n = tc[b], s0 = ts[b]; k3 < n; k3++) {
        var r = R[s0 + k3], t = (r / 3) | 0;
        if (del[t]) continue;
        if (d[k3]) { del[t] = 1; alive--; continue; }
        T[r] = a; dirty[t] = 1; face(t); costs(t);
        R[nr++] = r;
      }
    }
    for (i = 0; i < nt; i++) {
      face(i);
      var v0 = T[i * 3] * 3, a = N[i * 3], b = N[i * 3 + 1], c = N[i * 3 + 2], d = -(a * P[v0] + b * P[v0 + 1] + c * P[v0 + 2]);
      for (j = 0; j < 3; j++) {
        k = T[i * 3 + j] * 10;
        Q[k] += a * a; Q[k + 1] += a * b; Q[k + 2] += a * c; Q[k + 3] += a * d; Q[k + 4] += b * b; Q[k + 5] += b * c; Q[k + 6] += b * d; Q[k + 7] += c * c; Q[k + 8] += c * d; Q[k + 9] += d * d;
      }
    }
    refs();
    // open edges only collapse along themselves
    for (i = 0; i < nv; i++) {
      var seen = [];
      for (j = 0; j < tc[i]; j++) {
        var rr = R[ts[i] + j], tt = (rr / 3) | 0, ss = rr - tt * 3;
        seen.push(T[tt * 3 + (ss + 1) % 3], T[tt * 3 + (ss + 2) % 3]);
      }
      for (j = 0; j < seen.length; j++) {
        var cnt = 0;
        for (k = 0; k < seen.length; k++) if (seen[k] === seen[j]) cnt++;
        if (cnt === 1) { edge[i] = 1; break; }
      }
    }
    for (i = 0; i < nt; i++) costs(i);
    for (it = 0; it < 70 && alive > target; it++) {
      if (it % 4 === 0 && it) refs();
      dirty.fill(0);
      var thr = 5e-5 * Math.pow(it + 3, 4.2), keepGoing = true;
      for (i = 0; i < nt && keepGoing; i++) {
        if (del[i] || dirty[i] || E[i * 4 + 3] > thr) continue;
        for (j = 0; j < 3; j++) {
          if (E[i * 4 + j] > thr) continue;
          var i0 = T[i * 3 + j], i1 = T[i * 3 + (j + 1) % 3];
          if (edge[i0] !== edge[i1] || tc[i0] > 250 || tc[i1] > 250) continue;
          cost(i0, i1);
          var px = out[0], py = out[1], pz = out[2];
          if (flips(i0, i1, d0) || flips(i1, i0, d1)) continue;
          P[i0 * 3] = px; P[i0 * 3 + 1] = py; P[i0 * 3 + 2] = pz;
          for (k = 0; k < 10; k++) Q[i0 * 10 + k] += Q[i1 * 10 + k];
          if (W) W[i0] = Math.max(W[i0], W[i1]);
          var start = nr;
          move(i0, i0, d0); move(i0, i1, d1);
          if (nr - start <= tc[i0]) { for (k = 0; k < nr - start; k++) R[ts[i0] + k] = R[start + k]; tc[i0] = nr - start; nr = start; }
          else { ts[i0] = start; tc[i0] = nr - start; }
          break;
        }
        if (alive <= target) keepGoing = false;
        if (nr > cap - 2000) { refs(); keepGoing = false; }
      }
    }
    refs();
    var map = new Int32Array(nv).fill(-1), vo = [], to = new Int32Array(nt * 3), nn = 0;
    for (i = 0; i < nt * 3; i++) {
      k = T[i];
      if (map[k] < 0) { map[k] = nn++; vo.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]); }
      to[i] = map[k];
    }
    return { p: new Float64Array(vo), i: to };
  }

  // ---------- distance fields ----------
  var ST = 32;                       // numbers per shape
  function Field(sym) { this.a = []; this.n = 0; this.sym = !!sym; this.f = null; this.mats = []; this.def = {}; }
  // shapes after this call are given in the frame m
  Field.prototype.on = function (m) { this.f = m || null; return this; };
  Field.prototype.mat = function (c) { this.mats.push(c); return this.mats.length - 1; };
  // o: k (how soft the join is), sub (cut away), m (material), rot [x,y,z], ridge {amp, f, d:[x,y,z], ax, s0, s1, wob}
  Field.prototype.push = function (type, o, body) {
    o = o || {};
    var s = new Array(ST).fill(0), k;
    s[0] = type; s[1] = o.sub ? 1 : 0; s[2] = o.k === undefined ? 0.02 : o.k; s[3] = o.m === undefined ? (this.def.m || 0) : o.m;
    for (k = 0; k < body.length; k++) s[4 + k] = body[k];
    var g = o.ridge;
    if (g) { s[19] = 1; s[20] = g.amp; s[21] = g.f; s[22] = g.d[0]; s[23] = g.d[1]; s[24] = g.d[2]; s[25] = g.ax || 0; s[26] = g.s0 === undefined ? -1e3 : g.s0; s[27] = g.s1 === undefined ? 1e3 : g.s1; s[28] = g.wob || 0; s[30] = g.ph || 0; s[31] = g.cloth || 0; }
    for (k = 0; k < ST; k++) this.a.push(s[k]);
    this.n++;
    return this;
  };
  Field.prototype.rotOf = function (o) {
    var m = o && o.rot ? M(0, 0, 0, o.rot[0], o.rot[1], o.rot[2]) : ID, s = 1;
    if (this.f) { m = mul(this.f, m); s = Math.sqrt(m[0] * m[0] + m[4] * m[4] + m[8] * m[8]); }
    return { r: [m[0] / s, m[4] / s, m[8] / s, m[1] / s, m[5] / s, m[9] / s, m[2] / s, m[6] / s, m[10] / s], s: s };
  };
  Field.prototype.ell = function (c, r, o) {
    if (typeof r === 'number') r = [r, r, r];
    var q = this.rotOf(o), p = this.f ? pt(this.f, c) : c;
    return this.push(0, o, [p[0], p[1], p[2], r[0] * q.s, r[1] * q.s, r[2] * q.s].concat(q.r));
  };
  Field.prototype.box = function (c, h, rd, o) {
    var q = this.rotOf(o), p = this.f ? pt(this.f, c) : c;
    this.push(2, o, [p[0], p[1], p[2], h[0] * q.s, h[1] * q.s, h[2] * q.s].concat(q.r));
    this.a[this.a.length - ST + 29] = rd * q.s;
    return this;
  };
  Field.prototype.cap = function (a, b, r1, r2, o) {
    var s = 1;
    if (r2 === undefined) r2 = r1;
    if (this.f) { s = Math.sqrt(this.f[0] * this.f[0] + this.f[4] * this.f[4] + this.f[8] * this.f[8]); a = pt(this.f, a); b = pt(this.f, b); }
    var d = sub(b, a), l = dot(d, d);
    return this.push(1, o, [a[0], a[1], a[2], d[0], d[1], d[2], r1 * s, (r2 - r1) * s, l > 1e-12 ? 1 / l : 0]);
  };
  // a chain of capsules through points with a radius at each
  Field.prototype.limb = function (ps, rs, o) {
    for (var i = 0; i + 1 < ps.length; i++) this.cap(ps[i], ps[i + 1], rs[i], rs[i + 1], o);
    return this;
  };
  function shape(A, o, x, y, z) {
    var px = x - A[o + 4], py = y - A[o + 5], pz = z - A[o + 6], d, t = A[o];
    if (t === 1) {
      var bx = A[o + 7], by = A[o + 8], bz = A[o + 9], h = (px * bx + py * by + pz * bz) * A[o + 12];
      h = h < 0 ? 0 : h > 1 ? 1 : h;
      px -= bx * h; py -= by * h; pz -= bz * h;
      d = Math.sqrt(px * px + py * py + pz * pz) - A[o + 10] - A[o + 11] * h;
    } else {
      var lx = A[o + 10] * px + A[o + 11] * py + A[o + 12] * pz, ly = A[o + 13] * px + A[o + 14] * py + A[o + 15] * pz, lz = A[o + 16] * px + A[o + 17] * py + A[o + 18] * pz;
      var rx = A[o + 7], ry = A[o + 8], rz = A[o + 9];
      if (t === 0) {
        lx /= rx; ly /= ry; lz /= rz;
        var k0 = Math.sqrt(lx * lx + ly * ly + lz * lz);
        lx /= rx; ly /= ry; lz /= rz;
        var k1 = Math.sqrt(lx * lx + ly * ly + lz * lz);
        d = k1 < 1e-9 ? -Math.min(rx, ry, rz) : k0 * (k0 - 1) / k1;
      } else {
        var rd = A[o + 29];
        lx = Math.abs(lx) - rx + rd; ly = Math.abs(ly) - ry + rd; lz = Math.abs(lz) - rz + rd;
        var ox = lx > 0 ? lx : 0, oy = ly > 0 ? ly : 0, oz = lz > 0 ? lz : 0, m = lx > ly ? lx : ly;
        if (lz > m) m = lz;
        d = Math.sqrt(ox * ox + oy * oy + oz * oz) + (m < 0 ? m : 0) - rd;
      }
    }
    if (A[o + 19] !== 0 && d < 0.06) {
      var s = A[o + 22] * x + A[o + 23] * y + A[o + 24] * z + A[o + 25] * (x < 0 ? -x : x), s0 = A[o + 26], s1 = A[o + 27];
      if (s > s0 && s < s1) {
        var w = Math.min(1, Math.min(s - s0, s1 - s) * 25);
        s = Math.sin(A[o + 21] * s + A[o + 30] + (A[o + 28] !== 0 ? A[o + 28] * Math.sin(9 * y + 6 * x - 7 * z) : 0));
        if (A[o + 31] !== 0) s = 2 * (s < 0 ? -s : s) - 1;     // cloth: round ridges and sharp valleys
        d -= A[o + 20] * w * s;
      }
    }
    return d;
  }
  // the field at a point, over the shapes in L
  function value(A, L, n, x, y, z) {
    var d = 1;
    for (var q = 0; q < n; q++) {
      var o = L[q], e = shape(A, o, x, y, z), k = A[o + 2], h, m;
      if (A[o + 1] === 0) {
        m = d < e ? d : e; h = k - (d > e ? d - e : e - d);
        d = h > 0 ? m - h * h / (4 * k) : m;
      } else {
        e = -e;
        m = d > e ? d : e; h = k - (d > e ? d - e : e - d);
        d = h > 0 ? m + h * h / (4 * k) : m;
      }
    }
    return d;
  }
  // least distance the shape can have at a point (used to leave shapes out of blocks they cannot touch)
  function least(A, o, x, y, z) {
    if (A[o] !== 0) return shape(A, o, x, y, z) - Math.abs(A[o + 20]);
    var px = x - A[o + 4], py = y - A[o + 5], pz = z - A[o + 6], rx = A[o + 7], ry = A[o + 8], rz = A[o + 9];
    var lx = (A[o + 10] * px + A[o + 11] * py + A[o + 12] * pz) / rx, ly = (A[o + 13] * px + A[o + 14] * py + A[o + 15] * pz) / ry, lz = (A[o + 16] * px + A[o + 17] * py + A[o + 18] * pz) / rz;
    var a = Math.sqrt(px * px + py * py + pz * pz) - Math.max(rx, ry, rz), b = (Math.sqrt(lx * lx + ly * ly + lz * lz) - 1) * Math.min(rx, ry, rz);
    return Math.max(a, b) - Math.abs(A[o + 20]);
  }
  // o: cell, tris (budget), ao (how far creases look for shadow), lam, imp (importance), keep(x,y,z) (mesh only there),
  // box [x0,y0,z0,x1,y1,z1], eps (normal step), rough {a, f} (stone or cloth wear), color(c, p, n, open, edge)
  Field.prototype.mesh = function (o) {
    var A = new Float64Array(this.a), n = this.n, sym = this.sym, h = o.cell, i, j, k, q, s, b;
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (q = 0; q < n; q++) {
      s = q * ST;
      if (A[s + 1]) continue;
      for (k = 0; k < 3; k++) {
        var e0, e1, pad = A[s + 2] * 0.3 + Math.abs(A[s + 20]);
        if (A[s] === 1) {
          var ra = A[s + 10], rb = A[s + 10] + A[s + 11], p0 = A[s + 4 + k], p1 = p0 + A[s + 7 + k];
          e0 = Math.min(p0 - ra, p1 - rb); e1 = Math.max(p0 + ra, p1 + rb);
        } else {
          var u = A[s + 10 + k] * A[s + 7], v = A[s + 13 + k] * A[s + 8], w = A[s + 16 + k] * A[s + 9];
          var r = A[s] === 0 ? Math.sqrt(u * u + v * v + w * w) : Math.abs(u) + Math.abs(v) + Math.abs(w);
          e0 = A[s + 4 + k] - r; e1 = A[s + 4 + k] + r;
        }
        lo[k] = Math.min(lo[k], e0 - pad); hi[k] = Math.max(hi[k], e1 + pad);
      }
    }
    if (sym) { hi[0] = Math.max(hi[0], -lo[0]); lo[0] = -hi[0]; }
    if (o.box) for (k = 0; k < 3; k++) { lo[k] = Math.max(lo[k], o.box[k]); hi[k] = Math.min(hi[k], o.box[k + 3]); }
    var BL = 6, D = [0, 0, 0], NB = [0, 0, 0];
    for (k = 0; k < 3; k++) {
      lo[k] -= h * 1.37;
      NB[k] = Math.ceil((hi[k] + h * 1.4 - lo[k]) / h / BL); D[k] = NB[k] * BL;
    }
    var sx = D[0] + 1, sy = D[1] + 1, sz = D[2] + 1, ux = 1, uy = sx, uz = sx * sy;
    var val = new Float32Array(sx * sy * sz).fill(9), cell = new Int32Array(sx * sy * sz).fill(-1);
    var rad = h * BL * 0.5 * 1.7321, L = new Int32Array(n), live = [], m, d;
    function list(x, y, z, reach, out) {
      var c = 0;
      for (var t = 0; t < n; t++) if (least(A, t * ST, sym && x < 0 ? -x : x, y, z) < reach + A[t * ST + 2]) out[c++] = t * ST;
      return c;
    }
    var pos = [], tri = [], bx, by, bz, x, y, z, ix;
    for (bz = 0; bz < NB[2]; bz++) for (by = 0; by < NB[1]; by++) for (bx = 0; bx < NB[0]; bx++) {
      x = lo[0] + (bx + 0.5) * BL * h; y = lo[1] + (by + 0.5) * BL * h; z = lo[2] + (bz + 0.5) * BL * h;
      m = list(x, y, z, rad * 1.05, L);
      if (!m) continue;
      d = value(A, L, m, sym ? Math.abs(x) : x, y, z);
      if (d < -rad * 1.7) {
        for (k = 0; k <= BL; k++) for (j = 0; j <= BL; j++) for (i = 0; i <= BL; i++) { ix = (bx * BL + i) + (by * BL + j) * uy + (bz * BL + k) * uz; if (val[ix] === 9) val[ix] = -1; }
        continue;
      }
      live.push(bx, by, bz);
      for (k = 0; k <= BL; k++) for (j = 0; j <= BL; j++) for (i = 0; i <= BL; i++) {
        ix = (bx * BL + i) + (by * BL + j) * uy + (bz * BL + k) * uz;
        if (val[ix] !== 9) continue;
        x = lo[0] + (bx * BL + i) * h;
        val[ix] = value(A, L, m, sym && x < 0 ? -x : x, lo[1] + (by * BL + j) * h, lo[2] + (bz * BL + k) * h);
      }
    }
    // one point per cell the surface runs through, at the middle of its edge crossings (in cell units)
    var C = new Float64Array(8);
    for (b = 0; b < live.length; b += 3) {
      for (k = 0; k < BL; k++) for (j = 0; j < BL; j++) for (i = 0; i < BL; i++) {
        var gx = live[b] * BL + i, gy = live[b + 1] * BL + j, gz = live[b + 2] * BL + k;
        ix = gx + gy * uy + gz * uz;
        C[0] = val[ix]; C[1] = val[ix + ux]; C[2] = val[ix + uy]; C[3] = val[ix + ux + uy]; C[4] = val[ix + uz]; C[5] = val[ix + ux + uz]; C[6] = val[ix + uy + uz]; C[7] = val[ix + ux + uy + uz];
        var neg = 0;
        for (q = 0; q < 8; q++) if (C[q] < 0) neg++;
        if (neg === 0 || neg === 8) continue;
        if (o.keep && !o.keep(lo[0] + (gx + 0.5) * h, lo[1] + (gy + 0.5) * h, lo[2] + (gz + 0.5) * h)) continue;
        var ax = 0, ay = 0, az = 0, cnt = 0, t;
        for (q = 0; q < 8; q++) {
          if (!(q & 1) && (C[q] < 0) !== (C[q | 1] < 0)) { t = C[q] / (C[q] - C[q | 1]); ax += t; ay += (q >> 1) & 1; az += q >> 2; cnt++; }
          if (!(q & 2) && (C[q] < 0) !== (C[q | 2] < 0)) { t = C[q] / (C[q] - C[q | 2]); ax += q & 1; ay += t; az += q >> 2; cnt++; }
          if (!(q & 4) && (C[q] < 0) !== (C[q | 4] < 0)) { t = C[q] / (C[q] - C[q | 4]); ax += q & 1; ay += (q >> 1) & 1; az += t; cnt++; }
        }
        cell[ix] = pos.length / 3;
        pos.push(gx + ax / cnt, gy + ay / cnt, gz + az / cnt);
      }
    }
    function far(p, r2) { var X = pos[p * 3] - pos[r2 * 3], Y = pos[p * 3 + 1] - pos[r2 * 3 + 1], Z = pos[p * 3 + 2] - pos[r2 * 3 + 2]; return X * X + Y * Y + Z * Z; }
    function quad(a, b2, c, d2, flip) {
      if (a < 0 || b2 < 0 || c < 0 || d2 < 0) return;
      if (flip) { var t2 = b2; b2 = d2; d2 = t2; }
      if (far(a, c) <= far(b2, d2)) tri.push(a, b2, c, a, c, d2); else tri.push(a, b2, d2, b2, c, d2);
    }
    for (b = 0; b < live.length; b += 3) {
      for (k = 0; k < BL; k++) for (j = 0; j < BL; j++) for (i = 0; i < BL; i++) {
        ix = (live[b] * BL + i) + (live[b + 1] * BL + j) * uy + (live[b + 2] * BL + k) * uz;
        if (cell[ix] < 0) continue;
        var sgn = val[ix] < 0;
        if (ix >= uy + uz && sgn !== (val[ix + ux] < 0)) quad(cell[ix], cell[ix - uy], cell[ix - uy - uz], cell[ix - uz], !sgn);
        if (ix >= ux + uz && sgn !== (val[ix + uy] < 0)) quad(cell[ix], cell[ix - uz], cell[ix - ux - uz], cell[ix - ux], !sgn);
        if (ix >= ux + uy && sgn !== (val[ix + uz] < 0)) quad(cell[ix], cell[ix - ux], cell[ix - ux - uy], cell[ix - uy], !sgn);
      }
    }
    var imp = o.imp ? function (X, Y, Z) { return o.imp(lo[0] + X * h, lo[1] + Y * h, lo[2] + Z * h); } : null;
    var g = thin(new Float64Array(pos), new Int32Array(tri), o.tris || 1e9, o.lam === undefined ? 0.006 : o.lam, imp);
    return this.dress(A, g, lo, h, o, list);
  };
  // push the thinned points back onto the field, then take normals, crease shadow and colour from it
  Field.prototype.dress = function (A, g, lo, h, o, list) {
    var nv = g.p.length / 3, sym = this.sym, mats = this.mats, R = { p: new Float64Array(nv * 3), n: new Float64Array(nv * 3), c: new Float64Array(nv * 3), i: g.i };
    var ao = o.ao || 0.08, eps = o.eps || h * 0.6, bs = Math.max(h * 5, ao * 0.5), cache = {}, i, k, q, fn = new Float64Array(nv * 3), F = g.i, P = R.p;
    for (i = 0; i < nv; i++) for (k = 0; k < 3; k++) P[i * 3 + k] = lo[k] + g.p[i * 3 + k] * h;
    for (i = 0; i < F.length; i += 3) {
      var a = F[i] * 3, b = F[i + 1] * 3, c = F[i + 2] * 3;
      var f = norm(cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]));
      for (k = 0; k < 3; k++) { fn[a + k] += f[k]; fn[b + k] += f[k]; fn[c + k] += f[k]; }
    }
    var G = [0, 0, 0], rough = o.rough, col = [0, 0, 0], AO = [0.18, 0.42, 1];
    for (i = 0; i < nv; i++) {
      var x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      var key = Math.floor((x - lo[0]) / bs) + ',' + Math.floor((y - lo[1]) / bs) + ',' + Math.floor((z - lo[2]) / bs), L = cache[key];
      if (!L) {
        L = new Int32Array(this.n);
        var cx = lo[0] + (Math.floor((x - lo[0]) / bs) + 0.5) * bs, cy = lo[1] + (Math.floor((y - lo[1]) / bs) + 0.5) * bs, cz = lo[2] + (Math.floor((z - lo[2]) / bs) + 0.5) * bs;
        L = cache[key] = L.subarray(0, list(cx, cy, cz, bs * 0.87 + ao * 1.1, L));
      }
      var m = L.length, at = function (X, Y, Z) { return value(A, L, m, sym && X < 0 ? -X : X, Y, Z); };
      for (var pass = 0; pass < 2; pass++) {
        var e1 = at(x + eps, y - eps, z - eps), e2 = at(x - eps, y - eps, z + eps), e3 = at(x - eps, y + eps, z - eps), e4 = at(x + eps, y + eps, z + eps);
        G[0] = e1 - e2 - e3 + e4; G[1] = -e1 - e2 + e3 + e4; G[2] = -e1 + e2 - e3 + e4;
        var gl = Math.sqrt(G[0] * G[0] + G[1] * G[1] + G[2] * G[2]) || 1;
        G[0] /= gl; G[1] /= gl; G[2] /= gl;
        if (pass) break;
        var dd = clamp(at(x, y, z) / Math.max(0.35, gl / (4 * eps)), -h * 0.8, h * 0.8);
        x -= G[0] * dd; y -= G[1] * dd; z -= G[2] * dd;
      }
      var open = 0, edge;
      for (k = 0; k < 3; k++) { q = AO[k] * ao; open += clamp(at(x + G[0] * q, y + G[1] * q, z + G[2] * q) / q, -0.2, 1) / 3; }
      q = ao * 0.14;
      edge = clamp((at(x - G[0] * q, y - G[1] * q, z - G[2] * q) + q) / q, 0, 1);
      var nn = norm([fn[i * 3], fn[i * 3 + 1], fn[i * 3 + 2]]), gm = o.geo === undefined ? 0.25 : o.geo, N = norm([G[0] + nn[0] * gm, G[1] + nn[1] * gm, G[2] + nn[2] * gm]);
      // colour: the nearest material, or that of a cut when the point sits on it
      var w = 0, cut = 0, cc = null;
      col[0] = col[1] = col[2] = 0;
      for (q = 0; q < m; q++) {
        var s = L[q], ds = shape(A, s, sym && x < 0 ? -x : x, y, z), mc = mats[A[s + 3]];
        if (A[s + 1]) { if (A[s + 3] && Math.abs(ds) < 0.005) { cut = Math.max(cut, 1 - Math.abs(ds) / 0.005); cc = mc; } continue; }
        var ww = 1 / (2e-6 + Math.max(0, ds) * Math.max(0, ds));
        w += ww; col[0] += mc[0] * ww; col[1] += mc[1] * ww; col[2] += mc[2] * ww;
      }
      for (k = 0; k < 3; k++) { col[k] /= w || 1; if (cc) col[k] = mix(col[k], cc[k], cut); }
      if (rough) {
        var rf = rough.f, r0 = fbm(x * rf, y * rf, z * rf), st = 0.35 / rf;
        var rx = fbm((x + st) * rf, y * rf, z * rf) - r0, ry = fbm(x * rf, (y + st) * rf, z * rf) - r0, rz = fbm(x * rf, y * rf, (z + st) * rf) - r0;
        var tn = rx * N[0] + ry * N[1] + rz * N[2], rs = rough.a / st * (rough.n || 1);
        x += N[0] * (r0 - 0.5) * rough.a; y += N[1] * (r0 - 0.5) * rough.a; z += N[2] * (r0 - 0.5) * rough.a;
        N = norm([N[0] - (rx - tn * N[0]) * rs, N[1] - (ry - tn * N[1]) * rs, N[2] - (rz - tn * N[2]) * rs]);
      }
      var p3 = [x, y, z];
      if (o.color) o.color(col, p3, N, clamp(open, 0, 1), edge);
      for (k = 0; k < 3; k++) { P[i * 3 + k] = p3[k]; R.n[i * 3 + k] = N[k]; R.c[i * 3 + k] = col[k]; }
    }
    return R;
  };

  // ---------- swept and sheet shapes ----------
  // n points of a smooth curve through ps
  function curve(ps, n) {
    var out = [], m = ps.length - 1, i, k;
    for (i = 0; i < n; i++) {
      var t = i / (n - 1) * m, s = Math.min(m - 1, Math.floor(t)), u = t - s, a = ps[Math.max(0, s - 1)], b = ps[s], c = ps[s + 1], d = ps[Math.min(m, s + 2)], p = [];
      for (k = 0; k < 3; k++) p.push(0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u * u * u));
      out.push(p);
    }
    return out;
  }
  // o: hint (where the section's first axis points), flat (second axis over first), col, color(c, t, a, p, n),
  // end0/end1 (length of the pointed or rounded end in radii, 0 for a flat lid, null for open), lobe [count, depth, turns]
  function tube(B, ps, rad, sides, o) {
    var n = ps.length, i, j, U = o.hint || [0.3, 0.5, 0.81], rings = [], fl = o.flat || 1, T, W, a, r;
    for (i = 0; i < n; i++) {
      T = norm(sub(ps[Math.min(n - 1, i + 1)], ps[Math.max(0, i - 1)]));
      var h = o.hint || U;
      U = sub(h, mulS(T, dot(h, T)));
      if (len(U) < 1e-3) U = cross(T, Math.abs(T[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
      U = norm(U); W = cross(T, U);
      var t = i / (n - 1), ring = [];
      r = typeof rad === 'function' ? rad(t) : rad[i];
      for (j = 0; j < sides; j++) {
        a = j / sides * 6.28319 + (o.turn || 0);
        var rr = r, ca = Math.cos(a), sa = Math.sin(a), deep = 0;
        if (o.lobe) { deep = 0.5 - 0.5 * Math.cos(a * o.lobe[0] + t * o.lobe[2] * 6.28319); rr *= 1 - o.lobe[1] * deep; }
        var p = add(ps[i], add(mulS(U, ca * rr), mulS(W, sa * rr * fl))), N = norm(add(mulS(U, ca * fl), mulS(W, sa))), c = o.col.slice();
        if (o.lobe) { c[0] *= 1 - deep * 0.6; c[1] *= 1 - deep * 0.6; c[2] *= 1 - deep * 0.6; }
        if (o.color) o.color(c, t, a, p, N);
        ring.push(B.v(p, N, c));
      }
      rings.push(ring);
      for (j = 0; i && j < sides; j++) {
        var q = (j + 1) % sides;
        B.tri(rings[i - 1][j], rings[i - 1][q], ring[q]); B.tri(rings[i - 1][j], ring[q], ring[j]);
      }
      var e = i === 0 ? o.end0 : i === n - 1 ? o.end1 : null;
      if (e !== null && e !== undefined) {
        var dir = i === 0 ? mulS(T, -1) : T, tip = add(ps[i], mulS(dir, r * e)), tc = o.col.slice();
        if (o.color) o.color(tc, t, 0, tip, dir);
        var at = ring;
        if (e === 0) { at = []; for (j = 0; j < sides; j++) { var s3 = ring[j] * 3; at.push(B.v(B.p.slice(s3, s3 + 3), dir, B.c.slice(s3, s3 + 3))); } }
        var ti = B.v(tip, dir, tc);
        for (j = 0; j < sides; j++) { q = (j + 1) % sides; if (i === 0) B.tri(ti, at[q], at[j]); else B.tri(ti, at[j], at[q]); }
      }
    }
    return B;
  }
  // drop the loose scraps a torn sheet leaves: keep what hangs on the held points, or the largest piece
  function whole(B, i0, held) {
    var q = B.i, n = (q.length - i0) / 3, at = {}, group = new Int32Array(n).fill(-1), size = [], keep = [], t, k, e;
    for (t = 0; t < n; t++) for (k = 0; k < 3; k++) {
      var a = q[i0 + t * 3 + k], b = q[i0 + t * 3 + (k + 1) % 3];
      e = Math.min(a, b) + ',' + Math.max(a, b);
      (at[e] = at[e] || []).push(t);
    }
    for (t = 0; t < n; t++) {
      if (group[t] >= 0) continue;
      var g = size.length, todo = [t], hold = false;
      size.push(0); group[t] = g;
      while (todo.length) {
        var c = todo.pop(), on = 0;
        size[g]++;
        for (k = 0; k < 3; k++) {
          a = q[i0 + c * 3 + k]; b = q[i0 + c * 3 + (k + 1) % 3];
          if (held && held(a)) on++;
          at[Math.min(a, b) + ',' + Math.max(a, b)].forEach(function (x) { if (group[x] < 0) { group[x] = g; todo.push(x); } });
        }
        if (on > 1) hold = true;
      }
      keep.push(hold);
    }
    var most = Math.max.apply(null, size), out = [];
    for (t = 0; t < n; t++) if (held ? keep[group[t]] : size[group[t]] > most * 0.4) out.push(q[i0 + t * 3], q[i0 + t * 3 + 1], q[i0 + t * 3 + 2]);
    q.length = i0;
    for (t = 0; t < out.length; t++) q.push(out[t]);
  }
  // a sheet from f(u, v) -> point; skip(u, v) leaves holes; thick makes it two skins; color(c, u, v, p, n)
  function sheet(B, nu, nv, f, o) {
    var skins = o.thick ? 2 : 1, s, i, j, grid = [];
    for (j = 0; j <= nv; j++) for (i = 0; i <= nu; i++) {
      var sh = o.shake && j ? o.shake : 0, du = sh && i && i < nu ? (hash(i, j, 5) - 0.5) * sh / nu : 0, dv = sh && j < nv ? (hash(i % nu, j, 9) - 0.5) * sh / nv : 0;
      grid.push(f(i / nu + du, j / nv + dv));
    }
    for (s = 0; s < skins; s++) {
      var v0 = B.p.length / 3, i0 = B.i.length;
      for (j = 0; j <= nv; j++) for (i = 0; i <= nu; i++) B.v(grid[j * (nu + 1) + i], [0, 1, 0], o.col);
      for (j = 0; j < nv; j++) for (i = 0; i < nu; i++) {
        var a = v0 + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1, odd = (i + j) & 1, k1 = odd ? [a, b, c] : [a, d, c], k2 = odd ? [b, d, c] : [a, b, d];
        if (!o.skip || !o.skip((i + (odd ? 0.33 : 0.33)) / nu, (j + (odd ? 0.33 : 0.67)) / nv)) { if (s) B.tri(k1[0], k1[2], k1[1]); else B.tri(k1[0], k1[1], k1[2]); }
        if (!o.skip || !o.skip((i + 0.67) / nu, (j + (odd ? 0.67 : 0.33)) / nv)) { if (s) B.tri(k2[0], k2[2], k2[1]); else B.tri(k2[0], k2[1], k2[2]); }
      }
      if (o.skip) whole(B, i0, o.held ? function (q) { var x = (q - v0) % (nu + 1); return q - v0 <= nu || x === 0 || x === nu; } : null);
      B.normals(v0, i0);
      if (o.wrap) {
        // the seam of a closed sheet shades as one
        for (j = 0; j <= nv; j++) {
          var l = (v0 + j * (nu + 1)) * 3, r = l + nu * 3, nn = norm([B.n[l] + B.n[r], B.n[l + 1] + B.n[r + 1], B.n[l + 2] + B.n[r + 2]]);
          for (i = 0; i < 3; i++) B.n[l + i] = B.n[r + i] = nn[i];
        }
      }
      for (j = 0; j <= nv; j++) for (i = 0; i <= nu; i++) {
        var q = (v0 + j * (nu + 1) + i) * 3, p = B.p.slice(q, q + 3), n = B.n.slice(q, q + 3), k, col = o.col.slice();
        if (o.color) o.color(col, i / nu, j / nv, p, n);
        for (k = 0; k < 3; k++) { if (o.thick) B.p[q + k] += n[k] * o.thick; B.c[q + k] = col[k]; }
      }
    }
    return B;
  }
  function link(B, m, R, r, stretch, col) {
    var ps = [], i, j, g = new Build();
    for (i = 0; i <= 9; i++) { var a = i / 9 * 6.28319; ps.push([Math.cos(a) * R, Math.sin(a) * R * stretch, 0]); }
    // closed ring: take the tangents round the join
    var rings = [];
    for (i = 0; i < 9; i++) {
      var T = norm(sub(ps[i + 1], ps[(i + 8) % 9])), U = [0, 0, 1], W = cross(T, U), ring = [];
      for (j = 0; j < 5; j++) {
        var b = j / 5 * 6.28319, N = add(mulS(U, Math.cos(b)), mulS(W, Math.sin(b))), k = 0.75 + 0.5 * noise(i * 1.7 + m[7] * 31, j * 1.3, m[3] * 9);
        ring.push(g.v(add(ps[i], mulS(N, r)), N, mulS(col, k)));
      }
      rings.push(ring);
    }
    for (i = 0; i < 9; i++) for (j = 0; j < 5; j++) {
      var x = rings[i], y = rings[(i + 1) % 9], q = (j + 1) % 5;
      g.tri(x[j], x[q], y[q]); g.tri(x[j], y[q], y[j]);
    }
    return B.put(g, m);
  }
  function chain(B, y0, y1, pitch, R, r) {
    var n = Math.round((y0 - y1) / pitch), step = (y0 - y1) / n;
    for (var i = 0; i < n; i++) link(B, M(0, y0 - step * (i + 0.5), 0, 0, (i & 1) * 1.5708 + 0.2 * Math.sin(i * 2.1), 0.05 * Math.sin(i * 3.7)), R, r, step * 0.5 * 1.28 / R, IRON);
  }

  // ---------- colours ----------
  var IRON = [0.035, 0.032, 0.03], BONE = [0.30, 0.27, 0.21], WOOD = [0.07, 0.045, 0.028], SKIN = [0.13, 0.12, 0.105], RAG = [0.028, 0.024, 0.02];
  var BLOOD = [0.085, 0.004, 0.004], ROPE = [0.09, 0.07, 0.04], STONE = [0.11, 0.105, 0.10], VOID = [0.006, 0.004, 0.003], DIRT = [0.055, 0.038, 0.022];
  function blend(c, d, t) { if (t <= 0) return; if (t > 1) t = 1; c[0] += (d[0] - c[0]) * t; c[1] += (d[1] - c[1]) * t; c[2] += (d[2] - c[2]) * t; }
  function shade(c, k) { c[0] *= k; c[1] *= k; c[2] *= k; }
  // old bone: brown in the creases, pale where it sticks out, blotched
  function boneTone(c, p, n, open, edge) {
    var k = fbm(p[0] * 34 + 3, p[1] * 34, p[2] * 34);
    blend(c, [0.17, 0.12, 0.065], smooth(0.45, 0.8, k) * 0.6);
    blend(c, DIRT, smooth(0.75, 0.2, open) * 0.85);
    shade(c, mix(0.28, 1.08, smooth(0.05, 0.95, open)) * (0.82 + 0.36 * k));
    if (edge > 0.2) shade(c, 1 + edge * 0.18);
  }
  function tintOf(R, spread) { var k = 1 - spread / 2 + R() * spread, w = (R() - 0.5) * spread * 0.4; return [k * (1 + w), k, k * (1 - w * 1.4)]; }

  // parts that many models share are built once
  var PARTS = {};
  function part(name, make) { return PARTS[name] || (PARTS[name] = make()); }

  // ---------- bones ----------
  // skull frame: middle of the brain case at the origin, face to +z, teeth at y -0.07, chin at -0.12
  function craniumField(v) {
    var F = new Field(true), w = v ? 0.95 : 1, b = v ? 1.04 : 1;
    F.mat(BONE); F.mat(VOID);
    F.ell([0, 0.024, -0.022], [0.073 * w, 0.068 * b, 0.09], { k: 0.02 });
    F.ell([0, 0.032, 0.028], [0.056 * w, 0.054, 0.053], { k: 0.03 });
    F.ell([0, 0.0, -0.07], [0.052, 0.044, 0.044], { k: 0.03 });
    F.ell([0.096, -0.002, 0.04], [0.028, 0.044, 0.038], { sub: 1, k: 0.02 });
    F.cap([0.0, 0.013, 0.081], [0.046, 0.016, 0.063], 0.0095, 0.0085, { k: 0.016 });
    F.cap([0.05, 0.014, 0.058], [0.053, -0.022, 0.05], 0.007, 0.0085, { k: 0.01 });
    F.ell([0, -0.04, 0.052], [0.031, 0.03, 0.032], { k: 0.022 });
    F.ell([0, -0.058, 0.056], [0.0275, 0.013, 0.029], { k: 0.01 });
    F.cap([0.052, -0.022, 0.05], [0.026, -0.04, 0.067], 0.0105, 0.008, { k: 0.012 });
    F.cap([0.053, -0.022, 0.048], [0.069, -0.02, 0.018], 0.0062, 0.0048, { k: 0.006 });
    F.cap([0.069, -0.02, 0.018], [0.064, -0.014, -0.01], 0.0048, 0.006, { k: 0.008 });
    F.ell([0.055, -0.042, -0.022], [0.011, 0.02, 0.014], { k: 0.012 });
    F.cap([0, 0.012, 0.08], [0, -0.013, 0.09], 0.0075, 0.0055, { k: 0.01 });
    F.ell([0.0265, -0.005, 0.076], [0.0192, 0.0172, 0.026], { sub: 1, m: 1, k: 0.005, rot: [0, 0.25, -0.15] });
    F.cap([0.025, -0.005, 0.066], [0.013, -0.006, 0.03], 0.014, 0.006, { sub: 1, m: 1, k: 0.006 });
    F.ell([0.0058, -0.031, 0.088], [0.0075, 0.0105, 0.026], { sub: 1, m: 1, k: 0.004, rot: [0, 0, 0.35] });
    F.ell([0, -0.02, 0.09], [0.0052, 0.011, 0.02], { sub: 1, m: 1, k: 0.004 });
    F.ell([0.047, -0.056, 0.05], [0.015, 0.018, 0.03], { sub: 1, k: 0.01 });
    F.ell([0, -0.062, 0.02], [0.018, 0.014, 0.034], { sub: 1, m: 1, k: 0.008 });
    return F;
  }
  function teeth(B, y, h, zc, rx, rz, n, seed, span) {
    var R = rng(seed), i, j, prev = null;
    for (i = 0; i < n; i++) {
      var gone = R() < 0.16, lg = h * (0.85 + R() * 0.3), dz = (R() - 0.5) * 0.0015, cols = [0.1, 0.9, 1.0], k = 0.75 + R() * 0.4;
      for (j = 0; j < 3; j++) {
        var a = -span + (i + cols[j]) / n * span * 2, gap = j === 2 || gone, r = gap ? 0.82 : 1;
        var N = norm([Math.sin(a) * rz, 0, Math.cos(a) * rx]), p = [Math.sin(a) * rx * r, y, zc + Math.cos(a) * rz * r + (gap ? 0 : dz)], q = [p[0] * 0.97, y + lg * (gap ? 0.8 : 1), p[2] - 0.001];
        var c = gap ? [0.02, 0.013, 0.008] : [0.3 * k, 0.255 * k, 0.17 * k], d = gap ? [0.012, 0.008, 0.005] : [0.33 * k, 0.29 * k, 0.2 * k];
        if (!gap) N = norm(add(N, [(j ? 0.45 : -0.45) * Math.cos(a), 0, (j ? -0.45 : 0.45) * Math.sin(a)]));
        var u = B.v(p, N, c), v = B.v(q, N, d);
        if (prev) { if (h < 0) { B.tri(prev[0], prev[1], v); B.tri(prev[0], v, u); } else { B.tri(prev[0], v, prev[1]); B.tri(prev[0], u, v); } }
        prev = [u, v];
      }
    }
  }
  // lod: triangles of the bone; front: leave out the back half (for skulls set in a wall)
  function cranium(v, lod, front) {
    return part('cranium' + v + '/' + lod + (front ? 'f' : ''), function () {
      var B = new Build(), F = craniumField(v);
      if (v === 2) F.ell([0.05, 0.085, 0.02], [0.024, 0.024, 0.03], { sub: 1, k: 0.003, m: 1 });
      B.put(F.mesh({
        cell: lod > 500 ? 0.0055 : 0.0068, tris: lod, ao: 0.05, lam: 0.03, eps: 0.003, rough: { a: 0.0016, f: 60, n: 0.5 },
        keep: front ? function (x, y, z) { return z > -0.035; } : null,
        imp: function (x, y, z) { return z > 0.04 && y < 0.03 ? 3.2 : y < -0.02 ? 0.6 : 1; },
        color: function (c, p, n, open, edge) {
          boneTone(c, p, n, open, edge);
          // the sockets and the nose go black inside
          var ex = Math.abs(p[0]) - 0.026, ey = p[1] + 0.005, hole = Math.max(smooth(0.075, 0.056, p[2]) * smooth(0.02, 0.013, Math.sqrt(ex * ex + ey * ey)), smooth(0.084, 0.074, p[2]) * smooth(0.016, 0.009, Math.sqrt(p[0] * p[0] + (p[1] + 0.028) * (p[1] + 0.028))));
          if (p[2] > 0.0) blend(c, VOID, hole * 0.95);
          // sutures over the crown
          var s = Math.abs(p[2] - 0.02 + 0.006 * Math.sin(p[0] * 260)) + (p[1] < 0.04 ? 1 : 0);
          if (s < 0.003) shade(c, 0.5);
        }
      }));
      teeth(B, -0.064, -0.012, 0.055, 0.0262, 0.0285, lod > 500 ? 10 : lod > 250 ? 8 : 6, 5 + v, 1.35);
      return B;
    });
  }
  function mandible(lod) {
    return part('mandible/' + lod, function () {
      var F = new Field(true), B = new Build();
      F.mat(BONE);
      F.cap([0, -0.112, 0.074], [0.02, -0.11, 0.066], 0.0115, 0.011, { k: 0.008 });
      F.cap([0.02, -0.109, 0.066], [0.05, -0.09, 0.012], 0.0105, 0.0095, { k: 0.01 });
      F.cap([0, -0.098, 0.074], [0.024, -0.096, 0.058], 0.008, 0.007, { k: 0.01 });
      F.cap([0.024, -0.096, 0.058], [0.043, -0.08, 0.014], 0.0065, 0.006, { k: 0.01 });
      F.ell([0.054, -0.062, 0.0], [0.0055, 0.034, 0.017], { k: 0.01, rot: [0.25, 0, -0.15] });
      F.cap([0.056, -0.04, 0.012], [0.054, -0.026, 0.016], 0.005, 0.0035, { k: 0.006 });
      F.ell([0.057, -0.026, -0.008], [0.0085, 0.007, 0.0065], { k: 0.008 });
      B.put(F.mesh({ cell: 0.0046, tris: lod, ao: 0.03, lam: 0.004, color: boneTone }));
      teeth(B, -0.09, 0.0115, 0.051, 0.0245, 0.028, lod > 150 ? 10 : 7, 9, 1.3);
      return B;
    });
  }
  // o: lod, jaw (opening angle, or null for none), v (variant)
  function skull(B, m, o, tint) {
    B.put(cranium(o.v || 0, o.lod || 700, o.front), m, tint);
    if (o.jaw !== null && o.jaw !== undefined) {
      var j = mul(mul(M(0, -0.026, -0.008), M(0, 0, -0.004 * (o.jaw > 0.2 ? 1 : 0), o.jaw, 0, o.skew || 0)), M(0, 0.026, 0.008));
      B.put(mandible(o.jawLod || 170), mul(m, j), tint);
    }
  }
  // long bones lie along +y from 0 to their length
  function boneField(kind) {
    var F = new Field(false);
    F.mat(BONE);
    if (kind === 'femur') {
      F.ell([0.034, 0.004, 0.004], 0.0235, { k: 0.004 });
      F.cap([0.03, 0.01, 0.003], [-0.004, 0.045, 0], 0.0135, 0.016, { k: 0.01 });
      F.ell([-0.016, 0.022, -0.002], [0.016, 0.024, 0.018], { k: 0.014 });
      F.limb([[-0.004, 0.045, 0], [-0.003, 0.2, 0.011], [0, 0.39, 0]], [0.0155, 0.0125, 0.016], { k: 0.012 });
      F.ell([0.0205, 0.428, -0.004], [0.0175, 0.021, 0.026], { k: 0.014 });
      F.ell([-0.0205, 0.428, -0.004], [0.0175, 0.02, 0.025], { k: 0.01 });
    } else if (kind === 'tibia') {
      F.ell([0, 0.008, 0], [0.034, 0.016, 0.024], { k: 0.01 });
      F.limb([[0, 0.02, 0.002], [0.002, 0.08, 0.005], [0, 0.3, 0.002], [0.002, 0.355, 0]], [0.02, 0.0125, 0.0095, 0.0165], { k: 0.016 });
      F.ell([0.016, 0.366, 0], [0.008, 0.014, 0.011], { k: 0.008 });
      F.limb([[-0.03, 0.02, -0.008], [-0.026, 0.18, -0.012], [-0.023, 0.37, -0.004]], [0.0075, 0.0052, 0.008], { k: 0.004 });
    } else if (kind === 'humerus') {
      F.ell([0.01, 0.006, 0], 0.0215, { k: 0.004 });
      F.ell([-0.012, 0.012, 0.004], [0.012, 0.018, 0.014], { k: 0.01 });
      F.limb([[-0.002, 0.03, 0], [0, 0.16, 0.003], [0, 0.275, 0]], [0.0135, 0.0098, 0.0115], { k: 0.012 });
      F.ell([0, 0.305, 0], [0.029, 0.0125, 0.0125], { k: 0.014 });
    } else {
      F.ell([0.0, -0.004, -0.008], [0.011, 0.017, 0.012], { k: 0.006 });
      F.limb([[0.002, 0.0, -0.004], [0.012, 0.12, -0.004], [0.013, 0.25, 0]], [0.011, 0.0068, 0.0062], { k: 0.006 });
      F.limb([[-0.011, 0.005, 0.003], [-0.017, 0.12, 0.004], [-0.009, 0.245, 0]], [0.0098, 0.0072, 0.0128], { k: 0.004 });
    }
    return F;
  }
  var BONELEN = { femur: 0.44, tibia: 0.37, humerus: 0.31, forearm: 0.25 };
  function longBone(kind, lod) {
    return part(kind + '/' + lod, function () { return boneField(kind).mesh({ cell: 0.0062, tris: lod, ao: 0.03, lam: 0.006, geo: 0.05, imp: function (x, y) { return y < 0.05 || y > BONELEN[kind] - 0.05 ? 5 : 1; }, rough: { a: 0.0016, f: 40, n: 0.5 }, color: boneTone }); });
  }
  function bone(B, kind, a, b, hint, lod, tint, fat) {
    B.put(longBone(kind, lod || 90), frame(a, b, hint, fat || 1, len(sub(b, a)) / BONELEN[kind], fat || 1), tint);
  }
  function vertebra(lod) {
    return part('vertebra/' + lod, function () {
      var F = new Field(true);
      F.mat(BONE);
      F.ell([0, 0, 0.012], [0.021, 0.0135, 0.017], { k: 0.004 });
      F.cap([0, 0, -0.006], [0, -0.016, -0.042], 0.0075, 0.0045, { k: 0.006 });
      F.cap([0, 0, -0.008], [0.034, 0.003, -0.018], 0.007, 0.0055, { k: 0.006 });
      return F.mesh({ cell: 0.0058, tris: lod, ao: 0.03, lam: 0.002, color: boneTone });
    });
  }
  function pelvis(lod) {
    return part('pelvis/' + lod, function () {
      var F = new Field(true);
      F.mat(BONE); F.mat(VOID);
      F.ell([0.082, 0.05, -0.008], [0.058, 0.066, 0.011], { k: 0.01, rot: [0.25, 0.75, -0.35] });
      F.cap([0.045, 0.088, -0.045], [0.118, 0.098, 0.005], 0.008, 0.009, { k: 0.012 });
      F.cap([0.118, 0.098, 0.005], [0.124, 0.06, 0.034], 0.009, 0.008, { k: 0.01 });
      F.ell([0, 0.03, -0.055], [0.044, 0.06, 0.02], { k: 0.014, rot: [0.35, 0, 0] });
      F.cap([0, -0.02, -0.062], [0, -0.048, -0.045], 0.012, 0.006, { k: 0.01 });
      F.ell([0.082, -0.015, 0.012], [0.028, 0.03, 0.026], { k: 0.016 });
      F.cap([0.072, -0.015, 0.025], [0.006, -0.04, 0.05], 0.011, 0.012, { k: 0.01 });
      F.cap([0.078, -0.03, 0.0], [0.056, -0.085, 0.004], 0.013, 0.0135, { k: 0.01 });
      F.cap([0.056, -0.085, 0.006], [0.01, -0.052, 0.046], 0.01, 0.009, { k: 0.01 });
      F.ell([0.103, -0.016, 0.018], [0.02, 0.02, 0.02], { sub: 1, k: 0.005, m: 1 });
      return F.mesh({ cell: 0.0072, tris: lod, ao: 0.05, lam: 0.004, rough: { a: 0.002, f: 40, n: 0.5 }, color: boneTone });
    });
  }
  function scapula() {
    return part('scapula', function () {
      var F = new Field(false);
      F.mat(BONE);
      F.ell([0, -0.05, 0], [0.042, 0.075, 0.006], { k: 0.004, rot: [0, 0, 0.3] });
      F.cap([-0.03, 0.0, -0.006], [0.055, 0.022, -0.016], 0.006, 0.009, { k: 0.01 });
      F.ell([0.045, 0.0, 0.004], [0.012, 0.018, 0.012], { k: 0.012 });
      return F.mesh({ cell: 0.0078, tris: 80, ao: 0.03, lam: 0.004, color: boneTone });
    });
  }
  // Rib cage with its spine: y 0 at the lowest chest vertebra, 0.31 at the neck, breastbone to +z.
  // o: gone (chance that a rib is broken off), segs, seed, sternum, shoulders
  var RW = [0.056, 0.084, 0.104, 0.118, 0.127, 0.132, 0.134, 0.132, 0.127, 0.118, 0.104, 0.09];
  function ribSpine(y) { var t = y / 0.31; return [0, y, -0.062 - 0.03 * Math.sin(t * 3.14159) + 0.01 * t]; }
  function ribcage(o) {
    var B = new Build(), R = rng(o.seed || 3), i, s, q, n = o.segs || 8, gone = o.gone || 0;
    var ribs = new Build();
    for (i = 0; i < 12; i++) {
      for (s = -1; s <= 1; s += 2) {
        var y0 = 0.305 - i * 0.0262, w = RW[i], d = w * 0.72, z0 = ribSpine(y0)[2], end = (i < 7 ? 0.93 : i < 10 ? 0.9 - (i - 6) * 0.075 : 0.48 - (i - 10) * 0.12) * 3.14159;
        var zc = z0 + d * 0.86, drop = 0.034 + i * 0.0085, full = end, ps = [], bad = R() < gone, tw = (R() - 0.5) * 0.008;
        if (bad) end *= 0.35 + R() * 0.45;
        for (q = 0; q < n; q++) {
          var a = 0.16 + (end - 0.16) * q / (n - 1), f = a / 3.14159;
          // out and back from the spine, round the flank, then down and up again to the breastbone
          ps.push([s * w * Math.pow(Math.sin(a), 0.82) * (1 - 0.08 * f), y0 - drop * Math.sin(Math.min(1, f * 1.35) * 1.5708) * 1.5 + (i < 10 ? (i + 3) * 0.0042 * smooth(0.7, 1, f) : 0) + tw * f, zc - d * Math.cos(a) * (a < 0.8 ? 1.06 - 0.06 * a / 0.8 : 1)]);
        }
        (function (idx, dark, broken) {
          tube(ribs, ps, function (t) { return (0.0082 - (idx > 9 ? 0.0015 : 0)) * (1 - 0.18 * t) * (t === 0 ? 1.25 : 1); }, n < 8 ? 4 : 5, {
            flat: 0.55, hint: [0, 1, 0], col: BONE, end0: null, end1: broken ? 0.7 : 0.2,
            color: function (c, t, ang, p, N) {
              var out = dot(N, norm([p[0], 0, p[2] - zc]));
              // the gristle in front has gone dark
              if (!broken) blend(c, [0.15, 0.105, 0.06], smooth(0.78, 0.95, t * end / full) * 0.8);
              shade(c, (0.72 + 0.5 * fbm(p[0] * 40, p[1] * 40, p[2] * 40)) * dark * mix(0.42, 1.05, smooth(-0.8, 0.5, out)) * mix(0.6, 1, smooth(0, 0.16, t)));
            }
          });
        })(i, 0.86 + R() * 0.2, bad);
      }
    }
    B.put(ribs);
    for (i = 0; i < 12; i++) { var y = 0.012 + i * 0.0262, u = ribSpine(y), w2 = ribSpine(y + 0.01); B.put(vertebra(22), mul(frame(u, w2, [0, 0, 1]), M(0, 0, 0, 0, 0, (R() - 0.5) * 0.15, 0.86, 0.95, 0.9))); }
    if (o.sternum !== false) {
      tube(B, curve([[0, 0.272, 0.028], [0, 0.22, 0.062], [0, 0.16, 0.084], [0, 0.118, 0.09]], 5), [0.021, 0.0155, 0.018, 0.017, 0.006], 6, { flat: 0.38, hint: [1, 0, 0], col: BONE, end0: 0.4, end1: 1.5, color: function (c, t, a, p) { shade(c, 0.65 + 0.5 * noise(p[0] * 60, p[1] * 60, 1)); } });
    }
    if (o.shoulders !== false) {
      for (s = -1; s <= 1; s += 2) {
        tube(B, curve([[s * 0.018, 0.278, 0.034], [s * 0.07, 0.292, 0.036], [s * 0.12, 0.302, 0.0], [s * 0.168, 0.305, -0.02]], 6), [0.011, 0.0065, 0.006, 0.0065, 0.008, 0.0085], 5, { col: BONE, end0: 0.5, end1: 0.5, color: function (c, t, a, p, N) { shade(c, (0.8 + 0.3 * t) * mix(0.5, 1.05, N[1] * 0.5 + 0.5)); } });
        var sm = mul(M(s * 0.108, 0.272, -0.094, 0.15, s * 0.5, 0), s < 0 ? MIRROR : ID);
        B.put(scapula(), sm);
      }
    }
    return B;
  }
  function cage(o) { return part('ribs' + JSON.stringify(o), function () { return ribcage(o); }); }
  // hands and feet. Hand: wrist at the origin, fingers along -y, palm to +z, thumb to +x
  function handField(F, R, curl, spread, r, joint, o) {
    var ph = [0.046, 0.028, 0.021], i, j;
    for (i = 0; i < 4; i++) {
      var x = (1.5 - i) * 0.0195, a = (1.5 - i) * spread, ln = [0.96, 1.06, 1, 0.8][i], c = curl * (0.8 + R() * 0.5), g = 0;
      var p = [x * 0.5, -0.02, 0], q = [x + a * 0.02, -0.098 + Math.abs(i - 1.2) * 0.006, 0.0];
      if (joint) F.cap(p, q, r * 0.95, r * 0.8, o);
      p = q;
      if (joint) F.ell(p, r * joint, o);
      for (j = 0; j < 3; j++) {
        g += c * [0.55, 0.95, 0.7][j];
        q = [p[0] + a * ph[j] * ln, p[1] - Math.cos(g) * ph[j] * ln, p[2] + Math.sin(g) * ph[j] * ln];
        F.cap(p, q, r * (1 - j * 0.12), r * (0.88 - j * 0.14), o);
        if (joint && j < 2) F.ell(q, r * joint * (0.92 - j * 0.12), o);
        p = q;
      }
    }
    var t0 = [0.014, -0.02, 0.004], t1 = [0.04, -0.058, 0.014 + curl * 0.01], t2 = [0.053, -0.09, 0.02 + curl * 0.018], t3 = [0.056, -0.115, 0.026 + curl * 0.03];
    F.limb([t0, t1, t2, t3], [r * 1.15, r * 1.1, r * 1.0, r * 0.75], o);
    if (joint) { F.ell(t1, r * joint, o); F.ell(t2, r * joint * 0.9, o); }
  }
  function boneHand(curl, lod) {
    return part('bhand' + curl + '/' + lod, function () {
      var F = new Field(false);
      F.mat(BONE);
      F.ell([0, -0.012, 0], [0.023, 0.014, 0.01], { k: 0.004 });
      handField(F, rng(8), curl, 0.16, 0.0046, 1.45, { k: 0.003 });
      return F.mesh({ cell: 0.0046, tris: lod, ao: 0.02, lam: 0.0015, eps: 0.002, color: boneTone });
    });
  }
  // foot: ankle at the origin, sole at y -0.07, toes to +z
  function boneFoot(lod) {
    return part('bfoot/' + lod, function () {
      var F = new Field(false), i;
      F.mat(BONE);
      F.ell([0, -0.012, 0.002], [0.02, 0.018, 0.026], { k: 0.01 });
      F.cap([0, -0.035, -0.02], [0, -0.048, -0.045], 0.016, 0.017, { k: 0.012 });
      F.ell([0, -0.032, 0.04], [0.027, 0.016, 0.026], { k: 0.01 });
      for (i = 0; i < 5; i++) {
        var x = (i - 2) * 0.0155, f = [0.2, 0.196, 0.186, 0.174, 0.158][i], fat = i === 0 ? 1.4 : 1, k = { k: 0.003 };
        F.limb([[x * 0.8, -0.036, 0.055], [x * 1.1, -0.06, 0.115], [x * 1.18, -0.056, 0.14], [x * 1.2, -0.066, f - 0.028]], [0.0062 * fat, 0.006 * fat, 0.005 * fat, 0.004 * fat], k);
        F.ell([x * 1.1, -0.06, 0.117], 0.0078 * fat, k);
        F.ell([x * 1.18, -0.056, 0.142], 0.0062 * fat, k);
      }
      return F.mesh({ cell: 0.0054, tris: lod, ao: 0.025, lam: 0.002, eps: 0.002, color: boneTone });
    });
  }

  // ---------- rags ----------
  // cloth tone: dark in the folds, washed out on the ridges, muddy at the hem
  function ragTone(c, p, fold, hem) {
    var k = fbm(p[0] * 14 + 5, p[1] * 14, p[2] * 14), w = noise(p[0] * 90, p[1] * 90, p[2] * 90);
    shade(c, (0.6 + 0.8 * k) * mix(0.35, 1.35, clamp(fold, 0, 1)) * (0.88 + 0.24 * w));
    blend(c, [0.04, 0.028, 0.016], smooth(0.5, 1, hem) * 0.5);
  }
  // A torn cloth tube round a line. at(v) -> {c: centre, u, w: the two half axes}; o: nu, nv, folds, deep(v), jag, hole, seed, a0, a1 (the part of the circle), col
  function drape(B, at, o) {
    var R = rng(o.seed || 1), nu = o.nu, jag = [], i, sd = o.seed || 1, a0 = o.a0 || 0, a1 = o.a1 === undefined ? 6.28319 : o.a1, whole = a1 - a0 > 6.28;
    for (i = 0; i <= nu; i++) jag.push(1 - (o.jag || 0) * Math.pow(R(), 1.4));
    if (whole) jag[nu] = jag[0];
    function jagAt(u) { var x = clamp(u, 0, 1) * nu, f0 = Math.min(nu - 1, Math.floor(x)); return mix(jag[f0], jag[f0 + 1], x - f0); }
    function fold(a, v) { return Math.sin(a * o.folds + 1.3 * Math.sin(a * 2 + sd) + v * 1.1) * 0.65 + Math.sin(a * (o.folds * 2 + 1) + sd * 2.7) * 0.35; }
    sheet(B, nu, o.nv, function (u, v) {
      var a = a0 + (a1 - a0) * u, t = v * (v > 0.35 ? mix(1, jagAt(u), (v - 0.35) / 0.65) : 1), s = at(t), f = 1 + fold(a, t) * o.deep(t) + 0.04 * noise(Math.cos(a) * 3 + sd, t * 5, Math.sin(a) * 3);
      return add(s.c, add(mulS(s.u, Math.cos(a) * f), mulS(s.w, Math.sin(a) * f)));
    }, {
      col: o.col || RAG, wrap: whole, shake: 0.75,
      skip: o.hole ? function (u, v) { return noise(u * nu * 0.45 + sd * 3, v * o.nv * 0.6, sd) < o.hole * (v < 0.12 && !o.ragged ? 0 : 1); } : null,
      color: function (c, u, v, p, n) { ragTone(c, p, fold(a0 + (a1 - a0) * u, v) * 0.5 + 0.55, v); if (o.color) o.color(c, p, n, v); }
    });
  }
  // a strip of rag hanging from p, length l, drifting by d
  function strip(B, p, l, w, dir, d, seed, col) {
    var R = rng(seed), ph = R() * 6, ph2 = R() * 6;
    sheet(B, 2, 5, function (u, v) {
      var s = (u - 0.5) * w * (1 - 0.45 * v) * (0.8 + 0.4 * hash(Math.round(v * 5), seed, 3)), sw = Math.sin(v * 4 + ph) * 0.02 * v, cup = (Math.abs(u - 0.5) * 2 - 0.5) * 0.25 * w * Math.sin(v * 5 + ph2), side = norm(cross(dir, [0, 1, 0]));
      return [p[0] + side[0] * s + dir[0] * (cup + sw) + d[0] * v, p[1] - l * v * (1 - 0.12 * (u === 0.5 ? 0 : R())), p[2] + side[2] * s + dir[2] * (cup + sw) + d[2] * v];
    }, { col: col || RAG, color: function (c, u, v, q) { ragTone(c, q, u === 0.5 ? 0.35 : 0.75, v); } });
  }

  // ---------- a whole skeleton ----------
  // P gives every joint: pelvis and chest (matrices), skull (matrix), sh, el, wr, hi, kn, an as [left, right] points
  function skeleton(B, P, o) {
    var i, n, lod = o.lod || 1, t = o.tint;
    B.put(pelvis(Math.round(210 * lod)), P.pelvis, t);
    B.put(cage({ gone: o.gone === undefined ? 0.15 : o.gone, segs: o.segs || 7, seed: o.seed || 3 }), P.chest, t);
    // loins and neck
    var a = pt(P.pelvis, [0, 0.09, -0.045]), b = pt(P.chest, ribSpine(-0.015)), ps = curve([pt(P.pelvis, [0, 0.03, -0.055]), a, b, pt(P.chest, ribSpine(0.04))], 13), back = vec(P.pelvis, [0, 0, 1]);
    for (i = 0; i < 5; i++) { n = 4 + i; B.put(vertebra(34), mul(frame(ps[n], ps[n + 1], back), M(0, 0, -0.006, 0, 0, 0, 1.05)), t); }
    var c = pt(P.chest, ribSpine(0.325)), d = pt(P.skull, [0, -0.04, -0.03]), up = vec(P.chest, [0, 1, 0]);
    ps = curve([sub(c, mulS(up, 0.06)), c, d, add(d, mulS(vec(P.skull, [0, 1, 0]), 0.06))], 13); back = vec(P.chest, [0, 0, 1]);
    for (i = 0; i < 4; i++) { n = 4 + i; B.put(vertebra(26), mul(frame(ps[n], ps[n + 1], back), M(0, 0, 0, 0, 0, 0, 0.72)), t); }
    skull(B, P.skull, { lod: o.skull || 700, jaw: o.jaw === undefined ? 0.25 : o.jaw, skew: o.skew || 0, v: o.v || 0 }, t);
    for (i = 0; i < 2; i++) {
      var s = i ? 1 : -1, L = lod < 1 ? 78 : 92;
      if (P.el[i]) bone(B, 'humerus', P.sh[i], P.el[i], P.armHint ? P.armHint[i] : [0, 0, 1], L, t);
      if (P.wr[i]) bone(B, 'forearm', P.el[i], P.wr[i], P.palm ? P.palm[i] : [0, 0, 1], L, t);
      if (P.hand && P.hand[i]) B.put(boneHand(P.curl ? P.curl[i] : 0.5, Math.round(230 * lod)), mul(P.hand[i], s > 0 ? MIRROR : ID), t);
      if (P.kn[i]) bone(B, 'femur', P.hi[i], P.kn[i], P.kneeHint ? P.kneeHint[i] : [0, 0, 1], L, t);
      if (P.an[i]) bone(B, 'tibia', P.kn[i], P.an[i], P.shinHint ? P.shinHint[i] : [0, 0, 1], L, t);
      if (P.foot && P.foot[i]) B.put(boneFoot(Math.round(190 * lod)), P.foot[i], t);
    }
  }

  // ---------- skeletons and piles ----------
  // old wood: grain along the length
  function grain(c, p) {
    var g = noise(p[0] * 70, p[1] * 5, p[2] * 70), k = fbm(p[0] * 12, p[1] * 3, p[2] * 12);
    shade(c, (0.45 + 0.8 * g) * (0.7 + 0.6 * k));
  }
  // where the ground or the pile shuts the light out
  function sink(y0, y1, low) { return function (p, n, c) { shade(c, mix(low, 1, smooth(y0, y1, p[1])) * (n[1] < -0.2 ? 0.75 : 1)); }; }

  function sitting(B, m, o) {
    var T = function (p) { return pt(m, p); }, D = function (p) { return vec(m, p); };
    var pel = M(0, 0.1, 0.17, -0.5, 0.06, 0.04), che = M(-0.015, 0.275, 0.1, 0.1, 0.05, 0.07), sku = M(0.02, 0.69, 0.185, 0.62, 0.38, 0.22);
    var P = {
      pelvis: mul(m, pel), chest: mul(m, che), skull: mul(m, sku),
      sh: [T([-0.185, 0.545, 0.08]), T([0.15, 0.565, 0.085])], el: [T([-0.245, 0.27, 0.13]), T([0.245, 0.3, 0.14])], wr: [T([-0.235, 0.05, 0.27]), T([0.2, 0.2, 0.35])],
      hi: [T([-0.085, 0.1, 0.2]), T([0.085, 0.1, 0.2])], kn: o.kn || [T([-0.17, 0.075, 0.62]), T([0.15, 0.43, 0.44])], an: o.an || [T([-0.21, 0.065, 0.99]), T([0.17, 0.085, 0.58])],
      kneeHint: [D([0, 1, 0.2]), D([0, 0.6, 1])], shinHint: [D([-0.3, 1, 0]), D([0, 0.2, 1])], armHint: [D([0, 0, 1]), D([0, 0, 1])], palm: [D([1, 0, 0.3]), D([0, 1, 0])], curl: [0.35, 0.55]
    };
    P.hand = [mul(m, mul(M(-0.235, 0.048, 0.28, -1.5, 0.3, 0), M(0, 0, 0))), mul(m, M(0.2, 0.2, 0.36, -0.95, -0.15, 0))];
    P.foot = o.foot || [mul(m, M(-0.21, 0.06, 1.0, -0.95, -0.5, -0.2)), mul(m, M(0.17, 0.075, 0.585, 0, 0.25, 0))];
    skeleton(B, P, o);
  }
  // what is left of a shirt and breeches on the bones
  function ragsOn(B, chest, o) {
    drape(B, function (v) {
      var y = mix(0.24, -0.04, v), w = mix(0.135, 0.15, v);
      return { c: pt(chest, [0, y, -0.012]), u: vec(chest, [w, 0, 0]), w: vec(chest, [0, 0, 0.112 + 0.01 * v]) };
    }, { nu: 20, nv: 6, folds: 8, deep: function (v) { return 0.06 + 0.1 * v; }, jag: 0.5, hole: o.hole || 0.42, ragged: true, seed: o.seed || 4, col: o.col || [0.034, 0.028, 0.022] });
  }

  var api = {};

  api.skeleton = function () {
    var B = new Build();
    sitting(B, ID, { seed: 5, gone: 0.12, jaw: 0.3, skew: 0.08, segs: 7, skull: 560 });
    ragsOn(B, M(-0.015, 0.275, 0.1, 0.1, 0.05, 0.07), { seed: 4, hole: 0.45 });
    // breeches: a torn piece over the lap
    drape(B, function (v) { return { c: [mix(-0.07, -0.17, v), mix(0.12, 0.085, v), mix(0.16, 0.56, v)], u: [mix(0.09, 0.05, v), 0, 0], w: [0, mix(0.085, 0.05, v), 0.01] }; },
      { nu: 10, nv: 5, folds: 5, deep: function (v) { return 0.08 + 0.1 * v; }, jag: 0.45, hole: 0.3, seed: 8, col: [0.03, 0.026, 0.024] });
    return B.each(function (p, n, c) { if (p[1] < 0.004) p[1] = 0.004; if (p[2] < 0.004) p[2] = 0.004; shade(c, mix(0.5, 1, smooth(0, 0.14, p[1])) * mix(0.55, 1, smooth(0, 0.12, p[2]))); }).done();
  };

  api.skeletonLying = function () {
    var B = new Build();
    // on its back, head towards -x, the face rolled to +z
    var base = [0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0];
    base = mul(M(0, 0, 0, 0, 0, 0), [0, -1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 0]);
    var chest = mul(M(-0.36, 0.1, 0.02, 0, 0.12, 0), base), pel = mul(M(0.0, 0.085, 0.0, 0.12, -0.08, 0), base);
    chest[3] = -0.21; chest[11] = 0.015;
    var sk = mul(mul(M(-0.7, 0.085, 0.085, 0, 0.1, 0), base), M(0, 0, 0, 0.1, -0.85, 0.1));
    var P = {
      pelvis: pel, chest: chest, skull: sk,
      sh: [pt(chest, [-0.17, 0.295, -0.02]), pt(chest, [0.17, 0.295, -0.02])],
      el: [[-0.62, 0.03, 0.43], [-0.36, 0.035, -0.43]], wr: [[-0.82, 0.035, 0.28], [-0.12, 0.03, -0.5]],
      hi: [pt(pel, [-0.085, -0.015, 0.015]), pt(pel, [0.085, -0.015, 0.015])],
      kn: [[0.42, 0.2, 0.3], [0.47, 0.04, -0.13]], an: [[0.72, 0.04, 0.16], [0.83, 0.045, -0.2]],
      kneeHint: [[0, 1, 0.3], [0, 1, 0]], shinHint: [[0.3, 1, 0], [0, 1, 0.2]], armHint: [[0, 1, 0], [0, 1, 0]], palm: [[0, 1, 0], [0, 1, 0]], curl: [0.5, 0.35],
      hand: [mul(frame([-0.82, 0.035, 0.28], [-0.7, 0.04, 0.38], [0, 1, 0]), ID), mul(frame([-0.12, 0.028, -0.5], [-0.24, 0.028, -0.51], [0, 1, 0]), ID)],
      foot: [mul(M(0.725, 0.045, 0.155, 0, 1.9, 1.2), ID), mul(M(0.84, 0.045, -0.2, 0.1, 1.4, 1.35), ID)]
    };
    skeleton(B, P, { seed: 11, gone: 0.22, jaw: 0.42, skew: 0.12, segs: 7, skull: 560 });
    // a rotten shroud of a coat, sunk between the ribs
    var R = rng(6), jag = [];
    for (var i = 0; i < 20; i++) jag.push(0.8 + 0.28 * R());
    sheet(B, 17, 11, function (u, v) {
      var x = mix(-0.42, 0.34, u), z = (v - 0.5) * 0.74 * jag[Math.round(u * 17)] + 0.02, rib = x < -0.18 ? 0.205 : x < -0.02 ? mix(0.205, 0.12, (x + 0.18) / 0.16) : mix(0.15, 0.06, clamp(x / 0.3, 0, 1));
      var w = x < -0.1 ? 0.155 : 0.15, q = Math.abs(z) / w, y = q < 1 ? rib * Math.sqrt(1 - q * q * 0.75) : mix(rib * 0.5, 0.008, smooth(1, 1.5, q));
      y += 0.02 * (noise(x * 22, z * 22, 3) - 0.35) + 0.008 * Math.sin(x * 60 + z * 25);
      return [x + 0.03 * (noise(z * 14, x * 14, 8) - 0.5), Math.max(0.006 + 0.012 * noise(x * 30, z * 30, 5), y), z];
    }, { col: [0.036, 0.029, 0.023], skip: function (u, v) { return noise(u * 8 + 3, v * 6, 2.5) < 0.4; }, color: function (c, u, v, p) { ragTone(c, p, noise(p[0] * 22, p[2] * 22, 3) * 0.6 + 0.35 + 0.2 * Math.sin(p[0] * 60 + p[2] * 25), Math.abs(v - 0.5) * 2); } });
    return B.each(function (p, n, c) { if (p[1] < 0.003) p[1] = 0.003; shade(c, mix(0.45, 1, smooth(0, 0.1, p[1]))); }).done();
  };

  function pile(seed, nSkull, jawed) {
    var B = new Build(), R = rng(seed), i, a, r, h = function (q) { return 0.2 * Math.pow(Math.max(0, 1 - q / 0.47), 0.8); };
    // a heart of dirt and splinters keeps the light from shining through
    sheet(B, 18, 5, function (u, v) { var t = u * 6.28319, q = v * 0.3 * (0.75 + 0.5 * noise(Math.cos(t) * 2.5 + seed, Math.sin(t) * 2.5, 1)); return [Math.cos(t) * q, h(q) * 0.6 * (0.3 + 1.3 * noise(Math.cos(t) * q * 24, Math.sin(t) * q * 24, seed)) * (v === 1 ? 0 : 1) + 0.003, -Math.sin(t) * q]; },
      { col: [0.05, 0.037, 0.024], wrap: true, color: function (c, u, v, p) { shade(c, 0.5 + 1.7 * noise(p[0] * 38, p[1] * 20, p[2] * 38)); } });
    var kinds = ['femur', 'tibia', 'humerus', 'femur', 'forearm', 'humerus', 'femur', 'tibia', 'forearm'];
    for (i = 0; i < (nSkull < 4 ? 21 : 19); i++) {
      a = i * 2.39996 + R() * 0.6; r = i < 12 ? 0.2 + R() * 0.15 : R() * 0.16;
      var k = kinds[i % 9], l = BONELEN[k] * (0.82 + R() * 0.16), d = a + 1.2 + R() * 1.6, c = [Math.cos(a) * r, 0, Math.sin(a) * r], e = [Math.cos(d) * l / 2, 0, Math.sin(d) * l / 2], p = sub(c, e), q = add(c, e);
      var lim = 0.47, fit = Math.max(Math.hypot(p[0], p[2]), Math.hypot(q[0], q[2]));
      if (fit > lim) { p = mulS(p, 1 - (fit - lim) / fit); q = mulS(q, 1 - (fit - lim) / fit); }
      p[1] = h(Math.hypot(p[0], p[2])) * 0.75 + 0.019 + (i > 11 ? 0.03 : 0); q[1] = h(Math.hypot(q[0], q[2])) * 0.75 + 0.019 + (i > 11 ? 0.03 : 0);
      bone(B, k, p, q, [R() - 0.5, 1, R() - 0.5], 92, tintOf(R, 0.4));
    }
    a = R() * 6;
    B.put(pelvis(150), M(Math.cos(a) * 0.27, 0.13, Math.sin(a) * 0.27, -0.9 + R() * 0.5, R() * 6, 0.4), tintOf(R, 0.3));
    for (i = 0; i < 5; i++) { a = R() * 6.28; r = 0.26 + R() * 0.17; B.put(vertebra(26), M(Math.cos(a) * r, h(r) * 0.7 + 0.024, Math.sin(a) * r, R() * 6, R() * 6, R() * 6, 1.05), tintOf(R, 0.4)); }
    for (i = 0; i < 6; i++) {
      a = R() * 6.28; r = 0.16 + R() * 0.14; d = R() * 6.28;
      var rib = [];
      for (k = 0; k < 6; k++) { var t = k / 5 * 2.3 - 1.15, x = Math.sin(t) * 0.1, z = Math.cos(t) * 0.09 - 0.05; rib.push([Math.cos(a) * r + Math.cos(d) * x - Math.sin(d) * z, h(r) + 0.05 + 0.02 * Math.cos(t * 1.5), Math.sin(a) * r + Math.sin(d) * x + Math.cos(d) * z]); }
      tube(B, rib, function (s) { return 0.0075 * (1 - 0.3 * s); }, 4, { flat: 0.55, hint: [0, 1, 0], col: mulS(BONE, 0.6 + R() * 0.3), end0: 0.4, end1: 0.4 });
    }
    for (i = 0; i < nSkull; i++) {
      a = i * 6.28 / (nSkull - 1) + seed; r = i === 0 ? 0.03 : 0.24 + R() * 0.05;
      var top = i === 0, up = h(r) * 0.8 + (top ? 0.135 : 0.08);
      skull(B, M(Math.cos(a) * r, up, Math.sin(a) * r, top ? -0.1 : -0.35 + R() * 0.3, top ? seed * 0.7 : 1.5708 - a + (R() - 0.5) * 1.1, (R() - 0.5) * (top ? 0.25 : 1.1)), { lod: 400, jaw: i < jawed ? 0.06 + R() * 0.2 : null, jawLod: 130, v: i % 3 }, tintOf(R, 0.3));
    }
    return B.each(function (p, n, c) { if (p[1] < 0.003) p[1] = 0.003; shade(c, mix(0.3, 1, smooth(0, 0.16, p[1] - h(Math.hypot(p[0], p[2])) * 0.55)) * (n[1] < -0.3 ? 0.7 : 1)); }).done();
  }
  api.bones1 = function () { return pile(31, 4, 1); };
  api.bones2 = function () { return pile(78, 3, 2); };

  api.skullRow = function () {
    var B = new Build(), R = rng(12), i;
    for (i = 0; i < 5; i++) {
      var x = (i - 2) * 0.212 + (R() - 0.5) * 0.02, jaw = i === 1 || i === 4 ? 0.02 : i === 2 ? 0.16 : null, y = jaw === null ? 0.078 : 0.123 + jaw * 0.12;
      skull(B, M(x, y, 0.09 + (R() - 0.5) * 0.03, jaw === null ? -0.12 : 0.02, (R() - 0.5) * 0.6, (R() - 0.5) * 0.16, 0.97 + R() * 0.08), { lod: 560, jaw: jaw, jawLod: 170, v: i % 3 }, tintOf(R, 0.3));
    }
    // a finger bone or two and dust on the ledge
    for (i = 0; i < 5; i++) { var a = R() * 6, px = (i - 2) * 0.2 + 0.1 * R(), pz = 0.16 + R() * 0.05; tube(B, curve([[px, 0.008, pz], [px + Math.cos(a) * 0.02, 0.007, pz + Math.sin(a) * 0.01], [px + Math.cos(a) * 0.045, 0.008, pz + Math.sin(a) * 0.02]], 4), [0.0075, 0.0045, 0.0045, 0.007], 5, { col: mulS(BONE, 0.6), end0: 0.5, end1: 0.5 }); }
    return B.each(sink(0, 0.07, 0.4)).done();
  };

  // ends of thigh bones seen from the front, for the stacked wall: two knuckles with a groove, a ball with its
  // neck, or a flat kidney. Few triangles, so the points are placed by hand.
  function boneEnd(kind) {
    return part('end' + kind, function () {
      var B = new Build(), lobes, i, q;
      function lobe(apex, ring, dark) {
        var v = [], n = ring.length;
        for (q = 0; q < n; q++) {
          var d = sub(ring[q], apex), k = dark[q] || 1, N = norm([d[0], d[1], 0.012 + (k < 0.5 ? 0.05 : 0)]);
          v.push(B.v(ring[q], N, mulS(BONE, 0.62 * k)));
        }
        var a = B.v(apex, norm([apex[0] * 1.5, 0.006, 0.05]), mulS(BONE, 1.08));
        for (q = 0; q < n; q++) B.tri(a, v[q], v[(q + 1) % n]);
      }
      if (kind === 0) {
        for (i = 1; i >= -1; i -= 2) {
          lobes = [[0, -0.015, 0], [0.02, -0.031, -0.004], [0.044, -0.024, -0.008], [0.054, 0.001, -0.01], [0.043, 0.025, -0.008], [0.019, 0.032, -0.004], [0, 0.018, 0], [0, 0.0, 0.008]];
          if (i < 0) lobes = lobes.map(function (p) { return [-p[0], p[1] * 0.93 - 0.002, p[2]]; }).reverse();
          lobe([i * 0.027, 0.002, 0.031], lobes, i > 0 ? { 0: 0.3, 6: 0.3, 7: 0.2 } : { 7: 0.3, 1: 0.3, 0: 0.2 });
        }
      } else if (kind === 1) {
        var ring = [];
        for (i = 0; i < 9; i++) ring.push([0.012 + Math.cos(i * 0.698) * 0.034, 0.003 + Math.sin(i * 0.698) * 0.034, -0.006]);
        lobe([0.012, 0.004, 0.034], ring, {});
        lobe([-0.032, -0.008, 0.008], [[-0.014, -0.03, -0.012], [-0.012, 0.016, -0.004], [-0.036, 0.02, -0.014], [-0.053, 0.0, -0.016], [-0.042, -0.028, -0.016]].map(function (p) { return p; }), { 0: 0.5, 1: 0.35 });
      } else {
        lobe([0.024, 0.004, 0.02], [[0, -0.014, 0.006], [0.024, -0.029, -0.004], [0.05, -0.012, -0.008], [0.051, 0.014, -0.008], [0.026, 0.028, -0.004], [0, 0.024, 0.008]], { 0: 0.35, 5: 0.6 });
        lobe([-0.024, 0.004, 0.02], [[0, 0.024, 0.008], [-0.026, 0.028, -0.004], [-0.051, 0.014, -0.008], [-0.05, -0.012, -0.008], [-0.024, -0.029, -0.004], [0, -0.014, 0.006]], { 0: 0.6, 5: 0.35 });
      }
      return B;
    });
  }
  api.boneWall = function () {
    var B = new Build(), R = rng(21), i, j, zf = 0.2, pitch = 0.0962, rows = 21, y = 0.045, skullRows = { 6: 1, 13: 1 };
    sheet(B, 8, 9, function (u, v) { return [mix(-1, 1, u), v * 2, (u === 0 || u === 1 || v === 0 || v === 1) ? 0.02 : 0.15 + 0.02 * noise(u * 9, v * 9, 1)]; }, { col: [0.02, 0.015, 0.01] });
    for (j = 0; j < rows && y < 1.96; j++) {
      if (skullRows[j]) {
        y += 0.034;
        for (i = 0; i < 10; i++) {
          var x = (i - 4.5) * 0.2 + (R() - 0.5) * 0.016;
          skull(B, M(x, y + 0.035 + (R() - 0.5) * 0.012, zf - 0.035 + (R() - 0.5) * 0.02, -0.08 + (R() - 0.5) * 0.16, (R() - 0.5) * 0.4, (R() - 0.5) * 0.2, 1.08, 1.06, 1), { lod: 176, front: true, v: (i * 2 + j) % 3 }, tintOf(R, 0.45));
          // knuckles stuffed in the gaps between the brows
          if (i < 9) B.put(boneEnd(1), M(x + 0.1, y + 0.09, zf - 0.05, 0, 0, R() * 6, 0.85), mulS(tintOf(R, 0.4), 0.8));
          if (i < 9) B.put(boneEnd(1), M(x + 0.1, y - 0.035, zf - 0.04, 0, 0, R() * 6, 0.85), mulS(tintOf(R, 0.4), 0.8));
        }
        y += 0.15;
        continue;
      }
      var n = 17 + (j & 1);
      for (i = 0; i < n; i++) {
        if (R() < 0.025) continue;
        var px = (i - (n - 1) / 2) * 0.114 + (R() - 0.5) * 0.014, kind = R() < 0.62 ? 0 : R() < 0.6 ? 1 : 2, s = 0.98 + R() * 0.16;
        if (Math.abs(px) > 0.955) continue;
        var t = mulS(tintOf(R, 0.5), 0.92);
        B.put(boneEnd(kind), M(px, y + (R() - 0.5) * 0.012, zf + (R() - 0.5) * 0.035, (R() - 0.5) * 0.25, (R() - 0.5) * 0.35, (R() - 0.5) * 0.6 + (R() < 0.12 ? 1.5 : 0), s * 1.1, s * 1.42, 1.25), t);
      }
      y += pitch;
    }
    // everything behind the front face lies in shadow; damp runs down from the top
    return B.each(function (p, n, c) {
      p[0] = clamp(p[0], -1, 1); p[1] = clamp(p[1], 0, 2); p[2] = clamp(p[2], 0, 0.3);
      shade(c, mix(0.08, 1.05, smooth(0.155, 0.215, p[2])) * mix(0.55, 1, smooth(-0.6, 0.3, n[1] + n[2] * 0.8)));
      blend(c, [0.05, 0.05, 0.03], smooth(0.55, 0.75, noise(p[0] * 9, p[1] * 1.1, 4)) * 0.45);
      shade(c, mix(0.6, 1, smooth(0, 0.3, p[1])));
    }).done();
  };

  // ---------- the dead ----------
  function inv(m, p) {
    var d = [p[0] - m[3], p[1] - m[7], p[2] - m[11]], s = m[0] * m[0] + m[4] * m[4] + m[8] * m[8];
    return [(m[0] * d[0] + m[4] * d[1] + m[8] * d[2]) / s, (m[1] * d[0] + m[5] * d[1] + m[9] * d[2]) / s, (m[2] * d[0] + m[6] * d[1] + m[10] * d[2]) / s];
  }
  // drained skin: yellow-grey, bruised, dark where it folds
  function skinTone(c, p, n, open, edge) {
    var k = fbm(p[0] * 16 + 9, p[1] * 16, p[2] * 16), v = noise(p[0] * 48, p[1] * 48, p[2] * 48);
    blend(c, [0.075, 0.05, 0.062], smooth(0.5, 0.78, k) * 0.7);
    blend(c, [0.1, 0.105, 0.06], smooth(0.48, 0.2, k) * 0.4);
    shade(c, mix(0.22, 1.12, smooth(0.0, 0.9, open)) * (0.86 + 0.28 * v) * (1 + (edge || 0) * 0.15));
  }
  // o: neck (point the neck runs to), tris, hair (colour), long (hair length), down (which way it falls), eyes (0 gone, 1 staring),
  // jaw (how far the mouth hangs open), blood(p) (0..1), seed, torn (cheek rotted off)
  function deadHead(B, m, o) {
    var F = new Field(true), g = 0.012 + (o.jaw || 0.012), skin = F.mat(SKIN), hole = F.mat(VOID), i, j;
    var sc = Math.sqrt(m[0] * m[0] + m[4] * m[4] + m[8] * m[8]), wet = [0.05, 0.006, 0.005];
    F.ell([0, 0.026, -0.02], [0.077, 0.073, 0.093], { k: 0.02 });
    F.ell([0, 0.03, 0.03], [0.062, 0.055, 0.054], { k: 0.03 });
    F.ell([0, -0.036, 0.034], [0.05, 0.058, 0.05], { k: 0.03 });
    F.ell([0, -0.1 - g * 0.6, 0.066 - g * 0.2], [0.021, 0.0155, 0.017], { k: 0.022 });
    F.cap([0.012, -0.1 - g * 0.6, 0.06 - g * 0.2], [0.055, -0.07 - g * 0.2, 0.002], 0.0135, 0.0125, { k: 0.018 });
    F.cap([0.055, -0.07 - g * 0.2, 0.002], [0.063, -0.02, -0.002], 0.0125, 0.012, { k: 0.02 });
    F.ell([0.062, -0.058, 0.046], [0.019, 0.028, 0.03], { sub: 1, k: 0.028 });
    F.ell([0.093, 0.012, 0.046], [0.022, 0.034, 0.03], { sub: 1, k: 0.02 });
    F.cap([0.03, -0.028, 0.072], [0.056, -0.02, 0.046], 0.0115, 0.012, { k: 0.014 });
    F.cap([0.01, 0.015, 0.085], [0.046, 0.013, 0.066], 0.0085, 0.008, { k: 0.013 });
    F.ell([0.029, -0.006, 0.089], [0.0185, 0.0125, 0.02], { sub: 1, k: 0.012 });
    F.ell([0.0285, -0.006, 0.0655], 0.0142, { k: 0.004 });
    F.cap([0, 0.006, 0.084], [0, -0.028, 0.107], 0.0068, 0.0088, { k: 0.009 });
    F.ell([0.0092, -0.0335, 0.097], [0.007, 0.006, 0.009], { k: 0.006 });
    F.ell([0.0055, -0.0395, 0.103], [0.0036, 0.004, 0.006], { sub: 1, m: hole, k: 0.002 });
    F.limb([[0, -0.056, 0.0975], [0.013, -0.057, 0.094], [0.026, -0.068, 0.08]], [0.0062, 0.0058, 0.004], { k: 0.007 });
    F.limb([[0, -0.066 - g * 0.8, 0.09 - g * 0.2], [0.013, -0.065 - g * 0.75, 0.087 - g * 0.2], [0.026, -0.068, 0.079]], [0.0066, 0.006, 0.004], { k: 0.007 });
    F.ell([0, -0.063 - g * 0.36, 0.088], [0.0195, 0.004 + g * 0.36, 0.03], { sub: 1, m: hole, k: 0.004 });
    F.ell([0.077, -0.012, -0.006], [0.0065, 0.03, 0.018], { k: 0.006, rot: [0.15, 0.45, 0.12] });
    F.ell([0.086, -0.01, 0.0], [0.006, 0.018, 0.009], { sub: 1, k: 0.004, rot: [0.15, 0.45, 0.12] });
    var nk = inv(m, o.neck), nm = [0, -0.085, -0.02];
    F.sym = false;                                 // the neck bends to one side, so both halves are written out
    var half = F.a.slice(), cnt = F.n;
    for (i = 0; i < cnt; i++) {
      var s = half.slice(i * ST, i * ST + ST);
      if (Math.abs(s[4]) < 1e-6 && (s[0] !== 1 || Math.abs(s[7]) < 1e-6) && s[0] === 1) continue;
      if (s[0] !== 1 && Math.abs(s[4]) < 1e-6) continue;
      s[4] = -s[4];
      if (s[0] === 1) s[7] = -s[7]; else { s[11] = -s[11]; s[12] = -s[12]; s[13] = -s[13]; s[16] = -s[16]; }
      F.a.splice.apply(F.a, [F.a.length, 0].concat(s)); F.n++;
    }
    F.limb([[0, -0.03, -0.03], nm, nk], [0.05, 0.046, 0.052], { k: 0.025 });
    F.cap([0.05, -0.04, -0.015], add(nk, [0.012, 0, 0.035]), 0.012, 0.01, { k: 0.014 });
    F.cap([-0.05, -0.04, -0.015], add(nk, [-0.012, 0, 0.035]), 0.012, 0.01, { k: 0.014 });
    F.cap([0, -0.1, 0.018], add(nk, [0, 0, 0.045]), 0.011, 0.01, { k: 0.014 });
    var hairline = function (p) { return p[1] - (0.062 - smooth(0.075, 0.0, p[2]) * 0.075 - smooth(0.02, -0.06, p[2]) * 0.06) + 0.014 * (noise(p[0] * 60, p[1] * 30, p[2] * 30) - 0.5); };
    var H = new Build(), hc = o.hair || [0.012, 0.009, 0.007];
    H.put(F.mesh({
      cell: 0.0063, tris: o.tris || 1300, ao: 0.035, lam: 0.02, eps: 0.0028, rough: { a: 0.0014, f: 70, n: 0.5 },
      imp: function (x, y, z) { return z > 0.04 && y < 0.03 ? 4 : y > 0.04 ? 0.6 : 1; },
      color: function (c, p, n, open, edge) {
        skinTone(c, p, n, open, edge);
        var ex = (Math.abs(p[0]) - 0.0285) / 0.021, ey = (p[1] + 0.007) / 0.015, e = Math.sqrt(ex * ex + ey * ey);
        if (p[2] > 0.03) blend(c, [0.028, 0.014, 0.018], smooth(1.35, 0.5, e) * 0.85);
        var lx = p[0] / 0.03, ly = (p[1] + 0.066 + g * 0.35) / (0.013 + g * 0.5), l = Math.sqrt(lx * lx + ly * ly);
        if (p[2] > 0.06) { blend(c, [0.05, 0.034, 0.038], smooth(1.2, 0.85, l) * 0.7); blend(c, VOID, smooth(0.75, 0.5, l) * smooth(0.09, 0.083, p[2])); }
        var w = hairline(p);
        if (w > 0 && p[1] > -0.06) { blend(c, mulS(hc, 0.7 + noise(p[0] * 130, p[1] * 20, p[2] * 60)), smooth(0, 0.008, w)); }
      }
    }));
    // eyes: pale, half rolled up under the lids
    for (i = -1; i <= 1; i += 2) {
      if (o.eyes === 0 || (o.eyes === 0.5 && i > 0)) continue;
      var c0 = [i * 0.0285, -0.0072, 0.0658], rings = [[0.0028, [0.03, 0.03, 0.028]], [0.005, [0.1, 0.1, 0.092]], [0.0098, [0.17, 0.15, 0.125]]], prev = null, ctr = H.v(add(c0, [0, 0.0035, 0.0151]), [0, 0.1, 1], [0.012, 0.012, 0.012]);
      for (var q = 0; q < 3; q++) {
        var ring = [];
        for (j = 0; j < 8; j++) { var a = j * 0.7854, r = rings[q][0], d = norm([Math.cos(a) * r, Math.sin(a) * r * (q === 2 ? 0.62 : 1) + (q === 2 ? 0.0012 : 0.0035), 0.0145]); ring.push(H.v(add(c0, mulS(d, 0.0152)), d, rings[q][1])); }
        for (j = 0; j < 8; j++) { var jj = (j + 1) % 8; if (!prev) H.tri(ctr, ring[j], ring[jj]); else { H.tri(prev[j], ring[j], ring[jj]); H.tri(prev[j], ring[jj], prev[jj]); } }
        prev = ring;
      }
    }
    var T = new Build();
    teeth(T, 0, -0.0095, 0.0, 0.0185, 0.022, 8, 4, 1.15); H.put(T, M(0, -0.0575, 0.068));
    if (g > 0.03) { T = new Build(); teeth(T, 0, 0.008, 0.0, 0.0175, 0.021, 8, 7, 1.1); H.put(T, M(0, -0.066 - g * 0.72, 0.064 - g * 0.2)); }
    // matted locks, laid over the scalp and then falling
    var R = rng(o.seed || 2), dn = norm([m[0] * o.down[0] + m[4] * o.down[1] + m[8] * o.down[2], m[1] * o.down[0] + m[5] * o.down[1] + m[9] * o.down[2], m[2] * o.down[0] + m[6] * o.down[1] + m[10] * o.down[2]]);
    for (i = 0; i < (o.locks || 26); i++) {
      var th = -2.5 + 5 * (i + R() * 0.8) / (o.locks || 26), ph = 0.35 + R() * 0.75, p = [Math.sin(th) * Math.sin(ph) * 0.078, 0.028 + Math.cos(ph) * 0.076, -0.018 - Math.cos(th) * Math.sin(ph) * 0.09], ps = [], L = (o.long || 0.16) * (0.6 + R() * 0.6), seg = 6, step = L / (seg - 1), v = [0, 0, 0];
      for (j = 0; j < seg; j++) {
        ps.push(p);
        var dir = norm(add(dn, [(R() - 0.5) * 0.5, (R() - 0.5) * 0.5, (R() - 0.5) * 0.5]));
        p = add(p, mulS(dir, step));
        // stay outside the head
        var e = [(p[0]) / 0.083, (p[1] - 0.022) / 0.082, (p[2] + 0.014) / 0.098], el = len(e);
        if (el < 1) p = [p[0] / el, 0.022 + (p[1] - 0.022) / el, -0.014 + (p[2] + 0.014) / el];
      }
      var hk = 0.6 + R() * 1.3;
      tube(H, ps, function (t) { return 0.0085 * (1 - 0.8 * t * t); }, 3, { flat: 0.6, hint: [0.2, 0.3, 0.9], col: mulS(hc, hk), end1: 1, color: function (c, t, a2) { shade(c, 0.6 + 0.6 * Math.abs(Math.sin(a2 * 1.5 + t * 3))); } });
    }
    B.put(H, m, function (c, p) { if (o.blood) blend(c, wet, o.blood(p)); });
  }
  function fleshHand(curl) {
    return part('fhand' + curl, function () {
      var F = new Field(false);
      F.mat(SKIN);
      F.ell([0, -0.052, 0], [0.041, 0.054, 0.0145], { k: 0.01 });
      F.cap([0, 0.02, 0], [0, -0.02, 0], 0.0215, 0.022, { k: 0.02 });
      F.ell([0.022, -0.04, 0.008], [0.018, 0.032, 0.014], { k: 0.012 });
      handField(F, rng(5), curl, 0.1, 0.0086, 0, { k: 0.004 });
      return F.mesh({ cell: 0.0056, tris: 330, ao: 0.025, lam: 0.004, eps: 0.0026, color: function (c, p, n, open, edge) { skinTone(c, p, n, open, edge); blend(c, [0.03, 0.02, 0.024], smooth(-0.13, -0.2, p[1]) * 0.8); } });
    });
  }
  function fleshFoot() {
    return part('ffoot', function () {
      var F = new Field(false), i;
      F.mat(SKIN);
      F.cap([0, 0.012, -0.005], [0, -0.012, -0.006], 0.0265, 0.028, { k: 0.02 });
      F.cap([0, -0.034, -0.03], [0.002, -0.04, 0.05], 0.03, 0.03, { k: 0.025 });
      F.cap([0.002, -0.044, 0.05], [0.004, -0.05, 0.105], 0.032, 0.022, { k: 0.02 });
      F.ell([0.02, -0.05, 0.1], [0.022, 0.018, 0.024], { k: 0.012 });
      F.ell([-0.022, -0.052, 0.088], [0.022, 0.016, 0.026], { k: 0.012 });
      F.ell([0.027, -0.004, -0.004], 0.009, { k: 0.014 }); F.ell([-0.027, -0.01, -0.008], 0.009, { k: 0.014 });
      for (i = 0; i < 5; i++) { var x = 0.03 - i * 0.0165, z = [0.165, 0.163, 0.155, 0.143, 0.128][i]; F.cap([x * 0.9, -0.053, z - 0.045], [x * 1.12, -0.058, z], i ? 0.0085 : 0.0125, i ? 0.0078 : 0.0122, { k: 0.005 }); }
      return F.mesh({ cell: 0.0066, tris: 300, ao: 0.03, lam: 0.005, eps: 0.003, color: function (c, p, n, open, edge) { skinTone(c, p, n, open, edge); blend(c, [0.035, 0.026, 0.026], smooth(0.08, 0.17, p[2]) * 0.6 + smooth(-0.055, -0.075, p[1]) * 0.5); } });
    });
  }
  // A clothed body from its joints. J: pelvis and chest matrices, sh el wr hi kn an (pairs), hand and foot matrices.
  // o: shirt and breeches colours, sleeve (how far down the forearm 0..1), cuff (how far down the shin), bare (the tear in
  // the shirt, [centre, radii] in the chest frame), blood(p), tris, wounds [[point, radius]...] in the world
  function body(B, J, o) {
    var F = new Field(false), i, shirt = F.mat(o.shirt || RAG), hole = F.mat([0.02, 0.003, 0.003]), leg = F.mat(o.breeches || [0.035, 0.03, 0.025]), skin = F.mat(SKIN), belt = F.mat([0.022, 0.013, 0.008]);
    var up = vec(J.chest, [0, 1, 0]), side = vec(J.chest, [1, 0, 0]), fr = vec(J.chest, [0, 0, 1]);
    var fold = { amp: 0.0095, f: 34, d: add(mulS(side, 0.95), mulS(up, 0.4)), wob: 1.1, cloth: 1 }, wrap = { amp: 0.009, f: 36, d: add(mulS(up, 0.7), mulS(side, -0.65)), wob: 1.1, cloth: 1 };
    F.on(J.chest);
    F.ell([0, 0.155, -0.002], [0.152, 0.19, 0.104], { k: 0.03, m: shirt, ridge: fold });
    F.cap([-0.135, 0.278, -0.01], [0.135, 0.278, -0.01], 0.056, 0.056, { k: 0.04, m: shirt });
    F.cap([-0.05, 0.318, -0.02], [0.05, 0.318, -0.02], 0.045, 0.045, { k: 0.04, m: shirt });
    F.on(null);
    F.cap(pt(J.pelvis, [0, 0.05, 0]), pt(J.chest, [0, 0.06, 0.0]), 0.106, 0.11, { k: 0.04, m: shirt, ridge: wrap });
    if (o.bare) { F.on(J.chest); F.ell(o.bare[0], o.bare[1], { sub: 1, k: 0.006, m: shirt }); }
    F.on(J.chest);
    // the body under the cloth: starved, ribs standing out
    F.ell([0, 0.155, -0.004], [0.138, 0.178, 0.093], { k: 0.005, m: skin, ridge: { amp: 0.006, f: 165, d: add(mulS(up, 1), mulS(fr, 0.2)), wob: 0.25 } });
    F.ell([0, 0.02, -0.002], [0.1, 0.1, 0.074], { k: 0.03, m: skin });
    F.on(J.pelvis);
    F.ell([0, 0.0, -0.004], [0.15, 0.1, 0.104], { k: 0.02, m: leg, ridge: wrap });
    F.ell([0, 0.072, -0.002], [0.136, 0.02, 0.094], { k: 0.006, m: belt });
    F.on(null);
    for (i = 0; i < 2; i++) {
      var ud = norm(sub(J.el[i], J.sh[i])), fd = norm(sub(J.wr[i], J.el[i])), td = norm(sub(J.kn[i], J.hi[i])), sd = norm(sub(J.an[i], J.kn[i]));
      var sl = o.sleeve === undefined ? 0.3 : o.sleeve, cu = o.cuff === undefined ? 0.45 : o.cuff, sp = lerp(J.el[i], J.wr[i], sl), cp = lerp(J.kn[i], J.an[i], cu);
      var sk = mulS(side, i ? 0.85 : -0.85);
      F.cap(J.sh[i], J.el[i], 0.052, 0.046, { k: 0.03, m: shirt, ridge: { amp: 0.0075, f: 40, d: add(mulS(ud, 0.6), sk), wob: 1.2, cloth: 1 } });
      F.cap(J.el[i], sp, 0.047, 0.05, { k: 0.014, m: shirt, ridge: { amp: 0.0075, f: 46, d: add(mulS(fd, 0.8), sk), wob: 1.3, cloth: 1 } });
      F.cap(J.el[i], lerp(J.el[i], J.wr[i], 0.35), 0.036, 0.037, { k: 0.004, m: skin });
      F.cap(lerp(J.el[i], J.wr[i], 0.3), J.wr[i], 0.036, 0.0215, { k: 0.01, m: skin });
      F.cap(J.hi[i], J.kn[i], 0.083, 0.058, { k: 0.035, m: leg, ridge: { amp: 0.010, f: 32, d: add(mulS(td, 0.5), sk), wob: 1.2, cloth: 1 } });
      F.cap(J.kn[i], cp, 0.058, 0.056, { k: 0.016, m: leg, ridge: { amp: 0.0095, f: 36, d: add(mulS(sd, 0.6), mulS(sk, -1)), wob: 1.2, cloth: 1 } });
      F.cap(lerp(J.kn[i], J.an[i], 0.15), lerp(J.kn[i], J.an[i], 0.5), 0.046, 0.044, { k: 0.004, m: skin });
      F.cap(lerp(J.kn[i], J.an[i], 0.5), J.an[i], 0.044, 0.03, { k: 0.014, m: skin });
    }
    (o.wounds || []).forEach(function (w) { F.ell(w[0], w[1], { sub: 1, m: hole, k: 0.012 }); });
    B.put(F.mesh({
      cell: 0.0175, tris: o.tris || 2500, ao: 0.1, lam: 0.012, eps: 0.007, rough: { a: 0.004, f: 26, n: 0.6 },
      color: function (c, p, n, open, edge) {
        if (c[0] > 0.085) skinTone(c, p, n, open, edge);
        else { shade(c, mix(0.3, 1.25, smooth(0.1, 0.95, open)) * (0.55 + 0.9 * fbm(p[0] * 13, p[1] * 13, p[2] * 13)) * (0.85 + 0.3 * noise(p[0] * 80, p[1] * 80, p[2] * 80)) * (1 + edge * 0.7)); }
        if (o.blood) blend(c, [0.07, 0.0045, 0.004], o.blood(p));
      }
    }));
    for (i = 0; i < 2; i++) {
      B.put(fleshHand(J.curl[i]), J.hand[i], function (c, p) { if (o.blood) blend(c, [0.06, 0.005, 0.004], o.blood(p)); });
      if (J.foot[i]) B.put(fleshFoot(), J.foot[i], function (c, p) { if (o.blood) blend(c, [0.06, 0.005, 0.004], o.blood(p)); });
    }
  }
  // torn cuffs where sleeves and breeches end: from a to b, radius r, flaring out
  function cuff(B, a, b, r, seed, col, blood) {
    var f = frame(a, b, [0.2, 0.1, 1]);
    drape(B, function (v) { return { c: lerp(a, b, v), u: vec(f, [r * (1 + 0.25 * v), 0, 0]), w: vec(f, [0, 0, -r * (1 + 0.25 * v)]) }; },
      { nu: 11, nv: 3, folds: 4, deep: function (v) { return 0.04 + 0.13 * v; }, jag: 0.75, seed: seed, col: col, color: function (c, p) { if (blood) blend(c, [0.06, 0.004, 0.004], blood(p)); } });
  }
  // old blood running down from some points: list of [x, y, z, width, length, strength]
  function runs(list) {
    return function (p) {
      var t = 0;
      for (var i = 0; i < list.length; i++) {
        var s = list[i], dy = s[1] - p[1], d = Math.sqrt((p[0] - s[0]) * (p[0] - s[0]) + (p[2] - s[2]) * (p[2] - s[2])), st = noise(p[0] * 55 + i * 7, p[1] * 2.2, p[2] * 55);
        if (dy < -s[3] || dy > s[4]) continue;
        var w = s[3] * (1 + 0.25 * dy / s[4]), k = smooth(w * 1.25, w * 0.35, d) * (dy < s[3] ? 1 : smooth(1, 0.5, dy / s[4] + 0.45 * st));
        t = Math.max(t, k * s[5] * (0.75 + 0.5 * st));
      }
      return clamp(t, 0, 1);
    };
  }
  function rope(B, ps, r, turns, sides) {
    tube(B, ps, function () { return r; }, sides || 6, { lobe: [3, 0.3, turns], col: ROPE, end0: 0.3, end1: 0.3, color: function (c, t, a, p) { shade(c, 0.65 + 0.7 * noise(p[0] * 90, p[1] * 30, p[2] * 90)); } });
  }
  function turned(m, left) { return left ? mul(m, MIRROR) : m; }

  api.corpse = function () {
    var B = new Build(), i, sh = [0.034, 0.028, 0.022], br = [0.02, 0.019, 0.02];
    var bl = runs([[0.012, -1.205, 0.125, 0.02, 0.4, 0.95], [0.0, -1.5, 0.1, 0.09, 0.62, 0.85], [0.24, -1.9, 0.03, 0.04, 0.2, 0.8]]);
    var J = {
      pelvis: M(0.005, -1.835, 0, 0.05, 0.06, 0.02), chest: M(0, -1.65, -0.005, -0.04, 0.08, -0.04),
      sh: [[-0.165, -1.375, -0.005], [0.172, -1.39, -0.01]], el: [[-0.222, -1.655, 0.0], [0.236, -1.67, -0.015]], wr: [[-0.212, -1.9, 0.045], [0.24, -1.915, 0.04]],
      hi: [[-0.08, -1.87, 0], [0.088, -1.875, 0.0]], kn: [[-0.092, -2.27, 0.045], [0.1, -2.285, 0.012]], an: [[-0.07, -2.635, -0.015], [0.098, -2.645, -0.045]], curl: [0.55, 0.4]
    };
    J.hand = [turned(M(-0.212, -1.915, 0.045, -0.12, 1.35, 0.06), true), M(0.24, -1.93, 0.04, -0.12, -1.25, -0.04)];
    J.foot = [turned(M(-0.07, -2.645, -0.012, 1.02, -0.22, 0.05), true), M(0.098, -2.655, -0.042, 0.9, 0.3, -0.05)];
    body(B, J, { shirt: sh, breeches: br, blood: bl, tris: 2130, sleeve: 0.25, cuff: 0.4, bare: [[0.03, 0.13, 0.1], [0.085, 0.13, 0.07]], wounds: [[[0.02, -1.56, 0.1], [0.035, 0.012, 0.03]]] });
    deadHead(B, M(0.052, -1.128, 0.05, 0.4, 0.16, -0.5), { neck: [0.0, -1.31, -0.02], jaw: 0.026, eyes: 1, long: 0.17, down: [0, -1, 0], blood: bl, seed: 3, tris: 1380, locks: 20 });
    for (i = 0; i < 2; i++) {
      cuff(B, lerp(J.el[i], J.wr[i], 0.18), lerp(J.el[i], J.wr[i], 0.55), 0.051, 3 + i, sh, bl);
      cuff(B, lerp(J.kn[i], J.an[i], 0.3), lerp(J.kn[i], J.an[i], 0.72), 0.058, 6 + i, br, bl);
    }
    // shirt tails
    drape(B, function (v) { return { c: [0.002, mix(-1.72, -2.1, v), 0.002], u: [mix(0.09, 0.185, Math.sqrt(v)), 0, 0.01], w: [0, 0, -mix(0.07, 0.15, Math.sqrt(v))] }; },
      { nu: 26, nv: 7, folds: 9, deep: function (v) { return 0.025 + 0.11 * v; }, jag: 0.62, hole: 0.2, seed: 9, col: sh, color: function (c, p) { blend(c, [0.07, 0.0045, 0.004], bl(p)); } });
    // the rope, its noose biting into the neck, the knot behind the ear
    rope(B, curve([[0, 0, 0], [0.004, -0.35, 0.002], [-0.003, -0.7, -0.004], [-0.02, -1.0, -0.025], [-0.05, -1.15, -0.052]], 17), 0.015, 4, 9);
    var ring = [];
    for (i = 0; i <= 14; i++) { var a = i / 14 * 6.28319; ring.push([0.004 + Math.cos(a) * 0.053, -1.258 - Math.cos(a) * 0.03 - Math.sin(a) * 0.01, -0.006 + Math.sin(a) * 0.055]); }
    rope(B, ring, 0.0135, 3);
    for (i = 0; i < 5; i++) { ring = []; for (var q = 0; q <= 6; q++) { var b = q / 6 * 6.28319; ring.push([-0.049 + Math.cos(b) * 0.021 + i * 0.0005, -1.145 - i * 0.018 + 0.004 * Math.sin(b), -0.05 + Math.sin(b) * 0.021 + i * 0.004]); } rope(B, ring, 0.0095, 0, 4); }
    return B.done();
  };

  api.corpse2 = function () {
    var B = new Build(), i, sh = [0.042, 0.037, 0.029], br = [0.026, 0.019, 0.016];
    var bl = runs([[0.0, -2.1, 0.06, 0.06, 0.4, 1], [0.02, -1.88, 0.1, 0.09, 0.4, 0.9], [0.0, -0.8, 0.02, 0.05, 0.3, 0.6], [-0.2, -2.6, 0.1, 0.05, 0.35, 0.8], [0.2, -2.62, 0.1, 0.05, 0.35, 0.9]]);
    var PI = Math.PI, J = {
      pelvis: M(-0.055, -1.615, 0, 0.04, 0.0, PI + 0.14), chest: M(-0.03, -1.79, 0.005, 0.1, 0.0, PI - 0.02),
      sh: [[-0.2, -2.075, 0.02], [0.142, -2.07, 0.02]], el: [[-0.245, -2.36, 0.06], [0.205, -2.35, 0.075]], wr: [[-0.2, -2.6, 0.12], [0.2, -2.61, 0.12]],
      hi: [[-0.145, -1.6, 0], [0.028, -1.575, 0]], kn: [[-0.33, -1.62, 0.33], [0.035, -1.175, 0.04]], an: [[-0.39, -1.97, 0.24], [0.005, -0.8, 0.0]], curl: [0.45, 0.6]
    };
    // seen from the front the body's left is on our left now, as it hangs head down
    J.hand = [turned(M(-0.2, -2.615, 0.122, -0.15, 1.1, 0.05), true), M(0.2, -2.625, 0.122, -0.15, -1.2, -0.05)];
    J.foot = [mul(frame([-0.392, -1.985, 0.238], [-0.36, -1.83, 0.26], [0, -0.75, 0.65]), ID), mul(M(0.004, -0.785, 0, -0.75, 0.1, PI), ID)];
    body(B, J, { shirt: sh, breeches: br, blood: bl, tris: 2010, sleeve: 0.1, cuff: 0.5, bare: [[0, 0.02, 0.06], [0.125, 0.14, 0.12]], wounds: [[[-0.02, -1.86, 0.1], [0.012, 0.06, 0.03]]] });
    deadHead(B, M(-0.028, -2.285, 0.045, -0.22, 0.12, PI + 0.1), { neck: [-0.03, -2.1, 0.0], jaw: 0.03, eyes: 0.5, long: 0.3, down: [0, -1, 0], blood: function (p) { return clamp(bl(p) + smooth(0.42, 0.75, noise(p[0] * 30, p[1] * 4, p[2] * 30)) * smooth(-2.2, -2.32, p[1]) * 0.9, 0, 1); }, seed: 5, tris: 1250, locks: 22, hair: [0.022, 0.012, 0.007] });
    for (i = 0; i < 2; i++) {
      cuff(B, lerp(J.el[i], J.sh[i], 0.1), lerp(J.el[i], J.wr[i], 0.32), 0.052, 13 + i, sh, bl);
      cuff(B, lerp(J.kn[i], J.an[i], 0.35), lerp(J.kn[i], J.an[i], i ? 0.62 : 0.75), 0.058, 16 + i, br, bl);
    }
    // the shirt has slid down and bunched round the chest
    drape(B, function (v) { return { c: [-0.03, mix(-1.8, -2.16, v), 0.0], u: [mix(0.1, 0.21, Math.sqrt(v)), 0, 0], w: [0, 0, -mix(0.07, 0.165, Math.sqrt(v))] }; },
      { nu: 26, nv: 6, folds: 8, deep: function (v) { return 0.03 + 0.1 * v; }, jag: 0.6, hole: 0.24, ragged: true, seed: 19, col: sh, color: function (c, p) { blend(c, [0.07, 0.0045, 0.004], bl(p)); } });
    chain(B, 0.02, -0.76, 0.078, 0.027, 0.0078);
    for (i = 0; i < 2; i++) link(B, M(0.004, -0.79 - i * 0.022, 0.0, 1.5708, 0, 0), 0.046, 0.0105, 1, mulS(IRON, 1.2));
    return B.done();
  };

  api.impaled = function () {
    var B = new Build(), i, sh = [0.027, 0.02, 0.021], br = [0.028, 0.024, 0.019];
    var bl = runs([[0.0, 3.16, 0.06, 0.13, 0.75, 1], [0, 3.5, -0.02, 0.1, 0.3, 1], [0.05, 3.5, 0.33, 0.05, 0.25, 0.9], [0.12, 2.5, 0.0, 0.05, 0.5, 0.7], [-0.23, 2.95, 0.22, 0.04, 0.3, 0.8]]);
    // the stake: hewn, not round, red from the body down
    var ps = [];
    for (i = 0; i <= 18; i++) { var y = -0.25 + 4.25 * i / 18; ps.push([0.016 * Math.sin(y * 1.9) * (i < 18 ? 1 : 0), y, 0.012 * Math.sin(y * 2.7 + 1) * (i < 18 ? 1 : 0)]); }
    tube(B, ps, function (t) { return (t > 0.93 ? mix(0.042, 0.008, (t - 0.93) / 0.07) : mix(0.083, 0.042, t)) * (0.93 + 0.14 * noise(t * 30, 2, 5)); }, 9, {
      col: WOOD, end1: 1.5, color: function (c, t, a, p) {
        grain(c, p);
        var k = noise(Math.cos(a) * 3 + 5, p[1] * 1.3, Math.sin(a) * 3), run = p[1] < 3.3 ? smooth(0.9 + k * 1.6, 2.4 + k * 0.6, p[1]) : 1;
        var st = noise(Math.cos(a) * 9 + 3, p[1] * 0.9, Math.sin(a) * 9); blend(c, mulS([0.05, 0.005, 0.004], 0.3 + 0.9 * st), run * smooth(0.25, 0.5, st + run * 0.35) * 0.95); shade(c, 0.6 + 0.6 * k);
      }
    });
    var J = {
      pelvis: M(0, 3.02, -0.115, 0.28, 0.05, 0.04), chest: M(0.005, 3.185, -0.055, 0.6, 0.06, 0.07),
      sh: [[-0.18, 3.42, 0.09], [0.165, 3.445, 0.085]], el: [[-0.262, 3.15, 0.13], [0.235, 3.165, 0.12]], wr: [[-0.235, 2.92, 0.22], [0.232, 2.93, 0.205]],
      hi: [[-0.088, 2.97, -0.125], [0.085, 2.975, -0.125]], kn: [[-0.15, 2.58, 0.02], [0.125, 2.565, -0.03]], an: [[-0.13, 2.24, -0.11], [0.15, 2.21, -0.12]], curl: [0.7, 0.45]
    };
    J.hand = [turned(M(-0.235, 2.905, 0.224, -0.1, 1.2, 0.05), true), M(0.232, 2.915, 0.21, -0.1, -1.2, -0.05)];
    J.foot = [turned(M(-0.13, 2.23, -0.108, 0.95, -0.2, 0), true), M(0.15, 2.2, -0.118, 1.05, 0.25, 0)];
    body(B, J, { shirt: sh, breeches: br, blood: bl, tris: 2500, sleeve: 0.4, cuff: 0.3, bare: [[0, 0.0, 0.1], [0.1, 0.12, 0.09]], wounds: [[[0, 3.1, 0.03], [0.06, 0.045, 0.06]], [[0, 3.47, -0.02], [0.056, 0.04, 0.056]]] });
    deadHead(B, M(0.032, 3.545, 0.235, 0.82, 0.12, 0.28), { neck: [0.01, 3.43, 0.085], jaw: 0.036, eyes: 1, long: 0.2, down: [0, -1, 0.05], blood: function (p) { return Math.max(bl(p), smooth(0.07, 0.03, Math.hypot(p[0] - 0.05, p[1] - 3.45, p[2] - 0.3))); }, seed: 8, tris: 1400, locks: 24, hair: [0.013, 0.011, 0.009] });
    for (i = 0; i < 2; i++) {
      cuff(B, lerp(J.el[i], J.wr[i], 0.3), lerp(J.el[i], J.wr[i], 0.7), 0.051, 23 + i, sh, bl);
      cuff(B, lerp(J.kn[i], J.an[i], 0.18), lerp(J.kn[i], J.an[i], 0.62), 0.058, 26 + i, br, bl);
    }
    drape(B, function (v) { return { c: [0, mix(3.13, 2.78, v), mix(-0.075, -0.085, v)], u: [mix(0.09, 0.19, Math.sqrt(v)), 0, 0], w: [0, 0, -mix(0.07, 0.145, Math.sqrt(v))] }; },
      { nu: 26, nv: 6, folds: 8, deep: function (v) { return 0.03 + 0.1 * v; }, jag: 0.65, hole: 0.22, seed: 29, col: sh, color: function (c, p) { blend(c, [0.07, 0.0045, 0.004], bl(p)); } });
    // what the stake dragged out
    var gut = [[0.03, 3.09, 0.05], [0.07, 3.0, 0.075], [0.06, 2.86, 0.085], [0.01, 2.78, 0.09], [-0.035, 2.85, 0.1], [-0.03, 2.97, 0.095], [0.0, 2.93, 0.11], [0.02, 2.75, 0.1], [0.012, 2.62, 0.09]];
    tube(B, curve(gut, 26), function (t) { return 0.0155 * (0.82 + 0.35 * Math.abs(Math.sin(t * 40))) * (t > 0.95 ? 0.6 : 1); }, 6, { col: [0.085, 0.026, 0.022], end0: 0.5, end1: 1, color: function (c, t, a, p, n) { shade(c, (0.55 + 0.7 * noise(p[0] * 60, p[1] * 60, p[2] * 60)) * (n[2] > 0 ? 1 : 0.5)); } });
    return B.done();
  };

  api.stakeSkull = function () {
    var B = new Build(), ps = [], i;
    for (i = 0; i <= 14; i++) { var y = -0.25 + 3.5 * i / 14; ps.push([0.02 * Math.sin(y * 1.7), y, 0.014 * Math.sin(y * 2.3 + 2)]); }
    ps[14][0] = 0; ps[14][2] = 0;
    tube(B, ps, function (t) { return mix(0.076, 0.024, t) * (0.9 + 0.2 * noise(t * 22, 4, 1)); }, 8, { col: mulS(WOOD, 0.85), end1: 1, color: function (c, t, a, p) { grain(c, p); blend(c, [0.03, 0.008, 0.006], smooth(1.6, 2.5, p[1] + 0.6 * noise(a * 1.5, p[1], 3)) * 0.8); blend(c, [0.05, 0.055, 0.035], smooth(0.5, 0.0, p[1]) * 0.5); } });
    skull(B, M(0, 3.3, 0.012, -0.14, 0.35, 0.12, 1.05), { lod: 560, jaw: 0.3, jawLod: 170, skew: 0.1, v: 0 }, [0.95, 0.92, 0.85]);
    var chest = M(0.005, 2.72, 0.055, 0.16, 0.4, -0.1);
    B.put(cage({ gone: 0.3, segs: 7, seed: 9, shoulders: false }), chest, [0.9, 0.86, 0.78]);
    for (i = 0; i < 3; i++) B.put(vertebra(34), M(0.008 * i, 2.69 - i * 0.034, 0.0 + 0.012 * i, 0.1, 0.4, 0.1 * i), [0.85, 0.8, 0.7]);
    // rags: a hood's remains on the shoulders and long strips below
    drape(B, function (v) { return { c: pt(chest, [0, mix(0.335, -0.14, v), -0.015]), u: vec(chest, [mix(0.07, 0.165, Math.sqrt(v)), 0, 0]), w: vec(chest, [0, 0, -mix(0.06, 0.125, Math.sqrt(v))]) }; },
      { nu: 20, nv: 8, folds: 7, deep: function (v) { return 0.03 + 0.09 * v; }, jag: 0.7, hole: 0.42, ragged: true, seed: 33, col: [0.036, 0.026, 0.022] });
    for (i = 0; i < 9; i++) { var a = i * 0.7 + 0.2; strip(B, [Math.sin(a) * 0.09, 2.62 - (i % 3) * 0.04, 0.03 + Math.cos(a) * 0.075], 0.34 + 0.07 * (i * 7 % 5), 0.085, [Math.sin(a), 0, Math.cos(a)], [0.05, 0, 0.02], 40 + i, [0.034, 0.025, 0.021]); }
    rope(B, curve([[0.05, 2.655, 0.0], [0.0, 2.65, 0.055], [-0.05, 2.655, 0.0], [0.0, 2.66, -0.05], [0.05, 2.64, 0.0], [0.07, 2.5, 0.03], [0.065, 2.36, 0.035]], 20), 0.009, 0, 4);
    return B.done();
  };

  api.cage = function () {
    var B = new Build(), top = -0.75, bot = -2.2, rr = 0.42, i, j, a, rust = function (c, t, an, p) { blend(c, [0.075, 0.032, 0.014], smooth(0.45, 0.75, noise(p[0] * 18, p[1] * 18, p[2] * 18)) * 0.75); shade(c, 0.75 + 0.6 * noise(p[0] * 70, p[1] * 40, p[2] * 70)); };
    chain(B, 0.0, -0.5, 0.077, 0.027, 0.0078);
    link(B, M(0, -0.525, 0, 0, 0.3, 0), 0.042, 0.011, 1, mulS(IRON, 1.1));
    // the crown: eight straps bent over to the ring, with curled feet
    for (i = 0; i < 8; i++) {
      a = i * 0.7854;
      var C = Math.cos(a), S = Math.sin(a), at = function (r, y) { return [C * r, y, S * r]; };
      tube(B, curve([at(0.012, -0.56), at(0.1, -0.585), at(0.27, -0.64), at(0.385, -0.71), at(rr, top - 0.02)], 7), function () { return 0.013; }, 4, { turn: 0.785, flat: 0.5, hint: [-S, 0, C], col: IRON, end0: 0.3, color: rust });
    }
    // flat hoops, riveted
    [[top, 0.026], [-1.48, 0.02], [bot + 0.03, 0.028]].forEach(function (h) {
      var n = 20, ring = [];
      for (j = 0; j < n; j++) {
        var b = j / n * 6.28319, c = Math.cos(b), s = Math.sin(b), r1 = rr + 0.012, r0 = rr + 0.002, col = IRON.slice();
        rust(col, 0, 0, [c, h[0], s]);
        ring.push([B.v([c * r1, h[0] + h[1], s * r1], norm([c, 0.35, s]), mulS(col, 1.25)), B.v([c * r1, h[0] - h[1], s * r1], norm([c, -0.35, s]), col), B.v([c * r0, h[0] - h[1], s * r0], norm([-c, -0.35, -s]), mulS(col, 0.8)), B.v([c * r0, h[0] + h[1], s * r0], norm([-c, 0.35, -s]), mulS(col, 0.8))]);
      }
      for (j = 0; j < n; j++) for (var q = 0; q < 4; q++) { var x = ring[j], y = ring[(j + 1) % n], w = (q + 1) % 4; B.tri(x[q], y[q], y[w]); B.tri(x[q], y[w], x[w]); }
      for (j = 0; j < 8; j++) { b = j * 0.7854 + 0.02; tube(B, [[Math.cos(b) * (rr + 0.008), h[0], Math.sin(b) * (rr + 0.008)], [Math.cos(b) * (rr + 0.02), h[0], Math.sin(b) * (rr + 0.02)]], [0.012, 0.009], 5, { col: mulS(IRON, 1.5), end1: 0.4 }); }
    });
    // twisted bars, two of them bent out by whoever was in there
    for (i = 0; i < 14; i++) {
      a = i * 0.448799; var bend = i === 3 ? 0.075 : i === 9 ? -0.05 : 0.012, lean = i === 4 ? -0.1 : i === 3 ? 0.06 : 0, ps = [];
      for (j = 0; j < 8; j++) { var t = j / 7, k = Math.sin(t * 3.14159), r = rr - 0.004 + bend * k, ang = a + lean * k; ps.push([Math.cos(ang) * r, mix(top, bot + 0.02, t), Math.sin(ang) * r]); }
      tube(B, ps, function () { return 0.0115; }, 4, { hint: [Math.cos(a), 0, Math.sin(a)], col: IRON, color: rust, turn: 0.785 });
    }
    // floor of crossed straps on a rim
    for (i = 0; i < 7; i++) { var z = (i - 3) * 0.115, l = Math.sqrt(rr * rr - z * z); tube(B, [[-l, bot + 0.008, z], [0, bot + 0.004, z], [l, bot + 0.008, z]], [0.034, 0.034, 0.034], 4, { hint: [0, 0, 1], flat: 0.22, turn: 0.785, col: IRON, end0: 0, end1: 0, color: rust }); }
    // the one who stayed: slumped against the bars, an arm through them
    var m = mul(M(0, bot + 0.012, 0, 0, 0.45, 0), M(0, 0, -0.33, 0, 0, 0)), T = function (p) { return pt(m, p); }, D = function (p) { return vec(m, p); };
    var chest = mul(m, M(0.015, 0.3, 0.1, 0.2, 0.05, -0.09));
    skeleton(B, {
      pelvis: mul(m, M(0, 0.1, 0.17, -0.45, 0, -0.04)), chest: chest, skull: mul(m, M(0.085, 0.705, 0.225, 0.75, 0.3, -0.35)),
      sh: [T([-0.14, 0.585, 0.12]), T([0.19, 0.555, 0.115])], el: [T([-0.27, 0.33, 0.2]), T([0.29, 0.36, 0.26])], wr: [T([-0.16, 0.2, 0.39]), T([0.34, 0.42, 0.49])],
      hi: [T([-0.085, 0.1, 0.2]), T([0.085, 0.1, 0.2])], kn: [T([-0.16, 0.46, 0.43]), T([0.2, 0.39, 0.5])], an: [T([-0.1, 0.085, 0.5]), T([0.1, 0.075, 0.52])],
      hand: [mul(m, M(-0.155, 0.195, 0.4, -0.75, 0.2, 0.2)), mul(m, M(0.345, 0.42, 0.5, -0.55, 0.2, 0.1))],
      foot: [mul(m, M(-0.1, 0.072, 0.505, 0, -0.3, 0)), mul(m, M(0.1, 0.072, 0.525, 0, 0.2, 0))],
      kneeHint: [D([0, 1, 1]), D([0, 1, 1])], shinHint: [D([0, 0, 1]), D([0, 0, 1])], palm: [D([0, 1, 0]), D([0, 1, 0])], curl: [0.5, 0.35]
    }, { seed: 14, gone: 0.15, jaw: 0.4, skew: -0.1, segs: 7, skull: 560, lod: 0.82 });
    ragsOn(B, chest, { seed: 15, hole: 0.5 });
    for (i = 0; i < 4; i++) strip(B, pt(m, [(i - 1.5) * 0.16, 0.02, 0.1 + (i % 2) * 0.3]), 0.24 + 0.08 * i, 0.09, [Math.sin(i), 0, Math.cos(i)], [0.02, 0, 0.02], 60 + i);
    return B.done();
  };

  // ---------- carved beasts ----------
  // weathered stone: pale worn edges, black in the cuts, lichen where rain lies, streaks where it runs
  function stoneTone(c, p, n, open, edge) {
    var k = fbm(p[0] * 7 + 2, p[1] * 7, p[2] * 7), f = noise(p[0] * 55, p[1] * 55, p[2] * 55), st = noise(p[0] * 22, p[1] * 2.5, p[2] * 22);
    shade(c, (0.42 + 1.0 * k) * (0.82 + 0.36 * f));
    if (edge > 0.15) blend(c, [0.2, 0.19, 0.175], (edge - 0.15) * 0.5);
    blend(c, [0.022, 0.022, 0.021], smooth(0.45, 0.72, st) * smooth(0.6, -0.2, n[1]) * 0.85);
    var l = fbm(p[0] * 9 + 31, p[1] * 9, p[2] * 9 + 4);
    blend(c, [0.135, 0.15, 0.095], smooth(0.5, 0.64, l) * smooth(-0.25, 0.65, n[1]) * 0.75);
    blend(c, [0.17, 0.11, 0.03], smooth(0.66, 0.74, noise(p[0] * 17 + 8, p[1] * 17, p[2] * 17)) * smooth(0, 0.6, n[1]) * 0.6);
    shade(c, mix(0.08, 1.15, smooth(0.12, 0.98, open)) * mix(0.72, 1, smooth(-0.7, 0.1, n[1])));
  }
  function stoneTint(c, p, n) { stoneTone(c, p, n, 1, 0); }
  // horn, claw, tusk: a ringed tube to a point; b is drawn in the frame m and mirrored if asked
  function horn(B, m, ps, n, r, sides, rings, col, two) {
    var g = new Build();
    tube(g, curve(ps, n), function (t) { return r * Math.pow(1 - t * 0.96, 0.8) * (1 + (rings ? 0.1 * Math.sin(t * rings * 6.28319) : 0)); }, sides, { col: col || STONE, end1: 0.8, end0: null, color: rings ? function (c, t) { shade(c, 0.8 + 0.4 * (0.5 + 0.5 * Math.sin(t * rings * 6.28319))); } : null });
    var o = new Build();
    o.put(g, m || ID, rings ? function (c, p, nn) { stoneTone(c, p, nn, 0.9, 0.2); } : null);
    if (two) B.both(o); else B.put(o);
  }
  // pointed ear: a cupped leaf from its root along dir, bent back at the tip
  function ear(B, m, l, w, cup, two) {
    var g = new Build(), o = new Build();
    sheet(g, 4, 5, function (u, v) {
      var s = (u - 0.5) * 2, wd = w * Math.pow(Math.sin(Math.min(1, v * 0.86 + 0.16) * 3.14159), 0.75) * (v > 0.97 ? 0.04 : 1);
      return [s * wd, v * l, cup * (s * s - 0.6) * wd * 1.4 - 0.22 * l * v * v];
    }, { thick: 0.0035, col: STONE, color: function (c, u, v) { shade(c, mix(0.5, 1.1, Math.abs(u - 0.5) * 2) * mix(0.6, 1.1, v)); } });
    o.put(g, m, stoneTint);
    if (two) B.both(o); else B.put(o);
  }
  // Bat wing in stone, right side (+x). w: shoulder, elbow, wrist, tips (finger ends, outermost first), hold (where the last
  // skin joins the flank, [from, to]), torn (chance of holes), billow, nu
  function wing(w, o) {
    var g = new Build(), i, n = w.tips.length, fs = [], bow = o.billow || 0.05, c0 = sub(w.wrist, w.shoulder), face = norm(cross(c0, sub(w.tips[n - 1], w.wrist)));
    if (face[2] > 0) face = mulS(face, -1);
    var sh0 = sub(w.shoulder, mulS(norm(sub(w.elbow, w.shoulder)), 0.07));
    tube(g, curve([sh0, w.shoulder, lerp(w.shoulder, w.elbow, 0.5), w.elbow, add(lerp(w.elbow, w.wrist, 0.5), [0, 0.02, 0.015]), w.wrist], 13), [0.03, 0.047, 0.056, 0.056, 0.05, 0.041, 0.036, 0.041, 0.043, 0.035, 0.028, 0.026, 0.033], 8, { col: STONE, end1: 0.6, hint: [0.2, 0.1, 1] });
    for (i = 0; i < n; i++) {
      var a = w.wrist, b = w.tips[i], out = norm(sub(lerp(a, b, 0.5), w.elbow)), md = add(lerp(a, b, 0.45), mulS(out, len(sub(b, a)) * (0.16 - i * 0.05))), f = curve([a, md, b], 8);
      fs.push(f);
      tube(g, f, [0.024, 0.0185, 0.016, 0.0185, 0.0135, 0.012, 0.0125, 0.006], 5, { col: mulS(STONE, 1.1), end1: 1.5 });
    }
    function on(f, v) { var t = clamp(v, 0, 1) * (f.length - 1), k = Math.min(f.length - 2, Math.floor(t)); return lerp(f[k], f[k + 1], t - k); }
    fs.push(curve([lerp(w.elbow, w.shoulder, 0.1), w.hold[0], w.hold[1]], 8));
    for (i = 0; i < n; i++) {
      (function (fa, fb, idx) {
        var root0 = idx === n - 1 ? null : w.wrist, nu = o.nu || 5;
        sheet(g, nu, 6, function (u, v) {
          // the trailing edge hangs in scallops between the finger ends
          var t = v * (1 - 0.3 * 4 * u * (1 - u) * v * v), p = lerp(on(fa, t), on(fb, t), u), s = Math.sin(u * 3.14159) * Math.sin(Math.min(1, v * 1.15) * 2.4);
          return add(p, mulS(face, bow * s + 0.006 * (noise(u * 6, v * 6, idx) - 0.5)));
        }, {
          thick: 0.005, col: mulS(STONE, 0.8), held: true,
          skip: o.torn ? function (u, v) { return v > 0.42 && noise(u * 3 + idx * 5, v * 4.5, o.seed || 1) < o.torn * v; } : null,
          color: function (c, u, v) { shade(c, mix(1.05, 0.6, Math.sin(u * 3.14159)) * (0.8 + 0.35 * Math.abs(Math.sin(v * 9 + u * 4)))); }
        });
      })(fs[i], fs[i + 1], i);
    }
    horn(g, null, [add(w.wrist, [0, 0.01, 0]), add(w.wrist, [0.02, 0.07, 0.03]), add(w.wrist, [0.015, 0.11, 0.085])], 5, 0.019, 5, 0, mulS(STONE, 1.2));
    var d = new Build();
    d.put(g, ID, function (c, p, nn) { stoneTone(c, p, nn, 0.85, 0.1); });
    return d;
  }
  function claws(B, list, r) {
    list.forEach(function (c) { horn(B, null, c, 3, r, 4, 0, mulS(STONE, 1.25), true); });
  }
  // snarling horned head; the field part. Frame: middle of the skull at the origin, snout to +z
  function snarl(F, hole, gape) {
    var g = gape;
    F.ell([0, 0.02, -0.01], [0.086, 0.078, 0.1], { k: 0.04 });
    F.ell([0, -0.004, 0.1], [0.05, 0.038, 0.08], { k: 0.03 });
    F.ell([0, 0.014, 0.172], [0.03, 0.02, 0.017], { k: 0.012 });
    F.cap([0.07, 0.0, 0.055], [0.047, -0.02, 0.12], 0.023, 0.015, { k: 0.022 });
    F.limb([[0.008, 0.033, 0.112], [0.045, 0.06, 0.1], [0.088, 0.092, 0.045]], [0.017, 0.021, 0.013], { k: 0.012 });
    F.cap([0.0, 0.042, 0.135], [0.032, 0.026, 0.128], 0.0085, 0.006, { k: 0.006 });
    F.cap([0.0, 0.03, 0.156], [0.036, 0.012, 0.146], 0.0075, 0.006, { k: 0.006 });
    F.ell([0.046, 0.03, 0.104], [0.027, 0.0165, 0.026], { sub: 1, k: 0.01 });
    F.ell([0.044, 0.028, 0.08], 0.0175, { k: 0.003 });
    F.ell([0.046, 0.027, 0.0985], [0.0055, 0.0055, 0.006], { sub: 1, m: hole, k: 0.002 });
    F.ell([0.014, 0.01, 0.188], [0.008, 0.0065, 0.012], { sub: 1, m: hole, k: 0.004 });
    F.limb([[0, -0.026, 0.17], [0.032, -0.02, 0.152], [0.052, -0.028, 0.1], [0.066, -0.045, 0.04]], [0.012, 0.0135, 0.0125, 0.013], { k: 0.01 });
    // lower jaw
    F.limb([[0.066, -0.045, 0.03], [0.048, -0.085 - g, 0.085], [0.026, -0.1 - g * 1.4, 0.14], [0, -0.103 - g * 1.45, 0.152]], [0.022, 0.0185, 0.016, 0.0165], { k: 0.014 });
    F.ell([0, -0.095 - g, 0.075], [0.042, 0.015, 0.06], { k: 0.015 });
    F.ell([0, -0.058 - g * 0.6, 0.12], [0.036, 0.018 + g * 0.6, 0.07], { sub: 1, m: hole, k: 0.007 });
    F.limb([[0, -0.07 - g * 0.8, 0.05], [0, -0.072 - g, 0.11], [0, -0.084 - g * 1.2, 0.15]], [0.02, 0.017, 0.01], { k: 0.005, m: 0 });
  }
  function fangs(B, m, g) {
    var pale = mulS(STONE, 1.5), G = new Build(), i;
    function tusk(x, y, z, l, r) { tube(G, [[x, y, z], [x * 1.03, y + l * 0.55, z + 0.004], [x * 0.98, y + l, z - 0.002]], [r, r * 0.7, r * 0.18], 4, { col: pale, end1: 0.5, color: function (c, t) { shade(c, 0.6 + 0.6 * t); } }); }
    for (i = -1; i <= 1; i += 2) {
      tusk(i * 0.031, -0.028, 0.158, -0.052, 0.0098); tusk(i * 0.0115, -0.03, 0.172, -0.02, 0.0062); tusk(i * 0.046, -0.032, 0.12, -0.024, 0.0075); tusk(i * 0.052, -0.037, 0.088, -0.018, 0.007);
      tusk(i * 0.024, -0.09 - g * 1.35, 0.15, 0.044, 0.0085); tusk(i * 0.041, -0.083 - g * 1.2, 0.112, 0.022, 0.007); tusk(i * 0.0075, -0.09 - g * 1.4, 0.159, 0.016, 0.0055);
    }
    B.put(G, m);
  }
  function spines(B, ps, n, r, l, tilt) {
    var c = curve(ps, n + 1), i;
    for (i = 0; i < n; i++) {
      var d = norm(sub(c[i + 1], c[i])), up = norm(sub(tilt, mulS(d, dot(tilt, d)))), k = 0.65 + 0.5 * Math.sin((i + 1) / (n + 1) * 3.14159);
      horn(B, null, [sub(c[i], mulS(up, 0.02)), add(c[i], mulS(up, l * 0.5 * k)), add(c[i], add(mulS(up, l * k), mulS(d, -l * 0.45 * k)))], 4, r * k, 4, 0, mulS(STONE, 1.15));
    }
  }
  var STONEROUGH = { a: 0.008, f: 17, n: 0.55 };
  // turn the points round a pivot by as much as how(p) says; what was placed rigidly uses the whole turn
  function turner(piv, ry, rz, how) {
    return function (p, n) {
      var t = how ? how(p) : 1;
      if (t <= 0) return;
      var m = M(0, 0, 0, 0, ry * t, rz * t), q = vec(m, sub(p, piv)), w = vec(m, n);
      p[0] = q[0] + piv[0]; p[1] = q[1] + piv[1]; p[2] = q[2] + piv[2]; n[0] = w[0]; n[1] = w[1]; n[2] = w[2];
    };
  }

  api.gargoyle = function () {
    var B = new Build(), F = new Field(true), st = F.mat(STONE), hole = F.mat([0.012, 0.011, 0.011]), i;
    var Hm = M(0, 0.885, 0.43, 0.2, 0, 0, 1.08), ribs = { amp: 0.0085, f: 138, d: [0, 0.82, 0.45], ax: 0.5, s0: 0.38, s1: 0.64 };
    F.def.m = st;
    F.ell([0, 0.3, -0.17], [0.15, 0.15, 0.15], { k: 0.04 });
    F.cap([0, 0.36, -0.11], [0, 0.55, 0.06], 0.112, 0.14, { k: 0.06 });
    F.ell([0, 0.6, 0.11], [0.178, 0.17, 0.15], { k: 0.05, ridge: ribs });
    F.ell([0, 0.47, 0.13], [0.07, 0.07, 0.06], { sub: 1, k: 0.06 });
    F.ell([0.078, 0.635, 0.225], [0.085, 0.066, 0.052], { k: 0.022 });
    F.ell([0.12, 0.6, -0.01], [0.07, 0.13, 0.08], { k: 0.03 });
    F.cap([0.02, 0.8, 0.19], [0.17, 0.735, 0.1], 0.062, 0.055, { k: 0.04 });
    F.limb([[0, 0.7, 0.12], [0, 0.815, 0.26], [0, 0.87, 0.37]], [0.12, 0.092, 0.082], { k: 0.05 });
    F.cap([0.05, 0.9, 0.36], [0.05, 0.68, 0.25], 0.02, 0.024, { k: 0.02 });
    // arms braced between the knees, hands over the edge
    F.ell([0.214, 0.69, 0.13], [0.076, 0.082, 0.082], { k: 0.012 });
    F.limb([[0.218, 0.67, 0.14], [0.25, 0.43, 0.19]], [0.058, 0.045], { k: 0.02 });
    F.ell([0.228, 0.565, 0.19], [0.044, 0.08, 0.05], { k: 0.009 });
    F.ell([0.256, 0.55, 0.118], [0.042, 0.078, 0.046], { k: 0.009 });
    F.limb([[0.25, 0.43, 0.19], [0.205, 0.26, 0.3], [0.15, 0.1, 0.37]], [0.049, 0.05, 0.033], { k: 0.018 });
    F.ell([0.145, 0.058, 0.4], [0.052, 0.032, 0.05], { k: 0.02 });
    for (i = 0; i < 4; i++) { var x = 0.145 + (i - 1.5) * 0.034, s = (i - 1.5) * 0.008; F.limb([[x, 0.058, 0.42], [x + s, 0.052, 0.475], [x + s * 1.3, -0.005, 0.498]], [0.0185, 0.018, 0.0145], { k: 0.008 }); }
    F.limb([[0.1, 0.07, 0.385], [0.072, 0.04, 0.42], [0.07, 0.03, 0.455]], [0.02, 0.0165, 0.014], { k: 0.008 });
    // haunches folded, knees out
    F.limb([[0.12, 0.32, -0.15], [0.33, 0.43, 0.06]], [0.112, 0.07], { k: 0.035 });
    F.ell([0.24, 0.4, -0.03], [0.1, 0.075, 0.13], { k: 0.03, rot: [0.1, 0.75, 0.3] });
    F.ell([0.335, 0.44, 0.075], [0.05, 0.05, 0.05], { k: 0.02 });
    F.limb([[0.33, 0.42, 0.05], [0.3, 0.26, -0.015], [0.275, 0.09, -0.03]], [0.062, 0.058, 0.034], { k: 0.02 });
    F.limb([[0.275, 0.07, -0.05], [0.285, 0.05, 0.08], [0.29, 0.042, 0.15]], [0.04, 0.036, 0.034], { k: 0.018 });
    for (i = 0; i < 3; i++) { x = 0.29 + (i - 1) * 0.042; s = (i - 1) * 0.018; F.limb([[x, 0.04, 0.15], [x + s, 0.042, 0.2], [x + s * 1.5, 0.022, 0.242]], [0.023, 0.0215, 0.016], { k: 0.01 }); }
    F.on(Hm); snarl(F, hole, 0.012); F.on(null);
    var ax = norm([0, 0.17, 0.27]), along = function (x, y, z) { return (y - 0.7) * ax[1] + (z - 0.12) * ax[2]; }, isHead = function (x, y, z) { return along(x, y, z) > 0.185 && y > 0.7; };
    var tone = stoneTone, piv = [0, 0.83, 0.28], look = 0.3, tip = -0.12;
    B.put(F.mesh({ cell: 0.0185, tris: 2230, ao: 0.13, lam: 0.01, eps: 0.007, rough: STONEROUGH, color: tone, keep: function (x, y, z) { return along(x, y, z) < 0.24 || y < 0.72; }, imp: function (x, y, z) { return y < 0.12 && z > 0.12 ? 2.5 : 1; } }));
    B.put(F.mesh({ cell: 0.0088, tris: 1750, ao: 0.07, lam: 0.008, eps: 0.004, rough: { a: 0.004, f: 34, n: 0.5 }, color: tone, box: [-0.18, 0.68, 0.08, 0.18, 1.04, 0.7], keep: isHead, imp: function (x, y, z) { return z > 0.46 ? 2.2 : 1; } }));
    B.each(turner(piv, look, tip, function (p) { return p[1] > 0.7 ? smooth(0.1, 0.22, along(p[0], p[1], p[2])) : 0; }));
    var H = new Build();
    fangs(H, Hm, 0.012);
    horn(H, Hm, [[0.046, 0.078, 0.01], [0.09, 0.15, -0.02], [0.128, 0.19, -0.1], [0.12, 0.2, -0.185], [0.092, 0.235, -0.235]], 10, 0.031, 7, 7, STONE, true);
    ear(H, mul(Hm, mul(M(0.076, 0.032, -0.03, -0.5, -0.35, 0), M(0, 0, 0, 0, 0, -1.05))), 0.165, 0.036, 0.6, true);
    var full = turner(piv, look, tip);
    B.put(H.each(full));
    claws(B, [0, 1, 2, 3].map(function (k) { var x2 = 0.145 + (k - 1.5) * 0.034, s2 = (k - 1.5) * 0.0105; return [[x2 + s2, 0.0, 0.498], [x2 + s2, -0.03, 0.508], [x2 + s2 * 1.1, -0.068, 0.492]]; }).concat([0, 1, 2].map(function (k) { var x3 = 0.29 + (k - 1) * 0.069; return [[x3, 0.026, 0.238], [x3, 0.026, 0.27], [x3, 0.004, 0.298]]; })), 0.0145);
    spines(B, [[0, 0.44, -0.27], [0, 0.6, -0.08], [0, 0.76, 0.04], [0, 0.9, 0.2], [0.01, 0.965, 0.32]], 8, 0.024, 0.085, [0, 0.6, -0.8]);
    B.both(wing({ shoulder: [0.1, 0.73, 0.02], elbow: [0.32, 0.96, -0.16], wrist: [0.55, 1.12, -0.1], tips: [[0.79, 0.7, -0.22], [0.64, 0.4, -0.31], [0.43, 0.27, -0.34]], hold: [[0.22, 0.6, -0.19], [0.15, 0.36, -0.28]] }, { billow: 0.055, nu: 4 }));
    // tail round the right foot
    tube(B, curve([[0, 0.24, -0.28], [0.06, 0.1, -0.4], [0.24, 0.045, -0.38], [0.4, 0.04, -0.2], [0.43, 0.04, 0.02], [0.37, 0.05, 0.16]], 14), function (t) { return mix(0.062, 0.016, Math.pow(t, 0.7)); }, 7, { col: STONE, color: function (c, t, a, p, n) { stoneTone(c, p, n, n[1] < -0.3 ? 0.3 : 0.9, 0.1); } });
    horn(B, null, [[0.375, 0.05, 0.15], [0.34, 0.075, 0.21], [0.35, 0.12, 0.26]], 4, 0.034, 4, 0, mulS(STONE, 1.1));
    return B.done();
  };

  api.gargoyle2 = function () {
    var B = new Build(), F = new Field(true), st = F.mat(STONE), hole = F.mat([0.012, 0.011, 0.011]), i, x;
    var Hm = M(0, 0.86, 0.235, 0.14, 0, 0, 1.12);
    F.def.m = st;
    // a starved thing, sitting on its heels
    F.ell([0, 0.17, -0.14], [0.14, 0.12, 0.12], { k: 0.04 });
    F.limb([[0, 0.2, -0.15], [0, 0.38, -0.15], [0, 0.56, -0.06]], [0.092, 0.082, 0.11], { k: 0.05 });
    F.ell([0, 0.55, -0.02], [0.15, 0.165, 0.118], { k: 0.04, ridge: { amp: 0.0105, f: 132, d: [0, 0.97, 0.2], ax: 0.42, s0: 0.4, s1: 0.7 } });
    F.ell([0, 0.4, 0.06], [0.1, 0.085, 0.08], { sub: 1, k: 0.05 });
    F.cap([0.02, 0.715, 0.0], [0.165, 0.68, 0.0], 0.045, 0.04, { k: 0.035 });
    F.limb([[0, 0.66, -0.01], [0, 0.77, 0.08], [0, 0.82, 0.16]], [0.085, 0.066, 0.066], { k: 0.04 });
    // thin arms, elbows on the knees, fists under the chin
    F.ell([0.175, 0.67, 0.005], [0.048, 0.055, 0.05], { k: 0.02 });
    F.limb([[0.178, 0.66, 0.01], [0.215, 0.53, 0.15], [0.2, 0.515, 0.215]], [0.039, 0.032, 0.036], { k: 0.015 });
    F.limb([[0.2, 0.515, 0.215], [0.13, 0.6, 0.3], [0.068, 0.685, 0.318]], [0.036, 0.034, 0.024], { k: 0.014 });
    F.ell([0.052, 0.722, 0.318], [0.04, 0.032, 0.036], { k: 0.012 });
    for (i = 0; i < 4; i++) { x = 0.02 + i * 0.02; F.limb([[x, 0.742, 0.342], [x, 0.724, 0.362], [x + 0.002, 0.702, 0.35]], [0.0125, 0.0128, 0.0115], { k: 0.005 }); }
    F.cap([0.088, 0.725, 0.33], [0.07, 0.752, 0.34], 0.013, 0.012, { k: 0.006 });
    // legs
    F.limb([[0.1, 0.17, -0.12], [0.19, 0.46, 0.18]], [0.078, 0.047], { k: 0.03 });
    F.ell([0.192, 0.47, 0.19], [0.046, 0.044, 0.046], { k: 0.015 });
    F.limb([[0.19, 0.45, 0.19], [0.195, 0.25, 0.14], [0.19, 0.08, 0.1]], [0.044, 0.04, 0.028], { k: 0.015 });
    F.limb([[0.19, 0.06, 0.08], [0.2, 0.045, 0.2], [0.205, 0.04, 0.26]], [0.034, 0.032, 0.03], { k: 0.015 });
    for (i = 0; i < 3; i++) { x = 0.205 + (i - 1) * 0.038; F.limb([[x, 0.036, 0.26], [x + (i - 1) * 0.014, 0.042, 0.32], [x + (i - 1) * 0.02, 0.016, 0.366]], [0.0205, 0.0185, 0.014], { k: 0.009 }); }
    // the head: a leaf-nosed bat looking out of a stone cowl
    F.on(Hm);
    F.ell([0, 0.005, -0.03], [0.108, 0.125, 0.115], { k: 0.03, ridge: { amp: 0.004, f: 85, d: [0, 0.5, -0.9], ax: 0.5, cloth: 1, wob: 0.6 } });
    F.cap([0.0, 0.118, 0.02], [0.0, 0.16, -0.05], 0.03, 0.012, { k: 0.04 });
    F.limb([[0, 0.112, 0.055], [0.07, 0.07, 0.066], [0.094, -0.01, 0.055], [0.078, -0.095, 0.04]], [0.02, 0.02, 0.02, 0.022], { k: 0.016 });
    F.ell([0, -0.003, 0.085], [0.07, 0.092, 0.075], { sub: 1, m: hole, k: 0.01 });
    F.ell([0, 0.02, 0.018], [0.066, 0.068, 0.07], { k: 0.01 });
    F.ell([0, -0.034, 0.078], [0.036, 0.03, 0.042], { k: 0.022 });
    F.limb([[0.008, 0.03, 0.09], [0.034, 0.044, 0.084], [0.064, 0.056, 0.05]], [0.0125, 0.0145, 0.009], { k: 0.009 });
    F.ell([0.033, 0.018, 0.09], [0.02, 0.0135, 0.022], { sub: 1, m: hole, k: 0.006 });
    F.ell([0.032, 0.018, 0.074], 0.0122, { k: 0.002 });
    F.cap([0.058, -0.008, 0.055], [0.034, -0.026, 0.094], 0.012, 0.009, { k: 0.012 });
    F.ell([0, 0.008, 0.118], [0.017, 0.038, 0.0075], { k: 0.005, rot: [-0.18, 0, 0] });
    F.cap([0, -0.022, 0.112], [0, 0.034, 0.122], 0.006, 0.003, { k: 0.004 });
    F.ell([0.0115, -0.018, 0.123], [0.0062, 0.0075, 0.01], { sub: 1, m: hole, k: 0.003 });
    F.limb([[0, -0.04, 0.12], [0.022, -0.043, 0.107], [0.042, -0.054, 0.07]], [0.0085, 0.0085, 0.008], { k: 0.007 });
    F.ell([0, -0.062, 0.094], [0.027, 0.0125, 0.034], { sub: 1, m: hole, k: 0.004 });
    F.limb([[0, -0.084, 0.102], [0.02, -0.08, 0.092], [0.044, -0.06, 0.05]], [0.0115, 0.0105, 0.01], { k: 0.01 });
    F.on(null);
    var isHead = function (x2, y, z) { return y > 0.757 && z > 0.032; }, piv = [0, 0.76, 0.12], lean = function (p) { return smooth(0.74, 0.8, p[1]) * smooth(-0.03, 0.06, p[2]); };
    B.put(F.mesh({ cell: 0.0168, tris: 2750, ao: 0.12, lam: 0.01, eps: 0.0065, rough: STONEROUGH, color: stoneTone, keep: function (a, y, z) { return !(y > 0.79 && z > 0.065); }, imp: function (a, y, z) { return (y < 0.1 && z > 0.2) || (y > 0.68 && z > 0.28) ? 2.5 : 1; } }));
    B.put(F.mesh({ cell: 0.0084, tris: 2300, ao: 0.06, lam: 0.008, eps: 0.0036, rough: { a: 0.0035, f: 36, n: 0.5 }, color: stoneTone, box: [-0.2, 0.74, 0.0, 0.2, 1.12, 0.45], keep: isHead, imp: function (a, y, z) { return z > 0.29 ? 2.4 : 1; } }));
    B.each(turner(piv, -0.16, 0.1, lean));
    var H = new Build(), P = new Build(), full = turner(piv, -0.16, 0.1);
    ear(H, mul(Hm, mul(M(0.082, 0.062, -0.01, -0.12, -0.25, 0), M(0, 0, 0, 0, 0, -0.62))), 0.2, 0.052, 0.75, true);
    for (i = -1; i <= 1; i += 2) {
      tube(P, [[i * 0.015, -0.048, 0.118], [i * 0.0155, -0.066, 0.121], [i * 0.014, -0.082, 0.117]], [0.0052, 0.0038, 0.001], 5, { col: mulS(STONE, 1.5), end1: 0.5 });
      tube(P, [[i * 0.027, -0.05, 0.1], [i * 0.0275, -0.062, 0.102], [i * 0.027, -0.072, 0.1]], [0.0042, 0.003, 0.001], 4, { col: mulS(STONE, 1.4), end1: 0.5 });
    }
    H.put(P, Hm);
    B.put(H.each(full));
    claws(B, [0, 1, 2].map(function (k) { var x3 = 0.205 + (k - 1) * 0.058; return [[x3, 0.02, 0.362], [x3, 0.016, 0.394], [x3, -0.02, 0.416]]; }), 0.0135);
    spines(B, [[0, 0.2, -0.27], [0, 0.4, -0.25], [0, 0.6, -0.18], [0, 0.74, -0.06]], 9, 0.02, 0.05, [0, 0.3, -1]);
    // one wing drawn up, the other snapped off past the elbow
    B.put(wing({ shoulder: [0.08, 0.66, -0.07], elbow: [0.3, 0.9, -0.2], wrist: [0.5, 1.08, -0.12], tips: [[0.78, 0.62, -0.16], [0.6, 0.3, -0.24], [0.4, 0.16, -0.28]], hold: [[0.19, 0.52, -0.22], [0.13, 0.28, -0.24]] }, { billow: 0.06, torn: 0.62, seed: 4, nu: 4 }));
    var W = new Build(), el = [-0.33, 0.86, -0.22], br = [-0.43, 0.965, -0.2];
    tube(W, curve([[-0.08, 0.66, -0.07], [-0.2, 0.77, -0.16], el], 6), [0.052, 0.046, 0.038, 0.033, 0.034, 0.039], 8, { col: STONE, end0: 0.3 });
    tube(W, [el, lerp(el, br, 0.6), br, add(br, [-0.014, 0.02, 0.006])], [0.039, 0.033, 0.031, 0.012], 8, { col: STONE, end1: 0.2, color: function (c, t) { if (t > 0.6) { c[0] = 0.24; c[1] = 0.23; c[2] = 0.21; } } });
    sheet(W, 5, 5, function (u, v) {
      var e0 = lerp(el, [-0.46, 0.5, -0.3], v * (0.75 + 0.2 * noise(u * 5, 1, 2))), e1 = lerp(lerp(el, [-0.08, 0.66, -0.07], 0.25), [-0.13, 0.3, -0.23], v);
      return add(lerp(e1, e0, u), [0, 0.1 * 4 * u * (1 - u) * v * v + 0.05 * (hash(Math.round(u * 5), 3, 3) - 0.5) * v, -0.05 * Math.sin(u * 3.14) * Math.sin(v * 2.6)]);
    }, { thick: 0.0055, col: mulS(STONE, 0.8), held: true, skip: function (u, v) { return v > 0.4 && noise(u * 3.5 + 2, v * 4, 9) < 0.35; } });
    tube(W, curve([el, [-0.44, 0.7, -0.27], [-0.46, 0.5, -0.3]], 6), [0.022, 0.017, 0.015, 0.016, 0.013, 0.011], 6, { col: STONE, end1: 0.1 });
    B.put(W, ID, function (c, p, n) { var fresh = c[0] > 0.2; stoneTone(c, p, n, 0.9, 0.1); if (fresh) blend(c, [0.2, 0.19, 0.175], 0.7); });
    return B.done();
  };

  api.spout = function () {
    var B = new Build(), F = new Field(true), st = F.mat(STONE), hole = F.mat([0.01, 0.009, 0.009]), i, x;
    var Hm = M(0, 0.035, 1.235, -0.06, 0, 0, 1.18), ribs = { amp: 0.0085, f: 120, d: [0, -0.28, 0.95], ax: -0.3, s0: 0.28, s1: 0.72 };
    F.def.m = st;
    F.ell([0, -0.02, 0.05], [0.18, 0.17, 0.16], { k: 0.04 });
    F.limb([[0, -0.03, 0.02], [0, -0.04, 0.32], [0, -0.02, 0.62]], [0.15, 0.118, 0.142], { k: 0.06, ridge: ribs });
    F.ell([0, -0.02, 0.62], [0.16, 0.155, 0.19], { k: 0.05, ridge: ribs });
    F.ell([0.07, -0.11, 0.66], [0.065, 0.055, 0.1], { k: 0.025 });
    F.limb([[0, 0.0, 0.7], [0, 0.0, 0.94], [0, 0.025, 1.15]], [0.135, 0.094, 0.088], { k: 0.05 });
    F.cap([0.045, -0.055, 0.8], [0.05, -0.02, 1.16], 0.03, 0.022, { k: 0.02 });
    F.cap([0.0, 0.1, 0.5], [0.0, 0.075, 1.05], 0.04, 0.036, { k: 0.04 });
    // forelegs drawn back, claws dug into the wall block
    F.ell([0.15, -0.02, 0.62], [0.06, 0.085, 0.09], { k: 0.025 });
    F.limb([[0.16, -0.04, 0.6], [0.215, -0.19, 0.42]], [0.056, 0.042], { k: 0.02 });
    F.ell([0.19, -0.11, 0.52], [0.045, 0.06, 0.07], { k: 0.018 });
    F.limb([[0.215, -0.19, 0.42], [0.2, -0.25, 0.56], [0.175, -0.27, 0.66]], [0.044, 0.04, 0.028], { k: 0.016 });
    F.ell([0.172, -0.282, 0.69], [0.042, 0.027, 0.045], { k: 0.014 });
    for (i = 0; i < 3; i++) { x = 0.172 + (i - 1) * 0.033; F.limb([[x, -0.28, 0.71], [x + (i - 1) * 0.01, -0.278, 0.76], [x + (i - 1) * 0.013, -0.305, 0.795]], [0.0185, 0.0165, 0.013], { k: 0.008 }); }
    // haunch against the wall
    F.ell([0.16, -0.06, 0.13], [0.07, 0.13, 0.14], { k: 0.03 });
    F.limb([[0.185, -0.14, 0.2], [0.2, -0.26, 0.06]], [0.056, 0.036], { k: 0.02 });
    F.cap([0.2, -0.275, 0.05], [0.205, -0.285, 0.15], 0.034, 0.027, { k: 0.015 });
    for (i = 0; i < 3; i++) { x = 0.205 + (i - 1) * 0.033; F.limb([[x, -0.285, 0.15], [x + (i - 1) * 0.01, -0.28, 0.2], [x + (i - 1) * 0.013, -0.305, 0.235]], [0.0185, 0.0165, 0.013], { k: 0.008 }); }
    F.on(Hm); snarl(F, hole, 0.034); F.on(null);
    var tone = function (c, p, n, open, edge) {
      stoneTone(c, p, n, open, edge);
      // centuries of water out of the mouth: black slime and green under the jaw and down the throat
      var w = smooth(0.1, 0.02, Math.abs(p[0]) + 0.03 * noise(p[0] * 40, p[1] * 5, p[2] * 5)) * smooth(0.02, -0.08, p[1]) * smooth(0.55, 1.0, p[2]);
      blend(c, [0.016, 0.02, 0.012], w * 0.85 * (0.6 + 0.6 * noise(p[0] * 60, p[1] * 4, p[2] * 14)));
    };
    B.put(F.mesh({ cell: 0.0185, tris: 2150, ao: 0.13, lam: 0.01, eps: 0.007, rough: STONEROUGH, color: tone, keep: function (a, y, z) { return z < 1.135; }, imp: function (a, y, z) { return y < -0.24 ? 2 : 1; } }));
    B.put(F.mesh({ cell: 0.0092, tris: 1600, ao: 0.07, lam: 0.008, eps: 0.004, rough: { a: 0.004, f: 34, n: 0.5 }, color: tone, box: [-0.2, -0.25, 1.09, 0.2, 0.22, 1.6], keep: function (a, y, z) { return z > 1.118; }, imp: function (a, y, z) { return z > 1.28 ? 2.2 : 1; } }));
    fangs(B, Hm, 0.034);
    horn(B, Hm, [[0.045, 0.075, 0.0], [0.085, 0.125, -0.06], [0.11, 0.13, -0.16], [0.1, 0.1, -0.25], [0.085, 0.115, -0.3]], 10, 0.029, 8, 8, STONE, true);
    ear(B, mul(Hm, mul(M(0.074, 0.03, -0.02, -0.75, -0.5, 0), M(0, 0, 0, 0, 0, -1.15))), 0.16, 0.037, 0.6, true);
    claws(B, [0, 1, 2].map(function (k) { var x3 = 0.172 + (k - 1) * 0.046; return [[x3, -0.303, 0.792], [x3, -0.318, 0.822], [x3, -0.356, 0.83]]; }).concat([0, 1, 2].map(function (k) { var x3 = 0.205 + (k - 1) * 0.046; return [[x3, -0.303, 0.232], [x3, -0.316, 0.262], [x3, -0.352, 0.27]]; })), 0.013);
    spines(B, [[0, 0.135, 0.14], [0, 0.125, 0.45], [0, 0.125, 0.75], [0, 0.11, 1.05], [0, 0.12, 1.16]], 9, 0.026, 0.085, [0, 1, 0]);
    // wings folded flat along the flanks
    var W = new Build(), S = [0.12, 0.09, 0.6], k;
    tube(W, curve([[0.07, 0.05, 0.66], S, [0.2, 0.16, 0.48], [0.235, 0.2, 0.34]], 7), [0.02, 0.04, 0.045, 0.038, 0.032, 0.029, 0.032], 7, { col: STONE, end0: 0.3, end1: 0.6 });
    var fan = [[0.24, 0.1, -0.0], [0.25, 0.02, 0.03], [0.235, -0.06, 0.12], [0.2, -0.09, 0.26]], root1 = [0.235, 0.2, 0.34], fs = fan.map(function (q, j) { return curve([root1, add(lerp(root1, q, 0.5), [0.022, 0.018 - j * 0.004, 0]), q], 6); });
    fs.forEach(function (f) { tube(W, f, [0.02, 0.016, 0.0135, 0.013, 0.011, 0.008], 5, { col: mulS(STONE, 1.1), end1: 0.5 }); });
    for (k = 0; k < 3; k++) (function (a, b) {
      sheet(W, 3, 5, function (u, v) { var t = v * (1 - 0.16 * 4 * u * (1 - u) * v) * 5, q = Math.min(4, Math.floor(t)); return add(lerp(lerp(a[q], a[q + 1], t - q), lerp(b[q], b[q + 1], t - q), u), [-0.016 * Math.sin(u * 3.14159) * v, 0, 0]); }, { thick: 0.004, col: mulS(STONE, 0.75) });
    })(fs[k], fs[k + 1]);
    var D = new Build(); D.put(W, ID, function (c, p, n) { stoneTone(c, p, n, 0.85, 0.1); });
    B.both(D);
    return B.each(function (p, n, c) { if (p[2] < 0) p[2] = 0; shade(c, mix(0.45, 1, smooth(0, 0.16, p[2]))); }).done();
  };

  // ---------- small beasts ----------
  api.crow = function () {
    var B = new Build(), F = new Field(true), CROW = [0.009, 0.009, 0.012], i, s;
    F.mat(CROW); F.mat([0.02, 0.018, 0.016]);
    F.ell([0, 0.125, 0.0], [0.05, 0.055, 0.092], { k: 0.02, rot: [-0.42, 0, 0] });
    F.ell([0, 0.15, 0.05], [0.041, 0.045, 0.046], { k: 0.025 });
    F.cap([0, 0.165, 0.055], [0, 0.208, 0.085], 0.034, 0.028, { k: 0.02 });
    F.ell([0, 0.217, 0.092], [0.0275, 0.027, 0.034], { k: 0.015 });
    F.cap([0, 0.213, 0.115], [0, 0.209, 0.145], 0.0135, 0.0095, { k: 0.006, m: 1 });
    F.cap([0, 0.209, 0.145], [0, 0.199, 0.165], 0.0095, 0.0035, { k: 0.005, m: 1 });
    F.cap([0.016, 0.085, 0.012], [0.024, 0.058, 0.02], 0.017, 0.0085, { k: 0.012 });
    F.ell([0.023, 0.222, 0.107], 0.0055, { k: 0.002, m: 1 });
    B.put(F.mesh({ cell: 0.0068, tris: 400, ao: 0.03, lam: 0.006, eps: 0.003, imp: function (x, y, z) { return z > 0.07 && y > 0.18 ? 3 : 1; }, color: function (c, p, n, open) { shade(c, mix(0.45, 1.5, smooth(0.1, 1, open)) * (0.6 + 0.8 * noise(p[0] * 90, p[1] * 120, p[2] * 50))); if (n[1] > 0.2) blend(c, [0.014, 0.017, 0.028], 0.5); } }));
    // folded wings and tail: long feathers laid like slates
    function feather(a, b, w, up, k) {
      var f = frame(a, b, up), l = len(sub(b, a)), v0 = B.p.length / 3, i0 = B.i.length, pts = [[-0.5, 0, 0], [0.5, 0, 0.002], [0, 0.45, 0.005], [-0.62, 0.6, -0.001], [0.6, 0.62, 0], [0, 1, -0.002]];
      pts.forEach(function (q) { B.v(pt(f, [q[0] * w, q[1] * l, q[2]]), [0, 1, 0], mulS([0.011, 0.012, 0.018], k * (q[0] === 0 ? 1.7 : 0.75))); });
      [[0, 1, 2], [0, 2, 3], [1, 4, 2], [3, 2, 5], [2, 4, 5]].forEach(function (t) { B.tri(v0 + t[0], v0 + t[1], v0 + t[2]); });
      B.normals(v0, i0);
    }
    for (s = -1; s <= 1; s += 2) {
      sheet(B, 3, 5, function (u, v) { var a = mix(0.35, 1.85, u), t = v * 0.135, r = 0.056 * Math.sin(Math.min(1, v * 0.75 + 0.3) * 2.6); return [s * Math.sin(a) * r, 0.15 - v * 0.052 + Math.cos(a) * r * 0.95, 0.062 - t - 0.01 * u]; }, { col: [0.01, 0.0105, 0.015], color: function (c, u, v, p) { shade(c, 0.6 + 0.9 * Math.abs(Math.sin(v * 12 + u * 5))); } });
      for (i = 0; i < 6; i++) feather([s * (0.051 - i * 0.004), 0.1 + i * 0.011, -0.035], [s * (0.03 - i * 0.004), 0.048 + i * 0.011, -0.15 - i * 0.004], 0.026, [s, 0.35, 0], 0.8 + 0.25 * (i % 2));
    }
    for (i = 0; i < 5; i++) feather([(i - 2) * 0.007, 0.092, -0.068], [(i - 2) * 0.016, 0.04 - Math.abs(i - 2) * 0.002, -0.182 + Math.abs(i - 2) * 0.006], 0.026, [0, 1, 0.3], 0.85 + 0.2 * (i % 2));
    for (s = -1; s <= 1; s += 2) {
      tube(B, [[s * 0.024, 0.06, 0.02], [s * 0.026, 0.032, 0.012], [s * 0.027, 0.006, 0.02]], [0.0055, 0.0036, 0.004], 4, { col: [0.014, 0.013, 0.012] });
      for (i = -1; i <= 2; i++) tube(B, i === 2 ? [[s * 0.027, 0.005, 0.02], [s * 0.027, 0.003, -0.01]] : [[s * 0.027, 0.005, 0.02], [s * 0.027 + i * 0.013, 0.004, 0.05]], [0.0034, 0.0022], 3, { col: [0.014, 0.013, 0.012], end1: 2.5 });
    }
    // head a little to the side, as if listening
    return B.each(turner([0, 0.19, 0.075], 0.35, 0, function (p) { return smooth(0.17, 0.205, p[1]) * smooth(0.02, 0.06, p[2]); })).done();
  };

  api.rat = function () {
    var B = new Build(), F = new Field(true), FUR = [0.045, 0.036, 0.029], PINK = [0.11, 0.065, 0.055], i, s;
    F.mat(FUR); F.mat(PINK); F.mat([0.004, 0.004, 0.004]);
    F.ell([0, 0.05, -0.045], [0.04, 0.043, 0.062], { k: 0.02 });
    F.ell([0, 0.046, 0.025], [0.031, 0.034, 0.05], { k: 0.03 });
    F.ell([0, 0.046, 0.082], [0.0215, 0.022, 0.032], { k: 0.02 });
    F.cap([0, 0.043, 0.1], [0, 0.037, 0.132], 0.0155, 0.0065, { k: 0.012 });
    F.ell([0, 0.038, 0.139], 0.0045, { k: 0.003, m: 1 });
    F.ell([0.0155, 0.054, 0.1], 0.0042, { k: 0.001, m: 2 });
    F.ell([0.031, 0.034, -0.05], [0.017, 0.028, 0.032], { k: 0.012 });
    F.cap([0.034, 0.012, -0.055], [0.037, 0.0065, -0.015], 0.0085, 0.0055, { k: 0.006, m: 1 });
    F.cap([0.021, 0.03, 0.045], [0.025, 0.008, 0.052], 0.0095, 0.0055, { k: 0.01 });
    F.cap([0.025, 0.0065, 0.052], [0.026, 0.005, 0.072], 0.0052, 0.004, { k: 0.004, m: 1 });
    B.put(F.mesh({ cell: 0.0062, tris: 480, ao: 0.03, lam: 0.005, eps: 0.0028, imp: function (x, y, z) { return z > 0.07 || y < 0.015 ? 2.5 : 1; }, color: function (c, p, n, open) { var k = noise(p[0] * 160, p[1] * 160, p[2] * 45); shade(c, mix(0.4, 1.1, smooth(0.1, 1, open)) * (c[0] > 0.08 ? 1 : 0.55 + 0.9 * k)); if (c[0] < 0.08 && n[1] < -0.2) blend(c, [0.06, 0.05, 0.042], 0.4); } }));
    for (s = -1; s <= 1; s += 2) {
      var e = [s * 0.0165, 0.062, 0.072], f = frame(e, add(e, [s * 0.016, 0.02, -0.006]), [s * 0.3, 0, 1]), c = B.v(pt(f, [0, 0.011, -0.003]), vec(f, [0, 0, 1]), [0.07, 0.042, 0.036]), ring = [];
      for (i = 0; i < 7; i++) { var a = i / 7 * 6.28319; ring.push(B.v(pt(f, [Math.cos(a) * 0.0115, 0.011 + Math.sin(a) * 0.0125, 0.001]), vec(f, [-Math.cos(a) * 0.4, -Math.sin(a) * 0.4, 0.8]), [0.1, 0.062, 0.052])); }
      for (i = 0; i < 7; i++) B.tri(c, ring[i], ring[(i + 1) % 7]);
    }
    tube(B, curve([[0, 0.044, -0.095], [0.01, 0.018, -0.14], [0.045, 0.006, -0.185], [0.03, 0.006, -0.235], [-0.02, 0.006, -0.27], [-0.03, 0.007, -0.31]], 13), function (t) { return mix(0.0078, 0.0022, t); }, 6, { col: mulS(PINK, 0.8), end1: 1, color: function (c2, t, a2) { shade(c2, 0.75 + 0.35 * Math.sin(t * 90)); } });
    return B.done();
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.CastleModels = Object.assign(root.CastleModels || {}, api);
})(typeof window !== 'undefined' ? window : null);
