// 자동 도포 셀의 동작을 만든다: js/plant-data-pastecell.js. node paste-motion.mjs   (needs @gltf-transform/core, extensions, draco3dgltf)
//
// The cycle recorded in the robot simulator has the cooler in the hand from start to end and the dispenser reaching through it.
// This one is worked out from the same two arms (assets/models/plant/autopaste.glb) and the product's own shape
// (product-lite.glb): the 파지 로봇 takes the cooler off jig A by its end flange, holds one side and then, turned over, the other toward the 도포 로봇, whose needle
// runs along the side 2 mm off the surface, always from outside, and sets it down on jig B. Joint angles by damped least
// squares on the arms' own joint chain; the run ends with an error when a point is out of reach or the tool comes into the cooler.
// The 양팔 AMR picks the cooler up with its own grippers: its arm angles for how far out and how high the hand is, as a table.
//
// Frames: cell = the 셀 베이스 part's bottom centre, Z up, m, the AMR side toward +Y (what js/sim-build.js calls the cell frame).
import { readFileSync, writeFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
const ROOT = new URL('../../', import.meta.url), at = p => new URL(p, ROOT);
const CYCLE = 90, HZ = 10;
// where the parts of the cell stand in the cell frame (js/plant-data-autopaste.js: part position − base position)
const HOLD = [0.525, -0.098, 0.75], DISP = [-0.649, 0.030, 0.75];
const JIG = { A: [-0.062, 0.205, 0.805], B: [0.298, 0.205, 0.805] }, JIG_YAW = -90; // the cooler on its jig (js/one-library.js pasteJigs, set-in-jigs.mjs): bottom centre, long side along Y, its end flange toward the AMR
const SHOW = [0.20, -0.05, 1.12], TILT = 25, GAP = 0.002; // where it is held up; the needle's slope (deg); its distance off the surface

/* ---- small maths: 4×4 row-major */
const I4 = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[i * 4 + j] += a[i * 4 + k] * b[k * 4 + j]; return o; };
const fromTQ = (t, [x, y, z, w]) => [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), t[0], 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), t[1], 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), t[2], 0, 0, 0, 1];
const rot = (a, r) => { const s = Math.sin(r / 2); return fromTQ([0, 0, 0], [a[0] * s, a[1] * s, a[2] * s, Math.cos(r / 2)]); };
const inv = m => { const o = I4(); for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) o[i * 4 + j] = m[j * 4 + i]; o[i * 4 + 3] = -(m[i] * m[3] + m[4 + i] * m[7] + m[8 + i] * m[11]); } return o; };
const pt = (m, p) => [0, 1, 2].map(i => m[i * 4] * p[0] + m[i * 4 + 1] * p[1] + m[i * 4 + 2] * p[2] + m[i * 4 + 3]);
const dir = (m, p) => [0, 1, 2].map(i => m[i * 4] * p[0] + m[i * 4 + 1] * p[1] + m[i * 4 + 2] * p[2]);
const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k), len = a => Math.hypot(...a), unit = a => { const l = len(a) || 1; return a.map(v => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], D = Math.PI / 180;
const solve = (A, b) => { const n = b.length, M = A.map((r, i) => [...r, b[i]]); for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]]; for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } } return M.map((r, i) => r[n] / r[i]); };

