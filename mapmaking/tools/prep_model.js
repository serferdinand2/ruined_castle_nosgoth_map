// One model for the castle from a downloaded glTF file:
//   node tools/prep_model.js '<recipe as JSON>' assets/polyhaven
// Writes JSON: triangles, size, and one group per material with its arrays as base64.
// Positions and picture coordinates are 16-bit steps inside `box` / `uvBox`, normals 8-bit,
// colours 8-bit square roots. `light` is the same with far fewer triangles, for far away.
//   node tools/prep_model.js own    -> the same for every model in preview/src/models_*.js
'use strict';
const fs = require('fs'), path = require('path');
const { simplify } = require('./simplify.js');

function matrixOf(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, t[0], t[1], t[2], 1];
}
function times(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

function read(recipe, home) {
  const dir = path.join(home, recipe.from), g = JSON.parse(fs.readFileSync(path.join(dir, recipe.from + '.gltf')));
  const files = g.buffers.map(b => {
    const at = path.resolve(dir, decodeURIComponent(b.uri));
    if (!at.startsWith(path.resolve(dir) + path.sep)) throw new Error('file outside the model: ' + b.uri);
    return fs.readFileSync(at);
  });
  const KIND = { 5121: [1, 'readUInt8'], 5123: [2, 'readUInt16LE'], 5125: [4, 'readUInt32LE'], 5126: [4, 'readFloatLE'] }, WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  function array(i) {
    const a = g.accessors[i], v = g.bufferViews[a.bufferView], [size, get] = KIND[a.componentType], w = WIDTH[a.type], step = v.byteStride || size * w;
    const from = (v.byteOffset || 0) + (a.byteOffset || 0), out = new Array(a.count * w), file = files[v.buffer];
    for (let e = 0; e < a.count; e++) for (let k = 0; k < w; k++) out[e * w + k] = file[get](from + e * step + k * size);
    return out;
  }
  const groups = new Map();
  function walk(i, above) {
    const n = g.nodes[i], m = times(above, matrixOf(n));
    if (n.mesh !== undefined && (!recipe.parts || recipe.parts.includes(n.name))) {
      const M = n.skin !== undefined ? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] : m;   // a skinned part already lies where it belongs
      for (const p of g.meshes[n.mesh].primitives) {
        const name = g.materials[p.material].name;
        if ((recipe.drop || []).some(d => name.includes(d))) continue;
        if (!groups.has(p.material)) groups.set(p.material, { position: [], normal: [], uv: [], index: [] });
        const o = groups.get(p.material), base = o.position.length / 3, P = array(p.attributes.POSITION), N = array(p.attributes.NORMAL), U = array(p.attributes.TEXCOORD_0);
        for (let v = 0; v < P.length; v += 3) {
          const at = [0, 1, 2].map(r => M[r] * P[v] + M[4 + r] * P[v + 1] + M[8 + r] * P[v + 2] + M[12 + r]);
          const s = [0, 1, 2].map(c => 1 / (M[c * 4] ** 2 + M[c * 4 + 1] ** 2 + M[c * 4 + 2] ** 2));       // normals of a scaled part
          const d = [0, 1, 2].map(r => M[r] * N[v] * s[0] + M[4 + r] * N[v + 1] * s[1] + M[8 + r] * N[v + 2] * s[2]), l = Math.hypot(...d) || 1;
          o.position.push(...at); o.normal.push(...d.map(x => x / l));
        }
        for (const u of U) o.uv.push(u);
        for (const x of array(p.indices)) o.index.push(x + base);
      }
    }
    (n.children || []).forEach(c => walk(c, m));
  }
  g.scenes[g.scene || 0].nodes.forEach(i => walk(i, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
  if (!groups.size) throw new Error('no such parts in ' + recipe.from);
  const picture = t => t ? g.images[g.textures[t.index].source].uri : null;
  return [...groups].map(([i, mesh]) => {
    const m = g.materials[i], p = m.pbrMetallicRoughness || {};
    return { mesh, name: m.name, color: p.baseColorFactor || null, look: { map: picture(p.baseColorTexture), normal: picture(m.normalTexture), arm: picture(p.metallicRoughnessTexture) } };
  });
}

function stand(groups, how, scale) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  groups.forEach(g => g.mesh.position.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); }));
  const mid = k => (lo[k] + hi[k]) / 2;
  const at = { floor: [mid(0), lo[1], mid(2)], hang: [mid(0), hi[1], mid(2)], wall: [mid(0), mid(1), lo[2]], flat: [mid(0), lo[1], mid(2)] }[how];
  groups.forEach(g => { g.mesh.position = g.mesh.position.map((v, i) => (v - at[i % 3]) * scale); });
  return [0, 1, 2].map(k => +((hi[k] - lo[k]) * scale).toFixed(3));
}

