// 조립 셀의 셀 베이스에서 레이저 각인 부스를 떼어 따로 놓을 수 있게 한다: assembly.glb → assembly.glb (in place).
// node split-mark.mjs <assembly.glb>   (needs @gltf-transform/core, extensions, functions, draco3dgltf)
//
// The cell came with its whole base (tables, frames, the marking booth, the cabinet and the bench beside it) as one object,
// P_base. That node stays as it is (예시 공정 A and saved factories use it). Two nodes are added, each on its own bottom centre:
// P_base_line = the base without everything past the CF 검사 table (cell x < −5.4 m), P_mark = the marking booth alone. The
// cabinet and the bench are left out of both. Prints the size and place of the two for js/plant-machines.js (MARK).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { draco, prune } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';

const [, , file] = process.argv, BASE = [-0.0005, 0]; // P_base's bottom centre in the cell (m), js/plant-data.js
const END = -5.4, BOOTH = { x: -6.15, y: 1.03 };
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.encoder': await draco3d.createEncoderModule(), 'draco3d.decoder': await draco3d.createDecoderModule(),
});
const doc = await io.read(file), root = doc.getRoot(), base = root.listNodes().find(n => n.getName() === 'P_base');
if (!base) throw new Error('no P_base'); if (root.listNodes().some(n => n.getName() === 'P_mark')) { console.log('already split'); process.exit(0); }
const buf = root.listBuffers()[0], out = { P_base_line: [], P_mark: [] }, inv = base.getWorldMatrix(); if (inv[12] || inv[13] || inv[14]) console.log('P_base stands at', inv.slice(12, 15));
base.traverse(leaf => { const mesh = leaf.getMesh(); if (!mesh) return; const M = leaf.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) { const P = prim.getAttribute('POSITION'), I = prim.getIndices(), pick = { P_base_line: [], P_mark: [] }, v = [0, 0, 0];
    const w = i => { P.getElement(i, v); return [0, 1, 2].map(k => M[k] * v[0] + M[4 + k] * v[1] + M[8 + k] * v[2] + M[12 + k]); };
    for (let t = 0; t < I.getCount(); t += 3) { const ids = [0, 1, 2].map(k => I.getScalar(t + k)), c = ids.map(w).reduce((s, q) => [s[0] + q[0] / 3, s[1] - q[2] / 3], BASE);
      if (c[0] > END) pick.P_base_line.push(...ids); else if (c[1] < BOOTH.y && ids.every(i => w(i)[0] + BASE[0] < BOOTH.x)) pick.P_mark.push(...ids); }
    for (const [name, ids] of Object.entries(pick)) if (ids.length) out[name].push({ prim, ids, M, w }); } });
for (const [name, list] of Object.entries(out)) { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const { ids, w } of list) for (const i of ids) w(i).forEach((x, k) => { lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); });
  const off = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2], mesh = doc.createMesh(name);
  for (const { prim, ids, M, w } of list) { const map = new Map(), idx = [], sem = prim.listSemantics(), data = Object.fromEntries(sem.map(s => [s, []])), e = [];
    for (const i of ids) { if (!map.has(i)) { map.set(i, map.size); for (const s of sem) { prim.getAttribute(s).getElement(i, e);
        if (s === 'POSITION') data[s].push(...w(i).map((x, k) => x - off[k])); else if (s === 'NORMAL') { const n = [0, 1, 2].map(k => M[k] * e[0] + M[4 + k] * e[1] + M[8 + k] * e[2]), l = Math.hypot(...n) || 1; data[s].push(...n.map(x => x / l)); } else data[s].push(...e); } } idx.push(map.get(i)); }
    const p = doc.createPrimitive().setMode(prim.getMode()).setMaterial(prim.getMaterial());
    for (const s of sem) p.setAttribute(s, doc.createAccessor().setType(prim.getAttribute(s).getType()).setArray(new Float32Array(data[s])).setBuffer(buf));
    p.setIndices(doc.createAccessor().setType('SCALAR').setArray(map.size > 65535 ? new Uint32Array(idx) : new Uint16Array(idx)).setBuffer(buf)); mesh.addPrimitive(p); }
  root.listScenes()[0].addChild(doc.createNode(name).addChild(doc.createNode(name + '_mesh').setMesh(mesh)));
  console.log(name, 'size', [hi[0] - lo[0], hi[2] - lo[2], hi[1] - lo[1]].map(x => Math.round(x * 1000)), 'at', [off[0] + BASE[0], -off[2] + BASE[1], off[1]].map(x => Math.round(x * 1000))); }
await doc.transform(prune({ keepExtras: true }), draco({ method: 'edgebreaker' }));
await io.write(file, doc);