/* ---- joint chains out of the GLB */
const raw = readFileSync(at('assets/models/plant/autopaste.glb')), G = JSON.parse(raw.subarray(20, 20 + raw.readUInt32LE(12)));
const byName = (root, name) => { const w = [root]; while (w.length) { const i = w.shift(); if (G.nodes[i].name === name) return i; w.push(...(G.nodes[i].children || [])); } throw new Error('no node ' + name); };
const top = n => G.nodes.findIndex(q => q.name === n), parent = new Map(); G.nodes.forEach((q, i) => (q.children || []).forEach(c => parent.set(c, i)));
const loc = i => { const q = G.nodes[i]; return fromTQ(q.translation || [0, 0, 0], q.rotation || [0, 0, 0, 1]); };
/** links from the part's own origin (Z up) to `end`: fixed matrix before each joint, the joint's axis in its parent frame */
function chain(part, joints, end, axes, base) { const root = top(part), up = fromTQ([0, 0, 0], [Math.SQRT1_2, 0, 0, Math.SQRT1_2]); let i = byName(root, end); const path = []; while (i !== root) { path.unshift(i); i = parent.get(i); }
  const seg = []; let fix = mul(base, up); // the GLB is Y up under the part node: turn back to Z up
  for (const n of path) { const k = joints.indexOf(G.nodes[n].name); if (k < 0) { fix = mul(fix, loc(n)); continue; }
    const q = G.nodes[n], ax = axes ? axes[k] : q.extras.axis; // own = the axis in the joint's own frame (AMR); else in its parent frame
    seg.push({ fix, t: fromTQ(q.translation || [0, 0, 0], [0, 0, 0, 1]), r: fromTQ([0, 0, 0], q.rotation || [0, 0, 0, 1]), ax: unit(ax), own: !!axes }); fix = I4(); }
  return { seg, end: fix }; }
const fk = (c, a) => { let m = I4(); c.seg.forEach((s, i) => { m = mul(mul(m, s.fix), s.t); m = s.own ? mul(mul(m, s.r), rot(s.ax, a[i])) : mul(mul(m, rot(s.ax, a[i])), s.r); }); return mul(m, c.end); };
/** joint angles (rad) that bring `tip` to p with the tool's Z along z (and its X along x when given) */
function ik(c, a0, tip, p, z, x, it = 200) { let a = a0.slice(); const n = a.length, err = q => { const m = fk(c, q), e = sub(p, pt(m, tip)); const ez = cross(dir(m, [0, 0, 1]), z), d = dir(m, [0, 0, 1]).reduce((s, v, i) => s + v * z[i], 0);
    const r = [...e, ...(d < -0.9 ? ez.map(v => v + 0.3) : ez).map(v => v * 0.3)]; if (x) r.push(...cross(dir(m, [1, 0, 0]), x).map(v => v * 0.2)); return r; };
  for (let k = 0; k < it; k++) { const e = err(a); if (len(e) < 1e-5) break; const J = a.map((_, j) => { const b = a.slice(); b[j] += 1e-5; return err(b).map((v, i) => (v - e[i]) / 1e-5); });
    const m = e.length, A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => { let s = i === j ? 2e-5 : 0; for (let q = 0; q < m; q++) s += J[i][q] * J[j][q]; return s; })), g = Array.from({ length: n }, (_, i) => { let s = 0; for (let q = 0; q < m; q++) s -= J[i][q] * e[q]; return s; });
    let da = solve(A, g); const mx = Math.max(...da.map(Math.abs)); if (mx > 0.2) da = da.map(v => v * 0.2 / mx); a = a.map((v, i) => v + da[i]); }
  const m = fk(c, a); return { a, e: len(sub(p, pt(m, tip))), ang: Math.acos(Math.min(1, dir(m, [0, 0, 1]).reduce((s, v, i) => s + v * z[i], 0))) / D }; }

/* ---- the cooler: bottom centre, Z up, long side along X (as js/sim-build.js places it) */
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
const prod = (await io.read(at('assets/models/plant/product-lite.glb').pathname)).getRoot(), V = [], T = [];
for (const n of prod.listNodes()) { const M = n.getMesh(); if (!M) continue; for (const p of M.listPrimitives()) { const P = p.getAttribute('POSITION'), I = p.getIndices(), o = V.length, v = []; for (let i = 0; i < P.getCount(); i++) { P.getElement(i, v); V.push([v[0], -v[2], v[1]]); } for (let i = 0; i < I.getCount(); i += 3) T.push([0, 1, 2].map(k => o + I.getScalar(i + k))); } }
const hit = (o, d) => { let best = Infinity; for (const t of T) { const [a, b, c] = t.map(i => V[i]), e1 = sub(b, a), e2 = sub(c, a), h = cross(d, e2), k = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2]; if (Math.abs(k) < 1e-12) continue; const s = sub(o, a), u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / k; if (u < 0 || u > 1) continue; const q = cross(s, e1), w = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / k; if (w < 0 || u + w > 1) continue; const l = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / k; if (l > 1e-6 && l < best) best = l; } return best; };
const topZ = 1 - hit([0, 0, 1], [0, 0, -1]); console.log('cooler', T.length, 'triangles, top at its middle', topZ.toFixed(3));
/** the outermost point of the side facing `s` (±1, along the cooler's Y) seen by the needle at (x, z) */
const side = (s, x, z) => { let y = -Infinity; for (const [dx, dz] of [[0, 0], [0.006, 0], [-0.006, 0], [0, 0.006], [0, -0.006]]) { const h = hit([x + dx, s, z + dz], [0, -s, 0]); if (h < 2) y = Math.max(y, 1 - h); } return y; };