function packed(mesh) {
  const steps = (list, w) => {
    const lo = new Array(w).fill(1e9), hi = new Array(w).fill(-1e9);
    list.forEach((v, i) => { lo[i % w] = Math.min(lo[i % w], v); hi[i % w] = Math.max(hi[i % w], v); });
    return { box: [lo, hi], data: Uint16Array.from(list, (v, i) => hi[i % w] > lo[i % w] ? Math.round((v - lo[i % w]) / (hi[i % w] - lo[i % w]) * 65535) : 0) };
  };
  const text = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64'), colour = mesh.color ? { color: text(Uint8Array.from(mesh.color, v => Math.round(Math.sqrt(Math.min(1, v)) * 255))) } : {}, p = steps(mesh.position, 3), u = steps(mesh.uv, 2), points = mesh.position.length / 3;
  return { ...colour, points, box: p.box, uvBox: u.box, position: text(p.data), uv: text(u.data), normal: text(Int8Array.from(mesh.normal, v => Math.round(v * 127))),
    index: text(points < 65536 ? Uint16Array.from(mesh.index) : Uint32Array.from(mesh.index)) };
}

function prepare(recipe, home) {
  const groups = read(recipe, home), all = groups.reduce((s, g) => s + g.mesh.index.length / 3, 0);
  for (const g of groups) g.mesh = simplify(g.mesh, Math.max(60, Math.floor(recipe.triangles * g.mesh.index.length / 3 / all)));
  const size = stand(groups, recipe.stand, recipe.scale || 1);
  return { size, was: all, triangles: groups.reduce((s, g) => s + g.mesh.index.length / 3, 0), groups: groups.map(g => Object.assign({ name: g.name, color: g.color, look: g.look }, packed(g.mesh), { light: packed(lighter(g.mesh)) })) };
}

function lighter(mesh) { return simplify(mesh, Math.max(80, Math.floor(mesh.index.length / 3 * 0.14)), true); }

// our own models, as their files make them
function own(name) {
  const models = Object.assign({}, require('../preview/src/models_dead.js'), require('../preview/src/models_things.js'));
  if (!name) return Object.keys(models).filter(k => typeof models[k] === 'function');
  const mesh = models[name](), small = lighter(mesh), box = [0, 1, 2].map(k => { let lo = 1e9, hi = -1e9; for (let i = k; i < mesh.position.length; i += 3) { lo = Math.min(lo, mesh.position[i]); hi = Math.max(hi, mesh.position[i]); } return +(hi - lo).toFixed(3); });
  small.color = []; small.from.forEach(v => small.color.push(mesh.color[v * 3], mesh.color[v * 3 + 1], mesh.color[v * 3 + 2]));
  return { size: box, triangles: mesh.index.length / 3, groups: [Object.assign({ name, color: null, look: {} }, packed(mesh), { light: packed(small) })] };
}

if (require.main === module) {
  const [what, where] = process.argv.slice(2);
  process.stdout.write(JSON.stringify(what === 'own' ? own(where) : prepare(JSON.parse(what), where)));
}
module.exports = { prepare, read, own };
