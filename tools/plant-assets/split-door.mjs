// 진공 브레이징로의 문을 따로 떼어 경첩에 단다: brazing.glb → brazing.glb (in place).
// node split-door.mjs <brazing.glb>   (needs @gltf-transform/core, extensions, functions, draco3dgltf)
//
// The furnace came as one mesh per material (문, 몸통, 프레임 together). The door is every connected piece in front of the
// shell flange (z < −2.30 m, the furnace's front is −Z in the GLB) inside the door's width (x −0.80…1.80 m): the dome with its
// clamp lugs, the swing arm from the hinge to the hub, the hub and the handle. It goes under a node `door` placed on the hinge
// axis (vertical, at x 1.73 m, z −2.29 m: the middle of the hinge post on the +X side), so turning that node about its own
// Y opens the door. extras.open = the opening angle (deg, about +Y): the door swings out and round to the +X side.
// The flat disc that closed the shell at the flange behind the door is taken out, so the open door shows the inside of the
// chamber (the shell is double-sided) where the load goes, not a white wall. Run once on the converted GLB; a GLB that already has a door node is left as it is.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { draco, prune } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';

const [, , file] = process.argv;
const HINGE = [1.73, 0, -2.29], OPEN = -95, ZMAX = -2.30, XMIN = -0.80, XMAX = 1.80;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.encoder': await draco3d.createEncoderModule(), 'draco3d.decoder': await draco3d.createDecoderModule(),
});
const doc = await io.read(file), root = doc.getRoot();
const furnaces = root.listNodes().filter(n => /^P_furnace_\d+$/.test(n.getName()));
if (!furnaces.length) throw new Error('no P_furnace_* node');
if (furnaces.some(f => f.listChildren().some(c => c.getName() === 'door'))) { console.log('already split'); process.exit(0); }

// door triangles of one primitive: connected pieces (shared or coincident vertices) whose box lies in front of the flange
function doorTris(prim) {
  const P = prim.getAttribute('POSITION'), I = prim.getIndices(), nv = P.getCount(), par = Int32Array.from({ length: nv }, (_, i) => i);
  const find = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; }, v = [0, 0, 0], seen = new Map();
  for (let i = 0; i < nv; i++) { P.getElement(i, v); const k = v.map(x => Math.round(x * 1e4)).join(','); if (seen.has(k)) par[find(i)] = find(seen.get(k)); else seen.set(k, i); }
  for (let t = 0; t < I.getCount(); t += 3) { const a = find(I.getScalar(t)); par[find(I.getScalar(t + 1))] = a; par[find(I.getScalar(t + 2))] = a; }
  const box = new Map();
  for (let i = 0; i < nv; i++) { const r = find(i); P.getElement(i, v); const b = box.get(r) || { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 };
    b.x0 = Math.min(b.x0, v[0]); b.x1 = Math.max(b.x1, v[0]); b.z0 = Math.min(b.z0, v[2]); b.z1 = Math.max(b.z1, v[2]); box.set(r, b); }
  const door = new Set(), cap = new Set();
  for (const [r, b] of box) if (b.z1 < ZMAX && b.x0 > XMIN && b.x1 < XMAX) door.add(r); else if (b.z0 > -2.36 && b.z1 < -2.25 && b.x0 > XMIN && b.x1 < XMAX && b.x1 - b.x0 > 2) cap.add(r);
  const out = [], keep = [];
  for (let t = 0; t < I.getCount(); t += 3) { const r = find(I.getScalar(t)); if (!cap.has(r)) (door.has(r) ? out : keep).push(I.getScalar(t), I.getScalar(t + 1), I.getScalar(t + 2)); }
  return { out, keep };
}
// a new primitive with only the given triangles (vertices compacted), positions moved by −off
function subPrim(prim, tris, off) {
  const map = new Map(), sem = prim.listSemantics(), src = Object.fromEntries(sem.map(s => [s, prim.getAttribute(s)])), data = Object.fromEntries(sem.map(s => [s, []])), idx = [], e = [];
  for (const i of tris) { if (!map.has(i)) { map.set(i, map.size); for (const s of sem) { src[s].getElement(i, e); data[s].push(...(s === 'POSITION' ? e.map((x, k) => x - off[k]) : e)); } } idx.push(map.get(i)); }
  const p = doc.createPrimitive().setMode(prim.getMode()).setMaterial(prim.getMaterial()), buf = root.listBuffers()[0];
  for (const s of sem) p.setAttribute(s, doc.createAccessor().setType(src[s].getType()).setArray(new Float32Array(data[s])).setBuffer(buf));
  p.setIndices(doc.createAccessor().setType('SCALAR').setArray(map.size > 65535 ? new Uint32Array(idx) : new Uint16Array(idx)).setBuffer(buf));
  return p;
}
// the furnace nodes share their meshes: split each mesh once
const done = new Map();
const group = furnaces[0].listChildren()[0];
for (const leaf of group.listChildren()) { const mesh = leaf.getMesh(); if (!mesh || done.has(mesh)) continue;
  const body = doc.createMesh(mesh.getName()), door = doc.createMesh(mesh.getName() + '_door');
  for (const prim of mesh.listPrimitives()) { const { out, keep } = doorTris(prim); if (keep.length) body.addPrimitive(subPrim(prim, keep, [0, 0, 0])); if (out.length) door.addPrimitive(subPrim(prim, out, HINGE)); }
  done.set(mesh, { body, door: door.listPrimitives().length ? door : null });
  console.log(mesh.getName() || '(mesh)', 'door triangles', door.listPrimitives().reduce((s, p) => s + p.getIndices().getCount() / 3, 0));
}
for (const f of furnaces) { const g = f.listChildren()[0], hinge = doc.createNode('door').setTranslation(HINGE).setExtras({ open: OPEN });
  for (const leaf of g.listChildren()) { const d = done.get(leaf.getMesh()); if (!d) continue; leaf.setMesh(d.body);
    if (d.door) hinge.addChild(doc.createNode(leaf.getName() + '_door').setMesh(d.door)); }
  g.addChild(hinge); }
await doc.transform(prune(), draco({ method: 'edgebreaker' }));
await io.write(file, doc);