/* ---- 파지 / 도포 로봇 */
const J6 = ['J1', 'J2', 'J3', 'J4', 'J5', 'J6'], place = p => fromTQ(p, [0, 0, 0, 1]);
const H = chain('P_robot_hold', J6, 'hold_flange', null, place(HOLD)), N = chain('P_robot_disp', J6, 'disp_flange', null, place(DISP)), TIP = [0, 0, 0.3];
/* the 파지 로봇's three jaws close round the cooler's end flange, between its bolt lobes, as the hand was designed to: the hand's axis square to
   the plate, through its middle. GRIP = the hand's frame (origin at the flange's middle between the jaws, JAW from the hand's own origin) in the cooler's frame */
const OUTW = [-0.7809, 0.6247, 0], ALONG = [0.6247, 0.7809, 0], MID = add(add([0, 0, 0.054], OUTW, 0.1365), ALONG, -0.092), JAW = [0, 0, 0.0765], ROLL = -17;
const GRIP = (() => { const c = Math.cos(ROLL * D), n = Math.sin(ROLL * D), x = [ALONG[0] * c, ALONG[1] * c, n], z = OUTW.map(v => -v), y = cross(z, x); return [x[0], y[0], z[0], MID[0], x[1], y[1], z[1], MID[1], x[2], y[2], z[2], MID[2], 0, 0, 0, 1]; })();
/** the cooler standing at p, turned over by `over` (deg) about its own long line */
const put = (p, yaw, over = 0) => mul(mul(fromTQ(add(p, [0, 0, MID[2]]), [0, 0, 0, 1]), rot([0, 0, 1], yaw * D)), mul(rot([1, 0, 0], over * D), fromTQ([0, 0, -MID[2]], [0, 0, 0, 1])));
const rad = q => q.map(v => v * D);
const keysH = [], keysN = []; let ah = rad([-51, 100, -57, 47, 78, -17]), an = rad([-156, -14, -38, 115, 22, 0]);
/** the hand where it holds a cooler standing at p (or `off` back from it along its own axis) */
const hold = (t, p, what, off = 0, over = 0) => { const G = mul(put(p, JIG_YAW, over), GRIP), z = dir(G, [0, 0, 1]), r = ik(H, ah, JAW, add(pt(G, [0, 0, 0]), z, -off), z, dir(G, [1, 0, 0])); if (r.e > 0.002 || r.ang > 1) throw new Error(`파지 ${what}: ${(r.e * 1000).toFixed(1)} mm, ${r.ang.toFixed(1)}°`); ah = r.a; keysH.push([t, ah]); };
const up = p => [p[0], p[1], p[2] + 0.13], BACK = 0.04, REST = [0.20, -0.05, 1.20], OVER = 180;
const TG = 5, TR = 82; // the jaws close on the flange at jig A / open at jig B (s)
/** from one place to another in small steps, turned over on the way */
const carry = (t0, t1, p, o0, q, o1, n, what) => { for (let k = 1; k <= n; k++) { const u = k / n; hold(t0 + (t1 - t0) * u, p.map((v, i) => v + (q[i] - v) * u), what, 0, o0 + (o1 - o0) * u); } };
hold(0, REST, '대기'); hold(3, JIG.A, 'A 앞', BACK); hold(4.5, JIG.A, 'A'); keysH.push([5.4, ah]); hold(6.5, up(JIG.A), 'A 위'); carry(6.5, 9.5, up(JIG.A), 0, SHOW, 0, 4, '들기 1'); keysH.push([41.5, ah]);
carry(41.5, 46, SHOW, 0, SHOW, OVER, 12, '뒤집기'); keysH.push([77, ah]); // the other side: turned over about its long line, the flange still on the AMR's side
carry(77, 80, SHOW, OVER, up(JIG.B), 0, 10, 'B로'); // back the same way: it lies on B as it lay on A
hold(81.3, JIG.B, 'B'); keysH.push([82.4, ah]); hold(83.4, JIG.B, 'B 앞', BACK); hold(84.6, up(JIG.B), 'B 앞 위', BACK); keysH.push([87, keysH[0][1]], [CYCLE, keysH[0][1]]);

