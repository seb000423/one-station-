// 자동 도포 셀의 지그 두 판(받침 · 클램프 · 노란 테두리)을 작업대 안쪽으로 들인다: autopaste.glb, autopaste-monitor.glb (in place).
// node set-in-jigs.mjs <file.glb> …   Only the places of the nodes change (the GLB's JSON), the shapes stay as they are.
//
// The jigs came with their front edge past the table's edge. SHIFT (m, cell frame: X along the table, Y toward the AMR) must match
// JIG in paste-motion.mjs. A file that is already moved is left alone.
import { readFileSync, writeFileSync } from 'node:fs';
const SHIFT = [-0.03, -0.065, 0], JIG = /^cell_[3-7]$/;
for (const file of process.argv.slice(2)) {
  const b = readFileSync(file), n = b.readUInt32LE(12), G = JSON.parse(b.subarray(20, 20 + n)), rest = b.subarray(20 + n);
  if (G.asset.extras?.jigsIn) { console.log(file, 'already moved'); continue; }
  let k = 0; for (const q of G.nodes) if (JIG.test(q.name || '')) { q.translation = (q.translation || [0, 0, 0]).map((v, i) => v + SHIFT[i]); k++; }
  G.asset.extras = { ...G.asset.extras, jigsIn: SHIFT };
  let j = Buffer.from(JSON.stringify(G)); j = Buffer.concat([j, Buffer.alloc((4 - j.length % 4) % 4, 0x20)]);
  const h = Buffer.from(b.subarray(0, 20)); h.writeUInt32LE(20 + j.length + rest.length, 8); h.writeUInt32LE(j.length, 12);
  writeFileSync(file, Buffer.concat([h, j, rest])); console.log(file, k, 'nodes');
}
