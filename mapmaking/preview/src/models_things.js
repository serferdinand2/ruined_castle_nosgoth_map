// Detailed iron, wood and stone models for the castle, made in code: no three.js in here, so the same file runs
// in the preview page and under node (the meshes are exported for the game later).
// A mesh is { position, normal, color, uv, index }: metres, +y up, +z forward, linear vertex colours.
//
// How it works: a small kit (the Builder) makes lofted beams, twisted bars, lathes, extrusions, broken stones and
// signed-distance-field sculpture. Builder.finish() then works out smooth and hard edges, bakes the shadow in the
// creases into the colours and hands out plain arrays. The models further down only use the kit.
(function (root) {
  'use strict';
  var TAU = Math.PI * 2, PI = Math.PI;

  // ---------------------------------------------------------------------------------------------
  // Numbers: seeded random, noise, small vector and matrix helpers
  // ---------------------------------------------------------------------------------------------
  function rng(a) {
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash3(x, y, z) {
    var n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483629)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 2147483648 - 1;
  }
  // smooth value noise, -1..1
  function noise(x, y, z) {
    var ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    var fx = x - ix, fy = y - iy, fz = z - iz;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
    var a = hash3(ix, iy, iz), b = hash3(ix + 1, iy, iz), c = hash3(ix, iy + 1, iz), d = hash3(ix + 1, iy + 1, iz);
    var e = hash3(ix, iy, iz + 1), f = hash3(ix + 1, iy, iz + 1), g = hash3(ix, iy + 1, iz + 1), h = hash3(ix + 1, iy + 1, iz + 1);
    a += (b - a) * fx; c += (d - c) * fx; e += (f - e) * fx; g += (h - g) * fx;
    a += (c - a) * fy; e += (g - e) * fy;
    return a + (e - a) * fz;
  }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function mixc(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function mad(a, d, s) { return [a[0] + d[0] * s, a[1] + d[1] * s, a[2] + d[2] * s]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function len(a) { return Math.sqrt(dot(a, a)); }
  function norm(a) { var l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

  // 3x4 matrices, rows first
  var ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  function mul(a, b) {
    var r = new Array(12);
    for (var i = 0; i < 3; i++) {
      for (var j = 0; j < 4; j++) {
        r[i * 4 + j] = a[i * 4] * b[j] + a[i * 4 + 1] * b[4 + j] + a[i * 4 + 2] * b[8 + j] + (j === 3 ? a[i * 4 + 3] : 0);
      }
    }
    return r;
  }
  function X() { var m = arguments[0]; for (var i = 1; i < arguments.length; i++) m = mul(m, arguments[i]); return m; }
  function MT(x, y, z) { return [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z]; }
  function MS(x, y, z) { if (y === undefined) { y = z = x; } return [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0]; }
  function RX(a) { var c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0]; }
  function RY(a) { var c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0]; }
  function RZ(a) { var c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0]; }

  // ---------------------------------------------------------------------------------------------
  // Paths and outlines
  // ---------------------------------------------------------------------------------------------
  // smooth curve through control points (Catmull-Rom), n pieces in all
  function curve(c, n) {
    var out = [], m = c.length - 1;
    for (var i = 0; i <= n; i++) {
      var f = i / n * m, k = Math.min(Math.floor(f), m - 1), t = f - k;
      var a = c[Math.max(k - 1, 0)], b = c[k], d = c[k + 1], e = c[Math.min(k + 2, m)], p = [];
      for (var j = 0; j < 3; j++) {
        p.push(0.5 * (2 * b[j] + (d[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * d[j] - e[j]) * t * t +
          (3 * b[j] - a[j] - 3 * d[j] + e[j]) * t * t * t));
      }
      out.push(p);
    }
    return out;
  }
  // spiral in a plane: at(a, b) gives the 3D point for flat coordinates
  function spiral(cx, cy, r0, r1, a0, a1, n, at) {
    var out = [];
    for (var i = 0; i <= n; i++) {
      var t = i / n, a = lerp(a0, a1, t), r = r0 * Math.pow(r1 / r0, t);
      out.push(at(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
    }
    return out;
  }
  function inXY(z) { return function (a, b) { return [a, b, z]; }; }
  function inZY(x) { return function (a, b) { return [x, b, a]; }; }
  // pointed arch from (x0, y0) to (x1, y0); k is the radius in spans (1: equilateral)
  function arch(x0, x1, y0, k, n, at) {
    var s = x1 - x0, R = k * s, phi = Math.acos((R - s / 2) / R), out = [], i;
    for (i = 0; i <= n; i++) { var a = PI - phi * i / n; out.push(at(x0 + R + Math.cos(a) * R, y0 + Math.sin(a) * R)); }
    for (i = n - 1; i >= 0; i--) { var b = phi * i / n; out.push(at(x1 - R + Math.cos(b) * R, y0 + Math.sin(b) * R)); }
    return out;
  }
  function archRise(s, k) { var R = k * s, d = R - s / 2; return Math.sqrt(R * R - d * d); }
  function ringXZ(r, y, n) {
    var out = [];
    for (var i = 0; i < n; i++) out.push([Math.sin(i / n * TAU) * r, y, Math.cos(i / n * TAU) * r]);
    return out;
  }
  function ringXY(cx, cy, r, z, n, lobes, depth) {
    var out = [];
    for (var i = 0; i < n; i++) {
      var a = i / n * TAU, q = r * (lobes ? 1 - depth + depth * Math.abs(Math.cos(a * lobes / 2)) * 1.6 : 1);
      out.push([cx + Math.cos(a) * q, cy + Math.sin(a) * q, z]);
    }
    return out;
  }
  // full outline from its right half, bottom to top
  function sym(h) {
    var out = h.slice();
    for (var i = h.length - 1; i >= 0; i--) if (h[i][0] > 1e-6) out.push([-h[i][0], h[i][1]]);
    return out;
  }
  // cross sections, counter-clockwise, flat [u, v, u, v, ...]
  function rect(w, h, b) {
    w /= 2; h /= 2;
    if (!b) return [w, -h, w, h, -w, h, -w, -h];
    return [w, -h + b, w, h - b, w - b, h, -w + b, h, -w, h - b, -w, -h + b, -w + b, -h, w - b, -h];
  }
  function circ(n, r) {
    var p = [];
    for (var i = 0; i < n; i++) p.push(Math.cos(i / n * TAU) * r, Math.sin(i / n * TAU) * r);
    p.round = Math.cos(Math.min(82, 360 / n + 6) * PI / 180);
    return p;
  }
  function offset(poly, d) {
    var n = poly.length, out = [];
    for (var i = 0; i < n; i++) {
      var a = poly[(i + n - 1) % n], b = poly[i], c = poly[(i + 1) % n];
      var e1 = [b[0] - a[0], b[1] - a[1]], e2 = [c[0] - b[0], c[1] - b[1]];
      var l1 = Math.hypot(e1[0], e1[1]) || 1, l2 = Math.hypot(e2[0], e2[1]) || 1;
      var n1 = [-e1[1] / l1, e1[0] / l1], n2 = [-e2[1] / l2, e2[0] / l2];
      var k = d / Math.max(0.5, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
      out.push([b[0] + (n1[0] + n2[0]) * k, b[1] + (n1[1] + n2[1]) * k]);
    }
    return out;
  }
  // triangles of a simple polygon (ear clipping), counter-clockwise
  function earclip(poly) {
    var idx = poly.map(function (_, i) { return i; }), tris = [], guard = 0;
    function area(a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }
    while (idx.length > 3 && guard++ < 4000) {
      var best = -1, bs = -1;
      for (var i = 0; i < idx.length; i++) {
        var ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
        var a = poly[ia], b = poly[ib], c = poly[ic], ar = area(a, b, c);
        if (ar <= 1e-12) continue;
        var ok = true;
        for (var j = 0; j < idx.length && ok; j++) {
          var q = idx[j];
          if (q === ia || q === ib || q === ic) continue;
          var p = poly[q];
          if (area(a, b, p) >= -1e-12 && area(b, c, p) >= -1e-12 && area(c, a, p) >= -1e-12) ok = false;
        }
        if (!ok) continue;
        var l = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1]));
        var sc = ar / (l * l);
        if (sc > bs) { bs = sc; best = i; }
      }
      if (best < 0) break;
      tris.push([idx[(best + idx.length - 1) % idx.length], idx[best], idx[(best + 1) % idx.length]]);
      idx.splice(best, 1);
    }
    if (idx.length === 3) tris.push(idx);
    return tris;
  }

  // ---------------------------------------------------------------------------------------------
  // Signed distance fields: shapes, meshing (surface nets), thinning out (quadric edge collapse)
  // ---------------------------------------------------------------------------------------------
  function smin(a, b, k) { var h = k - Math.abs(a - b); return h <= 0 ? (a < b ? a : b) : (a < b ? a : b) - h * h / (4 * k); }
  function smax(a, b, k) { return -smin(-a, -b, k); }
  function sph(x, y, z, r) { return Math.sqrt(x * x + y * y + z * z) - r; }
  function ell(x, y, z, a, b, c) {
    var u = x / a, v = y / b, w = z / c, k = Math.sqrt(u * u + v * v + w * w);
    if (k < 1e-6) return -Math.min(a, b, c);
    u /= a; v /= b; w /= c;
    return k * (k - 1) / Math.sqrt(u * u + v * v + w * w);
  }
  // capsule with two radii
  function cap(x, y, z, ax, ay, az, bx, by, bz, r0, r1) {
    x -= ax; y -= ay; z -= az; bx -= ax; by -= ay; bz -= az;
    var t = (x * bx + y * by + z * bz) / (bx * bx + by * by + bz * bz);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    x -= bx * t; y -= by * t; z -= bz * t;
    return Math.sqrt(x * x + y * y + z * z) - (r0 + (r1 - r0) * t);
  }
  function rbox(x, y, z, a, b, c, r) {
    x = Math.abs(x) - a + r; y = Math.abs(y) - b + r; z = Math.abs(z) - c + r;
    var m = Math.max(x, y, z);
    if (m < 0) return m - r;
    x = x > 0 ? x : 0; y = y > 0 ? y : 0; z = z > 0 ? z : 0;
    return Math.sqrt(x * x + y * y + z * z) - r;
  }
  function tab(T, y) {
    if (y <= T[0][0]) return T[0];
    for (var i = 1; i < T.length; i++) {
      if (y <= T[i][0]) {
        var a = T[i - 1], b = T[i], t = (y - a[0]) / (b[0] - a[0]), q = t * t * (3 - 2 * t) * 0.6 + t * 0.4;
        return [y, a[1] + (b[1] - a[1]) * q, a[2] + (b[2] - a[2]) * q];
      }
    }
    return T[T.length - 1];
  }

  function nets(f, b, h, prep) {
    var nx = Math.ceil((b[3] - b[0]) / h) + 1, ny = Math.ceil((b[4] - b[1]) / h) + 1, nz = Math.ceil((b[5] - b[2]) / h) + 1;
    var F = new Float32Array(nx * ny * nz), far = h * 4.6, near = [], i, j, k, q;
    for (var bk = 0; bk < nz; bk += 4) {
      for (var bj = 0; bj < ny; bj += 4) {
        for (var bi = 0; bi < nx; bi += 4) {
          var cx = b[0] + (bi + 1.5) * h, cy = b[1] + (bj + 1.5) * h, cz = b[2] + (bk + 1.5) * h;
          if (prep) prep(cx, cy, cz, h * 3);
          var d = f(cx, cy, cz), skip = d > far || d < -far;
          if (!skip) near.push(bi, bj, bk);
          var ei = Math.min(bi + 4, nx), ej = Math.min(bj + 4, ny), ek = Math.min(bk + 4, nz);
          for (k = bk; k < ek; k++) {
            for (j = bj; j < ej; j++) {
              q = (k * ny + j) * nx;
              for (i = bi; i < ei; i++) F[q + i] = skip ? d : f(b[0] + i * h, b[1] + j * h, b[2] + k * h);
            }
          }
        }
      }
    }
    var id = new Int32Array(nx * ny * nz).fill(-1), P = [], T = [], cells = [];
    var sy = nx, sz = nx * ny, O = [0, 1, sy, sy + 1, sz, sz + 1, sz + sy, sz + sy + 1];
    var EA = [0, 2, 4, 6, 0, 1, 4, 5, 0, 1, 2, 3], EB = [1, 3, 5, 7, 2, 3, 6, 7, 4, 5, 6, 7], v = new Float64Array(8);
    // only the blocks near the surface can hold a piece of it
    for (var nb = 0; nb < near.length; nb += 3) {
      var i1 = Math.min(near[nb] + 4, nx - 1), j1 = Math.min(near[nb + 1] + 4, ny - 1), k1 = Math.min(near[nb + 2] + 4, nz - 1);
      for (k = near[nb + 2]; k < k1; k++) {
        for (j = near[nb + 1]; j < j1; j++) {
          for (i = near[nb], q = (k * ny + j) * nx + i; i < i1; i++, q++) {
            var s0 = F[q] < 0;
            if ((F[q + 1] < 0) === s0 && (F[q + sy] < 0) === s0 && (F[q + sz] < 0) === s0 && (F[q + sy + 1] < 0) === s0 &&
              (F[q + sz + 1] < 0) === s0 && (F[q + sz + sy] < 0) === s0 && (F[q + sz + sy + 1] < 0) === s0) continue;
            var px = 0, py = 0, pz = 0, m = 0, e;
            for (e = 0; e < 8; e++) v[e] = F[q + O[e]];
            for (e = 0; e < 12; e++) {
              var A = EA[e], B = EB[e];
              if ((v[A] < 0) === (v[B] < 0)) continue;
              var t = v[A] / (v[A] - v[B]);
              px += (A & 1) + ((B & 1) - (A & 1)) * t;
              py += ((A >> 1) & 1) + (((B >> 1) & 1) - ((A >> 1) & 1)) * t;
              pz += (A >> 2) + ((B >> 2) - (A >> 2)) * t;
              m++;
            }
            id[q] = P.length / 3;
            cells.push(q);
            P.push(b[0] + (i + px / m) * h, b[1] + (j + py / m) * h, b[2] + (k + pz / m) * h);
          }
        }
      }
    }
    function quad(a, b2, c, d2, fl) {
      if (a < 0 || b2 < 0 || c < 0 || d2 < 0) return;
      if (fl) T.push(a, b2, c, a, c, d2); else T.push(a, c, b2, a, d2, c);
    }
    for (var n = 0; n < cells.length; n++) {
      q = cells[n];
      i = q % nx; j = Math.floor(q / nx) % ny; k = Math.floor(q / sz);
      var s = F[q] < 0;
      if (j > 0 && k > 0 && (F[q + 1] < 0) !== s) quad(id[q - sy - sz], id[q - sz], id[q], id[q - sy], s);
      if (i > 0 && k > 0 && (F[q + sy] < 0) !== s) quad(id[q - sz - 1], id[q - 1], id[q], id[q - sz], s);
      if (i > 0 && j > 0 && (F[q + sz] < 0) !== s) quad(id[q - 1 - sy], id[q - sy], id[q], id[q - 1], s);
    }
    return { P: new Float64Array(P), T: new Int32Array(T) };
  }

  // edge collapse down to `target` triangles; reg keeps triangles from growing too long, weight(x, y, z) protects places
  function simplify(M, target, reg, weight) {
    var P = M.P, T = M.T, nv = P.length / 3, nt = T.length / 3, live = nt;
    var Q = new Float64Array(nv * 10), E = new Float64Array(nt * 3), FN = new Float64Array(nt * 3);
    var dead = new Uint8Array(nt), dirty = new Uint8Array(nt), ts = new Int32Array(nv), tc = new Int32Array(nv);
    var border = new Uint8Array(nv), W = new Float64Array(nv).fill(1), refs = new Int32Array(nt * 9 + 20000), rp = 0;
    var d0 = new Uint8Array(256), d1 = new Uint8Array(256), best = [0, 0, 0], i, t;
    if (weight) for (i = 0; i < nv; i++) W[i] = weight(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    function faceNormal(t) {
      var a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3;
      var ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      var vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      var x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z) || 1;
      FN[t * 3] = x / l; FN[t * 3 + 1] = y / l; FN[t * 3 + 2] = z / l;
    }
    function rebuild() {
      var t, r;
      tc.fill(0);
      for (t = 0; t < nt; t++) if (!dead[t]) for (r = 0; r < 3; r++) tc[T[t * 3 + r]]++;
      for (t = 0, rp = 0; t < nv; t++) { ts[t] = rp; rp += tc[t]; tc[t] = 0; }
      for (t = 0; t < nt; t++) if (!dead[t]) for (r = 0; r < 3; r++) { var v = T[t * 3 + r]; refs[ts[v] + tc[v]++] = t * 3 + r; }
    }
    var q0, q1, q2, q3, q4, q5, q6, q7, q8, q9;
    function qerr(x, y, z) {
      return q0 * x * x + 2 * (q1 * x * y + q2 * x * z + q3 * x + q5 * y * z + q6 * y + q8 * z) + q4 * y * y + q7 * z * z + q9;
    }
    function edge(i0, i1) {
      var a = i0 * 3, b = i1 * 3, x0 = P[a], y0 = P[a + 1], z0 = P[a + 2], x1 = P[b], y1 = P[b + 1], z1 = P[b + 2];
      var mx = (x0 + x1) / 2, my = (y0 + y1) / 2, mz = (z0 + z1) / 2, qa = i0 * 10, qb = i1 * 10;
      q0 = Q[qa] + Q[qb]; q1 = Q[qa + 1] + Q[qb + 1]; q2 = Q[qa + 2] + Q[qb + 2]; q3 = Q[qa + 3] + Q[qb + 3]; q4 = Q[qa + 4] + Q[qb + 4];
      q5 = Q[qa + 5] + Q[qb + 5]; q6 = Q[qa + 6] + Q[qb + 6]; q7 = Q[qa + 7] + Q[qb + 7]; q8 = Q[qa + 8] + Q[qb + 8]; q9 = Q[qa + 9] + Q[qb + 9];
      var e0 = qerr(x0, y0, z0), e1 = qerr(x1, y1, z1), em = qerr(mx, my, mz), e;
      if (em <= e0 && em <= e1) { e = em; best[0] = mx; best[1] = my; best[2] = mz; }
      else if (e0 <= e1) { e = e0; best[0] = x0; best[1] = y0; best[2] = z0; }
      else { e = e1; best[0] = x1; best[1] = y1; best[2] = z1; }
      var dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
      return (Math.abs(e) + reg * (dx * dx + dy * dy + dz * dz)) * Math.max(W[i0], W[i1]);
    }
    function errors(t) {
      E[t * 3] = edge(T[t * 3], T[t * 3 + 1]); E[t * 3 + 1] = edge(T[t * 3 + 1], T[t * 3 + 2]); E[t * 3 + 2] = edge(T[t * 3 + 2], T[t * 3]);
    }
    function flips(i0, i1, del, x, y, z) {
      for (var k = 0; k < tc[i0]; k++) {
        var r = refs[ts[i0] + k], t = Math.floor(r / 3);
        del[k] = 0;
        if (dead[t]) continue;
        var s = r - t * 3, a = T[t * 3 + (s + 1) % 3], b = T[t * 3 + (s + 2) % 3];
        if (a === i1 || b === i1) { del[k] = 1; continue; }
        a *= 3; b *= 3;
        var ux = P[a] - x, uy = P[a + 1] - y, uz = P[a + 2] - z, vx = P[b] - x, vy = P[b + 1] - y, vz = P[b + 2] - z;
        var lu = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1e-9, lv = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1e-9;
        if (Math.abs(ux * vx + uy * vy + uz * vz) > 0.985 * lu * lv) return true;
        var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.sqrt(nx * nx + ny * ny + nz * nz);
        if (nx * FN[t * 3] + ny * FN[t * 3 + 1] + nz * FN[t * 3 + 2] < 0.35 * l) return true;
      }
      return false;
    }
    function take(i0, v, del) {
      for (var k = 0; k < tc[v]; k++) {
        var r = refs[ts[v] + k], t = Math.floor(r / 3);
        if (dead[t]) continue;
        if (del[k]) { dead[t] = 1; live--; continue; }
        T[r] = i0; dirty[t] = 1; faceNormal(t); errors(t);
        refs[rp++] = r;
      }
    }
    for (t = 0; t < nt; t++) {
      faceNormal(t);
      var x = FN[t * 3], y = FN[t * 3 + 1], z = FN[t * 3 + 2], a = T[t * 3] * 3, d = -(x * P[a] + y * P[a + 1] + z * P[a + 2]);
      for (i = 0; i < 3; i++) {
        var q = T[t * 3 + i] * 10;
        Q[q] += x * x; Q[q + 1] += x * y; Q[q + 2] += x * z; Q[q + 3] += x * d; Q[q + 4] += y * y;
        Q[q + 5] += y * z; Q[q + 6] += y * d; Q[q + 7] += z * z; Q[q + 8] += z * d; Q[q + 9] += d * d;
      }
    }
    rebuild();
    var seen = new Map();
    for (t = 0; t < nt * 3; t++) {
      var va = T[t], vb = T[t % 3 === 2 ? t - 2 : t + 1], key = va < vb ? va * nv + vb : vb * nv + va;
      seen.set(key, (seen.get(key) || 0) + 1);
    }
    seen.forEach(function (c, key) { if (c === 1) { border[Math.floor(key / nv)] = 1; border[key % nv] = 1; } });
    for (t = 0; t < nt; t++) errors(t);
    for (var it = 0; it < 60 && live > target; it++) {
      if (it) rebuild();
      dirty.fill(0);
      var th = 4e-9 * Math.pow(it + 2, 4.2);
      for (t = 0; t < nt && live > target; t++) {
        if (dead[t] || dirty[t]) continue;
        if (rp + 80 > refs.length) break;
        for (i = 0; i < 3; i++) {
          if (E[t * 3 + i] > th) continue;
          var i0 = T[t * 3 + i], i1 = T[t * 3 + (i + 1) % 3];
          if (border[i0] !== border[i1] || tc[i0] > 250 || tc[i1] > 250) continue;
          edge(i0, i1);
          var nxp = best[0], nyp = best[1], nzp = best[2];
          if (flips(i0, i1, d0, nxp, nyp, nzp) || flips(i1, i0, d1, nxp, nyp, nzp)) continue;
          P[i0 * 3] = nxp; P[i0 * 3 + 1] = nyp; P[i0 * 3 + 2] = nzp;
          for (var k = 0; k < 10; k++) Q[i0 * 10 + k] += Q[i1 * 10 + k];
          W[i0] = Math.max(W[i0], W[i1]);
          var start = rp;
          take(i0, i0, d0); take(i0, i1, d1);
          ts[i0] = start; tc[i0] = rp - start; tc[i1] = 0;
          break;
        }
      }
    }
    var out = [];
    for (t = 0; t < nt; t++) if (!dead[t]) out.push(T[t * 3], T[t * 3 + 1], T[t * 3 + 2]);
    return { P: P, T: new Int32Array(out) };
  }

  // ---------------------------------------------------------------------------------------------
  // Materials: c base colour, v how blotchy, c2 second colour (rust, rot, lichen) and q how much of it,
  // w how light a worn edge is, g how strong wood grain is, k the angle above which an edge is hard
  // ---------------------------------------------------------------------------------------------
  function mat(c, o) {
    var m = { c: c, v: 0.25, f: 6, c2: null, f2: 3, q: 0, w: 1.4, g: 0.1, p: 0.1, k: 42 };
    for (var n in o) m[n] = o[n];
    m.k = Math.cos(m.k * PI / 180);
    return m;
  }
  var IRON = mat([0.035, 0.032, 0.03], { v: 0.4, f: 17, c2: [0.062, 0.027, 0.012], f2: 8, q: 0.12, w: 2.1, g: 0.12, p: 0.12 });
  var WOOD = mat([0.07, 0.045, 0.028], { v: 0.3, f: 7, c2: [0.05, 0.044, 0.037], f2: 2.6, q: 0.3, w: 1.5, g: 0.34, p: 0.42 });
  var DARKWOOD = mat([0.044, 0.026, 0.017], { v: 0.3, f: 8, c2: [0.03, 0.024, 0.02], f2: 3, q: 0.25, w: 1.9, g: 0.3, p: 0.25 });
  var BARK = mat([0.042, 0.037, 0.033], { v: 0.4, f: 9, c2: [0.026, 0.03, 0.017], f2: 1.6, q: 0.15, w: 1.6 });
  var STONE = mat([0.11, 0.105, 0.10], { v: 0.28, f: 6, c2: [0.062, 0.064, 0.05], f2: 2.4, q: 0.22, w: 1.45, k: 48, p: 0.22 });
  var PALE = mat([0.30, 0.27, 0.235], { v: 0.22, f: 6, c2: [0.15, 0.145, 0.12], f2: 2.2, q: 0.28, w: 1.25, k: 48, p: 0.2 });
  var BRASS = mat([0.12, 0.085, 0.032], { v: 0.4, f: 20, c2: [0.03, 0.035, 0.022], f2: 14, q: 0.2, w: 1.7 });
  var VELVET = mat([0.07, 0.004, 0.006], { v: 0.35, f: 9, c2: [0.045, 0.018, 0.013], f2: 5, q: 0.15, w: 1.3 });
  var LINEN = mat([0.17, 0.145, 0.105], { v: 0.25, f: 8, c2: [0.085, 0.066, 0.042], f2: 4, q: 0.3, w: 1.1 });
  var RAG = mat([0.028, 0.024, 0.02], { v: 0.4, f: 20, w: 1.5 });
  var SOOT = mat([0.02, 0.012, 0.008], { v: 0.5, f: 22, w: 1.8 });
  var COAL = mat([0.018, 0.014, 0.012], { v: 0.5, f: 20, c2: [0.45, 0.07, 0.008], f2: 9, q: 0.0, w: 2.2, p: 0.5 });
  var ROPE = mat([0.09, 0.07, 0.04], { v: 0.3, f: 25, w: 1.2 });
  var WAX = mat([0.42, 0.38, 0.30], { v: 0.14, f: 18, w: 1.1, k: 70 });
  var SACKING = mat([0.085, 0.066, 0.041], { v: 0.28, f: 14, c2: [0.045, 0.034, 0.022], f2: 5, q: 0.25, w: 1.3 });
  var MOSS = [0.028, 0.034, 0.013], BLOOD = [0.085, 0.004, 0.004], DRIED = [0.032, 0.005, 0.004];

  // ---------------------------------------------------------------------------------------------
  // Builder
  // ---------------------------------------------------------------------------------------------
  function Builder(seed) {
    this.P = []; this.C = []; this.N = []; this.K = []; this.I = []; this.T = [];
    this.m = ID; this.mt = STONE; this.tone = 1; this.R = rng(seed || 1); this.seed = (seed || 1) * 3.7;
  }
  var BP = Builder.prototype;
  BP.mat = function (m, tone) { this.mt = m; this.tone = tone || 1; return this; };
  BP.at = function (m, fn) {
    var o = this.m;
    this.m = mul(o, m);
    fn.call(this, this);
    this.m = o;
    return this;
  };
  BP.rnd = function (a, b) { return a + (b - a) * this.R(); };
  BP.count = function () { return this.P.length / 3; };
  // colour of the current material at a point
  BP.shade = function (x, y, z) {
    var M = this.mt, s = this.seed, k = this.tone * (1 + M.v * noise(x * M.f + s, y * M.f, z * M.f)), r = M.c[0], g = M.c[1], b = M.c[2];
    if (M.c2) {
      var q = clamp((noise(x * M.f2 - s, y * M.f2 + 9, z * M.f2) + 0.45 * noise(x * M.f2 * 3.1, y * M.f2 * 3.1 - s, z * M.f2 * 3.1) + M.q * 2 - 0.35) * 1.8, 0, 1);
      r += (M.c2[0] - r) * q; g += (M.c2[1] - g) * q; b += (M.c2[2] - b) * q;
    }
    return [Math.max(r * k, 0), Math.max(g * k, 0), Math.max(b * k, 0)];
  };
  BP.v = function (x, y, z) {
    var m = this.m, a = m[0] * x + m[1] * y + m[2] * z + m[3], b = m[4] * x + m[5] * y + m[6] * z + m[7], c = m[8] * x + m[9] * y + m[10] * z + m[11];
    var col = this.shade(a, b, c);
    this.P.push(a, b, c); this.N.push(0, 0, 0); this.C.push(col[0], col[1], col[2]); this.K.push(this.mt.k);
    return this.P.length / 3 - 1;
  };
  BP.tri = function (a, b, c, t) {
    var m = this.m, det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]);
    if (det < 0) this.I.push(a, c, b); else this.I.push(a, b, c);
    this.T.push(t === undefined ? 1 : t);
  };
  // push points about a little, the same for equal points so no cracks open
  BP.rough = function (from, amp, f) {
    var P = this.P, s = this.seed;
    for (var i = from * 3; i < P.length; i += 3) {
      var x = P[i] * f + s, y = P[i + 1] * f, z = P[i + 2] * f;
      P[i] += amp * noise(x, y, z); P[i + 1] += amp * noise(x + 31, y, z); P[i + 2] += amp * noise(x, y + 57, z);
    }
    return this;
  };
  // recolour everything added since `from`: fn(x, y, z, c) changes c
  BP.tintFrom = function (from, fn) {
    for (var i = from * 3; i < this.P.length; i += 3) {
      var c = [this.C[i], this.C[i + 1], this.C[i + 2]], r = fn(this.P[i], this.P[i + 1], this.P[i + 2], c) || c;
      this.C[i] = r[0]; this.C[i + 1] = r[1]; this.C[i + 2] = r[2];
    }
    return this;
  };
  // rings of points joined to a skin; a ring of one point closes to a tip.
  // o: open (ring not closed), loop (last ring joins the first), cap0, cap1, tint(i, j), capTint
  BP.loft = function (rings, o) {
    o = o || {};
    var self = this, ids = rings.map(function (r) {
      var a = [];
      for (var i = 0; i < r.length; i += 3) a.push(self.v(r[i], r[i + 1], r[i + 2]));
      return a;
    });
    var n = ids.length, i, j;
    for (i = 0; i < (o.loop ? n : n - 1); i++) {
      var A = ids[i], B = ids[(i + 1) % n], m = Math.max(A.length, B.length);
      for (j = 0; j < (o.open ? m - 1 : m); j++) {
        var j1 = (j + 1) % m, t = o.tint ? o.tint(i, j) : 1;
        if (A.length === 1) this.tri(A[0], B[j1], B[j], t);
        else if (B.length === 1) this.tri(A[j], A[j1], B[0], t);
        else { this.tri(A[j], A[j1], B[j1], t); this.tri(A[j], B[j1], B[j], t); }
      }
    }
    function capOff(r, flip) {
      var c, k, t = o.capTint === undefined ? 1 : o.capTint;
      if (r.length < 3) return;
      if (r.length <= 8) {
        for (k = 1; k < r.length - 1; k++) if (flip) self.tri(r[0], r[k + 1], r[k], t); else self.tri(r[0], r[k], r[k + 1], t);
        return;
      }
      var s = [0, 0, 0];
      for (k = 0; k < r.length; k++) for (var d = 0; d < 3; d++) s[d] += self.P[r[k] * 3 + d] / r.length;
      c = self.v(0, 0, 0);
      for (d = 0; d < 3; d++) { self.P[c * 3 + d] = s[d]; self.C[c * 3 + d] = self.C[r[0] * 3 + d]; }
      for (k = 0; k < r.length; k++) {
        var e = (k + 1) % r.length;
        if (flip) self.tri(c, r[e], r[k], t); else self.tri(c, r[k], r[e], t);
      }
    }
    if (o.cap0) capOff(ids[0], true);
    if (o.cap1) capOff(ids[n - 1], false);
    return this;
  };
  // sweep a section along a path. o: r (number or fn(t)) scales it, twist (radians in all), up (direction the section's
  // v axis keeps), loop, open, cap (default both ends), point (end runs to a tip), jag (broken end), tint
  BP.tube = function (path, sec, o) {
    o = o || {};
    var n = path.length, rings = [], v = o.up ? o.up : null, R = this.R;
    for (var i = 0; i < n; i++) {
      var a = path[o.loop ? (i + n - 1) % n : Math.max(i - 1, 0)], b = path[o.loop ? (i + 1) % n : Math.min(i + 1, n - 1)];
      var t = norm(sub(b, a));
      if (!v) v = Math.abs(t[1]) < 0.8 ? [0, 1, 0] : [0, 0, 1];
      var w = norm(mad(o.up || v, t, -dot(o.up || v, t))), u = cross(w, t), s = i / (o.loop ? n : n - 1);
      v = w;
      var k = o.r === undefined ? 1 : typeof o.r === 'function' ? o.r(s, i) : o.r, tw = (o.twist || 0) * s + (o.turn || 0);
      var c = Math.cos(tw), q = Math.sin(tw), ring = [];
      for (var j = 0; j < sec.length; j += 2) {
        var x = (sec[j] * c - sec[j + 1] * q) * k, y = (sec[j] * q + sec[j + 1] * c) * k, g = 0;
        if (o.jag && i === n - 1) g = (R() - 0.35) * o.jag;
        if (o.jag0 && i === 0) g = -(R() - 0.35) * o.jag0;
        ring.push(path[i][0] + u[0] * x + w[0] * y + t[0] * g, path[i][1] + u[1] * x + w[1] * y + t[1] * g, path[i][2] + u[2] * x + w[2] * y + t[2] * g);
      }
      rings.push(ring);
    }
    if (o.point) rings[n - 1] = path[n - 1].slice();
    var from = this.count();
    this.loft(rings, {
      loop: o.loop, open: o.open, tint: o.tint, capTint: o.capTint,
      cap0: !o.loop && !o.open && o.cap !== false && o.cap0 !== false, cap1: !o.loop && !o.open && o.cap !== false && !o.point
    });
    return sec.round ? this.soften(from, sec.round) : this;
  };
  // round things with few sides still shade as round
  BP.soften = function (from, k) { for (var i = from; i < this.K.length; i++) this.K[i] = Math.min(this.K[i], k); return this; };
  BP.bar = function (a, b, sec, o) { o = o || {}; var p = [], n = o.seg || 1; for (var i = 0; i <= n; i++) p.push([lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n), lerp(a[2], b[2], i / n)]); return this.tube(p, sec, o); };
  // a sawn or hewn beam from a to b, w wide and h high (h along o.up): bevelled and worn edges, a little warped, with streaks of grain.
  // o: b bevel, seg pieces, warp, cut (grain lines and splits on the wide faces), flat (no bevel at the ends), jag0/jag1 broken ends, sag
  BP.beam = function (a, b, w, h, o) {
    o = o || {};
    var R = this.R, M = this.mt, d = sub(b, a), L = len(d), t = norm(d), up = o.up || (Math.abs(t[1]) > 0.8 ? [0, 0, 1] : [0, 1, 0]);
    var v = norm(mad(up, t, -dot(up, t))), u = cross(v, t), be = o.b === undefined ? Math.min(w, h) * 0.12 : o.b, i, j;
    var warp = o.warp === undefined ? Math.min(0.006, L * 0.003) : o.warp, sec = [], tag = [];
    function pt(x, y, g) { sec.push([x, y]); tag.push(g); }
    function cuts(y, dir) {
      var n = o.cut || 0;
      for (var c = 0; c < n; c++) {
        var x = dir * w * (0.5 - (c + 0.25 + R() * 0.5) / n) * 0.86, g = Math.min(0.006, w * 0.03);
        if (R() < 0.55) { pt(x + dir * g, y, 2); pt(x, y - dir * Math.min(0.014, h * 0.3), 2); pt(x - dir * g, y, 0); } else pt(x, y, 0);
      }
    }
    var x = w / 2, y = h / 2;
    if (be > 0) {
      pt(x, -y + be, 0); pt(x, y - be, 1); pt(x - be, y, 0); cuts(y, 1); pt(-x + be, y, 1); pt(-x, y - be, 0); pt(-x, -y + be, 1);
      pt(-x + be, -y, 0); if (!o.cutTop) cuts(-y, -1); pt(x - be, -y, 1);
    } else { pt(x, -y, 0); pt(x, y, 0); cuts(y, 1); pt(-x, y, 0); pt(-x, -y, 0); }
    var seg = o.seg || 1, st = [], eb = !o.flat && be > 0 ? be : 0;
    if (eb && !o.jag0) st.push([0, be]);
    for (i = 0; i <= seg; i++) st.push([clamp(L * i / seg, o.jag0 ? 0 : eb, L - (o.jag1 ? 0 : eb)), 0]);
    if (eb && !o.jag1) st.push([L, be]);
    var ph = R() * 40, rings = st.map(function (s, si) {
      var ring = [], ou = warp * noise(s[0] * 1.9 + ph, 3.3, 0) * 1.6, ov = warp * noise(s[0] * 1.7, ph, 7.7) * 1.6 - (o.sag || 0) * 4 * (s[0] / L) * (1 - s[0] / L);
      for (j = 0; j < sec.length; j++) {
        var px = sec[j][0], py = sec[j][1], g = s[0];
        if (s[1]) { px -= clamp(px, -s[1], s[1]); py -= clamp(py, -s[1], s[1]); }
        px += ou + warp * 0.5 * noise(s[0] * 5 + ph, j * 1.7, 1.5); py += ov + warp * 0.5 * noise(s[0] * 5, j * 1.7, ph);
        if (o.jag0 && si === 0) g -= (R() - 0.2) * o.jag0;
        if (o.jag1 && si === st.length - 1) g += (R() - 0.2) * o.jag1;
        ring.push(a[0] + t[0] * g + u[0] * px + v[0] * py, a[1] + t[1] * g + u[1] * px + v[1] * py, a[2] + t[2] * g + u[2] * px + v[2] * py);
      }
      return ring;
    });
    var tone = this.tone, streak = tag.map(function (g) { return g === 2 ? 0.3 : (1 + M.g * (R() * 2 - 1)) * (g ? M.w : 1); });
    this.tone = tone * (o.tone || 1 + M.p * (R() - 0.5) * 2);
    this.loft(rings, {
      cap0: true, cap1: true, capTint: o.jag1 || o.jag0 ? 1.5 : 0.75,
      tint: function (i, j) { return streak[j] * (1 + M.g * 0.35 * hash3(i, j, Math.floor(ph * 50))); }
    });
    this.tone = tone;
    return this;
  };
  // bevelled block by its centre and sizes
  BP.box = function (x, y, z, w, h, d, o) {
    o = o || {};
    if (w >= h && w >= d) return this.beam([x - w / 2, y, z], [x + w / 2, y, z], d, h, o);
    if (h >= d) { o.up = [0, 0, 1]; return this.beam([x, y - h / 2, z], [x, y + h / 2, z], w, d, o); }
    return this.beam([x, y, z - d / 2], [x, y, z + d / 2], w, h, o);
  };
  // turned shape: prof is [[radius, y], ...], bottom to top on the outside; o: r(angle, i) wobble, cap0, cap1, tint
  BP.lathe = function (prof, n, o) {
    o = o || {};
    var from = this.count();
    this.loft(prof.map(function (p, i) {
      if (p[0] < 1e-5) return [0, p[1], 0];
      var ring = [];
      for (var j = 0; j < n; j++) {
        var a = (j + (o.phase || 0)) / n * TAU, r = p[0] * (o.r ? o.r(a, i) : 1);
        ring.push(Math.sin(a) * r, p[1] + (o.y ? o.y(a, i) : 0), Math.cos(a) * r);
      }
      return ring;
    }), o);
    return n > 4 && n < 12 ? this.soften(from, Math.cos((360 / n + 6) * PI / 180)) : this;
  };
  // a moulding run round a rectangle: prof is [[out, y], ...]; corners chamfered by c
  BP.frame = function (w, d, prof, o) {
    o = o || {};
    var nx = o.nx || 1, nz = o.nz || 1, c = o.c === undefined ? 0.012 : o.c;
    return this.loft(prof.map(function (p) {
      var x = w / 2 + p[0], z = d / 2 + p[0], r = [], i;
      for (i = 0; i <= nx; i++) r.push(lerp(-x + c, x - c, i / nx), p[1], z);
      for (i = 0; i <= nz; i++) r.push(x, p[1], lerp(z - c, -z + c, i / nz));
      for (i = 0; i <= nx; i++) r.push(lerp(x - c, -x + c, i / nx), p[1], -z);
      for (i = 0; i <= nz; i++) r.push(-x, p[1], lerp(-z + c, z - c, i / nz));
      return r;
    }), o);
  };
  // flat outline (counter-clockwise from the front) pushed out from z0 to z1 with a bevelled front edge
  BP.extrude = function (poly, z0, z1, b, o) {
    o = o || {};
    var self = this, M = this.mt, flat = function (p, z) { var r = []; p.forEach(function (q) { r.push(q[0], q[1], z); }); return r; };
    var inner = b ? offset(poly, b) : poly, rings = [flat(poly, z0), flat(poly, z1 - b)], start = this.count();
    if (b) rings.push(flat(inner, z1));
    if (b && o.back) rings.unshift(flat(inner, z0 - b));
    var last = rings.length - 1, first = b && o.back ? 0 : -1;
    this.loft(rings, { tint: function (i) { return b && (i === last - 1 || i === first) ? M.w : 1; } });
    var T = earclip(inner), k = start + last * poly.length;
    T.forEach(function (t) { self.tri(k + t[0], k + t[1], k + t[2], o.face || 1); });
    if (o.back) T.forEach(function (t) { self.tri(start + t[0], start + t[2], start + t[1], o.face || 1); });
    return this;
  };
  // moulded bar for tracery: a chamfered rib lying on a surface with outward direction up
  BP.rib = function (path, w, d, up, o) {
    o = o || {};
    var t = this.mt.w;
    return this.tube(path, [w / 2, 0, w * 0.2, d, -w * 0.2, d, -w / 2, 0], { up: up, open: true, loop: o.loop, tint: function (i, j) { return j === 1 ? t : 1; } });
  };
  // cut triangles (from number `from` on) until no edge is longer than L, so stone can undulate and stains have somewhere to sit;
  // behind z = back (if given) the pieces may be twice as long
  BP.refine = function (from, L, back) {
    var self = this, P = this.P, round, t;
    for (round = 0; round < 6; round++) {
      var mid = {}, I = this.I.slice(0, from * 3), T = this.T.slice(0, from), any = false;
      var half = function (a, b) {
        var d = Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
        if (d <= (back !== undefined && P[a * 3 + 2] < back && P[b * 3 + 2] < back ? L * 2.6 : L)) return -1;
        var k = a < b ? a + '_' + b : b + '_' + a;
        if (mid[k] === undefined) {
          var x = (P[a * 3] + P[b * 3]) / 2, y = (P[a * 3 + 1] + P[b * 3 + 1]) / 2, z = (P[a * 3 + 2] + P[b * 3 + 2]) / 2, c = self.shade(x, y, z);
          mid[k] = P.length / 3; P.push(x, y, z); self.N.push(0, 0, 0); self.C.push(c[0], c[1], c[2]); self.K.push(self.K[a]);
        }
        any = true;
        return mid[k];
      };
      for (t = from; t < this.T.length; t++) {
        var a = this.I[t * 3], b = this.I[t * 3 + 1], c = this.I[t * 3 + 2], ab = half(a, b), bc = half(b, c), ca = half(c, a), n = (ab >= 0) + (bc >= 0) + (ca >= 0), out;
        if (n === 0) out = [a, b, c];
        else if (n === 3) out = [a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca];
        else {
          while (n === 1 ? ab < 0 : ca >= 0) { var s = a; a = b; b = c; c = s; s = ab; ab = bc; bc = ca; ca = s; }
          out = n === 1 ? [a, ab, c, ab, b, c] : [ab, b, bc, a, ab, bc, a, bc, c];
        }
        for (var i = 0; i < out.length; i += 3) { I.push(out[i], out[i + 1], out[i + 2]); T.push(this.T[t]); }
      }
      this.I = I; this.T = T;
      if (!any) break;
    }
    return this;
  };
  // cloth and other sheets: fn(u, v) gives a point, the front is where du x dv points
  BP.sheet = function (nu, nv, fn, col) {
    var base = this.count(), i, j;
    for (j = 0; j <= nv; j++) {
      for (i = 0; i <= nu; i++) {
        var p = fn(i / nu, j / nv), k = this.v(p[0], p[1], p[2]);
        if (col) {
          var c = col(i / nu, j / nv, [this.C[k * 3], this.C[k * 3 + 1], this.C[k * 3 + 2]]);
          this.C[k * 3] = c[0]; this.C[k * 3 + 1] = c[1]; this.C[k * 3 + 2] = c[2];
        }
      }
    }
    for (j = 0; j < nv; j++) {
      for (i = 0; i < nu; i++) {
        var a = base + j * (nu + 1) + i, b = a + 1, e = a + nu + 1, f = e + 1;
        this.tri(a, b, f); this.tri(a, f, e);
      }
    }
    return this;
  };
  BP.rivet = function (x, y, z, r, m) {
    return this.at(m || X(MT(x, y, z), RX(PI / 2)), function (B) { B.lathe([[r, -r * 0.1], [r * 0.75, r * 0.45], [0, r * 0.7]], 6, { tint: function (i) { return i ? 1.7 : 1.1; } }); });
  };
  // a broken or dressed stone: a box cut by random planes, edges knocked off. cuts: number of breaks, jit: how crooked, b: bevel
  BP.chunk = function (hx, hy, hz, cuts, jit, b) {
    var R = this.R, faces = [], self = this, M = this.mt, i, from = this.count();
    function P(n, d, tagv) { return { n: norm(n), d: d, t: tagv }; }
    var big = Math.max(hx, hy, hz) * 3;
    [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].forEach(function (n) {
      var u = Math.abs(n[0]) > 0.5 ? [0, 1, 0] : [1, 0, 0], v = cross(n, u), c = [n[0] * big, n[1] * big, n[2] * big];
      var q = function (s, t) { return mad(mad(c, u, s * big), v, t * big); };
      faces.push({ n: n, t: 0, p: [q(-1, -1), q(1, -1), q(1, 1), q(-1, 1)] });
    });
    function clip(pl) {
      var out = [], rim = [];
      faces.forEach(function (f) {
        var p = [], m = f.p.length;
        for (var k = 0; k < m; k++) {
          var A = f.p[k], B = f.p[(k + 1) % m], da = dot(A, pl.n) - pl.d, db = dot(B, pl.n) - pl.d;
          if (da <= 1e-7) p.push(A);
          if ((da > 1e-7) !== (db > 1e-7)) { var t = da / (da - db), q = [lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t)]; p.push(q); rim.push(q); }
        }
        if (p.length > 2) out.push({ n: f.n, t: f.t, p: p });
      });
      if (rim.length < 3) { if (rim.length === 0) faces = out.length ? out : faces; return; }
      var c = [0, 0, 0], u = norm(Math.abs(pl.n[1]) < 0.9 ? cross([0, 1, 0], pl.n) : cross([1, 0, 0], pl.n)), v = cross(pl.n, u);
      rim.forEach(function (q) { c = mad(c, q, 1 / rim.length); });
      rim = rim.map(function (q) { var d = sub(q, c); return { q: q, a: Math.atan2(dot(d, v), dot(d, u)) }; }).sort(function (a, b2) { return a.a - b2.a; });
      var poly = [];
      rim.forEach(function (r) { if (!poly.length || len(sub(poly[poly.length - 1], r.q)) > 1e-5) poly.push(r.q); });
      while (poly.length > 1 && len(sub(poly[0], poly[poly.length - 1])) < 1e-5) poly.pop();
      if (poly.length > 2) out.push({ n: pl.n, t: pl.t, p: poly });
      faces = out;
    }
    [[hx, 0, 0], [-hx, 0, 0], [0, hy, 0], [0, -hy, 0], [0, 0, hz], [0, 0, -hz]].forEach(function (a) {
      var n = norm(a);
      clip(P([n[0] + (R() - 0.5) * jit, n[1] + (R() - 0.5) * jit, n[2] + (R() - 0.5) * jit], len(a) * (1 - R() * jit * 0.4), 0));
    });
    for (i = 0; i < cuts; i++) {
      var n = norm([R() * 2 - 1, R() * 2 - 1, R() * 2 - 1]), s = Math.abs(n[0]) * hx + Math.abs(n[1]) * hy + Math.abs(n[2]) * hz;
      clip(P(n, s * (0.5 + R() * 0.25), 0));
    }
    if (b) {
      var E = {}, planes = [], key = function (p) { return Math.round(p[0] * 2e4) + ',' + Math.round(p[1] * 2e4) + ',' + Math.round(p[2] * 2e4); };
      faces.forEach(function (f) {
        for (var k = 0; k < f.p.length; k++) {
          var A = f.p[k], B = f.p[(k + 1) % f.p.length], a = key(A), c = key(B), e = a < c ? a + '|' + c : c + '|' + a;
          if (E[e]) planes.push([E[e], f.n, A]); else E[e] = f.n;
        }
      });
      planes.forEach(function (e) {
        var n = norm(add(e[0], e[1]));
        clip(P(n, dot(n, e[2]) - b * (0.5 + R()), 1));
      });
    }
    var ids = {}, vid = function (p) { var k = key2(p); if (ids[k] === undefined) ids[k] = self.v(p[0], p[1], p[2]); return ids[k]; };
    function key2(p) { return Math.round(p[0] * 1e4) + ',' + Math.round(p[1] * 1e4) + ',' + Math.round(p[2] * 1e4); }
    var tone = this.tone;
    this.tone = tone * (1 + M.p * (R() - 0.5) * 2);
    faces.forEach(function (f) {
      var q = [], k, t = f.t ? M.w * (0.8 + R() * 0.4) : 0.9 + R() * 0.2;
      f.p.forEach(function (p) { var id = vid(p); if (q.indexOf(id) < 0) q.push(id); });
      for (k = 1; k < q.length - 1; k++) self.tri(q[0], q[k], q[k + 1], t);
    });
    this.tone = tone;
    for (i = from; i < this.K.length; i++) this.K[i] = 0.88;
    return this;
  };
  // sculpted shape: f is the distance field, b the box [x0, y0, z0, x1, y1, z1], h the cell size, target the triangle count.
  // o: prep (called before a neighbourhood is read), weight (where to keep triangles), reg, col(x, y, z, nx, ny, nz, c) recolours, ao scale
  BP.sdf = function (f, b, h, target, o) {
    o = o || {};
    var M = nets(f, b, h, o.prep), T = M.T, P = M.P, map = new Int32Array(P.length / 3).fill(-1), m = this.m, e = Math.min(h * 0.45, 0.012), s = o.ao || 1;
    if (T.length / 3 > target) { M = simplify(M, target, o.reg === undefined ? 4e-4 : o.reg, o.weight); T = M.T; P = M.P; }
    for (var i = 0; i < T.length; i++) {
      var q = T[i];
      if (map[q] >= 0) continue;
      var x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2], nx, ny, nz, l, pass;
      if (o.prep) o.prep(x, y, z, 0.25 * s);
      for (pass = 0; pass < 2; pass++) {
        var a1 = f(x + e, y - e, z - e), a2 = f(x - e, y - e, z + e), a3 = f(x - e, y + e, z - e), a4 = f(x + e, y + e, z + e);
        nx = a1 - a2 - a3 + a4; ny = -a1 - a2 + a3 + a4; nz = -a1 + a2 - a3 + a4;
        l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        nx /= l; ny /= l; nz /= l;
        if (pass) break;
        var d = clamp(f(x, y, z), -h * 0.6, h * 0.6);
        x -= nx * d; y -= ny * d; z -= nz * d;
      }
      var occ = 0, w = 0.9;
      for (var k = 0; k < 4; k++) {
        var g = s * [0.015, 0.04, 0.09, 0.18][k];
        occ += w * clamp(1 - f(x + nx * g, y + ny * g, z + nz * g) / g, 0, 1.4);
        w *= 0.72;
      }
      var ao = clamp(1 - occ * 0.5, 0, 1), we = 0.012 * s, wear = clamp((f(x - nx * we, y - ny * we, z - nz * we) / we + 1) * 1.6, 0, 1);
      var id = this.v(x, y, z), c = [this.C[id * 3], this.C[id * 3 + 1], this.C[id * 3 + 2]], dk = lerp(0.2, 1, ao) * (1 + (this.mt.w - 1) * 1.3 * wear);
      if (o.col) c = o.col(x, y, z, nx, ny, nz, c, ao, wear) || c;
      for (k = 0; k < 3; k++) this.C[id * 3 + k] = c[k] * dk;
      var v = norm([m[0] * nx + m[1] * ny + m[2] * nz, m[4] * nx + m[5] * ny + m[6] * nz, m[8] * nx + m[9] * ny + m[10] * nz]);
      for (k = 0; k < 3; k++) this.N[id * 3 + k] = v[k];
      map[q] = id;
    }
    // where a thin edge made a triangle turn against the field's direction, use the plain face directions there
    var Q = this.P, N = this.N, turned = [];
    for (i = 0; i < T.length; i += 3) {
      var A = map[T[i]], B = map[T[i + 1]], C = map[T[i + 2]], a = [Q[A * 3], Q[A * 3 + 1], Q[A * 3 + 2]], n = cross(sub([Q[B * 3], Q[B * 3 + 1], Q[B * 3 + 2]], a), sub([Q[C * 3], Q[C * 3 + 1], Q[C * 3 + 2]], a)), u = 0;
      for (k = 0; k < 3; k++) u += n[k] * (N[A * 3 + k] + N[B * 3 + k] + N[C * 3 + k]);
      if (u < 0.6 * len(n)) turned.push(A, B, C);
      this.tri(A, B, C);
    }
    for (i = 0; i < turned.length; i++) for (k = 0; k < 3; k++) N[turned[i] * 3 + k] = 0;
    return this;
  };

  // directions for the shadow bake, spread evenly over a sphere
  var DIRS = [];
  for (var di = 0; di < 26; di++) {
    var dy = 1 - 2 * (di + 0.5) / 26, dr = Math.sqrt(1 - dy * dy), da = di * 2.39996323;
    DIRS.push([Math.cos(da) * dr, dy, Math.sin(da) * dr]);
  }
  // Normals, splits at hard edges, shadow bake, uv. o: ground (floor at y 0), wall (wall at z 0), ao strength,
  // paint(x, y, z, nx, ny, nz, c, ao) for stains and moss
  BP.finish = function (o) {
    o = o || {};
    var P = new Float32Array(this.P), N = this.N, K = this.K, C = this.C, I = this.I, TT = this.T, nt = I.length / 3, nv = P.length / 3, t, i, j, k;
    var FN = new Float64Array(nt * 3), FA = new Float64Array(nt), start = new Int32Array(nv + 1);
    for (t = 0; t < nt; t++) {
      var a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
      var ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (!(l > 2e-9)) continue;
      FA[t] = l; FN[t * 3] = nx / l; FN[t * 3 + 1] = ny / l; FN[t * 3 + 2] = nz / l;
      for (j = 0; j < 3; j++) start[I[t * 3 + j] + 1]++;
    }
    for (i = 0; i < nv; i++) start[i + 1] += start[i];
    var fill = start.slice(), refs = new Int32Array(start[nv]);
    for (t = 0; t < nt; t++) if (FA[t]) for (j = 0; j < 3; j++) refs[fill[I[t * 3 + j]]++] = t;
    var first = new Int32Array(nv).fill(-1), next = [], op = [], on = [], oc = [], ou = [], ot = [], ox = [], oi = [];
    for (t = 0; t < nt; t++) {
      if (!FA[t]) continue;
      var fx = FN[t * 3], fy = FN[t * 3 + 1], fz = FN[t * 3 + 2], ax = Math.abs(fx), ay = Math.abs(fy), az = Math.abs(fz);
      var axis = ay >= ax && ay >= az ? 1 : ax >= az ? 0 : 2;
      for (j = 0; j < 3; j++) {
        var v = I[t * 3 + j], x = N[v * 3], y = N[v * 3 + 1], z = N[v * 3 + 2];
        if (x === 0 && y === 0 && z === 0) {
          for (k = start[v]; k < start[v + 1]; k++) {
            var g = refs[k];
            if (FN[g * 3] * fx + FN[g * 3 + 1] * fy + FN[g * 3 + 2] * fz < K[v]) continue;
            x += FN[g * 3] * FA[g]; y += FN[g * 3 + 1] * FA[g]; z += FN[g * 3 + 2] * FA[g];
          }
          l = Math.sqrt(x * x + y * y + z * z) || 1; x /= l; y /= l; z /= l;
        }
        for (k = first[v]; k >= 0; k = next[k]) {
          if (ot[k] === TT[t] && ox[k] === axis && on[k * 3] * x + on[k * 3 + 1] * y + on[k * 3 + 2] * z > 0.9995) break;
        }
        if (k < 0) {
          k = next.length; next.push(first[v]); first[v] = k;
          op.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); on.push(x, y, z); ot.push(TT[t]); ox.push(axis);
          oc.push(C[v * 3] * TT[t], C[v * 3 + 1] * TT[t], C[v * 3 + 2] * TT[t]);
          ou.push(axis === 0 ? P[v * 3 + 2] : P[v * 3], axis === 1 ? P[v * 3 + 2] : P[v * 3 + 1]);
        }
        oi.push(k);
      }
    }
    // shadow bake: the surface goes into a coarse grid, every vertex looks around in it
    var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (i = 0; i < op.length; i++) { lo[i % 3] = Math.min(lo[i % 3], op[i]); hi[i % 3] = Math.max(hi[i % 3], op[i]); }
    var size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), h = clamp(size / 60, 0.012, 0.09), H = 1 / h;
    for (i = 0; i < 3; i++) lo[i] -= h * 8;
    var gx = Math.ceil((hi[0] - lo[0]) * H) + 8, gy = Math.ceil((hi[1] - lo[1]) * H) + 8, gz = Math.ceil((hi[2] - lo[2]) * H) + 8, G = new Uint8Array(gx * gy * gz);
    for (t = 0; t < oi.length; t += 3) {
      a = oi[t] * 3; b = oi[t + 1] * 3; c = oi[t + 2] * 3;
      var e1 = Math.hypot(op[b] - op[a], op[b + 1] - op[a + 1], op[b + 2] - op[a + 2]), e2 = Math.hypot(op[c] - op[a], op[c + 1] - op[a + 1], op[c + 2] - op[a + 2]);
      var n1 = Math.ceil(e1 * H * 1.2) + 1, n2 = Math.ceil(e2 * H * 1.2) + 1;
      for (i = 0; i <= n1; i++) {
        for (j = 0; j <= n2 * (1 - i / n1); j++) {
          var s = i / n1, q = j / n2;
          var px = op[a] + (op[b] - op[a]) * s + (op[c] - op[a]) * q, py = op[a + 1] + (op[b + 1] - op[a + 1]) * s + (op[c + 1] - op[a + 1]) * q, pz = op[a + 2] + (op[b + 2] - op[a + 2]) * s + (op[c + 2] - op[a + 2]) * q;
          G[(Math.floor((pz - lo[2]) * H) * gy + Math.floor((py - lo[1]) * H)) * gx + Math.floor((px - lo[0]) * H)] = 1;
        }
      }
    }
    var ground = o.ground, wall = o.wall, str = (o.ao === undefined ? 1 : o.ao) * 1.15, ST = [1.4, 2.4, 3.8, 5.6];
    for (i = 0; i < op.length; i += 3) {
      x = on[i]; y = on[i + 1]; z = on[i + 2];
      px = op[i] + x * h * 1.3; py = op[i + 1] + y * h * 1.3; pz = op[i + 2] + z * h * 1.3;
      var sum = 0, hit = 0;
      for (k = 0; k < 26; k++) {
        var D = DIRS[k], w = D[0] * x + D[1] * y + D[2] * z;
        if (w < 0.25) continue;
        sum += w;
        for (j = 0; j < 4; j++) {
          var r = ST[j] * h, qx = px + D[0] * r, qy = py + D[1] * r, qz = pz + D[2] * r;
          if ((ground && qy < 0) || (wall && qz < 0)) { hit += w * (1 - j * 0.2) * 0.8; break; }
          var cx = Math.floor((qx - lo[0]) * H), cy = Math.floor((qy - lo[1]) * H), cz = Math.floor((qz - lo[2]) * H);
          if (cx >= 0 && cy >= 0 && cz >= 0 && cx < gx && cy < gy && cz < gz && G[(cz * gy + cy) * gx + cx]) { hit += w * (1 - j * 0.2); break; }
        }
      }
      var ao = clamp(1 - str * hit / sum, 0, 1), col = [oc[i], oc[i + 1], oc[i + 2]];
      if (o.paint) col = o.paint(op[i], op[i + 1], op[i + 2], x, y, z, col, ao) || col;
      var dark = lerp(0.2, 1, Math.pow(ao, 0.9));
      oc[i] = Math.min(col[0] * dark, 1); oc[i + 1] = Math.min(col[1] * dark, 1); oc[i + 2] = Math.min(col[2] * dark, 1);
    }
    return { position: new Float32Array(op), normal: new Float32Array(on), color: new Float32Array(oc), uv: new Float32Array(ou), index: new Uint32Array(oi) };
  };

  // ---------------------------------------------------------------------------------------------
  // Iron
  // ---------------------------------------------------------------------------------------------
  var api = {};
  // one chain link hanging along y, its middle at the origin
  function link(B, a, r, wire, n, m) {
    var p = [], i, half = n / 2;
    for (i = 0; i < half; i++) { var t = i / (half - 1) * PI; p.push([Math.cos(t) * r, a + Math.sin(t) * r, 0]); }
    for (i = 0; i < half; i++) { t = PI + i / (half - 1) * PI; p.push([Math.cos(t) * r, -a + Math.sin(t) * r, 0]); }
    B.tube(p, circ(m, wire), { loop: true, up: [0, 0, 1] });
  }
  // links from y0 down to y1, each turned a quarter against the one before
  function chain(B, x, y0, y1, z, size, n, m) {
    var pitch = size * 0.74, k = Math.max(1, Math.round((y0 - y1) / pitch));
    pitch = (y0 - y1) / k;
    for (var i = 0; i < k; i++) {
      B.at(X(MT(x + B.rnd(-0.002, 0.002), y0 - (i + 0.5) * pitch, z), RY((i & 1) * PI / 2 + B.rnd(-0.28, 0.28)), RZ(B.rnd(-0.05, 0.05))), function () {
        link(B, size * 0.27, size * 0.215, size * 0.076, n, m);
      });
    }
  }
  function chainModel(length, seed) {
    var B = new Builder(seed).mat(IRON);
    chain(B, 0, 0.03, -length + 0.02, 0, 0.1, 12, 5);
    var hook = curve([[0, 0.02, 0], [0.004, -0.03, 0], [0.034, -0.062, 0], [0.03, -0.108, 0], [-0.008, -0.122, 0], [-0.042, -0.098, 0], [-0.05, -0.062, 0]], 14);
    B.at(MT(0, -length, 0), function () {
      B.tube(hook, circ(6, 0.0105), { r: function (t) { return t < 0.75 ? 1.05 : lerp(1.05, 0.5, (t - 0.75) * 4); }, point: true });
      B.lathe([[0.008, 0.0], [0.019, 0.004], [0.019, 0.018], [0.008, 0.026]], 8, { cap0: true, cap1: true });
    });
    return B.finish({ ao: 0.7 });
  }
  api.chainS = function () { return chainModel(0.9, 5); };
  api.chainL = function () { return chainModel(1.6, 6); };

  // wall torch: the flame sits at [0, 0.43, 0.36]
  api.torch = function () {
    var B = new Builder(11).mat(IRON), z = function (a, b) { return [0, b, a]; };
    B.extrude(sym([[0, -0.21], [0.026, -0.165], [0.05, -0.15], [0.036, -0.12], [0.044, 0.07], [0.062, 0.10], [0.03, 0.125], [0, 0.185]]), 0, 0.02, 0.005);
    B.rivet(0, 0.105, 0.02, 0.013); B.rivet(0, -0.145, 0.02, 0.013);
    B.tube(curve([z(0.015, -0.06), z(0.09, -0.1), z(0.16, -0.05), z(0.2, 0.0)], 10), rect(0.026, 0.026), { twist: PI * 1.5 });
    B.tube(curve([z(0.012, 0.06), z(0.1, 0.085), z(0.19, 0.12), z(0.27, 0.13)], 5), rect(0.022, 0.014));
    B.tube(spiral(0.098, -0.02, 0.052, 0.012, PI * 1.15, PI * 4.2, 18, inZY(0)), rect(0.018, 0.009));
    // shaft, collars, fire basket and wrapped head along the leaning axis
    B.at(X(MT(0, -0.16, 0.175), RX(0.2985)), function () {
      B.mat(WOOD, 0.85);
      var f = B.count();
      B.lathe([[0.012, -0.035], [0.019, -0.025], [0.018, 0.1], [0.021, 0.27], [0.023, 0.42]], 9, { cap0: true, tint: function (i, j) { return 1 + 0.35 * hash3(j, 3, 1); } });
      B.rough(f, 0.003, 30);
      B.mat(IRON);
      [[0.15, 0.0215], [0.305, 0.0235]].forEach(function (c) { B.lathe([[c[1] - 0.004, c[0] - 0.014], [c[1] + 0.007, c[0] - 0.011], [c[1] + 0.007, c[0] + 0.011], [c[1] - 0.004, c[0] + 0.014]], 12, { tint: function (i) { return i === 1 ? 1 : 1.6; } }); });
      B.lathe([[0.02, 0.37], [0.03, 0.385], [0.047, 0.425], [0.052, 0.428], [0.044, 0.415], [0.02, 0.4]], 12, { tint: function (i) { return i === 2 ? 2 : 1; } });
      for (var i = 0; i < 5; i++) {
        B.at(RY(i * TAU / 5 + 0.3), function () {
          B.tube(curve([[0, 0.40, 0.042], [0, 0.47, 0.056], [0, 0.55, 0.05], [0, 0.6, 0.058], [0, 0.63, 0.078]], 6), rect(0.011, 0.006), { point: true, r: function (t) { return 1.1 - t * 0.5; } });
        });
      }
      B.mat(SOOT);
      f = B.count();
      var prof = [[0.026, 0.41]];
      for (i = 0; i < 11; i++) prof.push([0.041 + (i & 1 ? 0.0045 : -0.003) - Math.max(0, i - 8) * 0.008, 0.425 + i * 0.0165]);
      prof.push([0, 0.6]);
      B.lathe(prof, 12, { y: function (a) { return a / TAU * 0.033; }, r: function (a, i) { return 1 + 0.05 * Math.sin(a * 3 + i * 2); }, tint: function (i, j) { return (i & 1 ? 1.7 : 0.7) * (1 + 0.3 * hash3(i, j, 5)); } });
      B.rough(f, 0.005, 45);
    });
    return B.finish({ wall: true });
  };

  // standing brazier: coals at y 1.0, radius 0.38
  api.brazier = function () {
    var B = new Builder(21).mat(IRON), i, f, z = function (r, y) { return [0, y, r]; };
    for (i = 0; i < 3; i++) {
      B.at(RY(i * TAU / 3), function () {
        B.tube(curve([z(0.385, 0.035), z(0.31, 0.06), z(0.215, 0.26), z(0.165, 0.5), z(0.19, 0.7), z(0.28, 0.85), z(0.325, 0.96)], 15), rect(0.036, 0.026, 0.006), { r: function (t) { return 1.15 - 0.35 * t; } });
        // claw foot
        for (var c = -1; c <= 1; c++) {
          B.tube(curve([[c * 0.012, 0.045, 0.36], [c * 0.03, 0.06, 0.4], [c * 0.045, 0.026, 0.435], [c * 0.05, 0.002, 0.452]], 4), circ(5, 0.015), { point: true, r: function (t) { return 1.15 - 0.6 * t; } });
        }
        B.at(RY(TAU / 6), function () { B.tube(spiral(0.0, 0.62, 0.105, 0.02, -PI / 2, PI * 2.1, 18, function (a, b) { return [a, b, 0.175]; }), rect(0.008, 0.016)); });
      });
    }
    B.tube(ringXZ(0.172, 0.5, 27), rect(0.02, 0.03), { loop: true, up: [0, 1, 0] });
    f = B.count();
    B.lathe([[0, 0.80], [0.07, 0.805], [0.18, 0.835], [0.29, 0.92], [0.355, 1.03], [0.372, 1.062], [0.392, 1.07], [0.392, 1.098], [0.365, 1.1], [0.345, 1.05], [0.27, 0.95]], 28,
      { tint: function (i) { return i === 6 || i === 7 ? 1.8 : 1; } });
    B.rough(f, 0.006, 16);
    B.lathe([[0.0, 0.70], [0.022, 0.715], [0.032, 0.745], [0.02, 0.775], [0.05, 0.81]], 10);
    for (i = 0; i < 10; i++) {
      B.at(RY((i + 0.5) * TAU / 10), function () {
        B.tube([[0, 0.925, 0.302], [0, 1.03, 0.366], [0, 1.085, 0.398], [0, 1.15, 0.415], [0, 1.215, 0.432]], rect(0.022, 0.009), { point: true, r: function (t) { return t > 0.6 ? 0.85 : 1; }, tint: function (i) { return i > 2 ? 1.6 : 1; } });
        B.rivet(0, 0.985, 0.348, 0.01, X(MT(0, 0.985, 0.345), RX(PI / 2 - 0.5)));
      });
    }
    B.mat(COAL);
    f = B.count();
    B.lathe([[0.335, 1.0], [0.2, 1.02], [0, 1.035]], 14);
    B.rough(f, 0.02, 14);
    for (i = 0; i < 30; i++) {
      var r = 0.31 * Math.sqrt((i + 0.5) / 30), a = i * 2.39996;
      B.at(X(MT(Math.cos(a) * r, 1.045 - r * 0.1 + B.rnd(-0.01, 0.015), Math.sin(a) * r), RY(B.rnd(0, 6)), RX(B.rnd(-0.6, 0.6))), function () { B.chunk(B.rnd(0.03, 0.05), B.rnd(0.02, 0.032), B.rnd(0.026, 0.04), 2, 0.5, 0); });
    }
    return B.finish({ ground: true });
  };

  // candle of height 1, scaled and tinted where it is used: near-white colours
  api.candle = function () {
    var B = new Builder(31).mat(mat([1, 0.97, 0.92], { v: 0.06, f: 9, k: 75, w: 1 })), n = 12, i, j;
    var drip = [], R = B.R;
    for (j = 0; j < n; j++) drip.push([0.25 + R() * 0.6, 0.004 + R() * 0.0055, 0.006 + 0.022 * Math.pow(R(), 2)]);
    var ys = [0, 0.03, 0.14, 0.34, 0.52, 0.7, 0.86, 0.955], rings = ys.map(function (y, i) {
      var ring = [];
      for (j = 0; j < n; j++) {
        var a = j / n * TAU, d = drip[j], r = 0.0315 - 0.005 * y;
        if (y > 1 - d[0]) r += d[1]; else if (y > 1 - d[0] - 0.2) r += d[1] * 1.5;
        if (i === 0) r += 0.006; if (i === 1) r += 0.003;
        ring.push(Math.sin(a) * r, i === ys.length - 1 ? 0.99 - d[2] : y, Math.cos(a) * r);
      }
      return ring;
    });
    var well = [], low = [];
    for (j = 0; j < n; j++) { var a = j / n * TAU; well.push(Math.sin(a) * 0.022, 0.985 - drip[j][2], Math.cos(a) * 0.022); low.push(Math.sin(a) * 0.015, 0.945, Math.cos(a) * 0.015); }
    rings.push(well, low, [0, 0.94, 0]);
    B.loft(rings, { tint: function (i, j) { return i >= ys.length ? 0.72 : i === ys.length - 1 ? 1 : 1 - 0.12 * hash3(j, 0, 0) - (i === 0 ? 0.3 : 0); } });
    B.mat(SOOT); B.bar([0, 0.93, 0], [0, 1, 0], circ(3, 0.0026));
    return B.finish({ ao: 0 });
  };

  // ring chandelier: hangs from the origin, ring of radius 0.9 at y -2.0, cups at every eighth
  api.chandelier = function () {
    var B = new Builder(41).mat(IRON), y = -2, i, a;
    B.tube(ringXZ(0.9, y, 44), rect(0.016, 0.062), { loop: true, up: [0, 1, 0], tint: function (i, j) { return j & 1 ? 1.9 : 1; } });
    B.tube(ringXZ(0.45, y + 0.05, 24), rect(0.026, 0.016), { loop: true, up: [0, 1, 0], tint: function (i, j) { return j & 1 ? 1.5 : 1; } });
    // briar wound round the ring
    var briar = [], n = 108;
    for (i = 0; i < n; i++) { a = i / n * TAU; var q = i / n * TAU * 9, w = 0.034 + 0.008 * Math.sin(a * 5); briar.push([Math.sin(a) * (0.9 + Math.cos(q) * w * 0.8), y + Math.sin(q) * w * 1.35, Math.cos(a) * (0.9 + Math.cos(q) * w * 0.8)]); }
    B.tube(briar, circ(3, 0.0095), { loop: true });
    for (i = 0; i < 24; i++) {
      var p = briar[(i * 4 + 1 + (i % 3)) % n], c = norm([p[0], 0, p[2]]), out = norm([p[0] - c[0] * 0.9, (p[1] - y), p[2] - c[2] * 0.9]);
      B.tube([p, mad(mad(p, out, 0.026), [c[2], 0, -c[0]], 0.01), mad(mad(p, out, 0.056), [c[2], 0, -c[0]], 0.026)], circ(3, 0.0085), { point: true, cap0: false, tint: function (i) { return i ? 2.2 : 1.2; } });
    }
    for (i = 0; i < 8; i++) {
      B.at(RY(i * TAU / 8), function () {
        // drip pan and socket (the candle stands in it at y + 0.06)
        B.at(MT(0, y, 0.9), function () {
          B.lathe([[0, -0.115], [0.02, -0.06], [0.013, -0.03], [0.02, 0.022], [0.072, 0.038], [0.076, 0.052], [0.035, 0.042], [0.035, 0.075], [0.027, 0.06], [0, 0.058]], 10,
            { r: function (a, i) { return i === 5 ? 1 + 0.06 * Math.cos(a * 5) : 1; }, tint: function (i) { return i === 4 || i === 7 || i === 1 ? 1.8 : 1; } });
        });
        // spoke: an S scroll from ring to ring
        B.tube(curve([[0, y, 0.885], [0, y + 0.075, 0.8], [0, y + 0.02, 0.66], [0, y - 0.015, 0.54], [0, y + 0.05, 0.455]], 8), rect(0.012, 0.02));
      });
    }
    for (i = 0; i < 4; i++) {
      B.at(RY(i * TAU / 4 + TAU / 16), function () {
        var A = [0, y + 0.07, 0.892], Z = [0, -0.17, 0.05], m = [0, lerp(A[1], Z[1], 0.5), lerp(A[2], Z[2], 0.5)], d = norm(sub(Z, A));
        B.bar(A, mad(m, d, -0.045), rect(0.016, 0.016), { seg: 7, twist: PI * 2.4 });
        B.bar(mad(m, d, 0.045), Z, rect(0.016, 0.016), { seg: 7, twist: PI * 2.4 });
        [mad(m, d, -0.026), mad(m, d, 0.026)].forEach(function (c, k) {
          var r = []; for (var j = 0; j < 8; j++) { var t = j / 8 * TAU; r.push(k ? [0, c[1] + Math.cos(t) * 0.03, c[2] + Math.sin(t) * 0.03] : [Math.cos(t) * 0.03, c[1] + Math.sin(t) * 0.03 * d[1], c[2] + Math.sin(t) * 0.03 * d[2]]); }
          B.tube(r, circ(3, 0.009), { loop: true });
        });
        B.rivet(0, y + 0.02, 0.91, 0.016);
        // inner struts to the hub
        B.at(RY(TAU / 16), function () { B.tube(curve([[0, y + 0.05, 0.445], [0, y - 0.02, 0.3], [0, y + 0.06, 0.16], [0, y + 0.02, 0.05]], 7), rect(0.014, 0.018)); });
      });
    }
    // hub with a thorn pendant, top crown and eye
    B.at(MT(0, y, 0), function () {
      B.lathe([[0, -0.36], [0.012, -0.27], [0.03, -0.2], [0.014, -0.16], [0.05, -0.1], [0.075, -0.03], [0.06, 0.03], [0.028, 0.06], [0.04, 0.09], [0.016, 0.13], [0, 0.2]], 10, { tint: function (i) { return i === 4 || i === 2 ? 1.7 : 1; } });
      for (var k = 0; k < 6; k++) B.at(RY(k * TAU / 6), function () { B.tube(curve([[0, -0.05, 0.06], [0, -0.1, 0.12], [0, -0.04, 0.17], [0, 0.03, 0.18]], 4), rect(0.013, 0.013), { point: true }); });
    });
    B.lathe([[0.028, -0.21], [0.065, -0.185], [0.065, -0.155], [0.03, -0.135], [0.014, -0.09], [0, -0.085]], 12);
    B.at(MT(0, -0.045, 0), function () { link(B, 0.014, 0.026, 0.008, 12, 5); });
    return B.finish({ ao: 0.8 });
  };

  // iron arm at a wall top: hook at [0, -0.08, 1.3]
  api.arm = function () {
    var B = new Builder(51).mat(IRON), z = function (a, b) { return [0, b, a]; };
    B.extrude(sym([[0, -0.97], [0.05, -0.9], [0.1, -0.86], [0.06, -0.8], [0.055, -0.16], [0.1, -0.1], [0.1, 0.045], [0, 0.075]]), 0, 0.028, 0.008);
    [[0.06, 0.0], [-0.06, 0.0], [0, -0.28], [0, -0.83]].forEach(function (p) { B.rivet(p[0], p[1], 0.028, 0.017); });
    B.bar(z(0.02, 0), z(0.45, 0), rect(0.05, 0.052, 0.008));
    B.tube(curve([z(0.44, 0), z(0.7, 0), z(0.95, 0)], 12), rect(0.044, 0.044), { twist: PI * 2, tint: function (i, j) { return j & 1 ? 1.25 : 0.95; } });
    B.tube([z(0.94, 0), z(1.3, 0), z(1.38, 0.005)].concat(spiral(1.38, 0.067, 0.062, 0.016, -PI / 2, PI * 1.35, 13, inZY(0))), rect(0.042, 0.04), { r: function (t) { return 1.1 - 0.55 * t; } });
    B.tube(curve([z(0.02, -0.82), z(0.2, -0.72), z(0.5, -0.42), z(0.78, -0.1), z(0.98, -0.02)], 10), rect(0.034, 0.03), { twist: 0 });
    B.tube(spiral(0.215, -0.235, 0.185, 0.024, PI * 0.5, -PI * 2.6, 22, inZY(0)), rect(0.02, 0.013));
    var r = []; for (var i = 0; i < 12; i++) r.push([Math.cos(i / 12 * TAU) * 0.034, -0.052 + Math.sin(i / 12 * TAU) * 0.034, 1.3]);
    B.tube(r, circ(5, 0.0095), { loop: true, up: [0, 0, 1] });
    return B.finish({ wall: true, ao: 0.8 });
  };

  // burnt-down candle stub with runs of wax; foot at y 0, flame at the returned height
  function stub(B, r, h, n, lean) {
    var R = B.R, d = [], f = B.count(), j;
    for (j = 0; j < n; j++) d.push([R() < 0.45 ? 0.3 + R() * 0.75 : 0, R()]);
    var ys = [0, 0.25, 0.55, 0.8, 1], rings = ys.map(function (y, i) {
      var ring = [];
      for (j = 0; j < n; j++) {
        var a = j / n * TAU, q = r * (1 - 0.12 * y + (d[j][0] > 1 - y ? 0.2 : 0) + (i === 0 ? 0.18 : 0));
        ring.push(Math.sin(a) * q + lean * y * h, i === 4 ? h * (0.97 - 0.2 * d[j][1] * (lean ? 1 : 0.6)) : y * h, Math.cos(a) * q);
      }
      return ring;
    });
    var well = [];
    for (j = 0; j < n; j++) well.push(Math.sin(j / n * TAU) * r * 0.55 + lean * h, h * 0.8, Math.cos(j / n * TAU) * r * 0.55);
    rings.push(well, [lean * h, h * 0.76, 0]);
    B.mat(WAX);
    B.loft(rings, { tint: function (i, j) { return i > 3 ? 0.62 : 1 - 0.15 * hash3(j, i, 1) - (i === 0 ? 0.2 : 0); } });
    B.mat(SOOT); B.bar([lean * h, h * 0.75, 0], [lean * h + 0.002, h + 0.008, 0.001], circ(3, 0.0022));
    B.mat(IRON);
    return f;
  }
  // floor candelabra: [x, cup height, z, candle height]; the flames go at the tips
  var CANDLES = [[0, 1.46, 0, 0.14], [0.175, 1.36, 0.02, 0.085], [-0.175, 1.36, -0.02, 0.12], [0.335, 1.25, -0.015, 0.1], [-0.335, 1.25, 0.02, 0.055]];
  api.candelabraTips = CANDLES.map(function (c) { return [c[0], Math.round((c[1] + c[3]) * 1000) / 1000, c[2]]; });
  api.candelabra = function () {
    var B = new Builder(61).mat(IRON), i, z = function (r, y) { return [0, y, r]; };
    for (i = 0; i < 3; i++) {
      B.at(RY(i * TAU / 3 + PI), function () {
        B.tube(curve([z(0.02, 0.3), z(0.06, 0.2), z(0.14, 0.13), z(0.21, 0.07), z(0.25, 0.016), z(0.285, 0.012), z(0.292, 0.04), z(0.272, 0.05)], 11), rect(0.02, 0.02), { r: function (t) { return 1.2 - 0.5 * t; } });
        B.tube(spiral(0.085, 0.075, 0.06, 0.013, PI * 0.45, PI * 3, 9, inZY(0)), rect(0.012, 0.009));
      });
    }
    B.lathe([[0, 0.13], [0.012, 0.16], [0.03, 0.19], [0.034, 0.24], [0.018, 0.29], [0.026, 0.31], [0.018, 0.335], [0.015, 0.36]], 12, { tint: function (i) { return i === 2 || i === 4 ? 1.6 : 1; } });
    B.bar([0, 0.35, 0], [0, 0.84, 0], rect(0.024, 0.024), { seg: 10, twist: PI * 3, tint: function (i, j) { return 1 + 0.12 * hash3(i, j, 0); } });
    B.lathe([[0.014, 0.83], [0.034, 0.86], [0.034, 0.885], [0.014, 0.92], [0.028, 1.02], [0.028, 1.04], [0.014, 1.06], [0.012, 1.4], [0.02, 1.44]], 10, { tint: function (i) { return i === 1 || i === 4 ? 1.7 : 1; } });
    CANDLES.forEach(function (c, k) {
      if (k) {
        var s = c[0] > 0 ? 1 : -1, o = Math.abs(c[0]), low = k < 3 ? 1.03 : 0.87;
        B.tube(curve([[0.01 * s, low, 0], [s * o * 0.45, low - 0.055, c[2] * 0.4], [s * o * 0.92, low + 0.03, c[2]], [c[0], low + 0.14, c[2]], [c[0], c[1] - 0.02, c[2]]], 9), rect(0.015, 0.015), { twist: k < 3 ? 0 : PI });
        B.tube(spiral(s * o * 0.5, low + 0.02, o * 0.23, 0.012, s > 0 ? -PI / 2 : -PI / 2, s * PI * 1.9, 9, inXY(c[2] * 0.5)), rect(0.009, 0.008));
      }
      B.at(MT(c[0], c[1], c[2]), function () {
        B.lathe([[0.008, -0.045], [0.018, -0.028], [0.052, -0.012], [0.058, 0.002], [0.04, -0.004], [0, -0.004]], 10, { r: function (a, i) { return i === 3 ? 1 + 0.05 * Math.cos(a * 6) : 1; }, tint: function (i) { return i === 2 || i === 3 ? 1.8 : 1; } });
        stub(B, 0.021, c[3], 9, k === 3 ? 0.1 : k === 2 ? -0.05 : 0);
      });
    });
    return B.finish({ ground: true, ao: 0.85 });
  };

  // cauldron on a tripod over ash
  api.cauldron = function () {
    var B = new Builder(71).mat(IRON), i, f;
    var top = [0, 1.22, 0];
    for (i = 0; i < 3; i++) {
      var a = i * TAU / 3 + 0.35, foot = [Math.sin(a) * 0.56, 0, Math.cos(a) * 0.56], d = norm(sub(top, foot));
      B.tube([foot, mad(foot, d, 0.45), mad(foot, d, 0.9), mad(top, d, 0.03 + i * 0.03)], circ(7, 0.021), { r: function (t) { return 1.2 - 0.3 * t; } });
    }
    B.lathe([[0.034, 1.15], [0.05, 1.17], [0.05, 1.195], [0.032, 1.215]], 10, { cap1: true, cap0: true });
    chain(B, 0, 1.17, 0.87, 0, 0.1, 12, 5);
    f = B.count();
    B.lathe([[0, 0.235], [0.09, 0.24], [0.2, 0.275], [0.28, 0.36], [0.305, 0.45], [0.285, 0.55], [0.255, 0.6], [0.25, 0.625], [0.285, 0.655], [0.295, 0.672], [0.28, 0.684], [0.25, 0.665], [0.232, 0.62], [0.25, 0.575]], 26, { tint: function (i) { return i === 8 || i === 9 ? 1.9 : 1; } });
    B.rough(f, 0.007, 13);
    B.tintFrom(f, function (x, y, z, c) { var n = noise(Math.atan2(x, z) * 5, y * 2, 3); if (y < 0.68 && n > 0.25 && Math.hypot(x, z) > 0.24) return mixc(c, DRIED, smooth(0.25, 0.5, n) * smooth(0.3, 0.6, y)); });
    // bail handle, ears and little feet
    var bail = []; for (i = 0; i <= 14; i++) { var t = i / 14 * PI; bail.push([Math.cos(t) * 0.295, 0.63 + Math.sin(t) * 0.245, 0]); }
    B.tube(bail, circ(6, 0.0105));
    [-1, 1].forEach(function (s) { B.lathe([[0, -0.02]], 3); var r = []; for (var j = 0; j < 8; j++) { var t = j / 8 * TAU; r.push([s * 0.297 + Math.cos(t) * 0.004, 0.63 + Math.sin(t) * 0.026, Math.cos(t) * 0.026]); } B.tube(r, circ(4, 0.009), { loop: true }); });
    for (i = 0; i < 3; i++) B.at(RY(i * TAU / 3 + 1.4), function () { B.tube([[0, 0.3, 0.2], [0, 0.22, 0.225], [0, 0.175, 0.25]], circ(5, 0.02), { r: function (t) { return 1.1 - 0.5 * t; } }); });
    // what is in it
    B.mat(mat([0.075, 0.006, 0.005], { v: 0.5, f: 16, w: 1.4, k: 70 }));
    f = B.count();
    B.lathe([[0.245, 0.588], [0.17, 0.594], [0.09, 0.59], [0, 0.596]], 18, { r: function (a, i) { return i ? 1 + 0.1 * Math.sin(a * 3 + i) : 1; } });
    [[0.09, 0.04, 0.028], [-0.06, 0.1, 0.02], [0.0, -0.11, 0.024], [-0.13, -0.05, 0.016]].forEach(function (b) { B.at(MT(b[0], 0.59, b[1]), function () { B.lathe([[b[2], 0], [b[2] * 0.75, b[2] * 0.6], [0, b[2] * 0.85]], 7, { tint: function (i) { return i ? 1.9 : 1.1; } }); }); });
    B.mat(WOOD, 0.8); B.tube([[0.03, 0.5, 0.05], [0.16, 0.7, 0.14], [0.3, 0.93, 0.24]], circ(6, 0.013));
    // ash, charred logs, coals
    B.mat(mat([0.05, 0.046, 0.043], { v: 0.5, f: 12, c2: [0.016, 0.014, 0.013], f2: 6, q: 0.35, w: 1.1, k: 80 }));
    f = B.count();
    B.lathe([[0.47, -0.012], [0.38, 0.018], [0.25, 0.045], [0.12, 0.07], [0, 0.075]], 20, { r: function (a, i) { return 1 + 0.1 * Math.sin(a * 4 + 1) + 0.07 * Math.sin(a * 7); } });
    B.rough(f, 0.011, 13);
    B.mat(COAL);
    for (i = 0; i < 4; i++) { a = i * TAU / 4 + 0.5; B.bar([Math.sin(a) * 0.36, 0.04, Math.cos(a) * 0.36], [Math.sin(a) * 0.06, 0.12, Math.cos(a) * 0.06], circ(7, 0.034), { seg: 2, jag: 0.05, r: function (t) { return 1.1 - 0.35 * t; }, tint: function (i, j) { return 1 + 0.6 * hash3(i, j, 9); } }); }
    for (i = 0; i < 9; i++) { a = B.rnd(0, TAU); var r = B.rnd(0.03, 0.3); B.at(X(MT(Math.sin(a) * r, 0.085 - r * 0.12, Math.cos(a) * r), RY(a * 3), RZ(0.4)), function () { B.chunk(0.032, 0.024, 0.026, 2, 0.5, 0); }); }
    return B.finish({ ground: true });
  };

  // anvil on a stump, hammer on top
  api.anvil = function () {
    var B = new Builder(81).mat(mat(WOOD.c, { v: 0.35, f: 9, c2: [0.04, 0.036, 0.031], f2: 3, q: 0.35, w: 1.5, k: 62 }), 0.8), f = B.count(), n = 30, i;
    var lob = function (a, i) { return 1 + 0.03 * Math.sin(a * 3 + 1) + 0.028 * Math.sin(a * 10 + i * 0.3) + (i < 2 ? 0.16 * Math.pow(Math.max(0, Math.sin(a * 2.5 + 0.4 * Math.sin(a))), 2) * (i ? 0.45 : 1) : 0); };
    B.lathe([[0.31, 0], [0.275, 0.07], [0.25, 0.22], [0.245, 0.4], [0.235, 0.485], [0.222, 0.5]], n, { r: lob, tint: function (i, j) { return i === 4 ? 1.5 : 0.62 + 0.45 * Math.abs(hash3(j, 4, 2)); } });
    B.lathe([[0.222, 0.5], [0.16, 0.502], [0.08, 0.5], [0, 0.501]], n, { r: lob, tint: function (i, j) { return (i === 1 ? 1.9 : 1.5) * (1 + 0.25 * hash3(j, i, 7)) * (j === 3 || j === 11 ? 0.35 : 1); } });
    B.rough(f, 0.008, 9);
    B.mat(IRON);
    B.lathe([[0.25, 0.365], [0.258, 0.365], [0.257, 0.405], [0.249, 0.405]], n, { r: function (a) { return lob(a, 3) * 1.012; }, tint: function (i) { return i === 1 ? 1 : 2; } });
    // foot, waist and body, then the face with horn and heel as one loft along x
    B.at(MT(0, 0.5, 0), function () {
      B.frame(0.26, 0.2, [[0, 0], [0, 0.028], [-0.02, 0.045], [-0.052, 0.075], [-0.06, 0.12], [-0.048, 0.165], [-0.03, 0.185]], { c: 0.03, tint: function (i) { return i === 1 ? 1.7 : 1; } });
      var S = [[-0.235, 0.048, 0.25, 0.298], [-0.228, 0.056, 0.242, 0.305], [-0.15, 0.062, 0.21, 0.306], [-0.09, 0.066, 0.18, 0.306], [0.1, 0.066, 0.18, 0.306], [0.145, 0.062, 0.19, 0.305], [0.147, 0.055, 0.19, 0.282]];
      var rings = S.map(function (s) { var w = s[1], a = s[2], b = s[3], c = 0.008; return [s[0], a, w - c * 2, s[0], a, -w + c * 2, s[0], a + c * 2, -w, s[0], b - c, -w, s[0], b, -w + c, s[0], b, w - c, s[0], b - c, w, s[0], a + c * 2, w]; });
      for (i = 0; i <= 5; i++) { var t = i / 5, r = 0.054 * Math.sqrt(1 - t * 0.92), ring = [], cy = 0.238 + 0.05 * t; for (var j = 0; j < 8; j++) { var a = -PI / 2 + 0.39 - j / 8 * TAU; ring.push(0.15 + t * 0.235, cy + Math.sin(a) * r * 0.85, Math.cos(a) * r); } rings.push(ring); }
      B.loft(rings, { cap0: true, cap1: true, tint: function (i, j) { return j === 4 ? 2.4 : j === 3 || j === 5 ? 3 : i > 6 ? 1.4 : 1; } });
      B.mat(SOOT); B.box(-0.165, 0.3064, 0.015, 0.022, 0.002, 0.022, { b: 0, warp: 0 });
      B.mat(IRON);
      // hammer lying across
      B.at(X(MT(0.02, 0.334, 0.0), RY(0.7), RZ(0.03)), function () {
        B.box(0, 0, 0, 0.045, 0.05, 0.125, { b: 0.009 });
        B.mat(WOOD); B.bar([0.02, 0, 0], [0.34, -0.012, 0], rect(0.02, 0.028, 0.006), { seg: 3 }); B.mat(IRON);
      });
    });
    return B.finish({ ground: true });
  };

  // ---------------------------------------------------------------------------------------------
  // Wood
  // ---------------------------------------------------------------------------------------------
  // square-headed nail in a plane: at(m) with its z axis out of the wood
  function nail(B, m, r) {
    var t = B.mt, k = B.tone;
    B.mat(IRON);
    B.at(m, function () { B.lathe([[r, -r * 0.2], [0, r * 0.55]], 4, { phase: 0.5, tint: function () { return 1.6; } }); });
    B.mat(t, k);
  }
  var UP = RX(-PI / 2); // turns "out of the wall" (+z) into "up"; lathes inside nail() point along y

  api.barrel = function () {
    var B = new Builder(101).mat(WOOD), H = 0.95, n = 38, staves = 19, f = B.count(), tone = [], lift = [], i;
    for (i = 0; i < staves; i++) { tone.push(0.72 + B.R() * 0.6); lift.push((B.R() - 0.5) * 0.012); }
    var R = function (y) { var t = y / H * 2 - 1; return 0.345 - 0.065 * t * t; };
    var ys = [0, 0.15, 0.36, 0.59, 0.8, H], rings = ys.map(function (y, k) {
      var r = [];
      for (var j = 0; j < staves; j++) {
        for (var s = 0; s < 2; s++) {
          var a = (j + (s ? 0.94 : 0.02)) / staves * TAU, q = R(y) + lift[j] * 0.4 + (s ? -0.001 : 0.001);
          r.push(Math.sin(a) * q, y + (k === ys.length - 1 || k === 0 ? lift[j] : 0), Math.cos(a) * q);
        }
      }
      return r;
    });
    B.loft(rings, { tint: function (i, j) { return j & 1 ? 0.22 : tone[j >> 1] * (1 + 0.2 * hash3(i, j, 3)); } });
    // rim, inner wall and the sunken head of five boards
    var rim = [rings[5], [], []];
    for (i = 0; i < n; i++) {
      var a = Math.atan2(rings[5][i * 3], rings[5][i * 3 + 2]);
      rim[1].push(Math.sin(a) * 0.252, H + lift[i >> 1], Math.cos(a) * 0.252); rim[2].push(Math.sin(a) * 0.258, H - 0.045, Math.cos(a) * 0.258);
    }
    B.loft(rim, { tint: function (i, j) { return (i ? 0.7 : 1.35) * (j & 1 ? 0.3 : tone[j >> 1]); } });
    for (i = 0; i < 5; i++) {
      var x0 = -0.256 + i * 0.1024, x1 = x0 + 0.1, poly = [], k;
      for (k = 0; k <= 2; k++) { var x = lerp(x0, x1, k / 2); poly.push([x, -Math.sqrt(Math.max(0.0668 - x * x, 1e-4))]); }
      for (k = 2; k >= 0; k--) { x = lerp(x0, x1, k / 2); poly.push([x, Math.sqrt(Math.max(0.0668 - x * x, 1e-4))]); }
      B.tone = tone[i + 4] * 1.1;
      B.at(X(MT(0, H - 0.05 + lift[i] * 0.5, 0), UP), function () { B.extrude(poly, -0.012, 0.006, 0.004); });
    }
    B.rough(f, 0.003, 9);
    B.mat(IRON);
    [0.055, 0.25, 0.70, 0.895].forEach(function (y, k) {
      var w = k === 0 || k === 3 ? 0.026 : 0.021;
      B.lathe([[R(y - w) + 0.002, y - w], [R(y - w) + 0.008, y - w], [R(y + w) + 0.008, y + w], [R(y + w) + 0.001, y + w]], 22, { r: function (a) { return 1 + 0.006 * Math.sin(a * 3 + k * 2); }, tint: function (i) { return i === 1 ? 1 : 1.9; } });
    });
    return B.finish({ ground: true, paint: function (x, y, z, nx, ny, nz, c) {
      var n = noise(x * 9, y * 1.5, z * 9);
      if (y > 0.3 && y < 0.9 && n > 0.35 && x > 0) return mixc(c, DRIED, smooth(0.35, 0.6, n) * 0.8);
    } });
  };

  api.crate = function () {
    var B = new Builder(103).mat(WOOD), S = 0.8, h = S / 2, i, side;
    for (side = 0; side < 4; side++) {
      B.at(RY(side * PI / 2), function () {
        for (i = 0; i < 4; i++) {
          var y = 0.1 + i * 0.197, broken = side === 0 && i === 2;
          if (broken) {
            B.beam([-h + 0.05, y, h - 0.045], [-0.1, y - 0.01, h - 0.045], 0.018, 0.182, { b: 0, jag1: 0.16, up: [0, 1, 0] });
            B.beam([h - 0.05, y + 0.012, h - 0.045], [0.2, y, h - 0.04], 0.018, 0.18, { b: 0, jag1: 0.12, up: [0, 1, 0] });
          } else B.beam([-h + 0.05, y, h - 0.045], [h - 0.05, y + B.rnd(-0.004, 0.004), h - 0.045], 0.018, 0.182 + B.rnd(-0.008, 0.004), { b: 0, up: [0, 1, 0], seg: 2, warp: 0.004 });
        }
        // corner post and the diagonal brace
        B.beam([h - 0.035, 0, h - 0.035], [h - 0.035, S, h - 0.035], 0.07, 0.07, { b: 0.008, flat: true, warp: 0.003 });
        if (side !== 0) B.beam([-h + 0.07, 0.12, h - 0.022], [h - 0.07, S - 0.12, h - 0.022], 0.026, 0.085, { b: 0, up: [0, 1, 0] });
        B.beam([-h + 0.07, 0.04, h - 0.02], [h - 0.07, 0.04, h - 0.02], 0.034, 0.08, { b: 0.007, flat: true, up: [0, 1, 0] });
        B.beam([-h + 0.07, S - 0.045, h - 0.02], [h - 0.07, S - 0.045, h - 0.02], 0.034, 0.08, { b: 0.007, flat: true, up: [0, 1, 0] });
        [-1, 1].forEach(function (s) { nail(B, X(MT(s * (h - 0.11), S - 0.045, h - 0.003), RX(PI / 2)), 0.011); });
      });
    }
    for (i = 0; i < 5; i++) B.beam([-h + 0.01, S - 0.012 + i * 0.0015, -0.3 + i * 0.15], [h - 0.01, S - 0.012, -0.3 + i * 0.15 + B.rnd(-0.006, 0.006)], 0.143, 0.02, { b: 0, seg: 2, cut: i === 2 ? 1 : 0, cutTop: true, warp: 0.004 });
    return B.finish({ ground: true });
  };

  api.table = function () {
    var B = new Builder(107).mat(WOOD), i, s;
    for (i = 0; i < 5; i++) {
      var z = -0.38 + i * 0.19;
      B.beam([-1.4 + B.rnd(0, 0.03), 0.768 + B.rnd(-0.003, 0.003), z], [1.4 - B.rnd(0, 0.03), 0.768, z + B.rnd(-0.004, 0.004)], 0.183, 0.056, { seg: 5, cut: 2, cutTop: true, b: 0.008, warp: 0.006, sag: 0.008 });
    }
    for (s = -1; s <= 1; s += 2) {
      B.beam([s * 1.02, 0.715, -0.44], [s * 1.02, 0.715, 0.44], 0.11, 0.055, { b: 0.01, seg: 2 });
      B.beam([s * 1.02, 0.045, -0.4], [s * 1.02, 0.045, 0.4], 0.12, 0.09, { b: 0.016, seg: 2 });
      B.beam([s * 1.02, 0.07, -0.33], [s * 1.02, 0.7, -0.2], 0.085, 0.095, { b: 0.014, seg: 3 });
      B.beam([s * 1.02, 0.07, 0.33], [s * 1.02, 0.7, 0.2], 0.085, 0.095, { b: 0.014, seg: 3 });
      B.beam([s * 1.02, 0.36, -0.27], [s * 1.02, 0.36, 0.27], 0.05, 0.1, { b: 0.01 });
      // wedge through the stretcher's tenon
      B.beam([s * 1.1, 0.28, 0], [s * 1.1, 0.46, 0.004], 0.022, 0.034, { b: 0.004 });
      for (i = 0; i < 5; i++) nail(B, MT(s * 1.02 + B.rnd(-0.02, 0.02), 0.797, -0.38 + i * 0.19 + B.rnd(-0.03, 0.03)), 0.014);
    }
    B.beam([-1.16, 0.36, 0], [1.16, 0.36, 0], 0.05, 0.11, { b: 0.01, seg: 4, cut: 1, up: [0, 1, 0] });
    // a knife left standing in the wood, and a dented plate
    B.at(X(MT(0.34, 0.79, 0.18), RZ(0.22), RX(0.15)), function () {
      B.mat(IRON, 2); B.loft([[-0.011, 0, 0, 0, 0, 0.0025, 0.011, 0, 0, 0, 0, -0.0025].slice(), [-0.013, 0.13, 0, 0, 0.13, 0.003, 0.013, 0.13, 0, 0, 0.13, -0.003]].map(function (r) { var q = []; for (var i = 9; i >= 0; i -= 3) q.push(r[i], r[i + 1], r[i + 2]); return q.slice(); }), { tint: function (i, j) { return j & 1 ? 1.4 : 0.8; } });
      B.mat(IRON); B.box(0, 0.134, 0, 0.05, 0.01, 0.014, { b: 0 }); B.mat(DARKWOOD); B.lathe([[0.011, 0.14], [0.014, 0.18], [0.011, 0.215], [0.016, 0.24], [0, 0.248]], 8);
    });
    B.mat(mat([0.06, 0.056, 0.05], { v: 0.3, f: 20, w: 1.8 }));
    B.at(X(MT(-0.35, 0.797, 0.12), RZ(0.01)), function () { B.lathe([[0.07, 0], [0.1, 0.01], [0.135, 0.02], [0.137, 0.024], [0.1, 0.017], [0.07, 0.008], [0, 0.008]], 18, { tint: function (i) { return i === 2 ? 2 : 1; } }); });
    return B.finish({ ground: true, paint: function (x, y, z, nx, ny, nz, c) {
      if (y < 0.78 || ny < 0.5) return;
      var d = Math.hypot((x - 0.3) * 0.8, z - 0.12) + 0.11 * noise(x * 7, 1, z * 7), e = Math.hypot(x + 0.9, (z + 0.15) * 1.3) + 0.1 * noise(x * 8, 4, z * 8);
      return mixc(mixc(c, DRIED, 0.9 * smooth(0.34, 0.22, d)), [0.018, 0.013, 0.01], 0.7 * smooth(0.24, 0.12, e));
    } });
  };

  api.bench = function () {
    var B = new Builder(109).mat(WOOD), s;
    B.beam([-1.2, 0.423, 0.075], [1.2, 0.423, 0.072], 0.142, 0.052, { seg: 5, cut: 2, cutTop: true, b: 0.008, warp: 0.006, sag: 0.012 });
    B.beam([-1.19, 0.42, -0.076], [1.185, 0.424, -0.075], 0.142, 0.05, { seg: 5, cut: 2, cutTop: true, b: 0.008, warp: 0.006, sag: 0.008 });
    for (s = -1; s <= 1; s += 2) {
      // plank leg with a pointed cut-out for feet
      B.at(X(MT(s * 0.86 - 0.025, 0, 0), RZ(-s * 0.07), RY(PI / 2)), function () {
        B.extrude(sym([[0, 0.17], [0.045, 0.1], [0.07, 0], [0.17, 0], [0.145, 0.08], [0.118, 0.2], [0.13, 0.4]]).slice(), 0, 0.05, 0.007, { back: true });
      });
      nail(B, MT(s * 0.87, 0.45, 0.08), 0.012); nail(B, MT(s * 0.86, 0.45, -0.07), 0.012);
    }
    B.beam([-0.96, 0.25, 0], [0.96, 0.25, 0], 0.035, 0.085, { seg: 3, b: 0.008, up: [0, 1, 0] });
    return B.finish({ ground: true });
  };

  api.pew = function () {
    var B = new Builder(113).mat(DARKWOOD, 1.15), s, i;
    // carved ends: a pointed poppy head over a scrolled arm, blind tracery on the side
    var end = [[0.43, 0], [0.43, 0.075], [0.395, 0.1], [0.405, 0.36], [0.44, 0.43], [0.45, 0.5], [0.41, 0.545], [0.34, 0.53], [0.27, 0.56], [0.2, 0.68], [0.175, 0.84], [0.165, 0.92], [0.195, 0.95], [0.165, 0.975], [0.2, 1.04], [0.165, 1.1], [0.135, 1.12], [0.11, 1.19], [0.085, 1.12], [0.055, 1.1], [0.02, 1.04], [0.055, 0.975], [0.025, 0.95], [0.055, 0.92], [0.04, 0.8], [0.02, 0.1], [0.0, 0.075], [0.0, 0]];
    for (s = -1; s <= 1; s += 2) {
      B.at(X(MT(s * 1.17, 0, 0.0), s > 0 ? RY(PI / 2) : RY(-PI / 2)), function () {
        var out = end.map(function (p) { return [s > 0 ? -p[0] : p[0], p[1]]; });
        if (area2(out) < 0) out.reverse();
        B.extrude(out, -0.03, 0.03, 0.008, { back: true });
        var x = function (a) { return s > 0 ? -a : a; };
        B.rib(arch(Math.min(x(0.08), x(0.35)), Math.max(x(0.08), x(0.35)), 0.2, 1, 4, inXY(0.029)), 0.022, 0.014, [0, 0, 1]);
        B.rib([[x(0.08), 0.12, 0.029], [x(0.08), 0.2, 0.029]], 0.022, 0.014, [0, 0, 1]); B.rib([[x(0.35), 0.12, 0.029], [x(0.35), 0.2, 0.029]], 0.022, 0.014, [0, 0, 1]);
        B.rib(ringXY(x(0.215), 0.28, 0.058, 0.029, 8, 4, 0.25), 0.014, 0.012, [0, 0, 1], { loop: true });
        B.rib(ringXY(x(0.11), 1.035, 0.04, 0.029, 7), 0.014, 0.012, [0, 0, 1], { loop: true });
      });
    }
    B.beam([-1.15, 0.43, 0.305], [1.15, 0.43, 0.305], 0.17, 0.034, { seg: 3, cut: 1, cutTop: true, b: 0.007, sag: 0.008 });
    B.beam([-1.15, 0.43, 0.135], [1.15, 0.432, 0.135], 0.165, 0.032, { seg: 3, cut: 1, cutTop: true, b: 0.007, sag: 0.006 });
    for (i = 0; i < 3; i++) if (i !== 1) B.beam([-1.15, 0.53 + i * 0.145, 0.07 - i * 0.012], [1.15, 0.53 + i * 0.145, 0.07 - i * 0.012], 0.024, 0.14, { seg: 3, b: 0.005, up: [0, 1, 0] });
    B.beam([-1.15, 0.675, 0.058], [0.1, 0.675, 0.058], 0.024, 0.14, { seg: 2, b: 0.005, up: [0, 1, 0], jag1: 0.17 });
    B.beam([0.52, 0.675, 0.058], [1.15, 0.675, 0.058], 0.024, 0.14, { b: 0.005, up: [0, 1, 0], jag0: 0.14 });
    B.beam([-1.15, 0.92, 0.05], [1.15, 0.92, 0.05], 0.06, 0.045, { seg: 3, b: 0.012 });
    B.beam([-1.15, 0.08, 0.2], [1.15, 0.08, 0.2], 0.04, 0.09, { b: 0.008, up: [0, 1, 0] });
    B.beam([-1.15, 0.33, 0.33], [1.15, 0.33, 0.33], 0.025, 0.16, { seg: 2, b: 0.005, up: [0, 1, 0] });
    return B.finish({ ground: true });
  };
  function area2(p) { var s = 0; for (var i = 0; i < p.length; i++) { var q = p[(i + 1) % p.length]; s += p[i][0] * q[1] - q[0] * p[i][1]; } return s; }

  // coffin: long side along x, head at -x
  api.coffin = function () {
    var B = new Builder(127).mat(WOOD, 0.85), i, H = 0.4;
    var O = [[-1.04, 0.19], [-0.52, 0.335], [1.04, 0.175], [1.04, -0.175], [-0.52, -0.335], [-1.04, -0.19]];
    // six sides of two boards each, a floor, dark inside
    for (i = 0; i < 6; i++) {
      var a = O[i], b = O[(i + 1) % 6], long = i === 0 || i === 1 || i === 3 || i === 4, seg = long ? 3 : 1;
      var n = norm([b[1] - a[1], 0, -(b[0] - a[0])]), q = 0.011;
      for (var k = 0; k < 2; k++) {
        B.beam([a[0] - n[0] * q, 0.03 + H * (k + 0.5) / 2, a[1] - n[2] * q], [b[0] - n[0] * q, 0.03 + H * (k + 0.5) / 2, b[1] - n[2] * q], 0.026, H / 2 - 0.004, { b: 0.005, seg: seg, flat: true, up: [0, 1, 0], warp: 0.003, jag1: i === 1 && k ? 0.05 : 0 });
      }
    }
    B.at(X(MT(0, 0.015, 0), UP), function () { B.extrude(O.map(function (p) { return [p[0] * 1.015, -p[1] * 1.05]; }), -0.015, 0.03, 0.008); });
    B.mat(LINEN, 0.45);
    // a rotted shroud spilling over the edge
    B.sheet(9, 13, function (u, v) {
      var t = v * 1.25, x = 0.1 - (u - 0.5) * (0.5 + 0.2 * v), w = Math.sin(u * 19 + v * 3) * 0.018 * (0.5 + v) + 0.02 * noise(u * 5, v * 5, 1);
      var e = 0.30, y, z;
      if (t < 0.45) { z = 0.02 + t / 0.45 * (e - 0.055); y = 0.15 + 0.06 * Math.sin(u * 9) * (1 - t) + 0.295 * smooth(0.12, 0.45, t) + w; }
      else if (t < 0.58) { z = e - 0.035 + (t - 0.45) / 0.13 * 0.065; y = 0.458 + Math.sin((t - 0.45) / 0.13 * PI) * 0.008; }
      else { z = e + 0.032 + (t - 0.58) * 0.06 + w * 0.8; y = 0.452 - (t - 0.58) * (0.4 + 0.18 * noise(u * 7, 2, 2)); }
      return [x, y, z];
    }, function (u, v, c) { return mixc(c, DRIED, 0.8 * smooth(0.1, 0.5, noise(u * 4, v * 3, 8))); });
    // the lid lies askew: three boards cut to the coffin's shape, two battens and an iron cross
    B.mat(WOOD, 1);
    B.at(X(MT(-0.04, 0.462, -0.12), RY(0.2), RX(-0.1), RZ(0.012)), function () {
      var L = O.map(function (p) { return [p[0] * 1.02, p[1] * 1.04]; });
      var edge = function (x) { x = Math.abs(x) < 1.061 ? x : 1.06 * (x < 0 ? -1 : 1); return x < -0.53 ? lerp(0.198, 0.348, (x + 1.061) / 0.531) : lerp(0.348, 0.182, (x + 0.53) / 1.591); };
      [[-1, -0.105], [-0.1, 0.1], [0.105, 1]].forEach(function (s, k) {
        var pts = [], xs = [-1.061, -0.53, 0, 0.55, 1.061], j;
        for (j = 0; j < xs.length; j++) pts.push([xs[j] + (k === 1 && j === 4 ? -0.02 : 0), s[0] === -1 ? -edge(xs[j]) : s[0]]);
        for (j = xs.length - 1; j >= 0; j--) pts.push([xs[j], s[1] === 1 ? edge(xs[j]) : s[1]]);
        B.tone = [0.95, 1.2, 0.8][k];
        var f = B.count();
        B.at(UP, function () { B.extrude(pts, -0.004, 0.026, 0.006, { back: true }); });
        B.rough(f, 0.006, 4);
      });
      B.tone = 0.9;
      B.beam([-0.72, 0.034, -0.27], [-0.72, 0.034, 0.27], 0.07, 0.022, { b: 0.005, seg: 2 });
      B.beam([0.68, 0.034, -0.2], [0.68, 0.034, 0.2], 0.07, 0.022, { b: 0.005, seg: 2 });
      B.mat(IRON);
      B.beam([-0.5, 0.032, 0], [0.42, 0.032, 0], 0.045, 0.014, { b: 0.004, seg: 2, warp: 0.002 });
      B.beam([-0.2, 0.034, -0.17], [-0.2, 0.034, 0.17], 0.045, 0.014, { b: 0.004, warp: 0.002 });
      [[-0.5, 0], [0.42, 0], [-0.2, 0.17], [-0.2, -0.17]].forEach(function (p) { B.at(MT(p[0], 0.026, p[1]), function () { B.lathe([[0.04, 0], [0.036, 0.013], [0, 0.017]], 8, { tint: function (i) { return i ? 1.2 : 1.9; } }); }); });
      [-0.72, 0.68].forEach(function (x) { for (var j = -1; j <= 1; j++) nail(B, MT(x + 0.01 * j, 0.046, j * (x < 0 ? 0.21 : 0.15)), 0.012); });
    });
    B.mat(IRON);
    [-0.35, 0.45].forEach(function (x) {
      // carrying handles on the near side
      B.at(X(MT(x, 0.24, lerp(0.335, 0.175, (x + 0.52) / 1.56) + 0.006), RY(0.1)), function () {
        var r = []; for (var j = 0; j <= 8; j++) { var t = PI + j / 8 * PI; r.push([Math.cos(t) * 0.065, Math.sin(t) * 0.05, 0.02]); }
        B.tube(r, circ(5, 0.008)); B.rivet(-0.065, 0, 0.004, 0.018); B.rivet(0.065, 0, 0.004, 0.018);
      });
    });
    return B.finish({ ground: true, paint: function (x, y, z, nx, ny, nz, c) { if (y < 0.12) return mixc(c, [0.025, 0.022, 0.016], 0.6 * smooth(0.12, 0, y + 0.05 * noise(x * 6, y * 6, z * 6))); } });
  };

  // gothic throne: back at z 0, facing +z, 2.6 m
  api.throne = function () {
    var B = new Builder(131).mat(DARKWOOD), s, i, W = 0.42;
    // step and seat box
    B.frame(1.06, 0.86, [[0, 0], [0.02, 0.0], [0.02, 0.05], [0, 0.07], [-0.02, 0.1]], { nx: 4, nz: 3, cap1: true, tint: function (i) { return i === 2 ? 1.7 : 1; } });
    var moved = B.count(); for (i = 0; i < moved; i++) B.P[i * 3 + 2] += 0.45;
    B.at(MT(0, 0, 0.4), function () {
      B.frame(0.86, 0.6, [[0.02, 0.1], [0.02, 0.15], [0, 0.165], [0, 0.4], [0.025, 0.42], [0.03, 0.455], [0.01, 0.465]], { nx: 3, nz: 2, cap1: true, tint: function (i) { return i === 1 || i === 4 ? 1.8 : 1; } });
      // blind arches across the seat front
      for (i = 0; i < 4; i++) {
        var x = -0.4 + i * 0.2;
        B.rib([[x + 0.015, 0.175, 0.3]].concat(arch(x + 0.015, x + 0.185, 0.27, 0.95, 3, inXY(0.3)), [[x + 0.185, 0.175, 0.3]]), 0.022, 0.018, [0, 0, 1]);
        B.rib(ringXY(x + 0.1, 0.285, 0.036, 0.3, 8, 4, 0.2), 0.012, 0.012, [0, 0, 1], { loop: true });
      }
    });
    // back panel and its arch
    var A = function (a, b, y, k, n, z) { return arch(a, b, y, k, n, inXY(z)); }, top = 1.78, rise = archRise(W * 2, 1.0);
    var panel = [[-W, 0.45], [W, 0.45], [W, top]]; A(-W, W, top, 1.0, 6, 0).reverse().forEach(function (p, j, l) { if (j && j < l.length - 1) panel.push([p[0], p[1]]); }); panel.push([-W, top]);
    B.mat(DARKWOOD, 0.62); B.extrude(panel, 0.0, 0.06, 0.004); B.mat(DARKWOOD);
    // red leather on the back, worn through, buttoned
    B.mat(VELVET);
    B.sheet(8, 12, function (u, v) {
      var x = (u - 0.5) * 0.62, y = 0.6 + v * 0.86, e = Math.min(u, 1 - u, v * 1.6, (1 - v) * 1.6) * 8;
      return [x, y, 0.062 + 0.042 * Math.min(1, Math.sqrt(Math.max(e, 0))) - 0.012 * Math.abs(Math.sin(u * 4 * PI) * Math.sin(v * 5 * PI)) + 0.004 * noise(x * 14, y * 14, 2)];
    }, function (u, v, c) {
      var worn = smooth(0.1, 0.5, noise(u * 5, v * 6, 4) + 0.35 - Math.abs(u - 0.5) - Math.abs(v - 0.45) * 0.6), e = Math.min(u, 1 - u, v, 1 - v);
      return mixc(mixc(c, [0.055, 0.03, 0.02], worn * 0.8), [0.015, 0.002, 0.003], smooth(0.1, 0, e) * 0.8);
    });
    // seat cushion
    B.sheet(10, 8, function (u, v) {
      var x = (u - 0.5) * 0.78, z = 0.68 - v * 0.56, e = Math.min(u, 1 - u, v, 1 - v) * 9, m = Math.exp(-((u - 0.5) * (u - 0.5) * 9 + (v - 0.45) * (v - 0.45) * 9));
      return [x, 0.455 + 0.085 * Math.min(1, Math.sqrt(Math.max(e, 0))) - 0.035 * m + 0.006 * noise(x * 10, 1, z * 10), z];
    }, function (u, v, c) { return mixc(c, [0.058, 0.03, 0.022], 0.85 * smooth(0.25, 0.8, Math.exp(-((u - 0.5) * (u - 0.5) * 12 + (v - 0.4) * (v - 0.4) * 12)) + 0.35 * noise(u * 8, v * 8, 1))); });
    B.mat(BRASS);
    for (i = 0; i < 9; i++) { [[-0.325], [0.325]].forEach(function (q) { B.rivet(q[0], 0.62 + i * 0.103, 0.064, 0.011); }); }
    for (i = 0; i < 7; i++) B.rivet(-0.36 + i * 0.12, 0.474, 0.705, 0.011);
    B.mat(DARKWOOD);
    // posts with pinnacles
    for (s = -1; s <= 1; s += 2) {
      B.at(MT(s * (W + 0.035), 0, 0.05), function () {
        B.frame(0.085, 0.085, [[0.012, 0.08], [0.012, 0.16], [0, 0.18], [0, 0.9], [0.01, 0.915], [0.01, 0.945], [0, 0.96], [0, 1.78], [0.018, 1.81], [0.018, 1.85], [-0.002, 1.87], [-0.006, 2.02], [0.008, 2.035], [0.008, 2.05], [-0.012, 2.06], [-0.0405, 2.36]], { c: 0.014, tint: function (i) { return i === 8 || i === 4 || i === 12 || i === 1 ? 2 : 1; } });
        for (var k = 0; k < 4; k++) B.at(RY(k * PI / 2 + PI / 4), function () { for (var j = 0; j < 3; j++) { var y = 2.1 + j * 0.075, r = 0.038 - j * 0.011; B.tube([[0, y, r], [0, y + 0.022, r + 0.024], [0, y + 0.004, r + 0.032]], rect(0.016, 0.014), { point: true }); } });
        B.at(MT(0, 2.36, 0), function () { B.lathe([[0.008, -0.02], [0.024, 0.004], [0.008, 0.024], [0, 0.05]], 8); });
      });
      // front legs, arm with a rolled end, side panel
      B.at(MT(s * (W + 0.02), 0, 0.68), function () { B.frame(0.075, 0.075, [[0.012, 0.08], [0.012, 0.15], [0, 0.17], [0, 0.4], [0.012, 0.42], [0.012, 0.46], [0, 0.48], [-0.008, 0.72]], { c: 0.012, tint: function (i) { return i === 4 || i === 1 ? 1.9 : 1; } }); });
      B.tube(curve([[s * (W + 0.02), 0.8, 0.06], [s * (W + 0.02), 0.765, 0.3], [s * (W + 0.025), 0.745, 0.55], [s * (W + 0.03), 0.765, 0.74]], 7), rect(0.095, 0.05, 0.014), { up: [0, 1, 0], tint: function (i, j) { return j & 1 ? 1.9 : 1.1; } });
      B.at(X(MT(s * (W + 0.03) - 0.055, 0.742, 0.755), RZ(-PI / 2)), function () { B.lathe([[0, -0.006], [0.03, -0.004], [0.05, 0.005], [0.05, 0.105], [0.03, 0.114], [0, 0.116]], 12, { tint: function (i) { return i === 1 || i === 3 ? 2 : 1.1; } }); });
      B.at(X(MT(s * (W + 0.02), 0, 0), RY(s * PI / 2)), function () {
        var sg = -s;
        for (var k = 0; k < 3; k++) {
          var a = sg * (0.12 + k * 0.17), b = sg * (0.28 + k * 0.17), lo = Math.min(a, b), hi = Math.max(a, b);
          B.rib([[lo, 0.47, 0]].concat(arch(lo, hi, 0.6, 1, 3, inXY(0)), [[hi, 0.47, 0]]), 0.024, 0.02, [0, 0, 1]);
          B.rib([[lo, 0.47, 0]].concat(arch(lo, hi, 0.6, 1, 3, inXY(0)), [[hi, 0.47, 0]]).reverse(), 0.024, 0.02, [0, 0, -1]);
        }
      });
    }
    // the pointed gable: thick outer rib, two lancets, a rose, crockets climbing to a cross-flower
    B.rib([[-W, 1.5, 0.05]].concat(A(-W, W, top, 1.0, 8, 0.05), [[W, 1.5, 0.05]]), 0.085, 0.055, [0, 0, 1]);
    B.rib([[-W + 0.05, 1.5, 0.055]].concat(A(-W + 0.05, W - 0.05, top, 1.0, 8, 0.055), [[W - 0.05, 1.5, 0.055]]), 0.03, 0.035, [0, 0, 1]);
    B.rib([[-0.4, 1.51, 0.058], [0.4, 1.51, 0.058]], 0.05, 0.045, [0, 0, 1]);
    for (s = -1; s <= 1; s += 2) {
      var x0 = s < 0 ? -0.355 : 0.015;
      B.rib([[x0, 1.53, 0.06]].concat(A(x0, x0 + 0.34, 1.72, 0.95, 5, 0.06), [[x0 + 0.34, 1.53, 0.06]]), 0.032, 0.036, [0, 0, 1]);
      B.rib(arch(x0 + 0.04, x0 + 0.165, 1.7, 0.8, 3, inXY(0.06)), 0.018, 0.024, [0, 0, 1]); B.rib(arch(x0 + 0.175, x0 + 0.3, 1.7, 0.8, 3, inXY(0.06)), 0.018, 0.024, [0, 0, 1]);
      B.rib([[x0 + 0.17, 1.53, 0.06], [x0 + 0.17, 1.72, 0.06]], 0.02, 0.026, [0, 0, 1]);
      B.rib(ringXY(x0 + 0.17, 1.855, 0.058, 0.06, 12, 3, 0.3), 0.018, 0.024, [0, 0, 1], { loop: true });
    }
    B.rib(ringXY(0, 2.12, 0.125, 0.06, 18), 0.034, 0.036, [0, 0, 1], { loop: true });
    B.rib(ringXY(0, 2.12, 0.084, 0.06, 20, 5, 0.34), 0.02, 0.026, [0, 0, 1], { loop: true });
    B.at(X(MT(0, 2.12, 0.062), RX(PI / 2)), function () { B.mat(VELVET, 1.5); B.lathe([[0.032, 0], [0.024, 0.02], [0, 0.03]], 8, { tint: function (i) { return i ? 1.8 : 1; } }); B.mat(DARKWOOD); });
    var gable = A(-W - 0.02, W + 0.02, top, 1.0, 14, 0.04);
    gable.forEach(function (p, j) {
      if (j < 2 || j > gable.length - 3 || j === 14 || (j & 1)) return;
      var d = p[0] < 0 ? -1 : 1;
      B.tube([[p[0], p[1], 0.04], [p[0] + d * 0.045, p[1] + 0.02, 0.045], [p[0] + d * 0.062, p[1] + 0.055, 0.045], [p[0] + d * 0.04, p[1] + 0.07, 0.045]], rect(0.03, 0.026), { point: true, tint: function (i) { return i > 1 ? 1.9 : 1.1; } });
    });
    var ap = top + rise;
    B.tube([[0, ap - 0.02, 0.04], [0, 2.6, 0.04]], circ(6, 0.02), { r: function (t) { return 1 - t * 0.5; }, cap0: false });
    for (i = 0; i < 4; i++) B.at(X(MT(0, 2.545, 0.04), RY(i * PI / 2)), function () { B.tube([[0, 0, 0.008], [0, 0.006, 0.04], [0, 0.03, 0.058]], rect(0.022, 0.018), { point: true, tint: function () { return 1.5; } }); });
    return B.finish({ ground: true, wall: true });
  };

  // bookshelf: back at z 0, 2.0 x 2.6 x 0.45
  api.bookshelf = function () {
    var B = new Builder(137).mat(DARKWOOD, 1.1), i, k, s, D = 0.4;
    for (s = -1; s <= 1; s += 2) {
      B.beam([s * 0.96, 0, D / 2 + 0.01], [s * 0.96, 2.36, D / 2 + 0.01], 0.05, D, { seg: 4, b: 0.008, cut: 2, warp: 0.005 });
      B.at(MT(s * 0.955, 0, D), function () { B.frame(0.06, 0.04, [[0.012, 0], [0.012, 0.12], [0, 0.14], [0, 2.16], [0.012, 2.18], [0.012, 2.24]], { c: 0.01, tint: function (i) { return i === 3 || i === 1 ? 1.8 : 1; } }); });
    }
    for (i = 0; i < 6; i++) { if (i === 3) continue; B.beam([-0.78 + i * 0.312, 0.1, 0.012], [-0.78 + i * 0.312 + B.rnd(-0.01, 0.01), 2.32, 0.012], 0.3, 0.02, { b: 0, seg: 2, flat: true }); }
    B.beam([0.156, 0.1, 0.012], [0.15, 1.25, 0.012], 0.3, 0.02, { b: 0, flat: true, jag1: 0.3 });
    B.beam([-1, 0.06, D / 2 + 0.015], [1, 0.06, D / 2 + 0.015], D, 0.11, { seg: 2, b: 0.012 });
    // cornice with a row of pointed cresting
    B.at(MT(0, 0, 0.215), function () { B.frame(1.92, 0.36, [[0, 2.24], [0.0, 2.28], [0.03, 2.31], [0.03, 2.335], [0.045, 2.36], [0.045, 2.385], [0.0, 2.39]], { nx: 4, cap1: true, tint: function (i) { return i === 2 || i === 4 ? 1.8 : 1; } }); });
    for (i = 0; i < 7; i++) {
      if (i === 5) continue;
      var x = -0.9 + i * 0.26, h = i === 3 ? 0.2 : 0.14;
      B.rib([[x, 2.385, 0.4], [x, 2.385 + h * 0.15, 0.4]].concat(arch(x, x + 0.24, 2.385 + h * 0.15, i === 3 ? 0.9 : 0.62, 4, inXY(0.4)), [[x + 0.24, 2.385, 0.4]]), 0.028, 0.024, [0, 0, 1]);
      B.rib([[x + 0.24, 2.385, 0.4]].concat(arch(x, x + 0.24, 2.385 + h * 0.15, i === 3 ? 0.9 : 0.62, 4, inXY(0.4)).reverse(), [[x, 2.385, 0.4]]), 0.028, 0.02, [0, 0, -1]);
      if (i === 3) B.rib(ringXY(x + 0.12, 2.5, 0.045, 0.4, 10, 4, 0.25), 0.014, 0.02, [0, 0, 1], { loop: true });
    }
    var shelf = [0.115, 0.56, 1.0, 1.44, 1.87], broken = 3, leather = [[0.06, 0.022, 0.013], [0.035, 0.012, 0.01], [0.022, 0.026, 0.016], [0.05, 0.035, 0.018], [0.02, 0.017, 0.02], [0.075, 0.05, 0.027], [0.055, 0.006, 0.007]];
    shelf.forEach(function (y, k) {
      if (!k) return;
      if (k === broken) { B.beam([-0.94, y, D / 2 + 0.01], [0.22, y - 0.015, D / 2 + 0.01], D - 0.03, 0.034, { seg: 3, b: 0.006, jag1: 0.12 }); B.beam([0.94, y, D / 2 + 0.01], [0.36, y - 0.3, D / 2 + 0.03], D - 0.03, 0.034, { seg: 2, b: 0.006, jag1: 0.1 }); }
      else B.beam([-0.94, y, D / 2 + 0.01], [0.94, y, D / 2 + 0.01], D - 0.03, 0.034, { seg: 4, b: 0.006, sag: 0.016, cut: 1, cutTop: true });
    });
    // a book standing on its foot, spine to the front; m places it
    function book(m, w, h, d, c, bands) {
      B.at(m, function () {
        B.mat(mat(c, { v: 0.4, f: 22, w: 1.9, k: 50 }), B.rnd(0.75, 1.25));
        var foot = [w / 2, -d, w / 2, -0.012, w * 0.28, 0, -w * 0.28, 0, -w / 2, -0.012, -w / 2, -d], rings = [0, h].map(function (y) { var r = []; for (var j = 0; j < 12; j += 2) r.push(foot[j], y, foot[j + 1]); return r.reverse().reduce(function (a, _, q, l) { if (q % 3 === 2) a.push(l[q], l[q - 1], l[q - 2]); return a; }, []); });
        B.loft(rings, { tint: function (i, j) { return j === 1 || j === 3 ? 1.6 : j === 5 ? 0.6 : 1; } });
        // pages, set in a little
        B.mat(mat([0.15, 0.125, 0.08], { v: 0.3, f: 40, w: 1 }));
        var pw = w / 2 - 0.004;
        B.sheet(1, 1, function (u, v) { return [-pw + u * pw * 2, h - 0.004, -0.014 - v * (d - 0.02)]; });
        if (bands) { B.mat(mat(c, { v: 0.3, f: 20, w: 1 }), 1.7); [0.2, 0.75].forEach(function (t) { B.sheet(2, 1, function (u, v) { return [(u - 0.5) * w * 0.9, h * t + v * 0.012, 0.004 - Math.pow((u - 0.5) * 2, 2) * 0.01]; }); }); }
      });
    }
    shelf.forEach(function (y0, k) {
      var y = y0 + (k ? 0.017 : 0.0), x = -0.91, end = k === broken ? 0.02 : 0.9, room = 0.36;
      while (x < end) {
        var w = B.rnd(0.032, 0.078), h = B.rnd(0.21, room - 0.02), d = B.rnd(0.18, 0.27), c = leather[Math.floor(B.R() * 7)], r = B.R();
        if (x + w > end) break;
        if (r < 0.15) { x += B.rnd(0.12, 0.34); continue; }
        var yy = y - (k ? 0.016 * 4 * (x + 0.94) / 1.88 * (1 - (x + 0.94) / 1.88) : 0);
        if (r < 0.28) { var l = B.rnd(0.18, 0.34); if (x + w + h * Math.sin(l) > end) { x += 0.1; continue; } book(X(MT(x + w / 2 + h * Math.sin(l), yy, 0.36), RZ(l), MT(0, 0.004, 0)), w, h, d, c, r < 0.22); x += w + h * Math.sin(l) + 0.02; continue; }
        if (r < 0.36 && x + 0.3 < end) { for (var q = 0, yt = yy; q < 3; q++) { var t = B.rnd(0.04, 0.06); book(X(MT(x + 0.3, yt + t / 2, 0.35), RY(B.rnd(-0.2, 0.2)), RZ(PI / 2)), t, B.rnd(0.24, 0.28), 0.2, leather[Math.floor(B.R() * 7)], true); yt += t; } x += 0.33; continue; }
        book(X(MT(x + w / 2, yy, 0.36 + B.rnd(-0.035, 0.015)), RZ(B.rnd(-0.015, 0.015))), w, h, d, c, B.R() < 0.4);
        x += w + 0.003;
      }
    });
    // books that slid down the broken shelf
    book(X(MT(0.52, 1.215, 0.36), RZ(0.95)), 0.06, 0.26, 0.22, leather[0], true);
    book(X(MT(0.75, 1.02, 0.4), RY(0.5), RZ(PI / 2 + 0.05)), 0.05, 0.27, 0.2, leather[3], true);
    return B.finish({ ground: true, wall: true, ao: 0.9 });
  };

  // ---- weapons, shared by the rack
  function sword(B, L, bloody) {
    // point down at the origin, blade up y
    var st = [[0, 0.002], [0.06, 0.018], [L * 0.5, 0.024], [L, 0.028]], f = B.count();
    B.mat(IRON, 2.1);
    B.loft(st.map(function (s) { var w = s[1], d = 0.0055; return [w, s[0], 0, w * 0.25, s[0], -d * 0.5, -w * 0.25, s[0], -d * 0.5, -w, s[0], 0, -w * 0.25, s[0], d * 0.5, w * 0.25, s[0], d * 0.5].slice(); }), { tint: function (i, j) { return j === 1 || j === 4 ? 0.62 : 1.15; } });
    if (bloody) B.tintFrom(f, function (x, y, z, c) { return mixc(c, BLOOD, 0.8 * smooth(0, 0.3, noise(x * 10, y * 5, 3) + 0.2)); });
    B.mat(IRON, 1.2);
    B.tube(curve([[-0.1, L - 0.018, 0], [-0.05, L + 0.006, 0], [0.05, L + 0.006, 0], [0.1, L - 0.018, 0]], 4), rect(0.018, 0.02), { tint: function () { return 1.3; } });
    B.mat(DARKWOOD); B.at(MT(0, L + 0.01, 0), function () { B.lathe([[0.012, 0], [0.0155, 0.05], [0.012, 0.13]], 7, { tint: function (i) { return i ? 1.4 : 0.9; } }); });
    B.mat(IRON, 1.2); B.at(MT(0, L + 0.14, 0), function () { B.lathe([[0.01, 0], [0.026, 0.014], [0.026, 0.026], [0, 0.044]], 8, { tint: function (i) { return i === 1 ? 2 : 1.1; } }); });
  }
  api.weaponRack = function () {
    var B = new Builder(139).mat(WOOD), s, i;
    for (s = -1; s <= 1; s += 2) {
      B.beam([s * 0.83, 0, 0.06], [s * 0.83, 1.62, 0.06], 0.09, 0.08, { seg: 3, b: 0.014, cut: 1 });
      B.beam([s * 0.83, 0.04, 0.03], [s * 0.83, 0.04, 0.42], 0.1, 0.08, { b: 0.015 });
    }
    B.beam([-0.9, 0.09, 0.3], [0.9, 0.09, 0.3], 0.13, 0.05, { seg: 3, b: 0.01, cut: 1, cutTop: true });
    [[0.74, 0.13], [1.4, 0.13]].forEach(function (r) {
      B.beam([-0.9, r[0], r[1]], [0.9, r[0], r[1] + 0.003], 0.07, 0.1, { seg: 4, b: 0.012, cut: 1, up: [0, 1, 0] });
      // pegs that hold the shafts
      for (i = 0; i < 8; i++) B.bar([-0.79 + i * 0.226, r[0] + 0.012, r[1] + 0.02], [-0.79 + i * 0.226, r[0] + 0.035, r[1] + 0.13], circ(6, 0.014), { tint: function () { return 1.2; } });
      [-0.83, 0.83].forEach(function (x) { B.rivet(x, r[0], r[1] + 0.034, 0.015); });
    });
    // spears, a halberd and an axe leaning in the rack
    function shaft(x, lean, H) { B.mat(WOOD, B.rnd(0.8, 1.2)); B.tube(curve([[x, 0.115, 0.31], [x + lean * 0.5, H * 0.5, 0.235], [x + lean, H, 0.175]], 4), circ(7, 0.0155), { r: function (t) { return 1.1 - 0.2 * t; } }); return X(MT(x + lean, H, 0.175), RZ(-lean / H), RX(-0.07)); }
    [[-0.68, 0.03, 1.9, 0], [-0.46, -0.02, 2.02, 1], [0.68, 0.02, 1.95, 2], [0.45, 0.02, 1.78, 3]].forEach(function (p) {
      var m = shaft(p[0], p[1], p[2]);
      B.mat(IRON, 1.5);
      B.at(m, function () {
        B.lathe([[0.019, -0.1], [0.017, 0.0], [0.011, 0.04]], 8, { tint: function (i) { return i ? 1.2 : 0.8; } });
        if (p[3] < 2) B.loft([[0.011, 0], [0.034, 0.07], [0.026, 0.16], [0.001, 0.3]].map(function (q) { return [q[0], q[1] + 0.02, 0, 0, q[1] + 0.02, -0.011 * (1 - q[1] * 2.5), -q[0], q[1] + 0.02, 0, 0, q[1] + 0.02, 0.011 * (1 - q[1] * 2.5)]; }), { tint: function (i, j) { return j & 1 ? 1.5 : 0.95; } });
        else {
          // axe blade, plus a spike for the halberd
          B.extrude([[0.012, -0.11], [0.06, -0.1], [0.13, -0.17], [0.165, -0.11], [0.175, -0.03], [0.16, 0.05], [0.12, 0.1], [0.06, 0.03], [0.012, 0.02]], 0, 0.007, 0.005, { back: true });
          B.tube([[-0.01, -0.04, 0.003], [-0.08, -0.035, 0.003], [-0.13, -0.07, 0.003]], rect(0.016, 0.034), { point: true, tint: function (i) { return i ? 1.6 : 1; } });
          if (p[3] === 2) B.tube([[0, 0.02, 0], [0, 0.12, 0], [0, 0.3, 0]], rect(0.02, 0.02), { point: true, r: function (t) { return 1 - t * 0.4; }, tint: function (i, j) { return j & 1 ? 1.5 : 1; } });
        }
      });
      if (p[3] === 0) { // rag tied under the head
        B.mat(mat([0.06, 0.006, 0.007], { v: 0.4, f: 25 }));
        B.at(X(m, MT(0, -0.13, 0)), function () { B.lathe([[0.017, -0.02], [0.027, 0], [0.018, 0.022]], 7); B.sheet(2, 4, function (u, v) { return [0.015 + u * 0.05 + v * 0.03, 0.01 - v * 0.24 - 0.03 * u, 0.02 + 0.016 * Math.sin(v * 7 + u * 2)]; }); });
      }
    });
    [[-0.22, 0.88, 0.06], [0.02, 0.95, -0.03], [0.235, 0.86, 0.03]].forEach(function (p, k) { B.at(X(MT(p[0], 0.117, 0.315), RX(-0.135), RZ(p[2])), function () { sword(B, p[1], k === 1); }); });
    // heater shield hung on the top rail
    B.at(X(MT(-0.02, 0.71, 0.36), RX(-0.2), RZ(0.07), RY(0.06)), function () {
      var w = function (v) { return 0.235 * (v > 0.55 ? 1 : Math.sqrt(Math.sin(v / 0.55 * PI / 2) * 0.999 + 0.0005)); };
      var P = function (u, v) { var x = (u * 2 - 1); return [x * w(v), -0.3 + v * 0.6, 0.075 - 0.07 * x * x - 0.02 * (v - 0.6) * (v - 0.6)]; };
      B.mat(mat([0.05, 0.007, 0.007], { v: 0.35, f: 12, c2: [0.045, 0.03, 0.019], f2: 7, q: 0.35, w: 1.4, k: 60 }));
      B.sheet(8, 11, P, function (u, v, c) { var x = Math.abs(u - 0.5); return x < 0.1 || Math.abs(v - 0.64) < 0.07 ? mixc(c, [0.12, 0.1, 0.07], 0.75) : c; });
      B.mat(WOOD, 0.6); B.sheet(4, 5, function (u, v) { var p = P(1 - u, v); p[2] -= 0.014; return p; });
      B.mat(IRON, 1.4);
      var rim = []; for (i = 0; i <= 9; i++) rim.push(P(0, 1 - i / 9 * 0.999)); for (i = 0; i <= 9; i++) rim.push(P(1, 0.001 + i / 9 * 0.999)); for (i = 1; i < 4; i++) rim.push(P(1 - i / 4, 1));
      B.tube(rim, circ(4, 0.011), { loop: true, up: [0, 0, 1] });
      B.rivet(0, 0.08, 0.07, 0.04);
    });
    return B.finish({ ground: true, wall: true, ao: 0.85 });
  };

  // broken two-wheeled cart, 2.6 m along x
  function wheel(B, r, broken) {
    // axle along z, middle at the origin
    var n = 26, i, rings = [];
    B.mat(WOOD, 0.95);
    for (i = 0; i < n; i++) { var a = i / n * TAU, c = Math.cos(a), s = Math.sin(a), o = r - 0.012, q = r - 0.085, w = 0.034; rings.push([c * o, s * o, -w, c * q, s * q, -w, c * q, s * q, w, c * o, s * o, w]); }
    B.loft(rings, { loop: true, tint: function (i, j) { return (j === 1 ? 0.7 : 1) * (1 + 0.25 * hash3(Math.floor(i * 6 / n), j, 4)) * (i % Math.floor(n / 6) === 0 && j !== 3 ? 0.55 : 1); } });
    B.mat(IRON);
    B.loft(rings.map(function (_, i) { var a = i / n * TAU, c = Math.cos(a), s = Math.sin(a), q = r - 0.013; return [c * r, s * r, -0.037, c * q, s * q, -0.039, c * q, s * q, 0.039, c * r, s * r, 0.037]; }), { loop: true, tint: function (i, j) { return j === 3 ? 1.5 : 1.8; } });
    B.mat(WOOD, 0.9);
    B.at(RX(PI / 2), function () { B.lathe([[0.045, -0.11], [0.06, -0.1], [0.062, -0.05], [0.082, -0.035], [0.082, 0.035], [0.062, 0.05], [0.06, 0.1], [0.045, 0.11]], 12, { cap0: true, cap1: true, capTint: 0.35 }); });
    B.mat(IRON);
    [-0.085, 0.085].forEach(function (z) { B.at(X(MT(0, 0, z), RX(PI / 2)), function () { B.lathe([[0.062, -0.013], [0.067, -0.013], [0.067, 0.013], [0.062, 0.013]], 12, { tint: function (i) { return i === 1 ? 1.1 : 1.8; } }); }); });
    B.mat(WOOD, 1.05);
    for (i = 0; i < 10; i++) {
      var t = i / 10 * TAU + 0.1, c2 = Math.cos(t), s2 = Math.sin(t), part = broken && (i === 3 || i === 4) ? 0.45 : 1;
      B.beam([c2 * 0.07, s2 * 0.07, 0], [c2 * lerp(0.07, r - 0.075, part), s2 * lerp(0.07, r - 0.075, part), 0], 0.04, 0.026, { b: 0, up: [0, 0, 1], flat: true, jag1: part < 1 ? 0.08 : 0 });
    }
  }
  api.cart = function () {
    var B = new Builder(149), i, s, r = 0.43;
    // the bed sags onto the bare axle end at -z
    B.at(X(MT(-0.42, 0.262, 0.02), RX(-0.36), RZ(-0.055)), function () {
      B.mat(WOOD, 0.9);
      B.beam([0, 0, -0.56], [0, 0, 0.64], 0.08, 0.085, { b: 0.012, seg: 2 });
      B.mat(IRON); B.bar([0, 0, -0.66], [0, 0, 0.72], circ(8, 0.022), {}); B.mat(WOOD);
      for (s = -1; s <= 1; s += 2) {
        B.beam([-0.72, 0.085, s * 0.36], [0.72, 0.085, s * 0.36], 0.065, 0.09, { b: 0.01, seg: 3, up: [0, 1, 0] });
        B.beam([0.6, 0.085, s * 0.36], [1.72, 0.065, s * 0.3], 0.055, 0.062, { b: 0.012, seg: 4, warp: 0.012, up: [0, 1, 0], jag1: s < 0 ? 0.2 : 0 });
      }
      for (i = 0; i < 8; i++) {
        if (i === 5) continue;
        var x = -0.64 + i * 0.18, brk = i === 2;
        B.beam([x, 0.145, -0.46], [x + B.rnd(-0.01, 0.01), 0.145 + B.rnd(0, 0.004), brk ? 0.1 : 0.46], 0.168, 0.026, { b: 0.005, seg: 2, cut: 1, cutTop: true, jag1: brk ? 0.2 : 0, warp: 0.005, flat: true });
      }
      for (s = -1; s <= 1; s += 2) {
        for (i = 0; i < 4; i++) B.beam([-0.66 + i * 0.44, 0.06, s * 0.44], [-0.66 + i * 0.44, (i === 3 && s > 0 ? 0.36 : 0.52) + B.rnd(-0.02, 0.02), s * (0.47 + 0.02)], 0.045, 0.045, { b: 0.007, flat: true, jag1: i === 3 && s > 0 ? 0.08 : 0 });
        B.beam([-0.74, 0.24, s * 0.437], [s < 0 ? 0.74 : 0.5, 0.24, s * 0.437], 0.022, 0.14, { b: 0.005, seg: 3, up: [0, 1, 0], flat: true, jag1: s < 0 ? 0 : 0.14 });
        if (s < 0) B.beam([-0.74, 0.42, s * 0.452], [0.74, 0.42, s * 0.452], 0.022, 0.15, { b: 0.005, seg: 3, up: [0, 1, 0], flat: true });
        else B.beam([-0.74, 0.43, s * 0.45], [-0.05, 0.4, s * 0.45], 0.022, 0.15, { b: 0.005, seg: 2, up: [0, 1, 0], flat: true, jag1: 0.16 });
      }
      B.beam([-0.73, 0.3, -0.42], [-0.73, 0.3, 0.42], 0.022, 0.24, { b: 0.005, seg: 2, up: [0, 1, 0], flat: true });
      B.at(X(MT(0, 0, 0.6), RZ(0.3)), function () { wheel(B, r, false); });
    });
    // the other wheel lies against the cart
    B.at(X(MT(0.42, 0.315, -0.62), RY(0.25), RX(0.78), RZ(0.5)), function () { wheel(B, r, true); });
    B.mat(WOOD, 0.8);
    B.beam([0.45, 0.03, 0.62], [0.95, 0.02, 0.45], 0.15, 0.026, { b: 0.005, seg: 2, cut: 1, cutTop: true, jag1: 0.16 });
    return B.finish({ ground: true, paint: function (x, y, z, nx, ny, nz, c) { if (y < 0.2) return mixc(c, [0.03, 0.026, 0.018], 0.7 * smooth(0.2, 0, y + 0.06 * noise(x * 6, y * 6, z * 6))); } });
  };

  // torture rack, 2.4 m along x
  api.rack = function () {
    var B = new Builder(151).mat(WOOD, 0.9), s, i;
    for (s = -1; s <= 1; s += 2) {
      B.beam([-1.2, 0.62, s * 0.36], [1.2, 0.62, s * 0.36], 0.09, 0.12, { seg: 3, b: 0.014, cut: 1, up: [0, 1, 0] });
      for (i = -1; i <= 1; i += 2) {
        B.beam([i * 0.98, 0, s * 0.39], [i * 0.94, 0.58, s * 0.36], 0.1, 0.1, { b: 0.014, flat: true });
        // bearing blocks for the rollers
        B.beam([i * 1.03, 0.66, s * 0.36], [i * 1.03, 0.82, s * 0.36], 0.13, 0.075, { b: 0.014, flat: true });
        if (s > 0) B.rivet(i * 0.94, 0.62, 0.406, 0.02);
      }
    }
    for (i = -1; i <= 1; i += 2) B.beam([i * 0.96, 0.22, -0.36], [i * 0.96, 0.22, 0.36], 0.06, 0.09, { b: 0, up: [0, 1, 0] });
    for (i = 0; i < 5; i++) B.beam([-0.62 + i * 0.31, 0.672, -0.4], [-0.62 + i * 0.31 + B.rnd(-0.02, 0.02), 0.672, 0.4], 0.2, 0.034, { b: 0.006, seg: 2, cut: 1, cutTop: true, flat: true });
    for (s = -1; s <= 1; s += 2) {
      B.at(X(MT(s * 1.03, 0.775, 0), RX(PI / 2), RY(s * 0.3)), function () {
        B.mat(WOOD, 0.8);
        B.lathe([[0.042, -0.47], [0.045, -0.3], [0.078, -0.295], [0.078, 0.295], [0.045, 0.3], [0.042, 0.47]], 9, { cap0: true, cap1: true, tint: function (i, j) { return 1 + 0.35 * hash3(j, 1, 6); } });
        // four spokes to turn it by, at the near end
        for (i = 0; i < 4; i++) B.at(X(MT(0, 0.415, 0), RY(i * PI / 2)), function () { B.bar([0, 0, 0.03], [0, 0.004, 0.33], circ(5, 0.0165), { r: function (t) { return 1 - 0.25 * t; }, tint: function () { return 1.15; } }); });
        B.mat(ROPE);
        for (i = 0; i < 2; i++) B.lathe([[0.07, -0.16 + i * 0.26], [0.094, -0.135 + i * 0.26], [0.094, -0.105 + i * 0.26], [0.07, -0.08 + i * 0.26]], 9, { tint: function (i, j) { return (i + j) & 1 ? 0.6 : 1.1; } });
      });
      // chains to the cuffs
      [-0.11, 0.15].forEach(function (z) {
        B.mat(IRON);
        var x0 = s * 0.97, y0 = 0.845, x1 = s * 0.6, y1 = 0.708, k = 4, d = norm([x1 - x0, y1 - y0, 0]);
        for (i = 0; i < k; i++) { var t = (i + 0.5) / k; B.at(X(MT(lerp(x0, x1, t), lerp(y0, y1, t) - 0.02 * Math.sin(t * PI), z), RZ(Math.atan2(d[1], d[0]) - PI / 2), RY((i & 1) * PI / 2 + 0.5)), function () { link(B, 0.037, 0.022, 0.0085, 8, 3); }); }
        B.at(X(MT(x1 - s * 0.055, 0.735, z), RZ(PI / 2 + s * 0.2)), function () { B.lathe([[0.04, -0.024], [0.049, -0.024], [0.049, 0.024], [0.04, 0.024], [0.04, -0.024]], 8, { r: function (a) { return 1 + 0.1 * Math.cos(a * 2); }, tint: function (i) { return i === 0 || i === 2 ? 2 : 1; } }); });
      });
    }
    return B.finish({ ground: true, paint: function (x, y, z, nx, ny, nz, c) {
      var d = Math.hypot(x * 0.55 + 0.05, z * 1.1) + 0.16 * noise(x * 6, y * 3, z * 6), run = noise(x * 14, y * 1.2, z * 14);
      if (y > 0.6) c = mixc(c, BLOOD, 0.75 * smooth(0.36, 0.2, d));
      if (y < 0.66 && y > 0.1 && run > 0.3) c = mixc(c, DRIED, smooth(0.3, 0.5, run) * 0.8);
      return c;
    } });
  };

  // ---------------------------------------------------------------------------------------------
  // Stone, and things that were alive once
  // ---------------------------------------------------------------------------------------------
  function mossy(c, x, y, z, ny, top, k) {
    var m = smooth(top, 0, y + 0.22 * noise(x * 5, y * 5, z * 5)) * (0.5 + 0.5 * ny) + 0.35 * smooth(0.6, 1, ny) * smooth(0.1, 0.5, noise(x * 4 + 3, y * 4, z * 4));
    return mixc(c, MOSS, clamp(m * k, 0, 0.85));
  }
  // rain has washed dark runs down the stone
  function streaks(c, x, y, z, k) {
    var n = noise(x * 13, y * 0.9, z * 13) * 0.6 + noise(x * 27, y * 1.4, z * 27) * 0.4;
    return mixc(c, [c[0] * 0.3, c[1] * 0.31, c[2] * 0.28], k * smooth(0.05, 0.5, n));
  }

  // walk from far along a direction until the surface; returns the coordinate along the axis that moves
  function trace(f, x, y, z, dx, dy, dz) {
    for (var i = 0; i < 40; i++) { var d = f(x, y, z); if (d < 0.001) break; x += dx * d * 0.8; y += dy * d * 0.8; z += dz * d * 0.8; }
    return dy ? y : dx ? x : z;
  }

  // a sleeping face, life size, middle of the head at the origin, looking along +z
  function face(x, y, z) {
    var a = Math.abs(x);
    var d = ell(x, y - 0.022, z + 0.012, 0.074, 0.098, 0.092);
    d = smin(d, ell(x, y + 0.05, z - 0.02, 0.05, 0.062, 0.06), 0.045);
    d = smin(d, sph(x, y + 0.098, z - 0.062, 0.017), 0.03);
    d = smin(d, sph(a - 0.043, y + 0.024, z - 0.054, 0.018), 0.035);
    d = smin(d, cap(a, y, z, 0.008, 0.024, 0.083, 0.054, 0.026, 0.058, 0.008, 0.009), 0.018);
    d = smax(d, -sph(a - 0.032, y - 0.002, z - 0.096, 0.021), 0.014);
    d = smin(d, ell(a - 0.031, y + 0.003, z - 0.063, 0.0175, 0.0125, 0.015), 0.005);
    d = smin(d, cap(x, y, z, 0, 0.02, 0.083, 0, -0.032, 0.103, 0.0075, 0.0115), 0.016);
    d = smin(d, sph(a - 0.0115, y + 0.036, z - 0.092, 0.0075), 0.008);
    d = smax(d, -ell(x, y + 0.083, z - 0.094, 0.02, 0.006, 0.012), 0.01);
    d = smin(d, ell(x, y + 0.0575, z - 0.083, 0.0235, 0.0065, 0.0125), 0.006);
    d = smin(d, ell(x, y + 0.0705, z - 0.081, 0.0195, 0.0075, 0.0125), 0.006);
    return smax(d, -ell(x, y + 0.064, z - 0.1, 0.027, 0.0022, 0.016), 0.003);
  }
  // folded hands: the right laid over the left, fingers clear of each other, the wrists leave to the sides and back
  function foldedHands(x, y, z) {
    var i, t, r, l;
    // left hand underneath, its knuckles to the front
    l = ell(x - 0.022, y + 0.022, z + 0.006, 0.046, 0.026, 0.036);
    l = smin(l, cap(x, y, z, 0.05, -0.024, -0.02, 0.1, -0.038, -0.12, 0.025, 0.03), 0.025);
    for (i = 0; i < 4; i++) { t = 0.03 - i * 0.021; l = smin(l, cap(x, y, z, 0.012, -0.03 - i * 0.002, t, -0.05 + i * 0.003, -0.042, t + 0.004, 0.0105, 0.0085), 0.004); }
    // right hand on top: back of the hand, then four fingers bending down over the other's edge
    r = ell(x + 0.03, y - 0.012, z + 0.004, 0.04, 0.022, 0.041);
    r = smin(r, cap(x, y, z, -0.055, 0.008, -0.02, -0.1, -0.03, -0.12, 0.025, 0.03), 0.025);
    for (i = 0; i < 4; i++) {
      t = 0.037 - i * 0.0235;
      var e = 0.044 - 0.006 * Math.abs(i - 1.3);
      r = smin(r, Math.min(cap(x, y, z, -0.01, 0.018, t, e, 0.009, t + 0.003, 0.0118, 0.0105), cap(x, y, z, e, 0.009, t + 0.003, e + 0.022, -0.022, t + 0.002, 0.0105, 0.0085)), 0.0035);
    }
    r = smin(r, cap(x, y, z, -0.035, 0.012, 0.034, 0.012, -0.008, 0.058, 0.0125, 0.0095), 0.006);
    return smin(l, r, 0.002);
  }

  function plinth(B, w, d, h, front) {
    var f = B.count();
    B.frame(w, d, [[0, 0], [0, 0.1], [-0.018, 0.118], [-0.018, 0.135], [-0.06, 0.18], [-0.062, h - 0.14], [-0.035, h - 0.11], [-0.035, h - 0.085], [-0.012, h - 0.06], [-0.012, h - 0.012], [-0.026, h]], { nx: 5, nz: 5, c: 0.02, cap1: true, tint: function (i) { return i === 1 || i === 3 || i === 7 || i === 9 ? 1.35 : 1; } });
    B.rough(f, 0.01, 9);
    if (front) {
      var z = d / 2 - 0.062, W = w / 2 - 0.13, y0 = 0.2, y1 = h - 0.2;
      B.rib([[-W, y0, z], [W, y0, z], [W, y1 - 0.02, z]].concat(arch(-W, W, y1 - 0.02, 0.52, 5, inXY(z)).reverse().map(function (p) { return [p[0], y1 - 0.02 + (p[1] - y1 + 0.02) * 0.28, p[2]]; }), [[-W, y0, z]]), 0.028, 0.016, [0, 0, 1]);
      // an inscription nobody can read any more
      text(B, -W + 0.07, W - 0.07, y0 + 0.03, y1 - 0.02, 4, z + 0.0035);
    }
  }

  // hooded mourner with folded hands on a plinth, 2.6 m
  var ROBE = [[0, 0.335, 0.30], [0.12, 0.30, 0.265], [0.5, 0.255, 0.215], [0.85, 0.235, 0.185], [1.1, 0.215, 0.165], [1.4, 0.225, 0.155], [1.56, 0.2, 0.135], [1.66, 0.11, 0.1], [1.75, 0.08, 0.08]];
  function mourner(x, y, z) {
    var a = Math.atan2(x, z), r = tab(ROBE, y), rx = r[1], rz = r[2], m = rx < rz ? rx : rz;
    var q = Math.sqrt(x * x / (rx * rx) + z * z / (rz * rz)), d = (q - 1) * m;
    if (d > 0.28) return d - 0.2;
    // gown: long folds, deep at the hem, breaking over the feet
    var low = 1 - smooth(0.0, 1.15, y), am = 0.012 + 0.034 * low;
    var f = Math.abs(Math.sin(a * 6 + 0.9 * Math.sin(y * 2.3 + a * 2) + 0.35)), g = Math.abs(Math.sin(a * 13 + 1.3 * Math.sin(y * 3.1 - a)));
    var gown = d - am * (f * 1.25 + g * 0.35 - 0.8);
    // mantle: hangs from the shoulders, open in front
    var rx2 = rx + 0.05 + 0.02 * low, rz2 = rz + 0.045, q2 = Math.sqrt(x * x / (rx2 * rx2) + (z + 0.012) * (z + 0.012) / (rz2 * rz2)), man = (q2 - 1) * m * 1.1;
    var f2 = Math.abs(Math.sin(a * 4.0 + 1.2 * Math.sin(y * 1.7 + a) + 1.1));
    man -= (0.008 + 0.034 * (1 - smooth(0.2, 1.5, y))) * (f2 * 1.2 - 0.7);
    man = smin(man, Math.min(cap(x, y, z, 0.175, 1.5, -0.005, 0.275, 1.2, 0.03, 0.082, 0.085), cap(x, y, z, -0.175, 1.5, -0.005, -0.275, 1.2, 0.03, 0.082, 0.085)), 0.09);
    var open = 0.085 + 0.1 * (1 - smooth(0.2, 1.3, y)) + 0.025 * Math.sin(y * 6 + (x > 0 ? 0 : 2));
    if (z > 0) man = smax(man, open - Math.abs(x), 0.02);
    man = smax(man, 0.16 + 0.05 * Math.sin(a * 3) + 0.06 * (z > 0 ? 1 : -1) * Math.min(1, Math.abs(z) * 5) - y, 0.015);
    d = Math.max(Math.min(gown, man), y - 1.7);
    // wide sleeves coming forward to the hands, cuffs hanging
    if (y > 0.72 && y < 1.5) {
      var ax = Math.abs(x), sl = cap(ax, y, z, 0.265, 1.17, 0.06, 0.085, 1.27, 0.205, 0.085, 0.062);
      sl = smin(sl, cap(ax, y, z, 0.12, 1.2, 0.19, 0.165, 0.93, 0.15, 0.05, 0.022), 0.07);
      sl -= 0.006 * Math.abs(Math.sin(ax * 34 + y * 22)) - 0.003;
      sl = smax(sl, -cap(ax, y, z, 0.09, 1.268, 0.205, 0.04, 1.295, 0.26, 0.045, 0.05), 0.01);
      d = smin(d, sl, 0.02);
    }
    // hood: peaked at the back, its rim standing away from the face, cowl folds on the shoulders
    if (y > 1.3) {
      var hd = ell(x, y - 1.79, z - 0.018, 0.142, 0.19, 0.18);
      hd = smin(hd, sph(x, y - 1.915, z + 0.055, 0.075), 0.12);
      hd = smin(hd, ell(x, y - 1.575, z - 0.01, 0.215, 0.085, 0.165), 0.1);
      hd -= 0.007 * Math.abs(Math.sin(Math.atan2(x, y - 1.6) * 5 + z * 9)) + 0.02 * smooth(1.73, 1.64, y) * (Math.abs(Math.sin(y * 31 + Math.cos(a) * 2.6 + 0.5)) - 0.5) - 0.004;
      hd = smax(hd, -ell(x, y - 1.755, z - 0.215, 0.092, 0.138, 0.2), 0.016);
      d = smin(d, hd, 0.02);
    }
    // toes of a shoe under the hem
    if (y < 0.2) d = smin(d, ell(x - 0.085, y - 0.04, z - 0.33, 0.045, 0.045, 0.075), 0.02);
    return d > 0.03 || d < -0.03 ? d : d - 0.004 * noise(x * 9, y * 9, z * 9);
  }
  api.statue = function () {
    var B = new Builder(201).mat(PALE, 0.8), H = 0.585;
    plinth(B, 0.94, 0.86, H, true);
    var ct = Math.cos(0.36), st = Math.sin(0.36);
    var fc = function (x, y, z) { y -= 1.762; z -= 0.062; return face(x / 1.04, (y * ct + z * st) / 1.04, (z * ct - y * st) / 1.04) * 1.04; };
    var hn = function (x, y, z) { return foldedHands(x, y - 1.3, z - 0.268); };
    B.at(MT(0, H - 0.005, -0.015), function () {
      var rain = function (x, y, z, nx, ny, nz, c) { c = streaks(c, x, y, z, 0.85 * (1 - Math.max(ny, 0)));
        return mixc(c, [0.42, 0.38, 0.31], 0.45 * smooth(0.2, 0.55, noise(x * 8 + 9, y * 8, z * 8))); };
      B.sdf(mourner, [-0.46, 0.0, -0.42, 0.46, 2.06, 0.46], 0.024, 4750, { col: rain, weight: function (x, y) { return y > 1.5 ? 2.5 : 1; } });
      B.mat(PALE, 0.95);
      B.sdf(fc, [-0.085, 1.63, -0.02, 0.085, 1.87, 0.21], 0.0076, 1250, { ao: 0.5, reg: 2e-4, col: function (x, y, z, nx, ny, nz, c) {
        // it has wept for centuries
        var a = Math.abs(Math.abs(x) - 0.033 - 0.006 * Math.sin(y * 60)), v = (y - 1.762) * ct + (z - 0.062) * st;
        if (v < 0.004 && z > 0.08) return mixc(c, [0.03, 0.026, 0.022], 0.8 * smooth(0.011, 0.003, a) * smooth(-0.11, -0.04, v));
        return c;
      } });
      B.sdf(hn, [-0.14, 1.21, 0.105, 0.14, 1.36, 0.35], 0.0072, 1180, { ao: 0.45, reg: 2e-4 });
    });
    return B.finish({ ground: true, ao: 0.6, paint: function (x, y, z, nx, ny, nz, c) { return mossy(c, x, y, z, ny, 0.42, 0.8); } });
  };

  // stone knight leaning on his sword; his left arm broke off long ago and the helm is split
  function knight(x, y, z) {
    var a = Math.abs(x), d;
    // legs: sabatons, greaves, knees, cuisses
    if (y < 1.02) {
      d = smin(cap(a, y, z, 0.135, 0.055, -0.05, 0.185, 0.04, 0.15, 0.056, 0.034), cap(a, y, z, 0.135, 0.1, -0.01, 0.135, 0.44, 0.015, 0.052, 0.067), 0.04);
      d += 0.004 * (Math.abs(((z * 30) % 1 + 1) % 1 - 0.5) * 2 - 0.5) * smooth(0.12, 0.08, y);
      d = Math.min(d, ell(a - 0.135, y - 0.505, z - 0.035, 0.074, 0.075, 0.085));
      d = Math.min(d, ell(a - 0.2, y - 0.505, z, 0.022, 0.075, 0.07));
      d = Math.min(d, cap(a, y, z, 0.132, 0.56, 0.01, 0.105, 0.9, 0.0, 0.078, 0.102));
      d = Math.min(d, ell(a - 0.134, y - 0.585, z - 0.02, 0.084, 0.028, 0.092));
    } else d = 9;
    // skirt of lames, each lapping over the next
    if (y > 0.6 && y < 1.25) {
      var t = clamp((1.06 - y) / 0.3, 0, 1), lam = (t * 4) % 1, rr = 0.17 + 0.075 * t + 0.014 * lam, sk = (Math.sqrt(x * x + z * z * 1.55) - rr) * 0.85;
      sk = Math.max(sk, 0.775 + 0.035 * Math.cos(Math.atan2(a, Math.abs(z)) * 2) - y, y - 1.07);
      d = Math.min(d, sk);
      // belt
      d = Math.min(d, Math.max(Math.abs(Math.sqrt(x * x + z * z * 1.55) - 0.178) - 0.016, Math.abs(y - 1.065) - 0.022));
    }
    // breastplate with a keel, gorget
    if (y > 0.95) {
      var br = smin(ell(x, y - 1.28, z - 0.005, 0.205, 0.215, 0.15), cap(x, y, z, 0, 1.06, 0, 0, 1.14, 0, 0.165, 0.175), 0.05);
      br = smin(br, cap(x, y, z, 0, 1.13, 0.1, 0, 1.36, 0.125, 0.02, 0.03), 0.05);
      d = Math.min(d, br);
      d = Math.min(d, cap(x, y, z, 0, 1.42, 0.005, 0, 1.5, 0.015, 0.115, 0.098));
      d = Math.min(d, ell(a - 0.232, y - 1.42, z, 0.1, 0.082, 0.108));
    }
    // sword arm: upper arm, elbow with its fan, forearm, flared cuff
    if (x < 0.02 && y > 0.85) {
      d = Math.min(d, cap(x, y, z, -0.27, 1.36, 0, -0.325, 1.15, 0.09, 0.062, 0.055));
      d = Math.min(d, ell(x + 0.33, y - 1.13, z - 0.095, 0.066, 0.066, 0.068), ell(x + 0.375, y - 1.13, z - 0.08, 0.02, 0.07, 0.065));
      d = Math.min(d, cap(x, y, z, -0.32, 1.11, 0.12, -0.08, 1.09, 0.3, 0.054, 0.042));
      d = Math.min(d, cap(x, y, z, -0.2, 1.105, 0.21, -0.09, 1.092, 0.29, 0.066, 0.05));
    }
    // the other arm ends in a broken stump
    if (x > 0.15 && y > 1.0) {
      var sp = cap(x, y, z, 0.27, 1.36, 0, 0.335, 1.13, 0.03, 0.062, 0.058);
      sp = Math.max(sp, 1.215 + 0.12 * (x - 0.3) + 0.035 * noise(x * 24, y * 8, z * 24) - y);
      d = Math.min(d, sp);
    }
    // cloak down the back
    if (z < 0.06) {
      var s = clamp((1.5 - y) / 1.5, 0, 1), w = 0.2 + 0.17 * s, zz = -0.165 - 0.12 * s * s - 0.02 * Math.sin(y * 4) - (0.012 + 0.035 * s) * (Math.abs(Math.sin(x * (21 - 7 * s) + 0.8 * Math.sin(y * 3))) - 0.4) + a * a * (1.5 - s * 0.6);
      var ck = Math.max(Math.abs(z - zz) * 0.8 - 0.022, a - w, y - 1.5, 0.05 + 0.05 * Math.sin(x * 17) - y);
      d = smin(d, ck, 0.015);
    }
    return d > 0.03 || d < -0.03 ? d : d - 0.003 * noise(x * 11, y * 11, z * 11);
  }
  function helm(x, y, z) {
    // hollow great helm, looking down a little
    y -= 1.625; z -= 0.035;
    var c = 0.9689, s = 0.2474, v = y * c + z * s, w = z * c - y * s, a = Math.abs(x);
    var sh = smax(ell(x, v + 0.02, w, 0.108, 0.21, 0.132), v - 0.135 + 0.5 * (a * a + w * w), 0.03);
    sh = smax(sh, (w * 0.93 + a * 0.5) - 0.142, 0.012);
    sh = Math.max(sh, -0.175 - v + 0.1 * w);
    var d = Math.max(sh, -(sh + 0.016));
    // cross of the visor in relief, sights and breaths cut through
    d = Math.min(d, Math.max(sh - 0.008, Math.min(Math.max(a - 0.012, -0.15 - v), Math.max(Math.abs(v - 0.012) - 0.026, a - 0.112)), -w));
    d = Math.max(d, -Math.max(Math.abs(v - 0.012) - 0.0085, 0.013 - a, a - 0.084, -w));
    // the blow that split it
    var px = x - 0.045 - 0.02 * noise(x * 20, y * 30, 1), cr = Math.max(Math.abs(px * 0.94 - (v - 0.05) * 0.34) - 0.011 - 0.13 * Math.max(v - 0.01, 0), -0.03 - v, -w - 0.02);
    return Math.max(d, -cr);
  }
  function gauntlet(x, y, z) {
    // closed over the pommel at the origin, coming from -x
    var d = ell(x + 0.006, y - 0.022, z, 0.048, 0.03, 0.05);
    for (var i = 0; i < 4; i++) { var q = -0.036 + i * 0.023; d = smin(d, Math.min(cap(x, y, z, 0.0, 0.036, q, 0.04, 0.018, q, 0.0135, 0.013), cap(x, y, z, 0.04, 0.018, q, 0.042, -0.03, q * 0.9, 0.013, 0.011)), 0.004); }
    d = smin(d, cap(x, y, z, -0.02, 0.01, 0.045, 0.012, -0.028, 0.052, 0.0145, 0.012), 0.006);
    return smin(d, cap(x, y, z, -0.04, 0.012, -0.01, -0.12, 0.012, -0.05, 0.034, 0.042), 0.02);
  }
  api.statueKnight = function () {
    var B = new Builder(211).mat(STONE, 1.7), H = 0.6, S = 1.2;
    plinth(B, 0.98, 0.9, H, true);
    B.at(X(MT(0, H - 0.01, -0.03), MS(S)), function () {
      var rain = function (x, y, z, nx, ny, nz, c) { c = streaks(c, x, y, z, 0.7 * (1 - Math.max(ny, 0))); return mixc(c, [0.24, 0.22, 0.17], 0.5 * smooth(0.25, 0.6, noise(x * 7, y * 7, z * 7 + 5))); };
      B.sdf(knight, [-0.46, 0.0, -0.4, 0.46, 1.62, 0.42], 0.0205, 4050, { col: rain, reg: 3e-4 });
      B.sdf(helm, [-0.13, 1.42, -0.14, 0.14, 1.79, 0.22], 0.0088, 1250, { ao: 0.5, reg: 1.5e-4, col: function (x, y, z, nx, ny, nz, c) { return streaks(c, x, y, z, 0.5); } });
      B.sdf(function (x, y, z) { return gauntlet(x, y - 1.085, z - 0.345); }, [-0.14, 1.03, 0.25, 0.08, 1.16, 0.43], 0.0095, 440, { ao: 0.4 });
      // shoulder plates, each lapping over the one below, with a rolled rim and rivets
      for (var s = -1; s <= 1; s += 2) {
        for (var i = 0; i < 3; i++) {
          B.at(X(MT(s * (0.212 + i * 0.027), 1.462 - i * 0.058, 0), RZ(-s * (0.55 + i * 0.28)), RX(0.04)), function () {
            var r = 0.128 - i * 0.004, f = B.count();
            B.lathe([[r * 0.96, -0.052], [r * 1.04, -0.048], [r * 1.03, -0.034], [r * 0.93, 0.004], [r * 0.6, 0.046], [0, 0.064]], 15, { tint: function (k) { return k === 0 ? 0.6 : k === 1 ? 1.5 : 1; } });
            B.rough(f, 0.004, 12);
          });
        }
      }
      // gorget with a rolled edge
      B.at(X(MT(0, 1.475, 0.012), RX(0.12)), function () { B.lathe([[0.15, -0.055], [0.152, -0.045], [0.122, -0.015], [0.112, 0.03], [0.122, 0.037], [0.12, 0.048], [0.1, 0.045]], 16, { tint: function (k) { return k === 0 || k === 4 ? 1.5 : 1; } }); });
      // on the breastplate: a raised cross and the plate's lower edge
      var on = function (x, y) { return [x, y, trace(knight, x, y, 0.4, 0, 0, -1) - 0.005]; }, p = [], k;
      for (k = 0; k <= 5; k++) p.push(on(0, lerp(1.4, 1.13, k / 5)));
      B.rib(p, 0.042, 0.02, [0, 0, 1]);
      p = []; for (k = 0; k <= 4; k++) p.push(on(lerp(-0.095, 0.095, k / 4), 1.325));
      B.rib(p, 0.042, 0.02, [0, 0, 1]);
      p = []; for (k = 0; k <= 8; k++) { var bx = lerp(-0.15, 0.15, k / 8); p.push(on(bx, 1.1 + 1.6 * bx * bx)); }
      B.rib(p, 0.026, 0.018, [0, 0, 1]);
      // sword, point on the plinth between his feet
      B.at(MT(0, 0, 0.345), function () {
        var f = B.count();
        B.loft([[0.012, 0.0], [0.03, 0.1], [0.033, 0.5], [0.036, 0.86]].map(function (s) { var w = s[0], y = s[1]; return [w, y, 0.004, w, y, -0.004, w * 0.2, y, -0.012, -w * 0.2, y, -0.012, -w, y, -0.004, -w, y, 0.004, -w * 0.2, y, 0.012, w * 0.2, y, 0.012]; }), { tint: function (i, j) { return j === 0 || j === 4 ? 1.5 : j === 2 || j === 6 ? 0.7 : 1; } });
        B.tube(curve([[-0.15, 0.845, 0], [-0.07, 0.875, 0], [0.07, 0.875, 0], [0.15, 0.845, 0]], 5), rect(0.036, 0.036, 0.008), { tint: function (i, j) { return j & 1 ? 1.5 : 1; } });
        B.lathe([[0.016, 0.88], [0.021, 0.95], [0.016, 1.03], [0.04, 1.05], [0.042, 1.08], [0, 1.105]], 9);
        B.rough(f, 0.004, 14);
      });
    });
    B.mat(STONE, 1.5);
    // the hand and a piece of the arm lie at his feet
    B.at(X(MT(0.36, H + 0.04, 0.33), RY(0.9), RZ(0.1)), function () { B.chunk(0.1, 0.045, 0.045, 2, 0.4, 0.012); });
    B.at(X(MT(-0.38, H + 0.02, 0.3), RY(2)), function () { B.chunk(0.04, 0.03, 0.035, 2, 0.4, 0.006); });
    return B.finish({ ground: true, ao: 0.6, paint: function (x, y, z, nx, ny, nz, c) { return mossy(c, x, y, z, ny, 0.45, 0.8); } });
  };

  // knight lying on the lid; x runs from his head (-) to his feet (+), the lid's top is y 0
  function effigy(x, y, z) {
    var a = Math.abs(z), d;
    // pillow with sunken middle and tassels
    d = rbox(x + 0.79, y - 0.045 + 0.03 * Math.exp(-((x + 0.77) * (x + 0.77) + z * z) * 60), z, 0.145, 0.062, 0.225, 0.045);
    d = Math.min(d, ell(Math.abs(x + 0.79) - 0.155, y - 0.03, a - 0.235, 0.03, 0.025, 0.03));
    // chest under the surcoat, arms bent to the hands
    var body = smin(ell(x + 0.32, y - 0.06, z, 0.31, 0.125, 0.215), ell(x - 0.03, y - 0.05, z, 0.26, 0.105, 0.17), 0.08);
    if (x > -0.1) {
      // skirt of the surcoat: folds run to the hem at the shins
      var t = clamp((x + 0.02) / 0.6, 0, 1), w = 0.165 + 0.055 * t, sk = Math.max((Math.sqrt(z * z / (w * w) + y * y / 0.0132) - 1) * 0.11, x - 0.58 - 0.02 * Math.sin(z * 40), -0.1 - x);
      sk -= (0.004 + 0.017 * t) * (Math.abs(Math.sin(z * 24 + 0.7 * Math.sin(x * 7) + 0.6)) * 1.3 - 0.7);
      body = smin(body, sk, 0.04);
    }
    body -= 0.004 * Math.abs(Math.sin(x * 26 + a * 20)) * smooth(-0.02, -0.2, x);
    d = Math.min(d, body);
    // belt, hanging low
    d = Math.min(d, Math.max(body - 0.012, Math.abs(x - 0.03 - a * 0.22) - 0.021));
    d = Math.min(d, ell(x + 0.53, y - 0.07, a - 0.2, 0.085, 0.07, 0.075));
    d = Math.min(d, cap(x, y, a, -0.5, 0.06, 0.225, -0.2, 0.055, 0.262, 0.056, 0.05));
    d = smin(d, ell(x + 0.19, y - 0.055, a - 0.265, 0.06, 0.055, 0.055), 0.01);
    d = smin(d, cap(x, y, a, -0.2, 0.065, 0.25, -0.3, 0.16, 0.06, 0.047, 0.034), 0.012);
    // mailed legs and feet against a sleeping hound
    d = Math.min(d, cap(x, y, a, 0.5, 0.05, 0.085, 0.83, 0.05, 0.075, 0.056, 0.042));
    d = smin(d, cap(x, y, a, 0.83, 0.05, 0.075, 0.865, 0.165, 0.09, 0.043, 0.028), 0.02);
    d = Math.min(d, smin(ell(x - 0.95, y - 0.06, z - 0.02, 0.07, 0.085, 0.19), smin(ell(x - 0.925, y - 0.075, z + 0.2, 0.05, 0.05, 0.06), cap(x, y, z, 0.9, 0.055, -0.235, 0.87, 0.04, -0.27, 0.028, 0.02), 0.03), 0.04));
    d = Math.min(d, cap(x, y, z, 0.94, 0.12, -0.215, 0.97, 0.075, -0.255, 0.018, 0.01));
    // coif: mail round the face, spreading on the shoulders
    var cf = smin(ell(x + 0.735, y - 0.145, z, 0.128, 0.115, 0.098), ell(x + 0.57, y - 0.085, z, 0.1, 0.075, 0.135), 0.06);
    cf = smax(cf, -ell(x + 0.715, y - 0.275, z, 0.098, 0.1, 0.066), 0.01);
    d = Math.min(d, cf);
    return d > 0.03 || d < -0.03 ? d : d - 0.0025 * noise(x * 14, y * 14, z * 14);
  }
  function prayer(x, y, z) {
    // palms together at the origin, fingers towards +y
    var a = Math.abs(x), d = ell(a - 0.015, y - 0.005, z, 0.0165, 0.052, 0.04), i;
    for (i = 0; i < 4; i++) { var q = -0.029 + i * 0.0195, l = [0.092, 0.112, 0.116, 0.104][i]; d = smin(d, cap(a, y, z, 0.014, 0.035, q, 0.0085, l, q * 0.72, 0.0105, 0.0078), 0.004); }
    d = smin(d, cap(a, y, z, 0.013, 0.0, 0.036, 0.0095, 0.068, 0.05, 0.0115, 0.009), 0.006);
    return smin(d, cap(a, y, z, 0.018, -0.03, 0, 0.035, -0.09, 0.0, 0.026, 0.034), 0.02);
  }
  api.sarcophagus = function () {
    var B = new Builder(221).mat(STONE, 1.25), i, s, f = B.count(), L = 2.3, W = 1.0, top = 0.7;
    B.frame(L, W, [[0, 0], [0, 0.075], [-0.02, 0.095], [-0.065, 0.14], [-0.07, 0.6], [-0.045, 0.625], [-0.045, 0.645], [-0.015, 0.68], [-0.015, top]], { nx: 6, nz: 3, c: 0.02, tint: function (i, j) { return i === 1 || i === 5 ? 1.4 : i === 3 ? 0.75 : 1; } });
    // blind arcade all round: little columns, pointed arches with trefoil heads
    function arcade(n, w, z, back) {
      for (var k = 0; k < n; k++) {
        var x0 = -w / 2 + k * w / n, x1 = x0 + w / n, y = 0.43, sx = x1 - x0;
        var rib = arch(x0, x1, y, 0.82, back ? 3 : 4, inXY(z));
        if (back) rib = [[x0, 0.135, z]].concat(rib, [[x1, 0.135, z]]);
        B.rib(rib, 0.04, 0.034, [0, 0, 1]);
        if (!back) {
          B.rib(ringXY((x0 + x1) / 2, y + 0.035, sx * 0.21, z, 9, 3, 0.35), 0.02, 0.022, [0, 0, 1], { loop: true });
          // a shield in every second bay, a dark figure's niche in the others
          if (k & 1) B.at(MT((x0 + x1) / 2, 0.27, z - 0.004), function () { B.extrude([[0, -0.085], [0.045, -0.04], [0.06, 0.02], [0.06, 0.07], [-0.06, 0.07], [-0.06, 0.02], [-0.045, -0.04]], 0, 0.022, 0.009); });
        }
      }
      if (!back) for (k = 0; k <= n; k++) B.at(MT(-w / 2 + k * w / n, 0, z + 0.008), function () { B.lathe([[0.03, 0.135], [0.03, 0.16], [0.018, 0.175], [0.017, 0.39], [0.03, 0.425], [0.03, 0.44]], 6, { tint: function (i) { return i === 0 || i === 4 ? 1.4 : 1; } }); });
    }
    arcade(6, 1.98, W / 2 - 0.07);
    B.at(RY(PI), function () { arcade(6, 1.98, W / 2 - 0.07, true); });
    B.at(RY(PI / 2), function () { arcade(2, 0.78, L / 2 - 0.07, true); }); B.at(RY(-PI / 2), function () { arcade(2, 0.78, L / 2 - 0.07, true); });
    // lid, a little askew, one corner knocked off
    B.mat(STONE, 1.45);
    B.at(X(MT(0.0, top, 0.0), RY(0.012)), function () {
      B.frame(L - 0.03, W - 0.03, [[-0.06, 0.0], [0.0, 0.015], [0.0, 0.06], [-0.015, 0.075], [-0.075, 0.11], [-0.09, 0.112]], { nx: 8, nz: 4, c: 0.03, cap0: true, cap1: true, tint: function (i) { return i === 2 || i === 4 ? 1.35 : 1; } });
    });
    B.rough(f, 0.007, 9);
    B.at(MT(0, top + 0.106, 0), function () {
      B.sdf(effigy, [-0.99, -0.02, -0.34, 1.06, 0.29, 0.34], 0.0185, 2180, { reg: 3e-4, weight: function (x) { return x < -0.5 ? 1.6 : 1; }, col: function (x, y, z, nx, ny, nz, c) {
        // mail: rows of rings on the coif and the legs
        if ((x < -0.5 && x > -0.87 && Math.abs(z) < 0.14 && y > 0.06) || (x > 0.6 && x < 0.82)) c = mixc(c, [c[0] * 0.4, c[1] * 0.4, c[2] * 0.4], 0.5 + 0.5 * Math.sin(x * 130) * Math.sin(Math.atan2(y - 0.1, z) * 16));
        return c;
      } });
      // the face looks up: its forward is the lid's up, its up points away from the feet
      var m = [0, -1, 0, -0.705, 0, 0, 1, 0.15, -1, 0, 0, 0];
      B.at(m, function () { B.sdf(face, [-0.08, -0.12, -0.02, 0.08, 0.09, 0.12], 0.0092, 560, { ao: 0.5, reg: 2e-4 }); });
      // hands in prayer, tilted towards his chin
      B.at(X(MT(-0.33, 0.175, 0), RZ(0.75), RY(PI / 2)), function () { B.sdf(prayer, [-0.075, -0.1, -0.06, 0.075, 0.13, 0.07], 0.0098, 400, { ao: 0.45 }); });
      // belt, hem of the coif and a shield laid over his left side
      var on = function (x, z, up) { return [x, trace(effigy, x, 0.3, z, 0, -1, 0) - 0.006 + (up || 0), z]; }, p = [], k;
      for (k = 0; k <= 10; k++) { var q = lerp(-0.165, 0.165, k / 10); p.push(on(0.02 + Math.abs(q) * 0.3, q)); }
      B.rib(p, 0.036, 0.018, [0, 1, 0]);
      p = []; for (k = 0; k <= 9; k++) { q = lerp(-0.12, 0.12, k / 9); p.push(on(-0.5 - q * q * 3, q)); }
      B.rib(p, 0.022, 0.016, [0, 1, 0]);
      B.at(X(MT(0.17, 0.135, 0.155), RY(0.12), RX(-PI / 2 + 0.72), RZ(-PI / 2)), function () {
        B.extrude(sym([[0, -0.25], [0.08, -0.16], [0.135, -0.03], [0.145, 0.13], [0, 0.15]]), -0.006, 0.022, 0.008, { back: true });
        B.rib([[0, -0.23, 0.02], [0, 0.14, 0.02]], 0.036, 0.013, [0, 0, 1]); B.rib([[-0.135, 0.045, 0.02], [0.135, 0.045, 0.02]], 0.036, 0.013, [0, 0, 1]);
      });
      // his sword at his side
      B.at(X(MT(0.05, 0.045, -0.3), RX(-0.35)), function () {
        B.box(0.28, 0, 0, 0.8, 0.026, 0.05, { b: 0.01, seg: 2 }); B.box(-0.14, 0.004, 0, 0.032, 0.034, 0.19, { b: 0.008 }); B.box(-0.23, 0.002, 0, 0.16, 0.028, 0.03, { b: 0.009 });
        B.at(X(MT(-0.34, 0, 0), RZ(PI / 2)), function () { B.lathe([[0, -0.022], [0.03, -0.01], [0.03, 0.01], [0, 0.022]], 8); });
      });
    });
    return B.finish({ ground: true, ao: 0.8, paint: function (x, y, z, nx, ny, nz, c) { return mossy(streaks(c, x, y, z, 0.4 * (1 - Math.abs(ny))), x, y, z, ny, 0.2, 0.75); } });
  };

  // ---- gravestones: a thick slab with carving laid on it, worn soft, leaning, its foot in mossy earth
  function grave(seed, rx, rz, tone, carve) {
    var B = new Builder(seed).mat(STONE, tone);
    B.at(X(MT(0, -0.05, 0), RX(rx), RZ(rz)), function () {
      var f = B.count();
      carve(B);
      B.rough(f, 0.011, 6); B.rough(f, 0.005, 19);
    });
    // heaped earth and a few stones at the foot
    B.mat(mat([0.03, 0.026, 0.018], { v: 0.5, f: 9, c2: MOSS, f2: 4, q: 0.4, k: 80 }));
    var n = B.count();
    B.lathe([[0.45, -0.035], [0.37, 0.005], [0.25, 0.045], [0, 0.07]], 18, { r: function (a, i) { return (1 + 0.09 * Math.sin(a * 3 + seed) + 0.06 * Math.sin(a * 5 + 1)) * (1 + 0.28 * Math.abs(Math.sin(a))); } });
    B.rough(n, 0.016, 9);
    B.mat(STONE);
    for (var i = 0; i < 4; i++) { var a = seed + i * 1.9; B.at(X(MT(Math.sin(a) * 0.36, 0.02, Math.cos(a) * 0.26), RY(a)), function () { B.chunk(B.rnd(0.03, 0.06), B.rnd(0.02, 0.035), B.rnd(0.03, 0.045), 2, 0.5, 0); }); }
    return B.finish({ ground: true, ao: 0.85, paint: function (x, y, z, nx, ny, nz, c) { return mossy(streaks(c, x, y, z, 0.6 * (1 - Math.max(0, ny))), x, y, z, ny, 0.42, 1.1); } });
  }
  // a slab from its outline, fine enough to be worn and stained
  function slab(B, poly, z0, z1, b, L) { var t = B.T.length; B.extrude(poly, z0, z1, b, { back: true }); B.refine(t, L, backOf(B, z0, z1)); }
  function backOf(B, z0, z1) { return B.m[10] * (z0 * 0.3 + z1 * 0.7) + B.m[11]; }
  // worn rows of letters: short dark cuts
  function text(B, x0, x1, y0, y1, rows, z) {
    for (var r = 0; r < rows; r++) {
      var y = lerp(y1, y0, rows > 1 ? r / (rows - 1) : 0), in_ = B.rnd(0, 0.05);
      for (var x = x0 + in_; x < x1 - in_ - 0.012;) {
        var w = B.rnd(0.006, 0.017), h = B.rnd(0.02, 0.028);
        if (B.R() < 0.8) {
          // one stroke, upright or lying, as two triangles
          var f = B.R() < 0.3 ? 1 : 0, k = B.rnd(-0.006, 0.006), q = f ? h * 0.22 : h, p = f ? w : 0.0055, y2 = y + (f ? B.R() * h * 0.7 : 0);
          var a = B.v(x, y2, z), b = B.v(x + p, y2, z), c = B.v(x + p + k, y2 + q, z), d = B.v(x + k, y2 + q, z);
          B.tri(a, b, c, 0.3); B.tri(a, c, d, 0.3);
        }
        x += w + B.rnd(0.005, 0.014);
      }
    }
  }
  // round top with shoulders: a winged hourglass over the text; one corner broken away, a crack across
  api.grave1 = function () {
    return grave(231, -0.12, 0.07, 1.15, function (B) {
      var R = 0.29, cy = 0.74, out = [[-0.31, 0], [0.31, 0], [0.31, 0.6], [0.365, 0.615], [0.365, 0.7], [0.3, 0.715]], i, z = 0.072;
      // the top right is gone
      [[0.285, 0.79], [0.21, 0.83], [0.225, 0.89], [0.15, 0.93], [0.12, 1.005]].forEach(function (p) { out.push(p); });
      for (i = 1; i <= 9; i++) { var a = lerp(1.19, PI, i / 9); out.push([Math.cos(a) * R, cy + Math.sin(a) * R]); }
      out.push([-0.3, 0.715], [-0.365, 0.7], [-0.365, 0.615], [-0.31, 0.6]);
      slab(B, out, -0.056, z, 0.016, 0.15);
      var rim = [[0.245, 0.14, z - 0.004], [0.245, 0.74, z - 0.004]], left = [];
      for (i = 0; i <= 8; i++) { a = lerp(1.25, PI, i / 8); left.push([Math.cos(a) * 0.245, cy + Math.sin(a) * 0.245, z - 0.004]); }
      B.rib(rim, 0.034, 0.024, [0, 0, 1]); B.rib(left.concat([[-0.245, 0.14, z - 0.004], [0.245, 0.14, z - 0.004]]), 0.034, 0.024, [0, 0, 1]);
      B.rib([[-0.24, 0.655, z - 0.004], [0.24, 0.655, z - 0.004]], 0.028, 0.02, [0, 0, 1]);
      B.at(MT(0, 0.8, z - 0.006), function () {
        B.extrude(sym([[0, -0.088], [0.062, -0.088], [0.062, -0.068], [0.044, -0.062], [0.04, -0.035], [0.011, 0], [0.04, 0.035], [0.044, 0.062], [0.062, 0.068], [0.062, 0.088], [0, 0.088]]), 0, 0.034, 0.008);
        for (var s = -1; s <= 1; s += 2) for (i = 0; i < 5; i++) {
          B.tube(curve([[s * 0.03, 0.012 - i * 0.008, 0.008], [s * (0.08 + i * 0.004), 0.062 - i * 0.026, 0.016], [s * (0.178 - i * 0.017), 0.074 - i * 0.034, 0.006]], 3), rect(0.028, 0.02, 0.006), { point: true, up: [0, 0, 1], cap0: false, r: function (t) { return 0.75 + t * 0.5; }, tint: function (i, j) { return j === 1 || j === 3 ? 1.3 : 1; } });
        }
      });
      text(B, -0.2, 0.2, 0.24, 0.58, 5, z + 0.0025);
      // the crack
      var cr = [[0.15, 0.93], [0.1, 0.84], [0.125, 0.74], [0.03, 0.62], [0.05, 0.52], [-0.06, 0.4], [-0.05, 0.3]];
      for (i = 0; i < cr.length - 1; i++) { var w = 0.0075 * (1 - i / 6.5), w2 = 0.0075 * (1 - (i + 1) / 6.5), p = B.v(cr[i][0] - w, cr[i][1], z + 0.003), q = B.v(cr[i][0] + w, cr[i][1], z + 0.003), r = B.v(cr[i + 1][0] + w2, cr[i + 1][1], z + 0.003), t = B.v(cr[i + 1][0] - w2, cr[i + 1][1], z + 0.003); B.tri(q, p, t, 0.15); B.tri(q, t, r, 0.15); }
    });
  };
  // pointed top: blind window with a four-lobed eye, crockets, the finial lost
  api.grave2 = function () {
    return grave(233, 0.06, -0.1, 1.0, function (B) {
      var W = 0.28, sp = 0.86, out = [[-W, 0.2], [W, 0.2]], i, s, z = 0.078, flat = function (a, b) { return [a, b, z - 0.004]; };
      arch(-W, W, sp, 1.05, 8, inXY(0)).reverse().forEach(function (p) { out.push([p[0], p[1]]); });
      slab(B, out, -0.062, z, 0.016, 0.16);
      var t0 = B.T.length; B.frame(0.6, 0.2, [[0.04, -0.02], [0.04, 0.16], [0.03, 0.18], [-0.01, 0.23]], { nx: 3, nz: 1, c: 0.02, cap1: true, tint: function (i) { return i === 1 ? 1.35 : 1; } }); B.refine(t0, 0.3);
      B.rib([flat(-0.21, 0.27)].concat(arch(-0.21, 0.21, 0.84, 1.05, 6, flat), [flat(0.21, 0.27)]), 0.04, 0.034, [0, 0, 1]);
      for (s = -1; s <= 1; s += 2) B.rib([flat(s < 0 ? -0.175 : 0.015, 0.68)].concat(arch(s < 0 ? -0.175 : 0.015, s < 0 ? -0.015 : 0.175, 0.76, 0.95, 4, flat), [flat(s < 0 ? -0.015 : 0.175, 0.68)]), 0.026, 0.024, [0, 0, 1]);
      B.rib(ringXY(0, 0.985, 0.082, z - 0.004, 14), 0.024, 0.026, [0, 0, 1], { loop: true });
      B.rib(ringXY(0, 0.985, 0.058, z - 0.004, 16, 4, 0.34), 0.016, 0.018, [0, 0, 1], { loop: true });
      B.rib([flat(-0.2, 0.67), flat(0.2, 0.67)], 0.026, 0.022, [0, 0, 1]);
      text(B, -0.165, 0.165, 0.33, 0.6, 4, z + 0.0025);
      // crockets climbing the gable, two are missing
      arch(-W - 0.004, W + 0.004, sp, 1.05, 5, inXY(0)).forEach(function (p, i) {
        if (i === 0 || i === 5 || i === 10 || i === 2 || i === 9) return;
        var d = p[0] < 0 ? -1 : 1;
        B.tube([[p[0] - d * 0.01, p[1] - 0.01, 0], [p[0] + d * 0.03, p[1] + 0.018, 0], [p[0] + d * 0.045, p[1] + 0.05, 0], [p[0] + d * 0.022, p[1] + 0.056, 0]], rect(0.045, 0.06, 0.012), { point: true, cap0: false, tint: function (i) { return i > 1 ? 1.4 : 1; } });
      });
      B.bar([0, sp + archRise(2 * W, 1.05) - 0.03, 0], [0.004, 1.42, 0], rect(0.07, 0.07, 0.018), { jag: 0.05, capTint: 1.5 });
    });
  };
  // ringed cross on a stepped foot, knotwork on the shaft, one arm broken short
  api.grave3 = function () {
    return grave(237, -0.05, 0.085, 1.25, function (B) {
      var cy = 1.1, z = 0.055, out = [[-0.1, 0.2], [0.1, 0.2], [0.068, cy - 0.17], [0.058, cy - 0.06], [0.17, cy - 0.072], [0.2, cy - 0.05], [0.185, cy - 0.015], [0.215, cy + 0.02], [0.19, cy + 0.076],
        [0.058, cy + 0.06], [0.068, cy + 0.18], [0.09, cy + 0.36], [-0.09, cy + 0.36], [-0.068, cy + 0.18], [-0.058, cy + 0.06], [-0.18, cy + 0.07], [-0.31, cy + 0.092], [-0.31, cy - 0.092], [-0.18, cy - 0.07], [-0.058, cy - 0.06], [-0.068, cy - 0.17]], i;
      slab(B, out, -z + 0.014, z, 0.014, 0.13);
      B.tube(ringXY(0, cy, 0.205, 0, 24), rect(0.05, 0.078, 0.012), { loop: true, up: [0, 0, 1], tint: function (i, j) { return j & 1 ? 1.35 : 1; } });
      B.at(X(MT(0, cy, z - 0.004), RX(PI / 2)), function () { B.lathe([[0.05, 0], [0.046, 0.018], [0.03, 0.02], [0.026, 0.032], [0, 0.04]], 12, { tint: function (i) { return i === 1 ? 0.6 : 1.1; } }); });
      for (var k = 0; k < 2; k++) {
        var p = []; for (i = 0; i <= 15; i++) { var y = lerp(0.31, cy - 0.13, i / 15); p.push([Math.sin(i / 15 * PI * 5) * 0.036 * (k ? -1 : 1), y, z - 0.004 + (k ? 0 : 0.002)]); }
        B.rib(p, 0.02, 0.018, [0, 0, 1]);
      }
      B.rib([[-0.275, cy - 0.055, z - 0.004], [-0.1, cy - 0.038, z - 0.004], [-0.1, cy + 0.038, z - 0.004], [-0.275, cy + 0.055, z - 0.004], [-0.275, cy - 0.055, z - 0.004]], 0.018, 0.014, [0, 0, 1]);
      B.rib([[-0.04, cy + 0.11, z - 0.004], [0.04, cy + 0.11, z - 0.004], [0.055, cy + 0.32, z - 0.004], [-0.055, cy + 0.32, z - 0.004], [-0.04, cy + 0.11, z - 0.004]], 0.018, 0.014, [0, 0, 1]);
      var t0 = B.T.length;
      B.frame(0.5, 0.34, [[0, -0.03], [0, 0.13], [-0.018, 0.15], [-0.07, 0.152]], { nx: 2, c: 0.02, tint: function (i) { return i === 1 ? 1.35 : 1; } });
      B.frame(0.34, 0.2, [[0, 0.14], [0, 0.23], [-0.016, 0.25], [-0.05, 0.255]], { nx: 2, c: 0.02, cap1: true, tint: function (i) { return i === 1 ? 1.35 : 1; } });
      B.refine(t0, 0.3);
    });
  };

  // stone altar: wall at z 0
  api.altar = function () {
    var B = new Builder(241).mat(STONE, 1.15), i, f = B.count();
    B.at(MT(0, 0, 0.265), function () { B.frame(1.7, 0.5, [[0, 0], [0, 0.07], [-0.02, 0.09], [-0.05, 0.125], [-0.055, 0.8], [-0.035, 0.83], [-0.035, 0.85], [0, 0.89], [0, 0.94]], { nx: 8, nz: 2, c: 0.018, tint: function (i) { return i === 1 || i === 5 ? 1.4 : i === 3 ? 0.65 : 1; } }); });
    var z = 0.462, n = 5, w = 1.54;
    for (i = 0; i <= n; i++) B.at(MT(-w / 2 + i * w / n, 0, z + 0.012), function () { B.lathe([[0.04, 0.12], [0.04, 0.145], [0.026, 0.165], [0.023, 0.48], [0.028, 0.495], [0.044, 0.55], [0.046, 0.57]], 8, { tint: function (k) { return k === 0 || k === 5 ? 1.45 : 1; } }); });
    for (i = 0; i < n; i++) {
      var x0 = -w / 2 + i * w / n, x1 = x0 + w / n, xm = (x0 + x1) / 2;
      B.rib(arch(x0 + 0.005, x1 - 0.005, 0.565, 0.8, 6, inXY(z)), 0.052, 0.045, [0, 0, 1]);
      B.rib(arch(x0 + 0.05, xm, 0.52, 0.75, 3, inXY(z)).concat(arch(xm, x1 - 0.05, 0.52, 0.75, 3, inXY(z)).slice(1)), 0.024, 0.026, [0, 0, 1]);
      B.rib(ringXY(xm, 0.655, 0.05, z, 12, 4, 0.28), 0.02, 0.026, [0, 0, 1], { loop: true });
      // relief in the bay: a thorned stem on a stepped foot, or an upturned torch
      if (i === 2) continue;
      var side = i & 1;
      B.at(MT(xm, 0.15, z - 0.004), function () {
        if (side) {
          B.extrude(sym([[0, 0], [0.085, 0], [0.085, 0.03], [0.05, 0.03], [0.05, 0.06], [0.016, 0.06], [0.013, 0.2], [0.07, 0.2], [0.075, 0.235], [0.013, 0.235], [0.018, 0.31], [0, 0.325]]), 0, 0.03, 0.009);
        } else {
          B.tube(curve([[0.01, 0, 0.004], [-0.03, 0.09, 0.012], [0.03, 0.18, 0.012], [-0.012, 0.27, 0.01], [0, 0.33, 0.008]], 9), circ(5, 0.013));
          [[-0.028, 0.09, -1], [0.028, 0.18, 1], [-0.012, 0.25, -1], [0.0, 0.05, 1], [0.0, 0.13, 1], [0.005, 0.22, -1]].forEach(function (q) { B.tube([[q[0], q[1], 0.01], [q[0] + q[2] * 0.035, q[1] + 0.022, 0.018], [q[0] + q[2] * 0.062, q[1] + 0.008, 0.01]], rect(0.02, 0.012), { point: true }); });
        }
      });
    }
    // the slab, chipped along its front edge
    B.mat(STONE, 1.35);
    var slabFrom = B.T.length;
    B.beam([-0.95, 0.99, 0.3], [0.95, 0.99, 0.3], 0.59, 0.1, { b: 0.016, seg: 4, warp: 0.0 });
    B.refine(slabFrom, 0.2);
    B.rough(f, 0.008, 10);
    // altar cloths: old red silk below, a bloodied linen over it
    function cloth(x0, x1, nu, drop, lift, zf, rag, col) {
      B.sheet(nu, 13, function (u, v) {
        var x = lerp(x1, x0, u), fold = Math.sin(x * 31 + lift * 900) * 0.6 + Math.sin(x * 57 + 1) * 0.4, t = v * 13;
        if (t <= 4) return [x, 1.042 + lift + 0.0015 * fold, 0.02 + t / 4 * 0.555];
        if (t <= 5) return [x, 1.037 + lift, zf - 0.004];
        var s = (t - 5) / 8, dr = drop * (1 + rag * noise(x * 11, lift * 99, 3) + rag * 0.5 * noise(x * 31, 1, lift * 70));
        return [x + 0.02 * s * noise(x * 8, 3, 1), 1.02 + lift * 0.5 - s * dr, zf + 0.006 + (0.006 + 0.018 * s) * (fold + 0.6)];
      }, col);
    }
    B.mat(VELVET, 1.15);
    cloth(-0.5, 0.5, 18, 0.36, 0.003, 0.604, 0.04, function (u, v, c) { var hem = v > 0.93; return hem ? [0.13, 0.09, 0.035] : c; });
    B.mat(LINEN);
    cloth(-0.29, 0.31, 14, 0.5, 0.0085, 0.612, 0.3, function (u, v, c) {
      var d = Math.hypot((u - 0.46) * 1.15, (v - 0.3) * 1.2) + 0.1 * noise(u * 6, v * 6, 2), run = noise(u * 13, 0.5, 4) + 0.22 - Math.max(0, v - 0.4) * 0.9 - Math.abs(u - 0.46) * 0.7;
      c = mixc(c, DRIED, 0.75 * smooth(0.33, 0.24, d)); c = mixc(c, BLOOD, smooth(0.25, 0.18, d));
      if (v > 0.3) c = mixc(c, BLOOD, 0.95 * smooth(0.1, 0.25, run));
      return c;
    });
    // goblet and knife
    B.mat(BRASS);
    B.at(X(MT(-0.66, 1.041, 0.34), RZ(0.02)), function () {
      B.lathe([[0.052, 0], [0.05, 0.008], [0.026, 0.02], [0.011, 0.035], [0.01, 0.052], [0.021, 0.064], [0.01, 0.076], [0.014, 0.088], [0.042, 0.108], [0.052, 0.145], [0.051, 0.178], [0.055, 0.182], [0.047, 0.18], [0.044, 0.15]], 16, { cap0: true, tint: function (i) { return i === 11 || i === 4 || i === 0 ? 1.9 : 1; } });
      B.mat(mat(BLOOD, { v: 0.2 })); B.lathe([[0.046, 0.152], [0, 0.152]], 12);
    });
    B.at(X(MT(0.6, 1.05, 0.4), RY(0.5)), function () {
      B.mat(IRON, 2.2); B.loft([[-0.2, 0.001, 0.004], [-0.14, 0.012, 0.005], [0.0, 0.016, 0.006]].map(function (s) { return [s[0], 0.0, -s[1], s[0], s[2], 0, s[0], 0.0, s[1], s[0], -s[2], 0].slice().reverse().reduce(function (a, _, q, l) { if (q % 3 === 2) a.push(l[q], l[q - 1], l[q - 2]); return a; }, []); }), { tint: function (i, j) { return j & 1 ? 1.3 : 0.9; } });
      B.mat(BRASS); B.box(0.004, 0.002, 0, 0.014, 0.016, 0.075, { b: 0.003 }); B.mat(DARKWOOD); B.at(X(MT(0.01, 0.002, 0), RZ(-PI / 2)), function () { B.lathe([[0.008, 0], [0.011, 0.04], [0.009, 0.09], [0.013, 0.1], [0, 0.108]], 7); });
    });
    return B.finish({ ground: true, wall: true, ao: 0.9, paint: function (x, y, zz, nx, ny, nz, c) {
      // blood that ran over the slab and down the front
      var run = noise(x * 15, y * 0.8, 2) + 0.35 - Math.abs(x - 0.02) * 1.5, stone = c[0] < 0.4 && Math.abs(c[0] - c[2]) < 0.09 && c[0] > 0.02;
      if (stone && nz > 0.2 && y > 0.1 && y < 1.036 && zz < 0.604 && run > 0) c = mixc(c, DRIED, 0.85 * smooth(0, 0.25, run));
      return mossy(c, x, y, zz, ny, 0.12, 0.6);
    } });
  };

  // ---- dead trees: thick limbs are one smooth skin, twigs are tubes
  function tree(seed, o) {
    var B = new Builder(seed).mat(BARK, o.tone || 1), R = B.R, caps = [], tubes = [];
    function grow(p, d, L, r, depth, wild) {
      var n = depth === 0 ? 7 : depth === 1 ? 5 : 4, pts = [p], rad = [r], dirs = [d], end = depth === 0 ? 0.5 : 0.35, i;
      var stump = depth === 0 || (depth === 1 && R() < 0.4) || (depth === 2 && R() < 0.25);
      if (stump && depth) { n = Math.max(2, n - 2); end = 0.62; L *= 0.62; }
      var bend = [R() - 0.5, 0, R() - 0.5];
      for (i = 1; i <= n; i++) {
        var t = i / n;
        if (i % 2 === 0) bend = [R() - 0.5, (R() - 0.45) * 0.6, R() - 0.5];
        d = norm([d[0] + bend[0] * wild, d[1] + bend[1] * wild + (depth === 1 ? -0.02 : 0.05), d[2] + bend[2] * wild]);
        p = mad(p, d, L / n);
        pts.push(p); rad.push(r * lerp(1, end, t)); dirs.push(d);
      }
      // thick part into the skin, the rest into a tube that starts inside it
      var cut = 0;
      while (cut < n && rad[cut + 1] > o.thin) { caps.push([pts[cut], pts[cut + 1], rad[cut], rad[cut + 1]]); cut++; }
      if (cut < n) tubes.push({ p: pts.slice(Math.max(cut - 1, 0)), r: rad.slice(Math.max(cut - 1, 0)), stump: stump, depth: depth });
      else if (stump) caps[caps.length - 1].end = true;
      if (depth >= 3) return;
      var kids = depth === 0 ? o.limbs : depth === 1 ? 3 : 2, spin = R() * TAU;
      for (var k = 0; k < kids; k++) {
        var at = depth === 0 ? lerp(o.fork, 0.98, (k + 0.5) / kids) : lerp(0.35, stump ? 0.85 : 1, (k + 0.7) / kids), q = Math.min(Math.floor(at * n), n - 1), u = at * n - q;
        var bp = [lerp(pts[q][0], pts[q + 1][0], u), lerp(pts[q][1], pts[q + 1][1], u), lerp(pts[q][2], pts[q + 1][2], u)], br = lerp(rad[q], rad[q + 1], u);
        spin += 2.4 + R() * 0.7;
        var side = norm(cross(dirs[q + 1], Math.abs(dirs[q + 1][1]) > 0.9 ? [Math.cos(spin), 0, Math.sin(spin)] : [Math.cos(spin), Math.sin(spin), 0.3])), nd = norm(add(mad([0, 0, 0], dirs[q + 1], 0.55), mad([0, depth === 0 ? 0.25 : 0.12, 0], side, 1)));
        grow(bp, nd, L * (depth === 0 ? o.reach : 0.62) * (0.8 + R() * 0.4), br * (depth === 0 ? 0.66 : 0.6), depth + 1, wild * 1.15);
      }
    }
    grow([0, 0.1, 0], norm([o.lean, 1, o.lean * 0.4]), o.h, o.r, 0, o.wild);
    // roots grip the ground
    for (var i = 0; i < o.roots; i++) {
      var a = i / o.roots * TAU + R() * 0.5, p = [Math.cos(a) * o.r * 0.35, o.r * 1.5, Math.sin(a) * o.r * 0.35], L = o.r * (3.0 + R() * 2.2), rr = o.r * (0.45 + R() * 0.2), last = p, lr = rr;
      for (var k = 1; k <= 5; k++) {
        var t = k / 5, aa = a + Math.sin(k * 1.7 + i * 2) * 0.28, y = [0, 0.55, 0.16, 0.07, 0.02, -0.12][k] * o.r * 2, q = [Math.cos(aa) * L * t, y + (k === 3 ? R() * 0.06 : 0), Math.sin(aa) * L * t], nr = rr * (1 - t * 0.82);
        caps.push([last, q, lr, nr]); last = q; lr = nr;
      }
    }
    var lo = [1e9, -0.16, 1e9], hi = [-1e9, 0, -1e9], act = [];
    caps.forEach(function (c) { for (var e = 0; e < 2; e++) for (var j = 0; j < 3; j++) { var m = Math.max(c[2], c[3]) + 0.09; if (j !== 1) lo[j] = Math.min(lo[j], c[e][j] - m); hi[j] = Math.max(hi[j], c[e][j] + m); } });
    function dist(c, x, y, z) { return cap(x, y, z, c[0][0], c[0][1], c[0][2], c[1][0], c[1][1], c[1][2], c[2], c[3]); }
    function prep(x, y, z, rad) {
      var D = caps.map(function (c) { return dist(c, x, y, z); }), m = Math.min.apply(null, D);
      act = caps.filter(function (_, i) { return D[i] < m + 2 * rad + 0.14; });
    }
    function f(x, y, z) {
      var d = 1e3, K = 0.13;
      for (var i = 0; i < act.length; i++) d = smin(d, dist(act[i], x, y, z), K);
      if (d > 0.3 || d < -0.3) return d;
      // the wood twists as it grows: lobes wind up the trunk, bark splits between them
      var tw = y * o.twist, c = Math.cos(tw), s = Math.sin(tw), u = x * c - z * s, v = x * s + z * c, an = Math.atan2(v, u), near = smooth(o.h * 0.55, 0, y) * smooth(1.3, 0.5, Math.hypot(x, z));
      d -= near * o.r * 0.16 * (Math.abs(Math.sin(an * 2.5 + 0.6 * noise(u * 2, y * 0.7, v * 2))) * 1.5 - 0.9);
      d += 0.03 * Math.abs(noise(u * 8, y * 1.3, v * 8)) + 0.02 * noise(x * 3.3, y * 3.3, z * 3.3) - 0.01;
      if (o.hollow) d = smax(d, -ell(x - o.hollow[0], y - o.hollow[1], z - o.hollow[2], 0.11, 0.3, 0.3), 0.05);
      return d;
    }
    B.sdf(f, [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]], 0.056, o.skin, { prep: prep, reg: 9e-4, ao: 1.5, col: function (x, y, z, nx, ny, nz, c) {
      var g = noise(x * 14 * Math.abs(nz) + z * 14 * Math.abs(nx), y * 1.6, 3);
      return mixc(c, [c[0] * 0.35, c[1] * 0.35, c[2] * 0.35], smooth(0.05, 0.45, g));
    } });
    tubes.sort(function (a, b) { return b.r[0] - a.r[0]; });
    var used = B.I.length / 3;
    tubes.forEach(function (t) {
      var n = t.r[0] > 0.055 ? 7 : t.r[0] > 0.028 ? 5 : 3, cost = (t.p.length - 1) * n * 2 + n;
      if (used + cost > o.max) return;
      used += cost;
      var r0 = t.r, m = r0.length - 1;
      B.tube(t.p, circ(n, 1), { r: function (_, i) { return Math.max(r0[i], 0.006) * (t.stump ? 1 : 1 - 0.55 * i / m); }, jag: t.stump ? t.r[m] * 3.5 : 0, point: !t.stump, cap0: false, turn: R() * 3, capTint: 2.6, tint: function (i, j) { return 1 + 0.35 * hash3(i, j, seed); } });
    });
    return B.finish({ ground: true, ao: 0.5, paint: function (x, y, z, nx, ny, nz, c) { return mossy(c, x, y, z, ny * 0.6 + (nz < 0 ? 0.3 : 0), 0.7, 0.8); } });
  }
  api.tree1 = function () { return tree(263, { h: 4.6, r: 0.3, lean: 0.08, wild: 0.5, limbs: 5, fork: 0.42, reach: 0.6, roots: 7, twist: 0.8, thin: 0.072, skin: 3150, max: 4950 }); };
  api.tree2 = function () { return tree(271, { h: 3.4, r: 0.4, lean: -0.2, wild: 0.7, limbs: 5, fork: 0.5, reach: 0.72, roots: 8, twist: 1.2, thin: 0.075, hollow: [0.0, 1.05, 0.42], skin: 3300, max: 4950, tone: 0.9 }); };
  api.tree3 = function () { return tree(283, { h: 5.4, r: 0.28, lean: 0.1, wild: 0.42, limbs: 6, fork: 0.35, reach: 0.42, roots: 6, twist: 0.6, thin: 0.07, skin: 3000, max: 4950, tone: 1.15 }); };

  // a full grain sack, slumped, tied with rope
  api.sack = function () {
    var B = new Builder(291).mat(SACKING);
    B.sdf(function (x, y, z) {
      var d = ell(x, y - 0.2, z, 0.245, 0.235, 0.2); d = smin(d, ell(x - 0.03, y - 0.1, z + 0.01, 0.235, 0.12, 0.205), 0.08);
      d = smax(d, 0.004 - y, 0.05);
      var a = Math.atan2(x - 0.03, z), nk = Math.hypot(x - 0.03, z) - (y < 0.475 ? 0.05 + Math.max(0, 0.46 - y) * 0.75 : 0.048 + (y - 0.475) * 0.62);
      nk = Math.max(nk * 0.8, 0.36 - y, y - 0.585 - 0.016 * Math.sin(a * 3));
      nk += 0.014 * Math.abs(Math.sin(a * 4.5)) * smooth(0.33, 0.45, y);
      d = smin(d, nk, 0.05);
      d += 0.011 * Math.abs(Math.sin(a * 6 + y * 5)) * smooth(0.25, 0.4, y) + 0.009 * Math.abs(noise(x * 7, y * 10, z * 7)) * smooth(0.45, 0.1, y);
      return d;
    }, [-0.27, -0.02, -0.25, 0.29, 0.62, 0.25], 0.024, 680, { ao: 0.7, reg: 2e-4, col: function (x, y, z, nx, ny, nz, c) { var k = 1 + 0.13 * Math.sin(y * 190) * Math.sin(Math.atan2(x, z) * 40); return mixc([c[0] * k, c[1] * k, c[2] * k], [0.02, 0.016, 0.01], 0.75 * smooth(0.12, 0, y + 0.05 * noise(x * 9, 1, z * 9))); } });
    B.mat(ROPE);
    var p = []; for (var i = 0; i < 12; i++) p.push([0.03 + Math.sin(i / 12 * TAU) * 0.055, 0.468 + 0.006 * Math.sin(i), Math.cos(i / 12 * TAU) * 0.055]);
    B.tube(p, circ(5, 0.012), { loop: true, up: [0, 1, 0], tint: function (i, j) { return (i + j) & 1 ? 0.65 : 1.15; } });
    B.tube(curve([[0.04, 0.465, 0.06], [0.06, 0.43, 0.09], [0.075, 0.35, 0.135], [0.06, 0.29, 0.172]], 5), circ(5, 0.0095), { tint: function (i, j) { return (i + j) & 1 ? 0.65 : 1.15; } });
    return B.finish({ ground: true, ao: 0.6 });
  };

  // ---- masonry heaps
  function heap(seed, big, piece) {
    var B = new Builder(seed), i, f;
    B.mat(mat([0.05, 0.046, 0.04], { v: 0.4, f: 10, c2: [0.03, 0.028, 0.022], f2: 4, q: 0.3, k: 60 }));
    f = B.count();
    B.lathe([[0.76, -0.025], [0.64, 0.025], [0.42, 0.11], [0, 0.22]], 24, { r: function (a, i) { return (1 + 0.1 * Math.sin(a * 2 + seed) + 0.07 * Math.sin(a * 5)) * (i === 0 ? 0.98 : 1); } });
    B.rough(f, 0.03, 7);
    B.mat(STONE, 1.15);
    piece(B);
    for (i = 0; i < big; i++) {
      var t = (i + 0.4) / big, r = 0.6 * Math.sqrt(t), a = i * 2.39996 + seed, s = lerp(0.17, 0.09, t) * B.rnd(0.8, 1.25);
      var y = 0.30 * (1 - t * 0.92) + s * 0.12;
      B.at(X(MT(Math.cos(a) * r, y, Math.sin(a) * r), RY(B.rnd(0, 6)), RX(B.rnd(-0.6, 0.6) * (1 - t * 0.6)), RZ(B.rnd(-0.5, 0.5) * (1 - t * 0.6))), function () { var n = B.count(); B.chunk(s * B.rnd(0.9, 1.4), s * B.rnd(0.5, 0.75), s * B.rnd(0.7, 1), i % 3 ? 3 : 1, 0.22, s * 0.08); B.rough(n, 0.006, 12); });
    }
    for (i = 0; i < 11; i++) { a = B.rnd(0, TAU); r = B.rnd(0.5, 0.74); s = B.rnd(0.018, 0.045); B.at(X(MT(Math.cos(a) * r, s * 0.4 + 0.03 * (0.74 - r) * 4, Math.sin(a) * r), RY(a * 5), RZ(0.3)), function () { B.chunk(s, s * 0.7, s * 0.85, 1, 0.6, 0); }); }
    return B.finish({ ground: true, paint: function (x, y, z, nx, ny, nz, c) { var d = smooth(0.75, 1, ny) * 0.35; return mossy(mixc(c, [0.14, 0.13, 0.11], d), x, y, z, ny, 0.1, 0.5); } });
  }
  api.rubble1 = function () {
    return heap(311, 11, function (B) {
      // a length of window tracery sticks out of it
      B.at(X(MT(0.12, 0.2, 0.12), RY(-0.5), RX(-0.75), RZ(0.35)), function () { var p = arch(-0.3, 0.3, 0, 0.9, 5, inXY(0)).slice(0, 8); B.tube(p, rect(0.09, 0.12, 0.028), { up: [0, 0, 1], jag: 0.06, jag0: 0.06, tint: function (i, j) { return j & 1 ? 1.3 : 0.95; } }); });
    });
  };
  api.rubble2 = function () {
    return heap(317, 10, function (B) {
      // a moulded capital on its side
      B.at(X(MT(-0.16, 0.3, 0.12), RY(0.7), RX(1.15)), function () { B.lathe([[0.1, -0.12], [0.105, -0.07], [0.13, -0.06], [0.13, -0.04], [0.11, -0.02], [0.15, 0.06], [0.205, 0.1], [0.21, 0.15], [0.19, 0.16]], 12, { cap0: true, cap1: true, r: function (a, i) { return i > 3 && i < 8 ? 1 + 0.06 * Math.cos(a * 6) : 1; }, tint: function (i) { return i === 2 || i === 6 ? 1.4 : 1; } }); });
    });
  };
  api.rubble3 = function () {
    return heap(331, 11, function (B) {
      // a piece of a column, fluted
      B.at(X(MT(0.14, 0.27, -0.06), RY(0.5), RZ(1.25)), function () { B.lathe([[0.155, -0.24], [0.165, -0.22], [0.165, 0.1], [0.16, 0.2]], 16, { cap0: true, cap1: true, r: function (a, i) { return 1 + 0.05 * Math.cos(a * 8); }, y: function (a, i) { return i === 3 ? 0.06 * Math.sin(a * 2 + 1) : 0; }, tint: function (i, j) { return i === 0 ? 1.3 : 1; } }); });
    });
  };

  // a fallen clustered column, 2.5 m along x
  api.column = function () {
    var B = new Builder(341).mat(STONE, 1.2), n = 32, i;
    var lobe = function (a) { return 0.86 + 0.17 * Math.pow(Math.abs(Math.cos(a * 4)), 0.8); };
    function drum(m, L, r, b0, b1) {
      B.at(X(m, RZ(-PI / 2)), function () {
        var f = B.count();
        B.lathe([[r * 0.95, 0], [r, 0.015], [r, L * 0.33], [r * 0.995, L * 0.66], [r, L - 0.015], [r * 0.95, L]], n, {
          r: lobe, cap0: true, cap1: true, capTint: 1.15,
          y: function (a, i) { return (i < 2 ? b0 : i > 3 ? b1 : 0) * (Math.sin(a + 1) * 0.6 + 0.5 * noise(Math.sin(a) * 3, Math.cos(a) * 3, b0 + b1)); }, tint: function (i) { return i === 0 || i === 4 ? 1.4 : 1; }
        });
        B.rough(f, 0.011, 7);
      });
    }
    drum(X(MT(-1.22, 0.275, 0.03), RY(0.04), RX(0.2)), 0.72, 0.275, 0, 0);
    drum(X(MT(-0.44, 0.27, -0.06), RY(-0.1), RX(0.9)), 0.62, 0.275, 0.0, 0.1);
    drum(X(MT(0.3, 0.262, 0.07), RY(0.16), RX(0.5), RZ(-0.02)), 0.42, 0.27, 0.12, 0);
    // the capital rolled furthest
    B.at(X(MT(0.86, 0.28, -0.03), RY(-0.3), RZ(-PI / 2 - 0.16)), function () {
      var f = B.count();
      B.lathe([[0.23, -0.08], [0.275, -0.07], [0.275, -0.04], [0.235, -0.02], [0.24, 0.05], [0.3, 0.14], [0.27, 0.16], [0.3, 0.21], [0.33, 0.22], [0.33, 0.28], [0.31, 0.295]], 24, {
        cap0: true, cap1: true, r: function (a, i) { return i === 5 ? 1 + 0.09 * Math.cos(a * 8) : i === 4 ? 1 + 0.06 * Math.cos(a * 8) : i === 6 ? 1 - 0.05 * Math.cos(a * 8) : 1; },
        y: function (a, i) { return i === 5 ? 0.03 * Math.cos(a * 8) : 0; }, tint: function (i, j) { return i === 1 || i === 8 || i === 5 ? 1.4 : i === 4 ? (j % 3 === 1 ? 0.6 : 1) : 1; }
      });
      B.rough(f, 0.01, 8);
    });
    [[-0.02, 0.06, 0.4, 0.1], [0.35, 0.05, -0.36, 0.085], [0.2, 0.035, 0.42, 0.055], [-0.6, 0.04, 0.4, 0.06], [0.62, 0.05, 0.38, 0.08], [-0.2, 0.03, -0.4, 0.05], [0.05, 0.07, 0.0, 0.1], [1.0, 0.03, 0.4, 0.045]].forEach(function (c, k) {
      B.at(X(MT(c[0], c[1], c[2]), RY(k * 2.1), RZ(0.2)), function () { B.chunk(c[3] * 1.2, c[3] * 0.65, c[3], 2, 0.3, c[3] * 0.1); });
    });
    return B.finish({ ground: true, paint: function (x, y, z, nx, ny, nz, c) { return mossy(c, x, y, z, ny, 0.16, 0.9); } });
  };

  // round well: stones laid in courses, two posts, a broken roof
  api.well = function () {
    var B = new Builder(351).mat(STONE, 1.15), i, k, n = 12;
    for (k = 0; k < 3; k++) {
      for (i = 0; i < n; i++) {
        var a = (i + (k & 1) * 0.5 + B.rnd(-0.05, 0.05)) / n * TAU;
        B.at(X(RY(a), MT(0, 0.125 + k * 0.248, 0.935 + B.rnd(-0.012, 0.02)), RX(B.rnd(-0.03, 0.03))), function () { B.chunk(0.256 + B.rnd(-0.015, 0.01), 0.124, 0.135, B.R() < 0.15 ? 1 : 0, 0.06, 0.024); });
      }
    }
    B.mat(STONE, 1.35);
    for (i = 0; i < 10; i++) {
      if (i === 6) continue;
      a = (i + 0.5) / 10 * TAU;
      B.at(X(RY(a), MT(0, 0.82 + B.rnd(-0.005, 0.008), 0.945), RX(B.rnd(-0.03, 0.03)), RY(B.rnd(-0.03, 0.03))), function () { B.chunk(0.312, 0.075, 0.152, i === 3 ? 2 : 0, 0.05, 0.02); });
    }
    // inside: mortar behind the stones, the shaft going black, water far below is only a glint
    B.mat(mat([0.03, 0.03, 0.026], { v: 0.3 }));
    B.lathe([[0.83, 0.74], [0.82, 0.45], [0.8, 0.02]], 18, { tint: function (i) { return [0.45, 0.12][i]; } });
    B.mat(mat([0.004, 0.005, 0.006], { v: 0.2 })); B.lathe([[0.81, 0.02], [0, 0.02]], 12);
    // posts, beam, windlass with rope and bucket
    B.mat(WOOD, 0.95);
    for (var s = -1; s <= 1; s += 2) {
      B.beam([s * 1.0, 0.0, 0], [s * 0.97, 2.36, 0], 0.13, 0.12, { b: 0.018, seg: 1, cut: 1, flat: true });
      B.beam([s * 0.985, 1.95, 0.03], [s * 0.98, 2.3, 0.4], 0.07, 0.07, { b: 0.01, flat: true }); B.beam([s * 0.985, 1.95, -0.03], [s * 0.98, 2.3, -0.4], 0.07, 0.07, { b: 0.01, flat: true });
      B.beam([s * 0.98, 2.3, -0.56], [s * 0.98, 2.3, 0.56], 0.08, 0.09, { b: 0.012, flat: true });
      B.beam([s * 0.98, 2.28, 0.6], [s * 0.98, 2.95, -0.02], 0.06, 0.08, { b: 0 }); B.beam([s * 0.98, 2.28, -0.6], [s * 0.98, 2.95, 0.02], 0.06, 0.08, { b: 0 });
    }
    B.beam([-1.08, 2.93, 0], [1.1, 2.9, 0], 0.07, 0.1, { b: 0, seg: 2, sag: 0.02 });
    B.at(X(MT(0, 1.42, 0), RZ(PI / 2)), function () { B.lathe([[0.035, -1.1], [0.038, -0.78], [0.078, -0.775], [0.078, 0.775], [0.038, 0.78], [0.035, 1.14]], 8, { cap0: true, cap1: true, tint: function (i, j) { return 1 + 0.35 * hash3(j, 2, 2); } }); });
    B.mat(IRON); B.tube([[1.06, 1.42, 0], [1.2, 1.42, 0], [1.22, 1.4, 0.02], [1.23, 1.2, 0.14], [1.25, 1.19, 0.15], [1.38, 1.19, 0.15]], circ(5, 0.015));
    B.mat(ROPE);
    for (i = 0; i < 4; i++) B.at(X(MT(-0.08 + i * 0.045, 1.42, 0), RZ(PI / 2)), function () { B.lathe([[0.077, -0.022], [0.1, 0], [0.077, 0.022]], 8, { tint: function (q, j) { return (j & 1 ? 0.75 : 1.1) * (q ? 0.8 : 1); } }); });
    B.tube([[0.0, 1.42, 0.095], [0.002, 1.2, 0.094], [0.004, 1.06, 0.08]], circ(4, 0.012));
    B.at(X(MT(0.004, 0.74, 0.08), RZ(0.07)), function () {
      B.mat(WOOD, 0.8); B.lathe([[0, 0], [0.095, 0], [0.12, 0.2], [0.105, 0.2], [0.088, 0.03], [0, 0.03]], 10, { tint: function (i, j) { return (j & 1 ? 0.7 : 1.1) * (i === 2 ? 1.4 : 1); } });
      B.mat(IRON); B.lathe([[0.112, 0.13], [0.119, 0.132], [0.115, 0.155]], 10, { tint: function (i) { return i ? 1.8 : 1.2; } });
      var h = []; for (i = 0; i <= 8; i++) { var t = i / 8 * PI; h.push([Math.cos(t) * 0.118, 0.18 + Math.sin(t) * 0.14, 0]); } B.tube(h, circ(3, 0.0075));
    });
    // roof boards, half of them gone
    B.mat(WOOD, 0.8);
    for (s = -1; s <= 1; s += 2) {
      for (i = 0; i < 9; i++) {
        if (s > 0 ? i === 4 || i === 5 : i === 1 || i === 6 || i === 7) continue;
        var x = -1.0 + i * 0.25, brk = s > 0 ? i === 3 || i === 6 : i === 2 || i === 5, lo = brk ? B.rnd(0.3, 0.6) : 1.04 + B.rnd(-0.03, 0.05);
        var A = [x + B.rnd(-0.012, 0.012), 2.99, 0.0], E = [x + B.rnd(-0.03, 0.03), 2.99 - 0.68 * lo, s * 0.63 * lo];
        B.beam(A, E, 0.232, 0.024, { b: 0, seg: 2, cut: brk ? 1 : 0, cutTop: true, up: norm([0, 0.63, s * 0.68]), jag1: brk ? 0.22 : 0.02, warp: 0.008 });
      }
    }
    return B.finish({ ground: true, paint: function (x, y, z, nx, ny, nz, c) { return y < 1 ? mossy(c, x, y, z, ny, 0.35, 1) : c; } });
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.CastleModels = Object.assign(root.CastleModels || {}, api);
})(typeof window !== 'undefined' ? window : null);