/** the needle's way over the side held toward it: up one seam, along the top edge, down the other, back along the bottom */
const heldAt = s => put(SHOW, JIG_YAW, s ? OVER : 0), needle = [Math.cos(TILT * D), 0, -Math.sin(TILT * D)]; // from the 도포 로봇 (−X) toward the cooler
function bead(s) { const X = 0.085, z0 = 0.045, z1 = Math.min(0.12, topZ - 0.02), way = [[-X, z0], [-X, z1], [X, z1], [X, z0], [-X, z0]], out = []; const M = heldAt(s), fs = dir(M, [0, 1, 0])[0] < 0 ? 1 : -1; // the side that faces −X
  for (let k = 1; k < way.length; k++) { const n = Math.max(2, Math.round(len(sub(way[k], way[k - 1])) / 0.01)); for (let i = k > 1 ? 1 : 0; i <= n; i++) { const [x, z] = way[k - 1].map((v, q) => v + (way[k][q] - v) * i / n), y = side(fs, x, z) * fs; out.push(pt(M, [x, y, z])); } }
  // no jumps in depth between points: the needle keeps to the outermost of its neighbours
  const dep = out.map((_, i) => Math.min(...out.slice(Math.max(0, i - 2), i + 3).map(q => q[0]))); return out.map((q, i) => [dep[i], q[1], q[2]]); }
const point = (t, p, off, what) => { const q = add(p, needle, -off), r = ik(N, an, TIP, q, needle, null); if (r.e > 0.001 || r.ang > 1.5) throw new Error(`도포 ${what}: ${(r.e * 1000).toFixed(1)} mm, ${r.ang.toFixed(1)}°`); an = r.a; keysN.push([t, an]); };
point(0, bead(0)[0], 0.24, '대기'); const wait_ = an; keysN.push([9, an]);
for (const [s, t0, t1] of [[0, 12, 40], [1, 48, 76]]) { const b = bead(s); point(t0 - 1.4, b[0], 0.12, '접근'); b.forEach((p, i) => point(t0 + (t1 - t0) * i / (b.length - 1), p, GAP, `${s + 1}면 ${i}`)); point(t1 + 1, b[b.length - 1], 0.12, '빠짐'); if (!s) keysN.push([46, an]); }
keysN.push([80, wait_], [CYCLE, wait_]);

