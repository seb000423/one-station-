// The product (EGR 쿨러) as one light mesh for the simulation, where hundreds stand on the carts and jigs at once:
// product.glb → product-lite.glb: every part joined into one mesh, simplified, no textures (js/sim-build.js gives it its material).
// node lite-product.mjs <product.glb> <product-lite.glb> [ratio 0.2] [error 0.02]
// (needs @gltf-transform/core, extensions, functions, draco3dgltf, meshoptimizer)
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { draco } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3dgltf';

const [, , src, dst, ratio = 0.2, error = 0.02] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.encoder': await draco3d.createEncoderModule(), 'draco3d.decoder': await draco3d.createDecoderModule(),
});
await MeshoptSimplifier.ready;
const root = (await io.read(src)).getRoot(), pos = [], idx = [], seen = new Map(), v = [0, 0, 0];
const at = p => { const k = p.map(x => Math.round(x * 2e4)).join(); if (!seen.has(k)) { seen.set(k, pos.length / 3); pos.push(...p); } return seen.get(k); };
for (const n of root.listNodes()) { const m = n.getMesh(), M = n.getWorldMatrix(); if (!m) continue;
  for (const p of m.listPrimitives()) { const P = p.getAttribute('POSITION'), I = p.getIndices();
    const id = Array.from({ length: P.getCount() }, (_, i) => { P.getElement(i, v); return at([0, 1, 2].map(r => M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2] + M[12 + r])); });
    for (let i = 0; i < I.getCount(); i += 3) { const t = [0, 1, 2].map(k => id[I.getScalar(i + k)]); if (new Set(t).size === 3) idx.push(...t); } } }
const P0 = new Float32Array(pos), [ids] = MeshoptSimplifier.simplify(new Uint32Array(idx), P0, 3, Math.floor(idx.length / 3 * ratio) * 3, +error);
// normals per corner, smooth across edges flatter than 40°
const tri = ids.length / 3, fn = [], by = new Map(), sub = (a, b) => a.map((x, i) => x - b[i]), g = i => [P0[i * 3], P0[i * 3 + 1], P0[i * 3 + 2]];
for (let t = 0; t < tri; t++) { const [a, b, c] = [0, 1, 2].map(k => g(ids[t * 3 + k])), u = sub(b, a), w = sub(c, a), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  fn.push(n); for (let k = 0; k < 3; k++) { const i = ids[t * 3 + k]; if (!by.has(i)) by.set(i, []); by.get(i).push(t); } }
const len = n => Math.hypot(...n) || 1, dot = (a, b) => (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / len(a) / len(b), op = [], on = [], oi = [], key = new Map();
for (let t = 0; t < tri; t++) for (let k = 0; k < 3; k++) { const i = ids[t * 3 + k], n = [0, 0, 0]; for (const q of by.get(i)) if (dot(fn[q], fn[t]) > 0.766) for (let a = 0; a < 3; a++) n[a] += fn[q][a];
  const l = len(n), nn = n.map(x => x / l), h = i + ':' + nn.map(x => Math.round(x * 50)).join(); if (!key.has(h)) { key.set(h, op.length / 3); op.push(...g(i)); on.push(...nn); } oi.push(key.get(h)); }
const doc = new Document(), buf = doc.createBuffer(), acc = (type, a) => doc.createAccessor().setType(type).setArray(a).setBuffer(buf);
const prim = doc.createPrimitive().setAttribute('POSITION', acc('VEC3', new Float32Array(op))).setAttribute('NORMAL', acc('VEC3', new Float32Array(on))).setIndices(acc('SCALAR', new Uint32Array(oi)));
doc.createScene().addChild(doc.createNode('P_product_lite').setMesh(doc.createMesh('P_product_lite').addPrimitive(prim)));
await doc.transform(draco()); await io.write(dst, doc);
console.log(idx.length / 3, '->', tri, 'triangles,', op.length / 3, 'vertices');