const ease = u => u * u * (3 - 2 * u);
const sample = keys => { const out = []; for (let i = 0; i <= CYCLE * HZ; i++) { const t = i / HZ; let k = 1; while (k < keys.length - 1 && keys[k][0] < t) k++; const [t0, a] = keys[k - 1], [t1, b] = keys[k], long = t1 - t0 > 0.95, u = Math.max(0, Math.min(1, (t - t0) / (t1 - t0 || 1))), w = long ? ease(u) : u; out.push(a.map((v, j) => v + (b[j] - v) * w)); } return out; };
const TH = sample(keysH), TN = sample(keysN);
// the cooler in the hand: the hand's own frame → the cooler's
const onA = mul(fromTQ(JIG.A, [0, 0, 0, 1]), rot([0, 0, 1], JIG_YAW * D)), rel = mul(inv(fk(H, TH[TG * HZ])), onA);
/* ---- checks: the tool against the cooler, the needle's distance while it runs, both hands' joint steps */
let near = 1, nearAt = 0, tipMin = 1, tipMax = 0, step_ = 0;
for (let i = 0; i <= CYCLE * HZ; i++) { const t = i / HZ, M = t < TG ? onA : t > TR ? mul(fk(H, TH[TR * HZ]), rel) : mul(fk(H, TH[i]), rel), m = fk(N, TN[i]), W = V.map(v => pt(M, v));
  const a = pt(m, [0, 0, -0.05]), b = pt(m, [0, 0, 0.2]), ab = sub(b, a), l2 = ab.reduce((s, v) => s + v * v, 0), tip = pt(m, TIP); let d = 1, dt = 1;
  for (const w of W) { const u = Math.max(0, Math.min(1, sub(w, a).reduce((s, v, k) => s + v * ab[k], 0) / l2)); d = Math.min(d, len(sub(w, add(a, ab, u))) - 0.036); dt = Math.min(dt, len(sub(w, tip))); }
  if (d < near) { near = d; nearAt = t; } if ((t >= 12 && t <= 40) || (t >= 48 && t <= 76)) { tipMin = Math.min(tipMin, dt); tipMax = Math.max(tipMax, dt); }
  if (i) for (const Q of [TH, TN]) step_ = Math.max(step_, ...Q[i].map((v, j) => Math.abs(v - Q[i - 1][j]) * HZ / D)); }
const endM = mul(fk(H, TH[TR * HZ]), rel); console.log(`도포 몸통과 쿨러 최소 간격 ${(near * 1000).toFixed(0)} mm (${nearAt} s) · 니들 끝에서 가까운 꼭짓점 ${(tipMin * 1000).toFixed(0)}…${(tipMax * 1000).toFixed(0)} mm · 관절 최고 속도 ${step_.toFixed(0)}°/s · B에 놓인 자리`, [endM[3], endM[7], endM[11]].map(v => v.toFixed(3)), 'yaw', (Math.atan2(endM[4], endM[0]) / D).toFixed(1));
if (near < 0.01) throw new Error('도포 로봇이 쿨러에 닿음');

/* ---- 양팔 AMR (two 7-axis arms, each with its own two-finger gripper: js/one-library.js amrHands). AMR frame: Z up, X = its front, Y = its left.
   The right hand holds the cooler by its end flange, the upright flat plate: one finger flat on each face, coming in slantwise from
   above beside the bolt hole; it is lowered over the plate and lifted off it. While the AMR drives, the left hand's fingers lie under the
   body. Joint angles stay inside the arm's published working range
   (the limits published for this open-source arm; the sign of J2 is turned: + = to the left here). */
const AX = [[0, 0, 1], [1, 0, 0], [0, 0, 1], [0, 1, 0], [0, 0, 1], [1, 0, 0], [0, 1, 0]], arm = s => chain('P_amr', [1, 2, 3, 4, 5, 6, 7].map(i => `${s}_link${i}`), `${s}_link7`, AX, I4());
const LIMIT = { l: [[-75, 75], [-9, 90], [-85, 85], [0, 135], [-85, 85], [-40, 40], [-80, 80]], r: [[-75, 75], [-90, 9], [-85, 85], [0, 135], [-85, 85], [-40, 40], [-80, 80]] };
const HAND = [0, 0, 0.18]; // the finger tips' middle in link 7's frame
const ARM = { l: arm('l'), r: arm('r') }, SHOULDER = pt(fk(chain('P_amr', [], 'l_link1', AX, I4()), []), [0, 0, 0])[2]; // with the column all the way up
// the end flange: its plane's direction in the cooler's own frame (level), where the finger tips hold it, how steep the fingers come in (deg)
const PLATE = [0.625, 0.781, 0], NECK = [-0.1825, -0.0103, 0.056], STEEP = 25, SIDE = -0.03; // SIDE: the right hand's lane, right of the AMR's middle
/** the arm's angles with its finger tips at p, fingers along z, the hand's flat side up along x; kept inside LIMIT, close to `rest` where it is free */
function reachTo(s, a0, p, z, x, rest, what) { const c = ARM[s], lim = LIMIT[s].map(q => q.map(v => v * D)); let a = a0.slice(); const err = q => { const m = fk(c, q); return [...sub(p, pt(m, HAND)), ...cross(dir(m, [0, 0, 1]), z).map(v => v * 0.25), ...cross(dir(m, [1, 0, 0]), x).map(v => v * 0.25)]; };
  for (let k = 0; k < 400; k++) { const e = err(a), J = a.map((_, j) => { const b = a.slice(); b[j] += 1e-5; return err(b).map((v, i) => (v - e[i]) / 1e-5); }), free = k < 240 ? 3e-5 : 1e-8;
    const A = a.map((_, i) => a.map((_, j) => { let t = i === j ? (k < 240 ? 1e-5 : 1e-6) + free : 0; for (let q = 0; q < 9; q++) t += J[i][q] * J[j][q]; return t; })), g = a.map((_, i) => { let t = free * (rest[i] - a[i]); for (let q = 0; q < 9; q++) t -= J[i][q] * e[q]; return t; });
    let d = solve(A, g); const mx = Math.max(...d.map(Math.abs)); if (mx > 0.2) d = d.map(v => v * 0.2 / mx); a = a.map((v, i) => Math.max(lim[i][0], Math.min(lim[i][1], v + d[i]))); }
  const m = fk(c, a), ang = Math.max(...[[2, z], [0, x]].map(([k, v]) => { const u = dir(m, [0, 1, 2].map(i => +(i === k))); return Math.acos(Math.min(1, u.reduce((t, q, i) => t + q * v[i], 0))) / D; })), e = len(sub(p, pt(m, HAND)));
  if (what && (e > 0.0015 || ang > 0.5)) throw new Error(`양팔 AMR ${what}: ${(e * 1000).toFixed(1)} mm, ${ang.toFixed(1)}°`); return { a, e, ang }; }
// the right arm: finger tips `out` ahead of the AMR's middle, `up` from the shoulders. The corner close in and high is out of reach: ok(out, up) says what the run may use
const span = (a, b, d) => Array.from({ length: Math.round((b - a) / d) + 1 }, (_, i) => +(a + i * d).toFixed(3)), OUT = span(0.42, 0.6, 0.015), UP = span(-0.36, 0, 0.015);
const okAt = (o, u) => u < -0.23 ? o <= 0.555 : u < -0.19 ? o <= 0.585 : u <= -0.12 || (o >= 0.46 + (u + 0.12) * 0.4), restR = [-10, -8, 0, 95, 0, 0, 0].map(v => v * D), restL = [10, 8, 0, 95, 0, 0, 0].map(v => v * D), FWD = [1, 0, 0], TOP = [0, 0, 1],
  IN = add(PLATE.map(v => v * Math.cos(STEEP * D)), TOP, -Math.sin(STEEP * D)), FLAT = add(PLATE.map(v => v * Math.sin(STEEP * D)), TOP, Math.cos(STEEP * D)); // the fingers' direction along the plate; the hand's flat side
const right = OUT.map(() => []), from = OUT.indexOf(0.525), lvl = UP.indexOf(-0.195), tcp = (o, u) => [o, SIDE, SHOULDER + u];
for (let i = from; i < OUT.length; i++) right[i][lvl] = reachTo('r', i > from ? right[i - 1][lvl] : [20, -18, -17, 92, 35, 30, -47].map(v => v * D), tcp(OUT[i], UP[lvl]), IN, FLAT, restR, 'x').a;
for (let i = from - 1; i >= 0; i--) right[i][lvl] = reachTo('r', right[i + 1][lvl], tcp(OUT[i], UP[lvl]), IN, FLAT, restR, 'x').a;
OUT.forEach((o, i) => { for (const d of [-1, 1]) for (let k = lvl + d; k >= 0 && k < UP.length; k += d) right[i][k] = reachTo('r', right[i][k - d], tcp(o, UP[k]), IN, FLAT, restR, okAt(o, UP[k]) && `오른팔 ${o} / ${UP[k]}`).a; });
// the table is read between its points: how far off the finger tips are then
let off = 0; for (let i = 0; i < OUT.length - 1; i++) for (let k = 0; k < UP.length - 1; k++) { if (![i, i + 1].every(p => [k, k + 1].every(q => okAt(OUT[p], UP[q])))) continue; const a = right[i][k].map((_, n) => (right[i][k][n] + right[i + 1][k][n] + right[i][k + 1][n] + right[i + 1][k + 1][n]) / 4); const d = len(sub(pt(fk(ARM.r, a), HAND), tcp((OUT[i] + OUT[i + 1]) / 2, (UP[k] + UP[k + 1]) / 2))); if (d > off) { off = d; if (d > 0.0015) console.log('  성긴 곳', OUT[i], UP[k], (d * 1000).toFixed(1)); } }
// the left arm: beside the chest (0) → out, below and under the cooler the right hand holds at `out` / `up` (1). Fingers level, 40° to the right, their tops against the body's underside
const CARRY = { out: 0.44, up: -0.16, psi: 40 }, lz = [Math.cos(CARRY.psi * D), -Math.sin(CARRY.psi * D), 0], under = [CARRY.out + 0.14, SIDE + 0.03, SHOULDER + CARRY.up - NECK[2] - 0.0115];
const way_ = [[under, lz], [add(under, TOP, -0.04), lz], [add(add(under, lz, -0.14), TOP, -0.07), lz], [[0.36, 0.23, SHOULDER - 0.27], FWD]], left = []; let al = reachTo('l', restL, under, lz, TOP, restL, '왼팔 받침').a; // worked out from the cooler back to the chest: one way of bending all along
for (let k = 1; k < way_.length; k++) for (let i = k > 1 ? 1 : 0; i <= 8; i++) { const u = i / 8, p = way_[k - 1][0].map((v, q) => v + (way_[k][0][q] - v) * u), z = unit(way_[k - 1][1].map((v, q) => v + (way_[k][1][q] - v) * u)); al = reachTo('l', al, p, z, TOP, restL, `왼팔 ${k}-${i}`).a; left.unshift(al); }
const used = [...right.flatMap((r, i) => r.filter((_, k) => okAt(OUT[i], UP[k])))], rng_ = Q => Q[0].map((_, n) => `J${n + 1} ${Math.round(Math.min(...Q.map(q => q[n])) / D)}…${Math.round(Math.max(...Q.map(q => q[n])) / D)}`).join(' · ');
console.log(`양팔 AMR 어깨 ${SHOULDER.toFixed(3)} m · 표 사이 손끝 오차 최대 ${(off * 1000).toFixed(1)} mm\n오른팔 ${rng_(used)}\n왼팔 ${rng_(left)}`);
if (off > 0.002) throw new Error('표가 너무 성김');

const deg = Q => Q.map(r => r.map(v => +(v / D).toFixed(2))), mm = v => v.map(x => Math.round(x * 1000));
writeFileSync(at('js/plant-data-pastecell.js'), `// 자동 도포 셀 한 대의 동작 (tools/plant-assets/paste-motion.mjs): one cycle of the two arms, J1…J6 in deg from their built pose, ${HZ} rows a\n// second; when the hand closes on the cooler and opens (s); where the cooler lies on jig A / B (mm, cell frame, yaw deg); the cooler in\n// the 파지 로봇's flange frame (row-major 4 × 4, m); the 양팔 AMR's right arm\n// (deg) for its finger tips out × up, its left arm from beside the chest to under the cooler. Generated, do not edit by hand.\n`
  + `window.ONE_PLANT_DATA.pastecell = ${JSON.stringify({ cycle: CYCLE, grip: TG, release: TR, jigA: mm(JIG.A), jigB: mm(JIG.B), jigYaw: JIG_YAW, inHand: rel.map(v => +v.toFixed(5)), jaws: { shut: 13.5, open: 20 }, arms: { out: OUT, up: UP, axes: AX, shoulder: +SHOULDER.toFixed(4), side: SIDE, neck: NECK, carry: CARRY, r: right.map(q => q.map(a => a.map(v => +(v / D).toFixed(2)))), l: left.map(a => a.map(v => +(v / D).toFixed(2))) } }).slice(0, -1)},\n"tracks":{\n"hold":${JSON.stringify(deg(TH))},\n"disp":${JSON.stringify(deg(TN))}}};\n`);
