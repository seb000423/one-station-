// ONE SIMULATION, ?sim=<id>: runs a simulation saved in ONE BUILDER (「▶ 시뮬레이션 저장」, js/sim-saves.js): the factory
// laid out in Factory Builder with the machines saved in Machine Builder, as they were when saved. Without an id it
// shows the saved list to pick from.
// Each machine works from its card (cycle time, yield). Parts follow the process flows drawn in Factory Builder:
// they ride through a machine along its own route (its conveyors), leave at its outlet and are carried to the next
// inlet by what the flow names (conveyor, AMR, forklift, worker). Nothing teleports: every part is one object from
// the raw-material pallet to the finished-goods pallet. A browser demo run, not the server DES (R1 §2 principle 7).
(() => {
  'use strict';
  const $ = id => document.getElementById(id), T = window.THREE, L = window.OneLibrary, HUD = window.OneHud;
  const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /* 시뮬레이션을 고른 것만 돌립니다 (ONE BUILDER 「▶ 시뮬레이션 저장」, js/sim-saves.js): ?sim=<id>.
     id가 없으면 시뮬레이션 목록을 보여 주고 고르기를 기다립니다. VR 헤드셋(/vr, ?vr=코드)은 데스크톱이 연 시뮬레이션을 엽니다. */
  const SV = window.OneSimSaves, qs = new URLSearchParams(location.search), vrFollow = /^\d{6}$/.test(qs.get('vr') || '') || location.pathname.replace(/\/$/, '') === '/vr';
  const simId = qs.get('sim') || (vrFollow ? SV.current : null), chosen = simId ? SV.get(simId) : null;
  if (!chosen) { pickList(simId ? '고른 시뮬레이션을 이 브라우저에서 찾지 못했습니다 · 목록에서 다시 골라 주세요' : ''); return; }
  const mirror = !!qs.get('mirror'); // mirror = ONE MONITOR runs this page in a hidden frame and draws it itself (js/monitor-sim.js): no picture, no clock of its own
  const showroom = !mirror && !qs.get('measure');
  if (showroom) SV.current = chosen.id; // measure = opened in a hidden frame by scenario compare, only to read this save's line
  // (plain copies: the example factory / machines come frozen, and the products are filtered out of them below)
  const copy = o => o && JSON.parse(JSON.stringify(o));
  const P = window.OnePlant, fdoc = copy(chosen.factory), lib = copy(P ? P.withPlant(chosen.machines || {}) : chosen.machines || {});
  // products set out in advance on the example stations (before the builder removed them): not shown, products enter the line
  if (!read('one.build.factory.noprod')) { const isProd = x => x?.params?.src === 'product' && !x.params.feed; if (fdoc) fdoc.blocks = fdoc.blocks.filter(b => !isProd(b));
    for (const [id, m] of Object.entries(lib)) if (id.startsWith('plant-')) for (const d of Object.values(m.versions || {})) d.nodes = d.nodes.filter(x => !isProd(x)); }

  // header: this page now shows the builder's factory
  $('crumb').textContent = chosen.name; monBtn();
  $('modes').hidden = true; $('player').hidden = $('rail').hidden = $('kpi').hidden = true;

  // one stage for the page: a run started again (the time bar going back, ONE_SIMB.reset) keeps the renderer, the camera
  // and a VR session; the previous run takes its objects, chips, labels and loop away first
  const again = !!window.ONE_SIMB_STAGE, NEXT = window.ONE_SIMB_NEXT || {}; window.ONE_SIMB_NEXT = null;
  if (window.ONE_SIMB && window.ONE_SIMB.dispose) window.ONE_SIMB.dispose();
  const stage = window.ONE_SIMB_STAGE || (window.ONE_SIMB_STAGE = window.OneStage.create($('c'), showroom ? { fov: 26, look: 'showroom' } : undefined)), { camera } = stage;
  let disposed = false; const mine = [];   // DOM nodes this run added (chips, labels)
  if (!fdoc || (!fdoc.machines?.length && !fdoc.blocks?.length && !fdoc.nav?.paths?.length)) { $('loading').innerHTML = `ONE BUILDER의 공장이 비어 있습니다.<br>Factory Builder에서 설비를 놓거나 ‘예시 공정 불러오기’를 누르면 여기서 돌아갑니다.<br><br><a class="btn pri" href="/build" style="text-decoration:none">ONE BUILDER로 가기</a>`; return; }

  const SC = window.OneScene.create({ lib: () => lib }), root = new T.Group(); stage.world.add(root);
  const items = SC.factoryItems(fdoc), objs = new Map();
  /* cells with their own program (Machine Builder: robot / 작업자 programs, 동작 순서): run here exactly as in 동작 시험 —
     the machine's own objects in its frame (js/one-run.js engine), placed where the cell stands. Its split objects in the
     factory are not built a second time. The cell runs its own works round after round (it is not a station of the flow). */
  /* no people in the simulation (user 2026-12-20): the figures of 작업자 (a machine's operators, a worker placed in the factory,
     the person standing at a library machine) are not shown; their programs still run, so the parts they carry move on
     their own along the same way */
  const noPeople = o => o.traverse(x => { if (x.name === 'operator' || x.name === 'person') x.visible = false; });
  const progDoc = it => { if (it.path !== 'machines' || !it.local) return null; const d = SC.localDoc(it.local); return d && d.programs?.length && d.sequence?.steps?.length ? d : null; };
  const progIds = new Set(items.filter(progDoc).map(it => it.id));
  const linear = hex => new T.Color(hex).convertSRGBToLinear();
  const wall = showroom && new T.MeshStandardMaterial({ color: linear(0xd3d7dc), roughness: 0.8, envMapIntensity: 0.65 });
  const heights = [], xr = stage.renderer.xr;
  const setHeights = vr => {
    for (const { o, full, low } of heights) {
      o.scale.y = vr ? full : low;
      o.updateMatrixWorld(true);
    }
  };
  const enterVR = () => setHeights(true), exitVR = () => setHeights(false);
  if (showroom) {
    wall.userData.noStudio = true;
    L.mat('walkg').color.copy(linear(0xb3bfbc));
    for (const role of ['mark', 'markw']) L.mat(role).color.copy(linear(0xdfe2e6));
    xr.addEventListener('sessionstart', enterVR);
    xr.addEventListener('sessionend', exitVR);
  }
  const styleObject = (o, path) => {
    if (path === 'building.walls' || path === 'building.openings') {
      const bounds = new T.Box3().setFromObject(o), height = bounds.max.y - bounds.min.y;
      if (height > 0.35) heights.push({ o, full: o.scale.y, low: o.scale.y * 0.35 / height });
      if (path === 'building.walls') o.traverse(x => { if (x.isMesh) x.material = wall; });
    } else if (path === 'nav.paths') {
      const color = linear(0x7f9fc6);
      o.traverse(x => {
        if (!x.isMesh && !x.isLine) return;
        if (x.geometry.type === 'CircleGeometry') { x.visible = false; return; }
        x.material.color.copy(color);
        Object.assign(x.material, { transparent: true, opacity: 0.35, depthWrite: false });
      });
    }
  };
  for (const it of items) { if (it.path === 'blocks' && progIds.has(it.item.parent ?? it.item.params?.cell)) continue;
    if (it.path === 'nav.paths' && it.item.kind === 'amr') continue; // drawn together as lanes (below)
    let o; try { o = SC.buildFactoryObj(it, fdoc); } catch (e) { continue; } noPeople(o);
    if (showroom) styleObject(o, it.path);
    root.add(o); objs.set(it.id, { o, it }); }
  if (showroom) setHeights(xr.isPresenting);
  const lanes = SC.laneObj(fdoc.nav?.paths); root.add(lanes);

  // floor: the plant area edged by a painted yellow safety line (100 mm) on the concrete, the stage grid underneath
  const r = SC.slabRect(fdoc), w = (r.x1 - r.x0) / 1000, d = (r.y1 - r.y0) / 1000, c = SC.toS([(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, 0]);
  const slab = new T.Group(), lw = 0.1, paint = new T.MeshStandardMaterial({ color: 0x7a3a00, metalness: 0, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 });
  paint.userData.noStudio = true;
  if (showroom) { paint.color.copy(linear(0xa9b0b9)); paint.transparent = true; paint.opacity = 0.5; }
  for (const [sx, sz, px, pz] of [[w + lw, lw, 0, -d / 2], [w + lw, lw, 0, d / 2], [lw, d - lw, -w / 2, 0], [lw, d - lw, w / 2, 0]]) {
    const s = new T.Mesh(new T.PlaneGeometry(sx, sz).rotateX(-Math.PI / 2), paint); s.position.set(px, 0, pz); s.receiveShadow = true; slab.add(s); }
  slab.position.set(c.x, 0.003, c.z); stage.overlay.add(slab); stage.real();
  const m = Math.max(w, d) * 0.35 + 6; stage.setBounds(new T.Box3(new T.Vector3(c.x - w / 2 - m, 0, c.z - d / 2 - m), new T.Vector3(c.x + w / 2 + m, 6, c.z + d / 2 + m))); stage.setGrid(0.5, 5);
  const fitAll = () => stage.fit(new T.Box3().setFromPoints([SC.toS([r.x0, r.y0, 0]), SC.toS([r.x1, r.y1, 4000])]), 1.05);
  if (!again) fitAll();

  // machine cards: instance override → saved machine card → library card
  const machines = items.filter(it => it.path === 'machines').map(it => {
    const x = it.item, def = it.def && L.FACTORY[it.def], ov = x.cardOverride || {};
    let card = {}, name = x.name;
    if (it.local) { const doc = SC.localDoc(it.local); card = doc?.card || {}; name = name || lib[it.local.id]?.name; }
    else if (def) { card = { cycle_time: x.params?.cycle_time ?? def.params.cycle_time, ok_rate: x.params?.ok_rate ?? def.params.ok_rate }; name = name || def.name; }
    const ctRaw = ov.cycle_time ?? card.cycle_time ?? null, ok = ov.ok_rate ?? card.ok_rate ?? 1, cond = SC.condOf(it);
    // the 3D run moves single parts: machines side by side / people at once share the work (cycle ÷ how many)
    const ct = ctRaw && cond.mode !== 'batch' ? ctRaw / cond.parallel : ctRaw;
    return { it, code: x.tagPrefix.split('.').pop(), name: name || '설비', ct, ctRaw, ok, cond, uph: cond.perDay ? cond.perDay / 24 * ok : ct ? 3600 / ct * ok : null };
  });
  const flowIds = new Set((fdoc.flows || []).flatMap(f => [f.from.split('.')[0], f.to.split('.')[0]])), rated = machines.filter(x => x.uph && (!flowIds.size || flowIds.has(x.it.id))), // a machine on no flow does not hold the line up
    bn = rated.length ? rated.reduce((a, b) => (b.uph < a.uph ? b : a)) : null;
  // the bottleneck: its cell outline on the floor in glowing amber (a thick frame just outside the cell's footprint)
  const ringAt = o => { const b = new T.Box3().setFromObject(o), s = b.getSize(new T.Vector3()), ctr = b.getCenter(new T.Vector3()), w = s.x + 0.6, d = s.z + 0.6, t = 0.12;
    const mat = new T.MeshStandardMaterial({ color: 0, emissive: new T.Color(stage.PAL.amber), emissiveIntensity: 3, roughness: 1, metalness: 0, transparent: true, opacity: 0.9, depthWrite: false }), g = new T.Group();
    for (const [x, z, a, c] of [[0, -d / 2, w + t, t], [0, d / 2, w + t, t], [-w / 2, 0, t, d], [w / 2, 0, t, d]]) { const m = new T.Mesh(new T.PlaneGeometry(a, c).rotateX(-Math.PI / 2), mat); m.position.set(x, 0, z); g.add(m); }
    g.position.set(ctr.x, 0.014, ctr.z); g.renderOrder = 1; g.traverse(m => m.layers.enableAll()); stage.world.add(g); return g; };
  const bn0 = bn ? ringAt(objs.get(bn.it.id).o) : null;

  const flows = (fdoc.flows || []).filter(f => objs.has(f.from.split('.')[0]) && objs.has(f.to.split('.')[0]));
  const DEF_CT = 30; // a machine without a cycle time on its card runs at 30 s (shown as 가정)

  /* ------------------------------------------------------------------ run model */
  const rng = (s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; })(20261103);
  const WORKP = {}, nodeDef = n => { const d = L.BLOCKS[n.blockType]; if (d && n.blockType === 'model-part' && n.params?.cls === 'work') return WORKP[n.blockType] || (WORKP[n.blockType] = Object.assign(Object.create(d), { work: true })); return d; };
  const cells = [...progIds].map(id => { const { it, o: fo } = objs.get(id), doc = JSON.parse(JSON.stringify(progDoc(it))), g = new T.Group(), map = new Map(), t = it.item.transform;
    fo.visible = false; root.add(g); SC.placeObj(g, t.position, t.rotation[2] || 0);
    /* a mirrored cell (params.mirror, left and right swapped): its document is mirrored across the cell's X axis — every
       object's place and turn, each object built as its mirror image (not the robots: an arm is near symmetric and its
       joints must keep their hand to reach), the product seats and every program point — so the robots and workers run
       the same program on the other hand */
    const mir = !!it.item.params?.mirror;
    if (mir) { for (const n of doc.nodes) { const M = L.mirrorAt(n); n.transform.position = M.position; n.transform.rotation[2] = M.yaw; if (Array.isArray(n.params?.nest)) n.params.nest[1] = -n.params.nest[1];
        const cv = n.params?.convey; if (cv && +n.params.d > +n.params.w) cv.dir = -(cv.dir || 1); } // a rail running along Y now carries the other way
      for (const pr of doc.programs || []) for (const pt of pr.points || []) if (Array.isArray(pt.tcp)) pt.tcp[1] = -pt.tcp[1]; }
    for (const n of doc.nodes) { let ob; try { ob = L.buildBlock(n.blockType, n.params); } catch (e) { continue; } if (mir && n.params?.kind !== 'robot') ob.scale.z *= -1; SC.placeObj(ob, n.transform.position, n.transform.rotation[2]); ob.userData.node = n; noPeople(ob); g.add(ob); map.set(n.id, { obj: ob }); }
    const c = { id, it, g, doc, map, name: it.item.name || doc.meta.name, rounds: 0, wait: 0 };
    c.eng = window.OneRun.create({ doc: () => doc, objs: () => map, nodeDef, nodeCode: n => n.params.tag || '', placeObj: SC.placeObj, ov: g, rng, hits: false, fixed: true,
      log: txt => { if (!c.cart && !c.belt?.users.length && /제품 단계: 레이저 각인/.test(txt)) c.made = (c.made || 0) + 1; }, // a cell saved with its own older program: finished at the marking
      onDrop: (id, q) => handOver(c, id, q) });
    /* the cell's own cart (제품 적재 대차, its 작업자 puts each finished part into it): the part itself goes on along the line —
       the 작업자 lets go of it in front of the cart and it becomes the line's part at that very place */
    c.cart = doc.nodes.find(n => n.blockType === 'product-cart' && Array.isArray(n.params.points)) || null; c.done = [];
    /* or its own belt out of the line (예시 공정 B): on = the parts on it, first the one nearest the end; s = how far along (mm) */
    const bn_ = doc.nodes.find(n => n.blockType === 'belt-conveyor' && Array.isArray(n.params.points));
    if (bn_) { const q = bn_.transform.position, a = (bn_.transform.rotation[2] || 0) * Math.PI / 180, L2 = bn_.params.length / 2, e = k => cellW(c, [q[0] + k * L2 * Math.cos(a), q[1] + k * L2 * Math.sin(a), bn_.params.h]);
      c.belt = { node: bn_, a: e(-1), b: e(1), len: bn_.params.length, v: +bn_.params.speed || 300, drop: +bn_.params.drop || 220, end: bn_.params.length - 222, on: [], users: [], by: null, run: 0 };
      c.belt.yaw = Math.atan2(c.belt.b[1] - c.belt.a[1], c.belt.b[0] - c.belt.a[0]) * 180 / Math.PI; }
    return c; });
  function cellW(c, p) { const t = c.it.item.transform, a = (t.rotation[2] || 0) * Math.PI / 180; return [t.position[0] + p[0] * Math.cos(a) - p[1] * Math.sin(a), t.position[1] + p[0] * Math.sin(a) + p[1] * Math.cos(a), (t.position[2] || 0) + (p[2] || 0)]; }
  const beltAt = (B, d) => B.a.map((v, i) => v + (B.b[i] - v) * d / B.len);
  // the 작업자 lets go of a finished part over the belt: it is the line's part from there on
  function toBelt(c, id, q) { const B = c.belt, at = cellW(c, [q.p[0], q.p[1], q.z]), to = beltAt(B, B.drop); if (Math.hypot(at[0] - to[0], at[1] - to[1]) > 600) return false;
    const node = c.doc.nodes.find(n => n.id === id), pt = newPart(at, (c.it.item.transform.rotation[2] || 0) + (q.yaw ?? (node.transform.rotation[2] || 0))), e = { pt, s: B.drop, ready: false };
    c.map.get(id).obj.visible = false; delete c.eng.RUN.works[id]; c.made = (c.made || 0) + 1; B.on.push(e); animate(pt, [at, to], 0.4, () => { e.ready = true; }, B.yaw + 180); return true; } // its end flange comes last: toward the 양팔 AMR that stands past the belt's end
  function beltStep(c, dt) { const B = c.belt; let moving = false;
    // while a 양팔 AMR lifts the first part off, the next one waits a part's length behind
    B.on.forEach((e, i) => { if (!e.ready) return; const max = i ? B.on[i - 1].s - 430 : B.end - (B.by && B.took ? 430 : 0), s_ = Math.min(max, e.s + B.v * dt); if (s_ > e.s + 0.01) { e.s = s_; moving = true; setPos(e.pt, beltAt(B, e.s)); } });
    if (moving) B.run += B.v * dt; L.BLOCKS['belt-conveyor'].pose(c.map.get(B.node.id).obj, B.node.params, { BELT: B.run }); }
  function handOver(c, id, q) { if (c.belt?.users.length) return toBelt(c, id, q); if (!c.cart || !c.out || Math.hypot(q.p[0] - c.cart.transform.position[0], q.p[1] - c.cart.transform.position[1]) > 1500) return false;
    const t = c.it.item.transform, a = (t.rotation[2] || 0) * Math.PI / 180, o = c.map.get(id).obj, node = c.doc.nodes.find(n => n.id === id);
    const pt = newPart([t.position[0] + q.p[0] * Math.cos(a) - q.p[1] * Math.sin(a), t.position[1] + q.p[0] * Math.sin(a) + q.p[1] * Math.cos(a), (t.position[2] || 0) + q.z]);
    pt.yaw = (t.rotation[2] || 0) + (q.yaw ?? (node.transform.rotation[2] || 0)); setPos(pt, pt.p); o.visible = false; delete c.eng.RUN.works[id]; c.made = (c.made || 0) + 1; c.done.push(pt); return true; }
  // ready = every model of the cells has arrived (a robot still loading has no arm yet): the clock starts then, on every screen alike
  const cellsReady = () => cells.every(c => { for (const v of c.map.values()) if (v.obj.getObjectByName('placeholder')) return false; return true; });
  function cellStart(c) { const E = c.eng; for (const r of Object.values(E.ROB.run)) Object.assign(r, { on: false, line: -1, seg: null, prev: false, grip: null, arc: false });
    E.resetRun(); for (const n of c.doc.nodes) if (nodeDef(n)?.work) { const o = c.map.get(n.id)?.obj; if (o) { SC.placeObj(o, n.transform.position, n.transform.rotation[2]); o.visible = true; o.userData.stage = null; E.stageFx(o, n.params.stage0 ?? 6); } }
    Object.assign(E.AUTO, { on: true, i: 0, phase: 'wait', t: 0, waited: 0 }); c.wait = 0; }
  // one step of a cell: its frame is the world while it steps (rays, IK and set-down work in the machine's own coordinates)
  const keepP = new T.Vector3(), keepQ = new T.Quaternion();
  function cellStep(c, dt) { const g = c.g; keepP.copy(g.position); keepQ.copy(g.quaternion); g.position.set(0, 0, 0); g.quaternion.identity(); g.updateMatrixWorld(true);
    // params.playRate: the recorded program played faster (예시 공정 B: 1.6), in more half-steps of the same length
    if (c.belt?.users.length) c.eng.RUN.tags[`${c.belt.node.params.tag}_FULL`] = c.belt.on.some(e => e.s < c.belt.drop + 430); // the belt's start is taken: the 작업자 waits with the part
    if (c.cart && c.out) c.eng.RUN.tags[`${c.cart.params.tag}_FULL`] = !!c.done.length || !!c.out.from.outQ || (!!c.out.carts && !c.out.src.some(sp => c.out.carts.some(x => x.spot === sp && x.parts.length < c.out.cap))); // no room: the 작업자 waits with the part
    c.acc = (c.acc || 0) + 2 * Math.max(1, +c.it.item.params?.playRate || 1); for (; c.acc >= 1; c.acc--) c.eng.step(dt / 2);
    g.position.copy(keepP); g.quaternion.copy(keepQ); // its objects' world matrices follow when the frame is drawn
    // the round is over when the sequence waits on its last step with every program at rest: the next round starts with the works back on the trays
    const E = c.eng, steps = c.doc.sequence.steps, idle = !Object.values(E.ROB.run).some(r => r.on) && !Object.values(E.WK.run).some(w => w.on);
    if (E.AUTO.i === steps.length - 1 && E.AUTO.phase === 'wait' && idle) { if ((c.wait += dt) > 4) { c.rounds++; cellStart(c); } } else c.wait = 0; }
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] || 0) - (b[2] || 0));
  const polyLen = pts => pts.reduce((s, p, i) => s + (i ? dist(pts[i - 1], p) : 0), 0);
  function along(pts, u) { const total = polyLen(pts); let s = Math.max(0, Math.min(1, u)) * total;
    for (let i = 1; i < pts.length; i++) { const l = dist(pts[i - 1], pts[i]); if (s <= l || i === pts.length - 1) { const k = l ? Math.min(1, s / l) : 1, a = pts[i - 1], b = pts[i]; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, (a[2] || 0) + ((b[2] || 0) - (a[2] || 0)) * k]; } s -= l; }
    return pts[pts.length - 1].slice(); }
  const PART = [404, 240, 163]; // mm, the product (EGR 쿨러)
  /* every part of the line is the product itself (user 2026-12-22: no boxes), as one light mesh (tools/plant-assets/lite-product.mjs):
     hundreds stand on the carts and jigs at once */
  const partGeo = new T.BufferGeometry(); let partReady = false;
  L.plantGlb('product-lite').then(sc => { sc.traverse(m => { if (m.isMesh) partGeo.copy(m.geometry); }); }).catch(() => {}).finally(() => { partReady = true; });
  const okMat = new T.MeshStandardMaterial({ color: 0xb9bfc1, metalness: 0.45, roughness: 0.36 }), ngMat = new T.MeshStandardMaterial({ color: 0xd2453c, roughness: 0.6 });
  if (showroom) ngMat.userData.noStudio = true;
  const parts = [];
  function newPart(p, yaw = 0) { const g = new T.Group(), m = new T.Mesh(partGeo, okMat); m.castShadow = m.receiveShadow = true; g.add(m); root.add(g); const pt = { o: g, p: p.slice(), ng: false, anim: null, yaw }; setPos(pt, p); parts.push(pt); return pt; }
  function setPos(pt, p) { pt.p = p; SC.placeObj(pt.o, p, pt.yaw || 0); }
  // where a 불량 is put down: a steel stand with a shallow tray, open on the side the AMR reaches in from. h = the tray floor (m)
  const standMat = new T.MeshStandardMaterial({ color: 0x5f666c, metalness: 0.4, roughness: 0.5 }), trayMat = new T.MeshStandardMaterial({ color: 0xd3d7d9, metalness: 0.2, roughness: 0.55 });
  function rejectStand(h, W = 0.6) { const g = new T.Group(), D = 0.45, add = (m, w, t, d, x, y, z) => { const o = new T.Mesh(new T.BoxGeometry(w, t, d), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); };
    add(trayMat, W, 0.02, D, 0, h - 0.01, 0); add(trayMat, W, 0.07, 0.012, 0, h + 0.035, D / 2 - 0.006); for (const e of [-1, 1]) add(trayMat, 0.012, 0.07, D, e * (W / 2 - 0.006), h + 0.035, 0);
    for (const x of [-1, 1]) { for (const z of [-1, 1]) add(standMat, 0.03, h - 0.02, 0.03, x * (W / 2 - 0.02), (h - 0.02) / 2, z * (D / 2 - 0.02)); add(standMat, 0.025, 0.025, D - 0.07, x * (W / 2 - 0.02), 0.12, 0); }
    add(standMat, W - 0.07, 0.025, 0.025, 0, 0.12, D / 2 - 0.02); return g; }
  function markNg(pt) { pt.ng = true; pt.ngAt = performance.now(); pt.o.traverse(o => { if (o.isMesh) o.material = ngMat; }); }
  // move a part along a polyline over d seconds, then call done
  // (turning to `yaw` on the way when given, the short way round)
  const animate = (pt, pts, d, done, yaw) => { pt.anim = { pts, d: Math.max(0.05, d), t: 0, done }; if (yaw !== undefined) { pt.anim.y0 = pt.yaw || 0; pt.anim.dy = ((yaw - pt.anim.y0 + 540) % 360 + 360) % 360 - 180; } };

  // pallets: raw material in, finished goods out. A pallet is a grid of slots, layered.
  function pallet(at, yaw, full) { const g = new T.Group(); g.add(new T.Mesh(new T.BoxGeometry(1.2, 0.14, 1.0).translate(0, 0.07, 0), L.mat('frame'))); root.add(g); SC.placeObj(g, at, yaw);
    const slots = []; for (let l = 0; l < 4; l++) for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) { const lx = -250 + i * 500, ly = -372 + j * 248, r = yaw * Math.PI / 180;
      slots.push([at[0] + lx * Math.cos(r) - ly * Math.sin(r), at[1] + lx * Math.sin(r) + ly * Math.cos(r), 140 + l * (PART[2] + 2)]); }
    const P = { at, slots, parts: [] }; P.yaw = yaw; if (full) for (const s of slots) P.parts.push(newPart(s, yaw)); return P; }

  // stations: every machine or storage that a flow touches
  const st = new Map();
  function station(id) { if (st.has(id)) return st.get(id); if (progIds.has(id)) return null; const { it, o } = objs.get(id), P = SC.instancePorts(it); if (!P) return null;
    const mc = machines.find(x => x.it.id === id), path = SC.instancePath(it) || [P.inlet, P.outlet];
    const s = { id, it, o, P, path, kind: it.path === 'storage' ? 'store' : 'mach', name: mc ? `${mc.code} ${mc.name}` : (it.item.name || (it.item.kind === 'rack' ? '랙' : '보관 구역')), code: mc?.code || (it.item.kind === 'rack' ? 'RK' : 'ST'),
      ct: mc?.ct || DEF_CT, assumed: !mc?.ct && it.path !== 'storage', ok: mc ? mc.ok : 1, ins: [], outs: [], inQ: null, inRes: false, cur: null, t: 0, outQ: null, feeding: false,
      busy: 0, blocked: 0, idle: 0, made: 0, ng: 0, buf: [], belts: [] };
    const ln = it.item.params?.lanes; if (Array.isArray(ln) && ln.length) { s.lanes = ln.map(l => l.pts.map(q => [q[0], q[1], q[2] ?? 900])); s.forkLanes = ln.some(l => l.fork); }
    // 자동 도포 셀 한 대 (js/plant-machines.js plant-pastecell): its base, arms and 양팔 AMR by name, run by 자동 도포 셀 below
    if (it.item.params?.exploded) { const own = [...objs.values()].filter(v => v.it.path === 'blocks' && (v.it.item.parent ?? v.it.item.params?.cell) === id), by = nm => own.find(v => v.it.item.params?.node === nm);
      if (own.some(v => v.it.item.params?.trackSrc === 'pastecell') && by('P_cell_base') && by('P_robot_hold') && by('P_robot_disp') && by('P_amr')) s.cellParts = { base: by('P_cell_base'), hold: by('P_robot_hold'), disp: by('P_robot_disp'), amr: by('P_amr') }; }
    // conveyors inside a Machine Builder machine run while it works
    // robots and index tables of the cell (its own objects when it is split, else its 모델 객체 blocks) move while it works
    s.rigs = []; s.mt = 0;
    if (it.local && it.item.params?.exploded) { for (const [, v] of objs) if (v.it.path === 'blocks' && (v.it.item.parent ?? v.it.item.params?.cell) === id) s.rigs.push(v.o); }
    else if (it.local) o.traverse(x => { if (x.name === 'model-part') s.rigs.push(x); });
    if (it.local) { const doc = SC.localDoc(it.local); if (doc) doc.nodes.forEach((n, i) => { const bd = L.BLOCKS[n.blockType]; if (bd?.conveyor && o.children[i]) s.belts.push({ g: o.children[i], bd, p: n.params, v: 0 }); }); }
    /* 진공로 (a batch machine split into its objects, with furnaces that have a door): run as a furnace station, see 진공로 투입 below */
    // it needs carts on both sides, so a furnace the line starts or ends at runs like any other machine
    if (mc?.cond.mode === 'batch' && it.item.params?.exploded && flows.some(f => f.to.split('.')[0] === id) && flows.some(f => f.from.split('.')[0] === id)) {
      const all = [...objs.values()].filter(v => v.it.path === 'blocks' && (v.it.item.parent ?? v.it.item.params?.cell) === id && v.it.item.params?.door)
        .sort((a, b) => a.it.item.transform.position[0] - b.it.item.transform.position[0]);
      // 대수 says how many run; params.furnaces (left → right, from 0) which ones first, then the others from the left
      const first = Array.isArray(it.item.params.furnaces) ? it.item.params.furnaces.filter(i => all[i]) : [], order = [...new Set([...first, ...all.keys()])];
      const use = new Set(order.slice(0, Math.max(1, mc.cond.parallel || 1))); s.furBlocks = all.filter((v, i) => use.has(i)); }
    st.set(id, s); return s; }

  // links: one per flow, with what carries the part
  const links = [];
  const amrSlots = (fdoc.markings || []).flatMap(m => Array.isArray(m.params?.amrSlots) ? m.params.amrSlots : []).map(q => q.slice()); // AMR 스테이션 slots
  /* a line with a 양팔 AMR has carts its arms can fill (js/plant-data-pastecell.js): the hand works from 0.70 to 1.46 m, so the lowest shelf is
     at 610 mm (not 450) and the shelves are 245 mm apart (not 303). Still 32 parts, 1.64 m high */
  const CART = (fdoc.blocks || []).some(b => b.params?.trackSrc === 'pastecell') ? { L: 958, W: 1210, base: 550, pitch: 245, low: true } : { L: 958, W: 1210, base: 450, pitch: 303 }, cartSpotsAt = new Map(), allCarts = []; // 대차 운반: cart size (mm); machine id → flows already setting carts down by its inlet
  const VIA = { conveyor: '컨베이어', amr: 'AMR', forklift: '지게차', worker: '작업자' };
  const movers = items.filter(it => it.path === 'movers'), usedMover = new Set();
  /* a cell with its own program feeds the line (TC-001 #158): a flow drawn from it (예시: 1 조립 → 2 도포) gets a conveyor,
     and every part the cell finishes (laser-marked, or each round) goes onto it at the cell's outlet while the belt has room; the next machine takes its parts from that
     conveyor instead of a raw-material pallet. */
  const cellLinks = [], cellCars = [], beltLinks = [];
  for (const f of flows) { const fid = f.from.split('.')[0]; if (!progIds.has(fid)) continue; const c = cells.find(x => x.id === fid), b = station(f.to.split('.')[0]), P = SC.instancePorts(objs.get(fid).it);
    if (!c || !b || !P) continue; const mc = machines.find(x => x.it.id === fid);
    // the line's own belt with 자동 도포 셀 at its end: each cell's 양팔 AMR takes the parts off it
    if (c.belt && b.cellParts && f.via === 'conveyor') { const k = { f, from: { id: fid, P, code: mc?.code || 'CELL' }, to: b, via: 'conveyor', kind: 'belt', cell: c, len: c.belt.len, v: c.belt.v, ratio: f.ratio ?? 1 }; c.belt.users.push(b); b.belt = c.belt; b.cellIn = k; beltLinks.push(k); continue; }
    /* a flow drawn with a carrier (AMR · forklift · worker) instead: each part the cell finishes waits at its outlet and that
       carrier takes it to the next machine, like any other carried flow (no conveyor is laid) */
    if (['amr', 'forklift', 'worker'].includes(f.via) || b.furBlocks?.length) { const oa = objs.get(fid).it.item.params?.outAt; // where a finished part leaves the cell (else its outlet)
      const a = { id: fid, kind: 'cell', P, outQ: null, outs: [], code: mc?.code || 'CELL', name: mc ? `${mc.code} ${mc.name}` : '설비', outAt: Array.isArray(oa) ? [oa[0], oa[1], 900] : null };
      const k = { f, from: a, to: b, via: b.furBlocks?.length ? 'amr' : f.via, ratio: 1, credit: 0, cell: c }; a.outs.push(k); b.ins.push(k); links.push(k); buildCarrier(k); c.out = k; c.sent = 0; cellCars.push(k); continue; }
    const k = { f, from: { P, code: mc?.code || 'CELL' }, to: b, via: 'conveyor', cell: c, q: [] };
    buildConveyor(k); b.cellIn = k; c.out = k; c.sent = 0; cellLinks.push(k); }
  // a cell whose cart is one of the line's own: its drawn cart is not shown, and its 작업자 lets go in front of the cart, on its open side
  for (const c of cells) if (c.cart && c.out) { c.map.get(c.cart.id).obj.visible = !c.out.carts; if (c.out.carts) for (const pr of c.doc.programs) for (const q of pr.points) if (c.cart.params.points.includes(q.id)) q.tcp[1] += c.it.item.params?.mirror ? -480 : 480; }
  for (const f of flows) {
    const a = station(f.from.split('.')[0]), b = station(f.to.split('.')[0]); if (!a || !b || a === b) continue;
    const gap = dist(a.P.outlet, b.P.inlet); let via = f.via || 'auto'; if (via === 'auto') via = gap <= 3000 ? 'conveyor' : 'amr';
    const fur = !!(a.furBlocks?.length || b.furBlocks?.length); if (fur) via = 'amr'; // the jigs are filled from carts and emptied onto carts, whatever the flow says
    const k = { f, from: a, to: b, via, ratio: f.ratio ?? 1, credit: 0 }; a.outs.push(k); b.ins.push(k); links.push(k);
    /* 자동 도포 셀 → the same next machine: all their carts are one flow with one lift AMR (the carts share the spots there) */
    const lead = a.belt && links.find(x => x !== k && x.carts && x.to === b && x.from.belt); if (lead && joinCarts(k, lead)) continue;
    if (gap < 150 && !fur) { k.kind = 'direct'; continue; }
    if (via === 'conveyor') buildConveyor(k); else buildCarrier(k);
  }
  /* a machine whose lanes say fork (the furnaces): the 지게차 AMR placed nearest carries each part from its 투입 cart into the
     furnace and out onto the 출하 cart — it keeps in front of the part, forks toward it, and backs out */
  for (const s of st.values()) if (s.forkLanes && !s.furBlocks?.length) { const at = s.lanes[0][0], mv = movers.filter(x => x.item.kind === 'forklift' && !usedMover.has(x.id))
      .sort((a, b) => Math.hypot(a.item.transform.position[0] - at[0], a.item.transform.position[1] - at[1]) - Math.hypot(b.item.transform.position[0] - at[0], b.item.transform.position[1] - at[1]))[0];
    if (mv) { usedMover.add(mv.id); const q = mv.item.transform.position; s.fork = { kind: 'forklift', g: objs.get(mv.id).o, p: [q[0], q[1]], home: [q[0], q[1]], yaw: mv.item.transform.rotation[2] || 0, state: 'idle', speed: 1500, lift: 150, reach: 1200 }; } }
  function forkStep(s, dt) { const f = s.fork, pt = s.cur && s.cur.lane ? s.cur : null;
    // the body 1.2 m behind the part (the forks reach that far), facing the furnaces (−Y); it stops 1.75 m short of the
    // 투입 · 출하 spots' line, so the forks reach the furnace door while the part goes on inside
    const y0 = Math.min(...s.lanes.map(l => l[0][1])) - 1750, tgt = pt ? [pt.p[0], Math.max(pt.p[1] + 1200, y0)] : f.home.slice();
    const d = Math.hypot(tgt[0] - f.p[0], tgt[1] - f.p[1]);
    if (d > 30) { f.state = tgt[1] > f.p[1] + 1 && Math.abs(tgt[0] - f.p[0]) < 300 ? 'back' : 'go'; driveTo(f, tgt, dt); return; }
    const dy = ((-90 - f.yaw + 540) % 360) - 180; if (Math.abs(dy) > 0.5) { if (!turnBy(f, Math.sign(dy) * Math.min(Math.abs(dy), 90 * dt))) return; } }
  for (const s of st.values()) { s.src = !s.ins.length && !s.cellIn; s.sink = !s.outs.length;
    if (s.src) { const P = s.P, at = s.kind === 'store' ? [P.outlet[0] + P.dir[0] * 900, P.outlet[1] + P.dir[1] * 900, 0] : [P.inlet[0] - P.dir[0] * 1100, P.inlet[1] - P.dir[1] * 1100, 0]; s.raw = pallet(at, s.it.item.transform.rotation[2] || 0, true); }
    if (s.sink) { const P = s.P, at = s.kind === 'store' ? [P.inlet[0] - P.dir[0] * 900, P.inlet[1] - P.dir[1] * 900, 0] : [P.outlet[0] + P.dir[0] * 1100, P.outlet[1] + P.dir[1] * 1100, 0]; s.fin = pallet(at, s.it.item.transform.rotation[2] || 0, false); }
    if (s.kind === 'mach') { const P = s.P, sd = [-P.dir[1], P.dir[0]]; s.ngBin = { at: [P.outlet[0] - P.dir[0] * 300 + sd[0] * 900, P.outlet[1] - P.dir[1] * 300 + sd[1] * 900, 0], n: 0 }; const na = s.belt && s.it.item.params?.ngAt; if (Array.isArray(na)) s.ngBin.at = [na[0], na[1], 0];
      if (na === false || s.it.item.params?.ngAt === false) continue; // a furnace takes out no 불량
      const bin = na ? rejectStand(0.65, 0.4) : rejectStand(0.4); root.add(bin); SC.placeObj(bin, s.ngBin.at, s.it.item.transform.rotation[2] || 0); } }

  // a conveyor drawn between two machines: straight when they line up, else out → across → in (all square to the line)
  function buildConveyor(k) {
    const o = k.from.P.outlet, i = k.to.P.inlet, dir = k.from.P.dir, h = Math.max(300, Math.min(o[2], i[2]));
    const along_ = (i[0] - o[0]) * dir[0] + (i[1] - o[1]) * dir[1], side = -(i[0] - o[0]) * dir[1] + (i[1] - o[1]) * dir[0];
    // a cell may say how its outgoing conveyor runs (params.outConveyor: plan points in mm between its outlet and the next inlet),
    // so the belt keeps to a free lane instead of the straight or Z-shaped line
    const via = fdoc.machines.find(m => m.id === k.f.from.split('.')[0])?.params?.outConveyor;
    let pts; if (Array.isArray(via) && via.length) pts = [o, ...via.map(q => [q[0], q[1], o[2]]), i];
    else if (Math.abs(side) < 150 || along_ < 900) pts = [o, i];
    else { const a = [o[0] + dir[0] * along_ / 2, o[1] + dir[1] * along_ / 2, o[2]], b = [i[0] - dir[0] * along_ / 2, i[1] - dir[1] * along_ / 2, i[2]]; pts = [o, a, b, i]; }
    k.kind = 'conv'; k.pts = pts.map(p => [p[0], p[1], p[2] + 0]); k.len = polyLen(k.pts); k.v = 300; k.pitch = 420; k.on = []; k.belts = [];
    const bd = L.BLOCKS['belt-conveyor'];
    for (let n = 1; n < pts.length; n++) { const p = pts[n - 1], q = pts[n], len = Math.hypot(q[0] - p[0], q[1] - p[1]) + (n < pts.length - 1 ? 250 : 0); if (len < 200) continue;
      const g = L.conveyorShape('belt', len / 1000, 0.5, h / 1000), yaw = Math.atan2(q[1] - p[1], q[0] - p[0]) * 180 / Math.PI; root.add(g);
      SC.placeObj(g, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 0], yaw); k.belts.push({ g, bd }); }
  }
  function pathOf(x) { const id = x.item.params?.path; return id ? (fdoc.nav?.paths || []).find(r => r.id === id && r.points.length >= 2) || null : null; }
  // a carrier (AMR, forklift or worker) that shuttles between the two ends; a placed mover of that kind is used first
  function buildCarrier(k) {
    const kind = k.via === 'worker' ? 'worker' : k.via === 'forklift' ? 'forklift' : 'amr';
    const o = k.from.P.outlet, i = k.to.P.inlet, od = k.from.P.dir, id = k.to.P.dir, off = kind === 'forklift' ? 2100 : 900;
    // at a store the raw / finished pallet stands 0.3–1.5 m out from its port: the carrier stops just past it, not on it
    const offA = k.from.kind === 'store' ? Math.max(off, 2300) : off, offB = k.to.kind === 'store' ? Math.max(off, 2300) : off;
    k.kind = 'car'; k.pick = [o[0] + od[0] * offA, o[1] + od[1] * offA]; k.drop = [i[0] - id[0] * offB, i[1] - id[1] * offB];
    // a mover given a path in the builder (params.path, 다닐 경로) carries this flow only when its path starts at the pick-up point;
    // otherwise it is kept for its own path and a mover without a path (or a new one) carries the flow
    const own = movers.find(x => x.item.kind === kind && !usedMover.has(x.id) && pathOf(x) && Math.hypot(pathOf(x).points[0][0] - k.pick[0], pathOf(x).points[0][1] - k.pick[1]) < 1500);
    const mv = own || movers.find(x => x.item.kind === kind && !usedMover.has(x.id) && !pathOf(x));
    let g, p; if (mv) { usedMover.add(mv.id); g = objs.get(mv.id).o; p = [mv.item.transform.position[0], mv.item.transform.position[1]]; }
    else { g = L.special.mover(kind, { variant: 'amr' }); noPeople(g); root.add(g); p = k.pick.slice(); }
    k.car = { kind, g, p, yaw: Math.atan2(od[1], od[0]) * 180 / Math.PI, state: mv ? 'back' : 'idle', part: null, speed: kind === 'worker' ? 1000 : kind === 'forklift' ? 1500 : 1200, lift: kind === 'worker' ? 1000 : kind === 'forklift' ? 150 : 400, reach: kind === 'forklift' ? 1200 : kind === 'worker' ? 350 : 0 };
    placeCar(k.car);
    // 대차 운반: the machine the flow leaves says how many parts fill a cart (params.cartLoad) — then a lift AMR moves carts
    const cap = kind === 'amr' ? +(fdoc.machines.find(m => m.id === k.from.id)?.params?.cartLoad || (k.from.furBlocks?.length || k.to.furBlocks?.length ? 32 : 0)) : 0; if (cap > 0) setupCarts(k, cap);
  }
  /* 대차 운반 (lift AMR under a cart): finished parts go one by one onto the cart standing at the outlet (spot P); when it holds
     cartLoad parts the AMR drives under it, lifts it and sets it down by the next machine's inlet (spot D, or D2 beside it when
     D is taken), which takes its parts off one by one; then the AMR brings an emptied cart from there back to P. Two carts per
     flow: one filling, one being emptied. Carts stay square to the floor; the AMR turns under them. */
  /* which pocket the i-th part takes: both sides a shelf at a time, or (cart.first = 0 / 1, a cart loaded by a 양팔 AMR from one aisle) the
     whole of one side, that column first, and the other side once the cart has been turned round. The middle panel stays closed. */
  const pocket = (cart, i) => { if (cart.first === undefined) return { l: Math.floor(i / 8), col: i % 2, row: Math.floor((i % 8) / 2) }; const h = cart.cap / 2, n = i % h; return { l: Math.floor(n / 4), col: i < h ? cart.first : 1 - cart.first, row: n % 4 }; };
  function slotPos(cart, i) { const { l, col, row } = pocket(cart, i), r = (cart.yaw || 0) * Math.PI / 180;
    const a = -CART.L / 2 + 50 + 202 + col * 454, b = -CART.W / 2 + 50 + 120 + row * 290; // in the cart's own frame, turned with it
    return [cart.at[0] + a * Math.cos(r) - b * Math.sin(r), cart.at[1] + a * Math.sin(r) + b * Math.cos(r), cart.z + CART.base + l * CART.pitch + 30]; }
  /* a part goes into its pocket (and out of it) through the cart's open long side, not through a shelf or a panel: `face` = in
     front of the pocket, 480 mm out. From elsewhere it is lifted over the cart first. */
  const cartFace = (cart, i) => { const s = slotPos(cart, i), r = (cart.yaw || 0) * Math.PI / 180, d = pocket(cart, i).col ? 1 : -1; return { s, out: [s[0] + d * Math.cos(r) * 480, s[1] + d * Math.sin(r) * 480, s[2] + 20], d, r }; };
  function cartWay(cart, i, p) { const { s, out, d, r } = cartFace(cart, i), side = ((p[0] - cart.at[0]) * Math.cos(r) + (p[1] - cart.at[1]) * Math.sin(r)) * d, top = Math.max(1800, p[2] + 200);
    return side > CART.L / 2 && side < 1500 && p[2] < 1800 ? [p, out, s] : [p, [p[0], p[1], top], [out[0], out[1], top], out, s]; }
  function cartOutWay(cart, i, to) { const { s, out } = cartFace(cart, i), top = Math.max(1800, to[2] + 200); return [s, out, [out[0], out[1], top], [to[0], to[1], top], to]; }
  function placeCart(cart) { SC.placeObj(cart.g, [cart.at[0], cart.at[1], cart.z], cart.yaw || 0); cart.parts.forEach((pt, i) => { if (!pt.anim) { pt.yaw = (cart.yaw || 0) + (pt.turn || 0); setPos(pt, slotPos(cart, i)); } }); }
  function newCart(k, spot) { const g = L.FACTORY.cart.build({ variant: 'product', levels: 4, cols: 2, rows: 4, fill: 0, ...(CART.low ? { clear: CART.base, pitch: CART.pitch } : {}) }); root.add(g); const cart = { g, spot, at: k.spots[spot].slice(), z: 0, parts: [], cap: k.cap }; allCarts.push(cart); placeCart(cart); return cart; }
  function joinCarts(k, m) { const q = fdoc.machines.find(x => x.id === k.from.id)?.params?.cartSpots; if (!Array.isArray(q) || !q.length) return false;
    m.car.both = true; k.own = q.map(p => { const sp = 'P' + (m.src.length + 1); m.spots[sp] = [p[0], p[1]]; m.src.push(sp); m.carts.push(newCart(m, sp)); return sp; });
    Object.assign(k, { kind: 'join', join: m, car: m.car, cap: m.cap, pick: m.spots[k.own[0]].slice(), drop: m.drop }); return true; }
  function setupCarts(k, cap) { const side = [-k.to.P.dir[1], k.to.P.dir[0]], n = cartSpotsAt.get(k.to.id) || 0; cartSpotsAt.set(k.to.id, n + 1);
    const by = m => [k.drop[0] + side[0] * 1400 * m, k.drop[1] + side[1] * 1400 * m]; // each flow into the same machine gets its own two spots, side by side
    const OFF = [[0, 1], [-1, -2], [2, 3], [-3, -4]][n] || [2 * n, 2 * n + 1]; // the first flow beside the inlet and on, the second on the other side
    const fp = fdoc.machines.find(m => m.id === k.from.id)?.params || {}, ca = fp.cartAt, ca2 = fp.cartAt2; if (Array.isArray(ca)) k.pick = [ca[0], ca[1]]; // the cart may stand elsewhere than the outlet (params.cartAt)
    // where the carts are set down by the next machine: its own spots (params.cartDrop, e.g. the 투입 zones; two a flow, in the order the flows come in)
    const tp = fdoc.machines.find(m => m.id === k.to.id)?.params || {}, cd = Array.isArray(tp.cartDrop) ? tp.cartDrop : null;
    k.cap = cap; k.spots = { P: k.pick.slice(), D: cd?.[2 * n] ? cd[2 * n].slice(0, 2) : by(OFF[0]), D2: cd?.[2 * n + 1] ? cd[2 * n + 1].slice(0, 2) : by(OFF[1]) };
    // two carts at the source (params.cartAt2): one fills while the other waits, the AMR takes whichever is full
    if (Array.isArray(ca2)) k.spots.P2 = [ca2[0], ca2[1]];
    // a cart spot for each 배출 / 출하 zone of the source (params.cartSpots): a cart on each, filled by the part that finishes nearest
    if (Array.isArray(fp.cartSpots) && fp.cartSpots.length) { delete k.spots.P2; fp.cartSpots.forEach((q, j) => { k.spots[j ? 'P' + (j + 1) : 'P'] = [q[0], q[1]]; }); k.pick = k.spots.P.slice(); k.nearest = true; }
    k.src = Object.keys(k.spots).filter(s => s[0] === 'P');
    // 빈 대차 대기 (params.cartSpare): an empty cart waits on each; one goes onto a 배출 spot as soon as its full cart is taken away
    k.spare = Array.isArray(fp.cartSpare) ? fp.cartSpare.map((q, j) => { const sp = 'S' + (j + 1); k.spots[sp] = [q[0], q[1]]; return sp; }) : [];
    const mk = spot => newCart(k, spot);
    k.own = k.src.slice(); k.carts = k.src.length > 1 ? [...k.src, ...k.spare].map(mk) : [mk('P'), mk('D')]; k.car.state = 'wait'; k.car.p = k.pick.slice();
    // AMR 스테이션 (a floor zone with params.amrSlots): the lift AMR waits on its own slot there between jobs
    const slot = amrSlots.shift(); if (slot) { k.home = [slot[0], slot[1]]; k.car.p = k.home.slice(); } placeCar(k.car); }
  function cartStep(k, dt) { const c = k.car, at = s => k.carts.find(x => x.spot === s), SRC = k.src;
    // the part waiting at the outlet goes onto the source cart being filled (of two, the fuller one that still has room;
    // with a spot per 배출 zone, the one nearest the part)
    const pt = k.from.outQ, room = SRC.map(at).filter(x => x && x.parts.length < k.cap);
    const pc = k.nearest ? (pt ? room.find(x => x.spot && Math.hypot(x.at[0] - pt.p[0], x.at[1] - pt.p[1]) < 2000) : null) // its own 배출 cart; none there → it waits
      : room.sort((a, b) => b.parts.length - a.parts.length)[0];
    if (k.from.fur) furToCart(k, at);
    else if (pt && pt.link === k && pc && pc.parts.length < k.cap && !k.loading) { k.from.outQ = null; k.loading = true; const n = pc.parts.length; pc.parts.push(pt);
      animate(pt, cartWay(pc, n, pt.p), 2, () => { k.loading = false; }); }
    // the next machine takes its parts off a cart set down by its inlet
    if (k.to.fur) cartToJig(k, at);
    else for (const s of ['D', 'D2']) { const dc = at(s); if (dc && dc.parts.length && !k.unloading && free(k.to)) { const q = dc.parts.pop(); k.unloading = true; k.to.inRes = true;
      // a machine with lanes (params.lanes: a way in → through → out per unit, e.g. per cell or per furnace): the part takes the lane that starts at its cart
      const ln = k.to.lanes && k.to.lanes.slice().sort((a, b) => Math.hypot(a[0][0] - dc.at[0], a[0][1] - dc.at[1]) - Math.hypot(b[0][0] - dc.at[0], b[0][1] - dc.at[1]))[0];
      q.lane = ln || null; const to = ln ? ln[0] : k.to.P.inlet;
      animate(q, cartOutWay(dc, dc.parts.length, to), 2, () => { k.to.inRes = false; k.to.inQ = q; k.unloading = false; }); break; } }
    if (c.state === 'wait') { const full = SRC.map(at).filter(x => x && x.parts.length >= k.cap && !x.busy).sort((a, b) => (a.fullT || 0) - (b.fullT || 0))[0], dest = k.to.fur ? furDest(k, at) : !at('D') ? 'D' : !at('D2') ? 'D2' : null;
      // at a furnace a cart goes only to the jig being filled: an emptied cart standing on its spot is taken home first
      const empty = (k.home || k.to.fur) && !k.unloading && (k.dSpots || ['D', 'D2']).map(at).find(x => x && !x.parts.length), back = empty && (SRC.find(s => !at(s)) || k.spare.find(s => !at(s)));
      const hole = SRC.find(s => !at(s)), spareCart = hole && k.spare.map(at).find(x => x && !x.parts.length);
      // 적층 입고 대기: a cart waiting there goes first (first come first served); with no 적층 입고 free, a full cart moves there
      const queued = (k.buf || []).map(at).filter(x => x && x.parts.length >= k.cap).sort((a, b) => (a.bufT || 0) - (b.bufT || 0))[0], bufFree = (k.buf || []).find(b => !at(b));
      const round = SRC.map(at).find(x => x && !x.busy && halfDone(x));
      if (round) { c.job = { cart: round, dest: round.spot, round: true }; c.state = 'fetch'; }
      else if (queued && dest) { c.job = { cart: queued, dest }; c.state = 'fetch'; }
      else if (full && !k.loading && dest) { c.job = { cart: full, dest }; c.state = 'fetch'; }
      else if (spareCart) { c.job = { cart: spareCart, dest: hole }; c.state = 'fetch'; } // a waiting empty cart onto the 배출 spot left empty
      else if (full && !k.loading && bufFree) { c.job = { cart: full, dest: bufFree }; c.state = 'fetch'; }
      else if (empty && back) { c.job = { cart: empty, dest: back }; c.state = 'fetch'; } // an emptied cart back to the source, from the station
      else if (k.home && (c.way || Math.hypot(c.p[0] - k.home[0], c.p[1] - k.home[1]) > 50)) travel(c, k.home, dt); }
    // under the cart the tray rises 60 mm: it meets the cart's lift plate after 24 mm, so the cart's wheels leave the floor by 36 mm
    /* under the cart the AMR first turns in place so its length lies along the cart's length (user 2026-12-21: it lifted the
       cart askew), then lifts; it carries the cart turned with it, and at the spot turns it back square before setting it down */
    else if (c.state === 'fetch') { if (travel(c, c.job.cart.at, dt)) { c.cart = c.job.cart; c.cart.spot = null; const cy_ = c.cart.yaw || 0;
      c.aim = [cy_ + 90, cy_ - 90].sort((a, b) => Math.abs(((a - c.yaw + 540) % 360) - 180) - Math.abs(((b - c.yaw + 540) % 360) - 180))[0]; c.state = 'align'; } }
    else if (c.state === 'align' || c.state === 'square') { const d = ((c.aim - c.yaw + 540) % 360) - 180, tr = 90 * dt; if (!turnBy(c, Math.sign(d) * Math.min(Math.abs(d), tr))) return;
      if (c.state === 'square') { c.cart.yaw = c.yaw - c.off; placeCart(c.cart); }
      if (Math.abs(d) <= tr) { c.yaw = c.aim; placeCar(c); if (c.state === 'align') { c.off = c.yaw - (c.cart.yaw || 0); c.state = 'raise'; } else { c.cart.yaw = c.yaw - c.off; placeCart(c.cart); c.state = 'lower'; } c.t = 0; } }
    else if (c.state === 'raise' || c.state === 'lower') { c.t += dt; const u = Math.min(1, c.t / 1.2), h = 60 * (c.state === 'raise' ? u : 1 - u);
      L.liftSet(c.g, h); c.cart.z = Math.max(0, h - 24); placeCart(c.cart);
      if (u >= 1) { if (c.state === 'raise') c.state = c.job.round ? 'out' : 'carry'; else { c.cart.spot = c.job.dest; c.cart.bufT = simT; c.cart.yaw = wrap(c.cart.yaw || 0); c.cart = null; c.state = SRC.includes(c.job.dest) || (k.buf || []).includes(c.job.dest) || (k.spare || []).includes(c.job.dest) ? 'wait' : 'collect'; } } }
    /* a cart with one side full (자동 도포): out onto the aisle, half a turn there, and back to its spot with the empty side to the 양팔 AMR */
    else if (c.state === 'out') { if (!c.job.out) c.job.out = aisleBy(c.cart.at); const done = travel(c, c.job.out, dt); c.cart.at = c.p.slice(); c.cart.yaw = c.yaw - c.off; placeCart(c.cart); if (done) { c.aim = c.yaw + 180; c.state = 'spin'; } }
    else if (c.state === 'spin') { const tr = 45 * dt, d = c.aim - c.yaw; if (!turnBy(c, Math.min(d, tr))) return; c.cart.yaw = c.yaw - c.off; placeCart(c.cart); if (d <= tr) { c.cart.turned = true; c.state = 'carry'; } }
    else if (c.state === 'carry') { const done = travel(c, k.spots[c.job.dest], dt); c.cart.at = c.p.slice(); c.cart.yaw = c.yaw - c.off; placeCart(c.cart);
      if (done) { c.cart.at = k.spots[c.job.dest].slice(); placeCart(c.cart); c.aim = c.off + Math.round((c.yaw - c.off) / (c.both ? 180 : 360)) * (c.both ? 180 : 360); c.state = 'square'; } }
    else if (c.state === 'collect') { const e = (k.dSpots || ['D', 'D2']).map(at).find(x => x && !x.parts.length), back = SRC.find(s => !at(s)) || (k.spare || []).find(s => !at(s)); if (e && back) { c.job = { cart: e, dest: back }; c.state = 'fetch'; }
      else if (!e) c.state = 'wait'; } }
  /* AMR 경로 network (Factory Builder nav.paths, kind amr): every route point is a node (points within 300 mm are one node,
     so routes drawn through a shared point join), every segment an edge (one-way routes only in drawing order). An AMR
     goes straight to the nearest node, takes the shortest way through the network and leaves it at the node nearest its
     goal. No routes → it drives straight, as before. */
  const NET = (() => { const nodes = [], adj = [], at = q => { let i = nodes.findIndex(n => Math.hypot(n[0] - q[0], n[1] - q[1]) < 300); if (i < 0) { i = nodes.length; nodes.push([q[0], q[1]]); adj.push([]); } return i; };
    const segs = []; for (const r of fdoc.nav?.paths || []) { if (r.kind !== 'amr') continue; const ids = r.points.map(at);
      for (let k = 1; k < ids.length; k++) if (ids[k - 1] !== ids[k]) segs.push([ids[k - 1], ids[k], !!r.oneway]); }
    /* a route that ends on the middle of another (a spur off a lane, user 2026-12-21: the AMRs drove straight across areas
       because such a spur was not joined) joins it there: a segment is split at every node lying on it */
    for (const [a, b, one] of segs) { const A = nodes[a], B = nodes[b], dx = B[0] - A[0], dy = B[1] - A[1], len2 = dx * dx + dy * dy;
      const on = [[0, a], [1, b]]; nodes.forEach((q, i) => { if (i === a || i === b) return; const t = ((q[0] - A[0]) * dx + (q[1] - A[1]) * dy) / len2;
        if (t > 0 && t < 1 && Math.hypot(A[0] + t * dx - q[0], A[1] + t * dy - q[1]) < 300) on.push([t, i]); });
      on.sort((u, v) => u[0] - v[0]); for (let k = 1; k < on.length; k++) { const u = on[k - 1][1], v = on[k][1], w = Math.hypot(nodes[u][0] - nodes[v][0], nodes[u][1] - nodes[v][1]); adj[u].push([v, w]); if (!one) adj[v].push([u, w]); } }
    return nodes.length ? { nodes, adj } : null; })();
  const nearNode = (q, from) => { let best = -1, bd = Infinity; NET.nodes.forEach((n, i) => { const d = Math.hypot(n[0] - q[0], n[1] - q[1]); if (d < bd && (!from || NET.adj[i].length)) { bd = d; best = i; } }); return best; };
  function netWay(from, to) { const s0 = nearNode(from, true), t0 = nearNode(to), N = NET.nodes.length, dist_ = new Array(N).fill(Infinity), prev = new Array(N).fill(-1), done = new Array(N).fill(false); dist_[s0] = 0;
    for (;;) { let u = -1; for (let i = 0; i < N; i++) if (!done[i] && dist_[i] < Infinity && (u < 0 || dist_[i] < dist_[u])) u = i; if (u < 0 || u === t0) break; done[u] = true;
      for (const [v, w] of NET.adj[u]) if (dist_[u] + w < dist_[v]) { dist_[v] = dist_[u] + w; prev[v] = u; } }
    if (dist_[t0] === Infinity) return [to]; const way = []; for (let v = t0; v >= 0; v = prev[v]) way.unshift(NET.nodes[v].slice()); way.push(to); return way; }
  /* 교통 관리 (user 2026-12-24: AMRs that gave way still drove through each other). Three rules, designed with Codex:
     1. 출발 허가 (mayGo): an AMR leaves its spot only when no AMR under way comes against it on a shared stretch and nobody's
        way or stop lies where it goes; first come, first served. Under way it is never met head-on, so nobody has to back out.
     2. 교차점 예약 (claim): it holds the node it stands on and claims the next one, with the nodes too close to pass beside.
     3. 차체 확인 (bump): every drive and turn, the forklift's too, is made only if the bodies (with the cart or jig carried)
        keep BODY.gap apart. There is no "go anyway" after a time: an AMR that cannot pass waits (amber ring). */
  const holdBy = new Map(), nodeIdx = q => NET ? NET.nodes.findIndex(n => Math.hypot(n[0] - q[0], n[1] - q[1]) < 300) : -1;
  // plan outlines (mm): half length, half width, how far the middle lies ahead; the AMR, a cart, the forklift with its forks, a jig on them
  const BODY = { amr: [490, 335, 0], cart: [740, 505, 0], forklift: [1395, 485, 367], jig: [1000, 750, 1700], gap: 20, swing: 900 };
  const roomOf = c => c.kind === 'forklift' ? 1300 : links.some(k => k.car === c && k.carts) ? BODY.swing : 600; // the circle it needs to turn, with what it may carry
  const near_ = new Map(), NEAR = i => { if (!near_.has(i)) { const n = NET.nodes[i], lane = j => new Set([...NET.adj[j].map(e => e[0]), ...NET.adj.flatMap((l, m) => l.some(e => e[0] === j) ? [m] : [])]).size > 1; near_.set(i, lane(i) ? NET.nodes.map((_, j) => j).filter(j => j !== i && lane(j) && Math.hypot(NET.nodes[j][0] - n[0], NET.nodes[j][1] - n[1]) < BODY.swing * 2) : []); } return near_.get(i); };
  const drives = c => c && (c.kind === 'amr' || c.kind === 'forklift'), traffic = () => [...new Set([...links.map(k => k.car), ...patrols.map(p => p.c), ...[...st.values()].map(s => s.fork), fork])].filter(drives);
  const plate = (at, yaw, [l, w, off]) => { const r = yaw * Math.PI / 180, u = [Math.cos(r), Math.sin(r)]; return { c: [at[0] + u[0] * off, at[1] + u[1] * off], u, v: [-u[1], u[0]], l, w }; };
  function bodyOf(c, p = c.p, yaw = c.yaw) { const out = [plate(p, yaw, BODY[c.kind])]; if (c.jig) out.push(plate(p, yaw, BODY.jig));
    if (c.cart) { const on = !['align', 'raise', 'lower'].includes(c.state); out.push(plate(on ? p : c.cart.at, (on ? yaw - c.off : c.cart.yaw || 0) + 90, BODY.cart)); } return out; }
  // how deep two outlines lie in each other (< 0 = that far apart, along the best of their axes)
  const deep = (A, B) => { let m = Infinity; for (const a of [A.u, A.v, B.u, B.v]) { const h = R => R.l * Math.abs(R.u[0] * a[0] + R.u[1] * a[1]) + R.w * Math.abs(R.v[0] * a[0] + R.v[1] * a[1]); m = Math.min(m, h(A) + h(B) - Math.abs((A.c[0] - B.c[0]) * a[0] + (A.c[1] - B.c[1]) * a[1])); } return m; };
  function bump(c, p, yaw) { if (!drives(c)) return null; const was = bodyOf(c), next = bodyOf(c, p, yaw);
    return traffic().find(o => { if (o === c || Math.hypot(o.p[0] - p[0], o.p[1] - p[1]) > 5500) return false; const B = bodyOf(o), d = A => Math.max(...A.flatMap(a => B.map(b => deep(a, b)))), n = d(next); return n > -BODY.gap && n > d(was) + 0.01; }) || null; } // moving apart is always allowed
  function turnBy(c, d) { const yaw = c.yaw + d; if (bump(c, c.p, yaw)) { setWait(c, true); return false; } setWait(c, false); c.yaw = yaw; placeCar(c); return true; }
  // the way still ahead of an AMR, from where it stands; under way = c.way, else it stands
  const ahead = c => [...(c.lap && !c.way ? c.lap.slice(-1) : [c.p]), ...(c.way || []), ...(c.lap || [])], legs = w => w.slice(1).map((q, i) => [w[i], q]), same_ = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 300;
  const offLeg = (q, [a, b]) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(a[0] + t * dx - q[0], a[1] + t * dy - q[1]); };
  // two ways that must not be driven at the same time: against each other on a stretch, or one ends on (or right beside) the other
  function against(A, B, room, lap) { const la = legs(A), lb = legs(B), ea = A.at(-1), eb = B.at(-1);
    return la.some(([a, b]) => lb.some(([p, q]) => facing(a, b, p, q))) || (!lap && (Math.hypot(ea[0] - eb[0], ea[1] - eb[1]) < room || la.some(l => offLeg(eb, l) < room - 500) || lb.some(l => offLeg(ea, l) < room - 500))); }
  // the two stretches lie on one line, overlap and run opposite ways
  function facing(a, b, p, q) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 1 || m < 1) return false; const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], on = r => [(r[0] - a[0]) * u[0] + (r[1] - a[1]) * u[1], Math.abs((r[1] - a[1]) * u[0] - (r[0] - a[0]) * u[1])], P = on(p), Q = on(q);
    return Q[0] < P[0] - 0.7 * m && P[1] < 300 && Q[1] < 300 && Math.min(l, P[0]) - Math.max(0, Q[0]) > 10; }
  // o, standing, is in the way c would take: on it, or right beside its end (what already stands beside c does not count)
  const inWay = (o, c, way, room) => { const mine = [c.p, ...way], end = mine.at(-1), d = Math.hypot(o.p[0] - c.p[0], o.p[1] - c.p[1]) - 1;
    return Math.hypot(o.p[0] - end[0], o.p[1] - end[1]) < Math.min(room, d) || legs(mine).some(l => offLeg(o.p, l) < Math.min(room - 500, d)); };
  let askNo = 0; // the order in which the AMRs asked to go
  function mayGo(c, way) { const mine = [c.p, ...way]; c.ask = c.ask || { no: ++askNo }; c.ask.way = way;
    for (const o of traffic()) { if (o === c || (o === fork && (fork.job || (NET && c.kind === 'amr')))) continue; const room = roomOf(c) + roomOf(o);
      if (o.way || o.lap) { if (against(mine, ahead(o), room, c.lap || o.lap)) return false; continue; }
      if (inWay(o, c, way, room)) return false;
      if (o.ask && o.ask.no < c.ask.no && !inWay(c, o, o.ask.way, room) && against(mine, [o.p, ...o.ask.way], room, c.lap || o.lap)) return false; } // asked first, and this one is not what it waits for
    c.ask = null; return true; }
  function claim(c, i) { if ([i, ...NEAR(i)].some(n => holdBy.has(n) && holdBy.get(n) !== c)) return false; holdBy.set(i, c); (c.held || (c.held = new Set())).add(i); return true; }
  function releaseFar(c, far = BODY.swing * 2) { if (!c.held) return; for (const i of [...c.held]) { const n = NET.nodes[i]; if (i !== c.want && Math.hypot(n[0] - c.p[0], n[1] - c.p[1]) > far) { c.held.delete(i); if (holdBy.get(i) === c) holdBy.delete(i); } } }
  const waitMat = new T.MeshBasicMaterial({ color: 0xffae42, transparent: true, opacity: 0.85, depthWrite: false });
  function setWait(c, w) { if (w && !c.mark) { c.mark = new T.Mesh(new T.RingGeometry(0.7, 0.85, 32).rotateX(-Math.PI / 2), waitMat); c.mark.position.y = 0.02; c.g.add(c.mark); }
    if (c.mark) c.mark.visible = !!w; c.waitAt = w ? c.waitAt ?? simT : null; c.waiting = !!w; }
  let carNo = 0;
  // drive to `to`, along the AMR route network when there is one (the way is planned once per goal)
  function travel(c, to, dt) { if (!drives(c)) return driveTo(c, to, dt);
    if (!c.way && Math.hypot(c.p[0] - to[0], c.p[1] - to[1]) < 1) { c.ask = null; setWait(c, false); return true; }
    /* a new goal: the way is planned and driven once mayGo says so. Between two points of a lane it goes on to the next point
       first (it does not turn round on a one-way lane); may it not go yet, it drives its old way to the end, off the lanes */
    if (!c.way || c.wayTo !== to) { const net = NET && c.kind === 'amr', on = net && c.way && nodeIdx(c.p) < 0 ? nodeIdx(c.way[0]) : -1, way = net ? netWay(on < 0 ? c.p : NET.nodes[on], to) : [to];
      const go = [way, ...(net ? [] : roundIt(c, to))].find(w => mayGo(c, w)); if (go) { c.way = go; c.wayTo = to; } else if (!c.way) { setWait(c, true); return false; } }
    return goOn(c, dt) && c.wayTo === to; }
  // without routes it drives straight: past one that stands in the way it goes round, on either side
  const roundIt = (c, to) => { const dx = to[0] - c.p[0], dy = to[1] - c.p[1], l = Math.hypot(dx, dy) || 1; return traffic().filter(o => o !== c && !o.way && offLeg(o.p, [c.p, to]) < roomOf(c) + roomOf(o)).flatMap(o => [1, -1].map(s => { const r = (roomOf(c) + roomOf(o)) * 1.2 * s; return [[o.p[0] - dy / l * r, o.p[1] + dx / l * r], to]; })); };
  // one step along c.way; true at its end
  function goOn(c, dt) { const tgt = c.way[0];
    if (NET && c.kind === 'amr') { const here = nodeIdx(c.p), ti = nodeIdx(tgt); if (here >= 0) claim(c, here); c.want = ti;
      if (ti >= 0 && !claim(c, ti)) { setWait(c, true); releaseFar(c); return false; }
      if (forkBars(c, tgt)) { setWait(c, true); releaseFar(c); return false; } }
    const got = driveTo(c, tgt, dt); releaseFar(c); if (!got) return false;
    if (c.way.length > 1) { c.way.shift(); return false; }
    c.way = null; c.want = nodeIdx(c.p); releaseFar(c, 600); c.want = -1; return true; } // on its spot it lets go of the lane in front 
  /* 지게차 and AMR keep apart in front of the furnaces (user 2026-12-23: a cart ran through the jig on the forks). The forklift
     takes the floor it is about to work on (forkNeeds: rectangles x0, x1, y0, y1) once no AMR is on it, all it needs at once;
     an AMR stops at the edge until the forklift has left. The forklift holds nothing while it waits, so neither waits for ever */
  const inRect = (r, q, m) => q[0] > r[0] - m && q[0] < r[1] + m && q[1] > r[2] - m && q[1] < r[3] + m, reachOf = c => c.cart ? 700 : 500;
  function forkBars(c, to) { const m = reachOf(c), d = Math.hypot(to[0] - c.p[0], to[1] - c.p[1]) || 1, u = Math.min(d, 200) / d, q = [c.p[0] + (to[0] - c.p[0]) * u, c.p[1] + (to[1] - c.p[1]) * u];
    return !!fork?.zones && fork.zones.some(r => inRect(r, q, m) && !inRect(r, c.p, m)); }
  // the far end of the spur a cart stands on: the network point next to its spot
  const aisleBy = at => { const i = NET ? nodeIdx(at) : -1, n = i >= 0 && NET.adj[i][0]; return n ? NET.nodes[n[0]].slice() : [at[0], at[1] + 1400]; };
  function placeCar(c) { SC.placeObj(c.g, [c.p[0], c.p[1], 0], c.yaw); }
  const carryPoint = c => { const r = c.yaw * Math.PI / 180; return [c.p[0] + Math.cos(r) * c.reach, c.p[1] + Math.sin(r) * c.reach, c.lift]; };
  function driveTo(c, to, dt) { const dx = to[0] - c.p[0], dy = to[1] - c.p[1], dd = Math.hypot(dx, dy); if (dd < 1) { setWait(c, false); return true; }
    let want = Math.atan2(dy, dx) * 180 / Math.PI; if (c.kind === 'forklift' && c.state === 'back') want += 180; // a forklift backs out
    if (c.both && c.cart && Math.abs(((want - c.yaw + 540) % 360 + 360) % 360 - 180) > 90) want += 180; // under a cart it runs either way, so it does not turn the cart on its spot
    let dy_ = (((want - c.yaw + 540) % 360) + 360) % 360 - 180; const turn = 180 * dt; if (Math.abs(dy_) > 2) { if (!turnBy(c, Math.sign(dy_) * Math.min(Math.abs(dy_), turn)) || Math.abs(dy_) > 30) return false; }
    const st_ = Math.min(dd, c.speed * dt), np = [c.p[0] + dx / dd * st_, c.p[1] + dy / dd * st_]; if (bump(c, np, c.yaw)) { setWait(c, true); return false; }
    setWait(c, false); c.p[0] = np[0]; c.p[1] = np[1]; placeCar(c); return dd - st_ < 1; }

  /* 그린 AMR 경로마다 AMR 한 대가 스스로 다님 (흐름 설정 없이): 시작점에서 출발해 점을 차례로 지나 끝점까지 가고,
     양 끝에서 3초 멈춘 뒤 되돌아옴 (왕복). 끝점이 시작점에 닿은 닫힌 경로는 한 방향으로 계속 돔. 한 방향인 열린 경로는
     끝점에서 경로망을 따라 시작점으로 돌아가고, 돌아갈 길이 없으면 끝점에 서 있음. 시작점 3 m 안에 놓아 둔 AMR이 있으면
     그 AMR이, 없으면 새 AMR이 다님. 흐름을 나르는 AMR이 이미 지나는 경로에는 따로 붙이지 않음. */
  const patrols = [];
  // the drawn points with the junctions between them, so a patrol holds those too
  const through = pts => pts.flatMap((a, i) => { const b = pts[i + 1]; if (!b) return [a]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]), at = n => Math.hypot(n[0] - a[0], n[1] - a[1]); return [a, ...NET.nodes.filter(n => at(n) >= 300 && at(n) <= l - 300 && offLeg(n, [a, b]) < 300).sort((m, n) => at(m) - at(n))]; });
  if (NET) { const flowNodes = []; for (const k of links) if (k.car?.kind === 'amr') flowNodes.push(...netWay(k.pick, k.drop));
    for (const r of fdoc.nav.paths) { if (r.kind !== 'amr' || r.points.length < 2) continue; const pts = r.points.map(q => [q[0], q[1]]);
      // AMRs given this path in the builder (다닐 경로) run it from its start, one after another (5 s apart)
      const mine = movers.filter(x => x.item.kind === 'amr' && !usedMover.has(x.id) && pathOf(x) === r);
      // 다니는 방식 (params.follow: 왕복 / 한 번만 / 순환), 출발 방향 (params.reverse: 마지막 점에서), 끝점 대기 (params.dwell, s)
      if (mine.length) { mine.forEach((mv, j) => { usedMover.add(mv.id); const c = { kind: 'amr', g: objs.get(mv.id).o, p: [mv.item.transform.position[0], mv.item.transform.position[1]], yaw: mv.item.transform.rotation[2] || 0, state: 'run', part: null, speed: 1200, lift: 400, reach: 0 }; placeCar(c);
          const q = mv.item.params, my = q.reverse && !r.oneway ? pts.slice().reverse() : pts;
          patrols.push({ r, c, pts: through(my), i: 0, dir: 1, wait: j * 5, mode: q.follow || 'shuttle', dwell: Number.isFinite(+q.dwell) ? +q.dwell : 3, closed: Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 300, back: false, parked: false }); }); continue; }
      if (r.params?.patrol === false || pts.some(q => flowNodes.some(n => Math.hypot(n[0] - q[0], n[1] - q[1]) < 300))) continue; // a spur onto a cart spot or a station is no route of its own
      const mv = movers.find(x => x.item.kind === 'amr' && !usedMover.has(x.id) && !pathOf(x) && Math.hypot(x.item.transform.position[0] - pts[0][0], x.item.transform.position[1] - pts[0][1]) < 3000);
      let g, p; if (mv) { usedMover.add(mv.id); g = objs.get(mv.id).o; p = [mv.item.transform.position[0], mv.item.transform.position[1]]; } else { g = L.special.mover('amr', { variant: 'amr' }); root.add(g); p = pts[0].slice(); }
      const c = { kind: 'amr', g, p, yaw: Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]) * 180 / Math.PI, state: 'run', part: null, speed: 1200, lift: 400, reach: 0 }; placeCar(c);
      patrols.push({ r, c, pts: through(pts), i: mv ? 0 : 1, dir: 1, wait: 0, closed: Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 300, back: false, parked: false }); } }
  for (const P of patrols) if (P.closed && (P.mode || 'loop') === 'loop') if (!patrols.some(q => q !== P && q.c.lap && legs([P.pts[0], ...P.pts.slice(1)]).some(([a, b]) => legs([q.pts[0], ...q.c.lap]).some(([m, n]) => facing(a, b, m, n))))) P.c.lap = P.pts.slice(1); // going round: under way from the first moment; one against another's round waits
  function patrolStep(P, dt) { const c = P.c, n = P.pts.length, dwell = P.dwell ?? 3; if (P.parked) return; if (P.wait > 0) { P.wait -= dt; return; }
    if (P.back) { if (travel(c, P.pts[0], dt)) { P.back = false; P.i = 1; P.dir = 1; P.wait = dwell; } return; }
    // a run to the end of the route is one way, asked for like any other; going round, it is always under way
    if (!c.way) { const way = P.dir > 0 ? P.pts.slice(P.i) : P.pts.slice(0, P.i + 1).reverse(); if (!P.on && !mayGo(c, way)) { setWait(c, true); return; } P.on = !!c.lap; c.way = way.map(q => q.slice()); }
    const left = c.way.length; goOn(c, dt); if ((c.way?.length || 0) === left) return;
    const atEnd = P.dir > 0 ? P.i === n - 1 : P.i === 0; if (!atEnd) { P.i += P.dir; return; }
    P.wait = dwell; const mode = P.mode || (P.closed ? 'loop' : 'shuttle'); // a route nobody was given: closed → round, open → back and forth
    if (mode === 'once') { P.parked = true; return; }
    if (mode === 'loop' && P.closed) { P.i = 1; return; }
    if (mode === 'shuttle' && !P.r.oneway) { P.dir = -P.dir; P.i += P.dir; return; }
    // 순환 on an open route, or a one-way route: back to the start over the route network; no way back → 왕복 when allowed, else stay
    if (P.dir > 0) { const way = netWay(c.p, P.pts[0]); if (way.length > 1) { P.back = true; return; } }
    if (!P.r.oneway) { P.dir = -P.dir; P.i += P.dir; return; } P.parked = true; }
  /* ------------------------------------------------------------------ 진공로 투입 (user 2026-12-21)
     A batch machine split into furnaces with doors (3 브레이징 투입): the first `parallel` furnaces are used. In front of each,
     on its 투입 spot, a jig on a floor stand; on its 출하 spot a second stand and jig. A lift AMR sets the full carts (32 parts)
     beside the 투입 jig and the parts go onto the jig layer by layer: 10 layers of 32 = 320, one charge. A full jig is loaded by
     the 지게차 AMR: forks under the jig, lift, back out, the door opens, in through the door, the jig set down on the hearth
     rails, back out, the door shuts; then it moves the empty jig from 출하 to 투입. After the charge time the door opens, the
     forklift pulls the jig out onto the 출하 stand, and the parts go one by one onto the carts beside it for the next flow.
     Furnace frame (stored mm, the furnace's own X / Y, front = +Y): door centre (465, 2270) at 1735 high, chamber Ø 2.34 m and 3.4 m
     deep; the stands 6.2 m out. The jig's plates fit the chamber (user 2026-12-21): 1.5 m wide, 2.0 m long, 10 layers of 32 (4 × 8)
     in 1.73 m, resting at 0.85 m on the hearth rails, where the round chamber is still 1.8 m high across the jig's width. */
  const FUR = { door: [465, 2270], in: [-1385, 6200], out: [2315, 6200], inCart: [-3035, 6200], outCart: [3965, 6200], aisle: 10400,
    reach: 1700, doorIn: 2870, rest: 850, carry: 870, forkRest: 870, forkUp: 890, pitch: 163, base: 100, layers: 10,
    rows: [8, 10, 12, 15] }; // rows of 4 a layer: 8 as a rule (320 a charge, all the coolers this jig really holds); a larger charge is drawn closer together, overlapping (600 at most)
  const furW = (F, l) => { const r = F.yaw * Math.PI / 180, c = Math.cos(r), s_ = Math.sin(r); return [F.at[0] + l[0] * c - l[1] * s_, F.at[1] + l[0] * s_ + l[1] * c]; };
  function boxes(g, list) { for (const [role, w, h, d, x, y, z] of list) { const m = new T.Mesh(new T.BoxGeometry(w, h, d), L.mat(role)); m.position.set(x, y + h / 2, z); m.castShadow = m.receiveShadow = true; g.add(m); } return g; }
  // two beams 1.4 m apart, top at 0.85 m, the jig's runners rest on them (a stand on legs, or the hearth rails in the chamber)
  function beams(len, legs) { const g = new T.Group(), l = len / 1000, list = [];
    for (const s_ of [-1, 1]) { list.push(['frame', 0.08, 0.08, l, s_ * 0.7, 0.77, 0]); if (legs) for (const e of [-1, 1]) list.push(['frame', 0.06, 0.77, 0.06, s_ * 0.7, 0, e * (l / 2 - 0.05)]); }
    root.add(boxes(g, list)); return g; }
  // the jig: runners, a base plate, four posts and a plate a layer (적층 상판); 1.5 m wide, 2.0 m long (along its Y), 1.73 m high
  function jigShape() { const g = new T.Group(), list = [['steel', 0.08, 0.08, 2.0, -0.7, 0, 0], ['steel', 0.08, 0.08, 2.0, 0.7, 0, 0], ['frame', 1.5, 0.02, 2.0, 0, 0.08, 0]];
    for (const x of [-0.73, 0.73]) for (const z of [-0.98, 0.98]) list.push(['frame', 0.04, 1.6, 0.04, x, 0.1, z]);
    for (let l = 1; l < FUR.layers; l++) list.push(['steel', 1.5, 0.005, 2.0, 0, (FUR.base + l * FUR.pitch) / 1000 - 0.005, 0]);
    root.add(boxes(g, list)); return g; }
  const jigSlot = (j, i) => { const m = 4 * j.rows, l = Math.floor(i / m), n = i % m, a = -600 + (n % 4) * 400, b = -1000 + (Math.floor(n / 4) + 0.5) * 2000 / j.rows, r = j.yaw * Math.PI / 180;
    return [j.at[0] + a * Math.cos(r) - b * Math.sin(r), j.at[1] + a * Math.sin(r) + b * Math.cos(r), j.z + FUR.base + l * FUR.pitch]; };
  function placeJig(j) { SC.placeObj(j.g, [j.at[0], j.at[1], j.z], j.yaw); j.parts.forEach((pt, i) => { pt.yaw = j.yaw; if (!pt.anim) setPos(pt, jigSlot(j, i)); }); }
  const allJigs = [], newJig = (at, yaw, size) => { const rows = FUR.rows.find(q => 4 * q * FUR.layers >= size) || FUR.rows[FUR.rows.length - 1]; const j = { rows, g: jigShape(), at: at.slice(), yaw, z: FUR.rest, parts: [], cap: Math.min(size, 4 * rows * FUR.layers) }; placeJig(j); allJigs.push(j); return j; };
  let fork = null; // the 지게차 AMR: one for all the furnaces
  function furnaceInit(s) {
    const cond = machines.find(x => x.it.id === s.id).cond, size = Math.max(1, Math.round(cond.batch_size || 320)), sp_ = fdoc.machines.find(m => m.id === s.id)?.params || {};
    s.fur = { F: s.furBlocks.map(v => { const t = v.it.item.transform, F = { id: v.it.id, o: v.o, at: [t.position[0], t.position[1]], yaw: t.rotation[2] || 0, state: 'fill', t: 0, open: false, inside: null };
      const sp = l => furW(F, l), hearth = beams(3000, false); SC.placeObj(hearth, [...furW(F, [FUR.door[0], 700]), 0], F.yaw); // rails inside the chamber
      for (const k of ['in', 'out']) { const st_ = beams(2000, true); SC.placeObj(st_, [...sp(FUR[k]), 0], F.yaw); }
      F.jigIn = newJig(sp(FUR.in), F.yaw, size); F.jigOut = newJig(sp(FUR.out), F.yaw, size); F.out = 'empty'; F.stackAt = -1e9; return F; }), batchT: cond.batch_time || 8 * 3600, jobs: [],
      // 적층 (user 2026-12-21): a charge is stacked in params.stackTime (90 min): one part every stackTime / 320; 냉각: params.coolTime on the 냉각대
      stackT: +sp_.stackTime || 0, coolT: +sp_.coolTime || 0, unloadT: +sp_.unloadTime || 0 };
    // at the start the second jig of each furnace stands empty on its 냉각대 and goes to the 적층대 once the first has gone in
    for (const F of s.fur.F) { F.gap = s.fur.stackT / F.jigIn.cap; F.ugap = s.fur.unloadT / F.jigIn.cap; F.unloadAt = -1e9; }
    s.ct = s.fur.batchT;
    if (!fork) { const mv = movers.find(x => x.item.kind === 'forklift' && !usedMover.has(x.id)); let g, p, yaw = 0;
      if (mv) { usedMover.add(mv.id); g = objs.get(mv.id).o; p = [mv.item.transform.position[0], mv.item.transform.position[1]]; yaw = mv.item.transform.rotation[2] || 0; }
      else { const F0 = s.fur.F[0]; g = L.special.mover('forklift', {}); root.add(g); p = furW(F0, [FUR.in[0] - 4000, FUR.aisle]); }
      fork = { kind: 'forklift', g, p, yaw, speed: 1200, state: 'go', job: null, h: FUR.forkRest, jig: null, home: mv ? { at: p.slice(), yaw } : null }; placeCar(fork); setForks(); }
    // the carts: the flow in sets its carts beside the 투입 jigs (D, D2), the flow out fills its carts beside the 출하 jigs (P, P2)
    const F = s.fur.F;
    for (const k of s.ins) if (k.carts) { const sd = [-k.from.P.dir[1], k.from.P.dir[0]]; if (!k.spots.P2) k.spots.P2 = [k.spots.P[0] - sd[0] * 1400, k.spots.P[1] - sd[1] * 1400]; if (!k.src.includes('P2')) k.src.push('P2'); // a second cart spot at the source: one fills while the emptied one comes home
      // one spot a furnace in use: D, D2, D3 …
      for (const sp of Object.keys(k.spots)) if (sp[0] === 'D') delete k.spots[sp]; k.dSpots = F.map((_, i) => i ? 'D' + (i + 1) : 'D'); k.spotF = {};
      k.dSpots.forEach((sp, i) => { k.spots[sp] = furW(F[i], FUR.inCart); k.spotF[sp] = F[i]; }); k.drop = k.spots.D.slice();
      // 적층 입고 대기 (params.cartBuffer): full carts wait there when no 적층 입고 is free, and go on first come first served
      k.stackers = Math.round(+sp_.stackers || 1);
      // a waiting place in front of a furnace in use (대수 raised in the builder) is that furnace's 적층 · 냉각 area: left out
      const inFront = q => F.some(f => { const r = -f.yaw * Math.PI / 180, dx = q[0] - f.at[0], dy = q[1] - f.at[1], x = dx * Math.cos(r) - dy * Math.sin(r), y = dx * Math.sin(r) + dy * Math.cos(r); return x > FUR.inCart[0] - 1200 && x < FUR.outCart[0] + 1200 && Math.abs(y - FUR.in[1]) < 1500; });
      const bp = (Array.isArray(sp_.cartBuffer) ? sp_.cartBuffer : []).filter(q => !inFront(q)); k.buf = bp.map((_, i) => 'B' + (i + 1)); k.buf.forEach((b, i) => { k.spots[b] = bp[i].slice(0, 2); });
      for (const c of k.carts) if (k.spots[c.spot]) { c.at = k.spots[c.spot].slice(); placeCart(c); } }
    for (const k of s.outs) if (k.carts) { const src = F.map((_, i) => i ? 'P' + (i + 1) : 'P'); k.spotF = {};
      src.forEach((sp, i) => { k.spots[sp] = furW(F[i], FUR.outCart); k.spotF[sp] = F[i]; }); k.pick = k.spots.P.slice();
      // a cart on each furnace's 출하 spot: carts the flow had elsewhere (by the next machine) move there, missing ones are added
      for (const sp of src) if (!k.carts.some(c => c.spot === sp)) { const spare = k.carts.find(c => !src.includes(c.spot)); if (spare) spare.spot = sp;
        else { const g = L.FACTORY.cart.build({ variant: 'product', levels: 4, cols: 2, rows: 4, fill: 0, ...(CART.low ? { clear: CART.base, pitch: CART.pitch } : {}) }); root.add(g); const cart = { g, spot: sp, at: k.spots[sp].slice(), z: 0, parts: [], cap: k.cap }; allCarts.push(cart); k.carts.push(cart); } }
      k.car.both = true; // out of the spot the way it came in: beside another cart there is no room to swing the cart round
      k.src = src; for (const c of k.carts) if (k.spots[c.spot]) { c.at = k.spots[c.spot].slice(); placeCart(c); } }
  }
  function setForks() { const f = fork.g.getObjectByName('forks'); if (f) f.position.y = fork.h / 1000 - 0.1; }
  // a jig on the forks: 2 m ahead of the truck, turned with it, its parts with it
  function carryJig() { const j = fork.jig; if (!j) return; const r = fork.yaw * Math.PI / 180; j.at = [fork.p[0] + Math.cos(r) * FUR.reach, fork.p[1] + Math.sin(r) * FUR.reach]; j.yaw = fork.yaw + 90; placeJig(j); }
  // which furnace takes the next cart: the one whose 투입 jig is filling (most parts first), with room and its spot free
  function furDest(k, at) {
    // room for (some of) another cart, beyond what the cart standing there still holds; what does not fit waits on the cart for the next jig
    const room = (sp, F) => F && F.jigIn && !F.jigIn.lock && F.jigIn.parts.length + (at(sp)?.parts.length || 0) < F.jigIn.cap;
    const cand = k.dSpots.filter(sp => k.spots[sp] && !at(sp)).map(sp => ({ sp, F: k.spotF[sp] })).filter(({ sp, F }) => room(sp, F));
    // one jig at a time (or params.stackers): the cart waits for the spot of a jig being filled rather than start another furnace's jig
    // params.stackers (예시 공정 B: 2): that many jigs are stacked at once; with more than one, a furnace standing empty first (its jig goes in as soon as
    // it is full), then the fullest
    const busy = F => (k.stackers || 1) > 1 && (F.inside || F.state === 'bake' || F.state === 'wait') ? 1 : 0;
    const fills = k.dSpots.map(sp => ({ sp, F: k.spotF[sp] })).filter(({ sp, F }) => k.spots[sp] && room(sp, F))
      .sort((a, b) => busy(a.F) - busy(b.F) || b.F.jigIn.parts.length - a.F.jigIn.parts.length).slice(0, Math.max(1, k.stackers || 1));
    const fill = fills.find(f => cand.some(c => c.sp === f.sp)); return fill ? fill.sp : null; }
  // a part off the cart beside a 투입 jig onto the jig's next place (layer by layer)
  function cartToJig(k, at) { if (k.unloading) return; for (const sp of k.dSpots) { const dc = at(sp), F = k.spotF[sp]; if (!dc || !dc.parts.length || !F?.jigIn || F.jigIn.lock || F.jigIn.parts.length >= F.jigIn.cap) continue;
    if (simT - F.stackAt < (F.gap || 0)) continue; F.stackAt = simT; // paced: the charge takes stackTime
    const j = F.jigIn, q = dc.parts.pop(), n = j.parts.length, to = jigSlot(j, n); j.parts.push(q); k.unloading = true;
    animate(q, cartOutWay(dc, dc.parts.length, to), 1.5, () => { q.yaw = j.yaw; q.turn = 0; setPos(q, jigSlot(j, j.parts.indexOf(q))); k.unloading = false; }, j.yaw); return; } }
  // a part off the 출하 jig onto the cart beside it
  function furToCart(k, at) { if (k.loading) return; for (const sp of k.src) { const F = k.spotF[sp], pc = at(sp); if (!F || F.out !== 'unload' || !pc || pc.parts.length >= k.cap || !F.jigOut.parts.length) continue;
    if (simT - F.unloadAt < F.ugap) continue; F.unloadAt = simT; // paced: the charge goes onto the carts in params.unloadTime
    const q = F.jigOut.parts.pop(), n = pc.parts.length; pc.parts.push(q); k.loading = true; q.yaw = 0; k.from.made++;
    animate(q, cartWay(pc, n, q.p), 1.5, () => { k.loading = false; }); return; } }
  /* the forklift's jobs, each a list of steps: drive forward / back to a point (furnace frame), lift / lower the forks, open or
     shut a door, wait for a door; `then` runs when the job is done */
  const at_ = (F, l) => furW(F, l), face = F => F.yaw - 90; // facing the furnace (−Y of its frame)
  function pickAt(F, l, jig) { return [{ go: at_(F, [l[0], FUR.aisle]) }, { turn: face(F) }, { go: at_(F, [l[0], l[1] + FUR.reach]) }, { lift: jig }, { back: at_(F, [l[0], FUR.aisle]) }]; }
  function dropAt(F, l, then) { return [{ go: at_(F, [l[0], FUR.aisle]) }, { turn: face(F) }, { go: at_(F, [l[0], l[1] + FUR.reach]) }, { lower: then }, { back: at_(F, [l[0], FUR.aisle]) }]; }
  const doorIn = F => [{ go: at_(F, [FUR.door[0], FUR.aisle]) }, { turn: face(F) }, { door: F, open: true }, { waitDoor: F }, { go: at_(F, [FUR.door[0], FUR.doorIn]) }];
  /* 투입: the stacked jig into the furnace. 인출: the brazed jig out onto the 냉각대 (it cools there, then goes onto carts).
     반납: the emptied jig from the 냉각대 back to the 적층대, where the next charge is stacked while the furnace runs */
  const loadJob = F => [...pickAt(F, FUR.in, () => F.jigIn), ...doorIn(F), { lower: j => { F.inside = j; F.jigIn = null; } }, { back: at_(F, [FUR.door[0], FUR.aisle]) },
    { door: F, open: false }, { run: () => { F.state = 'bake'; F.t = 0; } }];
  const unloadJob = F => [...doorIn(F), { lift: () => F.inside }, { back: at_(F, [FUR.door[0], FUR.aisle]) }, { door: F, open: false },
    ...dropAt(F, FUR.out, j => { F.jigOut = j; F.inside = null; F.state = 'fill'; F.out = 'cool'; F.ct = 0; })];
  const returnJob = F => [...pickAt(F, FUR.out, () => F.jigOut), ...dropAt(F, FUR.in, j => { F.jigIn = j; F.jigOut = null; F.out = null; })];
  /* the floor the forklift needs for its step, in furnace frame F0 (X along the aisle): the whole front of the furnace it works at
     (it swings there with a jig on the forks), its station with the way out of it, and each AMR lane it drives across */
  const FORK = { fore: 1850, aft: 1050, swing: 2200, y0: 6950, y1: 11600 };
  function forkNeeds(R) { const c = fork, j = c.job, F0 = R.F[0], q = j.steps[j.i], r = F0.yaw * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r);
    const loc = p => { const x = p[0] - F0.at[0], y = p[1] - F0.at[1]; return [x * cs + y * sn, -x * sn + y * cs]; };
    const rect = (x0, x1, y0 = FORK.y0, y1 = FORK.y1) => { const a = furW(F0, [x0, y0]), b = furW(F0, [x1, y1]); return [Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1])]; };
    const bayX = F => { const x = loc(F.at)[0]; return [x + FUR.in[0] - FORK.swing, x + FUR.out[0] + FORK.swing]; }, has = (b, x) => x > b[0] && x < b[1];
    if (!R.cross) { R.cross = []; if (NET) NET.adj.forEach((l, i) => l.forEach(([n]) => { const a = loc(NET.nodes[i]), b = loc(NET.nodes[n]), u = (FUR.aisle - a[1]) / (b[1] - a[1]); if (u > 0 && u < 1) { const x = a[0] + (b[0] - a[0]) * u; if (!R.cross.some(v => Math.abs(v - x) < 100)) R.cross.push(x); } })); }
    const x = loc(c.p)[0], out = [], bays = new Set(), first = j.i === j.enter, turned = Math.abs(Math.sin((c.yaw - F0.yaw) * Math.PI / 180)) > 0.09; // turned = not along the aisle
    if (j.F && j.i > j.enter) bays.add(j.F);
    if (first && turned) { const G = R.F.find(F => has(bayX(F), x)); if (G) bays.add(G); else out.push(rect(x - FORK.fore, x + FORK.fore)); }
    if (c.home) { const g = loc(c.home.at)[0], d = Math.abs(x - g); if (j.park ? j.i > 0 || d < 2 * FORK.fore + 200 : j.i < j.enter || (first && d < 2450)) out.push(rect(g - FORK.fore, g + FORK.fore + 50)); }
    if (q.go || q.back) { const to = loc(q.go || q.back)[0], s_ = Math.sign(to - x); if (Math.abs(to - x) > 1) for (const v of R.cross) { const d = (v - x) * s_; if (d < -FORK.aft - 650 || d > FORK.fore + 650) continue;
      out.push(rect(v - 100, v + 100, FUR.aisle - 500, FUR.aisle + 500)); if (j.F && has(bayX(j.F), v)) bays.add(j.F); } } // a lane inside the bay it is going to: both at once
    for (const F of bays) out.push(rect(...bayX(F))); return out; }
  function forkMay(R) { const c = fork, need = forkNeeds(R), had = c.zones || [], same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1);
    const cars = new Set([...links.map(k => k.car), ...patrols.map(p => p.c)].filter(a => a && a.kind === 'amr')), ok = need.every(r => had.some(h => same(h, r)) || ![...cars].some(a => inRect(r, a.p, reachOf(a))));
    c.zones = ok ? need : need.filter(r => had.some(h => same(h, r))); if (!ok || c.byZone) setWait(c, !ok); c.byZone = !ok; return ok; } // waiting, it keeps no floor it has already left
  function forkJob(dt, R) { const c = fork; if (!c.job) { c.zones = null; return; } const st_ = c.job.steps[c.job.i]; if (!st_) { c.job = null; c.zones = null; return; } if (!forkMay(R)) return;
    const next = () => { c.job.i++; c.t = 0; };
    if (st_.go || st_.back) { c.state = st_.back ? 'back' : 'go'; c.speed = c.jig ? 800 : 1200; if (driveTo(c, st_.go || st_.back, dt)) next(); carryJig(); }
    else if (st_.turn !== undefined) { const d = ((st_.turn - c.yaw + 540) % 360) - 180, tr = 60 * dt; if (!turnBy(c, Math.sign(d) * Math.min(Math.abs(d), tr))) return; carryJig(); if (Math.abs(d) <= tr) next(); }
    else if (st_.lift || st_.lower) { if (!c.t) { if (st_.lift) { c.jig = st_.lift(); if (c.jig) c.jig.lock = true; } } c.t += dt; const k = Math.min(1, c.t / 1.5);
      c.h = st_.lift ? FUR.forkRest + (FUR.forkUp - FUR.forkRest) * k : FUR.forkUp - (FUR.forkUp - FUR.forkRest) * k; setForks();
      if (c.jig) { c.jig.z = st_.lift ? FUR.rest + (FUR.carry - FUR.rest) * k : FUR.carry - (FUR.carry - FUR.rest) * k; placeJig(c.jig); }
      if (k >= 1) { if (st_.lower) { const j = c.jig; c.jig = null; if (j) { j.z = FUR.rest; j.lock = false; st_.lower(j); placeJig(j); } } next(); } }
    else if (st_.door) { st_.door.open = st_.open; next(); }
    else if (st_.waitDoor) { const v = L.doorStep(st_.waitDoor.o, true, 0); if (v == null || v >= 1) next(); } // no door model (not loaded): go on
    else if (st_.run) { st_.run(); next(); } }
  function furStep(s, dt) { const R = s.fur;
    for (const F of R.F) { L.doorStep(F.o, F.open, dt);
      if (F.state === 'bake' && (F.t += dt) >= R.batchT && !R.jobs.some(j => j.F === F && j.kind === 'unload')) { F.state = 'wait'; R.jobs.push({ F, kind: 'unload' }); }
      if (F.out === 'cool' && (F.ct += dt) >= R.coolT) F.out = 'unload';
      if (F.out === 'unload' && !F.jigOut.parts.length) F.out = 'empty';
      if (F.out === 'empty' && !F.jigIn && !F.jigOut.lock && !R.jobs.some(j => j.F === F && j.kind === 'return')) R.jobs.push({ F, kind: 'return' });
      if (F.state === 'fill' && F.jigIn && F.jigIn.parts.length >= F.jigIn.cap && !F.jigIn.lock && !F.inside && !R.jobs.some(j => j.F === F && j.kind === 'load')) { F.state = 'load'; R.jobs.push({ F, kind: 'load' }); } }
    // jobs in order: an unload first (the furnace is the bottleneck), then loads, then jig returns; an unload waits until its 냉각대 is clear
    const ok = j => j.kind !== 'unload' || !j.F.jigOut, rank = { unload: 0, load: 1, return: 2 };
    /* a forklift with a station (params.station) parks there between jobs: along the aisle, forks first into its place, then
       turned as it was put there; it turns back and backs out to the aisle. Still on the aisle, it takes a new job at once */
    const hm = fork.home, off = hm && Math.hypot(fork.p[0] - hm.at[0], fork.p[1] - hm.at[1]) > 50, fa = R.F[0].yaw * Math.PI / 180, gate = hm && at_(R.F[0], [(hm.at[0] - R.F[0].at[0]) * Math.cos(fa) + (hm.at[1] - R.F[0].at[1]) * Math.sin(fa), FUR.aisle]);
    if (fork.job?.park && !fork.job.i && R.jobs.some(ok)) fork.job = null;
    if (hm && off && !fork.job && !R.jobs.some(ok)) { fork.job = { park: true, steps: [{ go: gate }, { turn: face(R.F[0]) }, { go: hm.at }, { turn: hm.yaw }], i: 0, enter: 0 }; fork.t = 0; }
    if (!fork.job && R.jobs.some(ok)) { R.jobs.sort((a, b) => rank[a.kind] - rank[b.kind]); const j = R.jobs.find(ok); R.jobs.splice(R.jobs.indexOf(j), 1);
      fork.job = { steps: j.kind === 'load' ? loadJob(j.F) : j.kind === 'unload' ? unloadJob(j.F) : returnJob(j.F), i: 0, F: j.F, enter: 0 }; if (hm && !off) { fork.job.steps.unshift({ turn: face(j.F) }, { back: gate }); fork.job.enter = 2; } fork.t = 0; }
    forkJob(dt, R);
    const state = R.F.some(F => F.state === 'bake') ? 'busy' : R.F.some(F => F.state === 'load' || F.state === 'wait') ? 'blocked' : 'idle'; s[state] += dt; s.state = state; }
  for (const s of st.values()) if (s.furBlocks?.length) furnaceInit(s);
  /* ------------------------------------------------------------------ 자동 도포 셀 (예시 공정 B, user 2026-12-22)
     One paste cell at the end of a 감마 조립 line's belt. Its 양팔 AMR takes a cooler off the belt's end by hand (its own two-finger
     grippers: the right one closes on the end flange's upright plate, the left one carries from below), sets it down on jig A, takes the pasted one off jig B and puts it on one of the two carts behind it (불량 → the red bin).
     The 파지 로봇 picks it off A, holds it to the 도포 로봇 and sets it down on B: one 90 s cycle, worked out in
     tools/plant-assets/paste-motion.mjs (js/plant-data-pastecell.js). Two cells share a belt: one AMR at its end at a time.
     Everything below is in the cell's frame: mm, origin = the base's bottom centre, the AMR's side toward +Y. */
  const PCD = (window.ONE_PLANT_DATA || {}).pastecell, pcIn = PCD ? (m => new T.Matrix4().set(...m).multiply(new T.Matrix4().makeRotationX(Math.PI / 2)))(PCD.inHand) : null;
  /* where the 양팔 AMR stands and how it moves (mm, mm/s, deg/s). stand / cart = the AMR's middle ↔ the part's middle ahead of it when the hand
     closes or opens; near = the hand drawn in; carry = the hand's height on the way, with the left hand under the cooler; rise = the hand comes in this much higher and is lowered over the
     flange's plate; open / shut = each finger from the middle (the cooler's body is close behind the plate: they open only a little) */
  const AM = { stand: 780, cart: 710, near: 440, lane: 1400, aside: 70, carry: 1100, rise: 30, open: 15, shut: 5.8, lift: 408, v: 700, turn: 75, armV: 300, liftV: 250, gripV: 60, supV: 0.8 };
  const wrap = a => ((a + 540) % 360 + 360) % 360 - 180;
  function pasteInit(s) { const cp = s.cellParts, t = cp.base.it.item.transform, F = { at: t.position, yaw: t.rotation[2] || 0 }, r = F.yaw * Math.PI / 180, c = Math.cos(r), n = Math.sin(r), k = s.outs.find(x => x.own && x.cap); if (!k) return;
    const W = (p, z = 0) => [F.at[0] + p[0] * c - p[1] * n, F.at[1] + p[0] * n + p[1] * c, z], inv = q => { const x = q[0] - F.at[0], y = q[1] - F.at[1]; return [x * c + y * n, -x * n + y * c]; };
    const at = cp.amr.it.item.transform, home = [PCD.jigA[0], AM.lane], e = beltAt(s.belt, s.belt.end);
    s.pc = { F, W, k: k.join || k, own: k.own, A: null, B: null, done: [], rob: { on: false, t: 0, pt: null }, belt: inv(e), beltZ: e[2], bin: inv(s.ngBin.at),
      am: { o: cp.amr.o, z: at.position[2] || 0, p: inv(at.position), yaw: wrap((at.rotation[2] || 0) - F.yaw), out: AM.near, h: AM.carry, grip: AM.open, sup: 0, part: null, job: null, home } };
    s.pc.am.p[1] = Math.max(s.pc.am.p[1], AM.lane); s.pc.am.yaw = -90; placeAm(s); robots(s); }
  const amJoints = am => { if (am.j) return am.j; const f = re => { let n = null; am.o.traverse(x => { if (!n && !x.isMesh && re.test(x.name)) n = x; }); return n; }, j = { l: [], r: [], s2: f(/^lift_stage2(_\d+)?$/), s3: f(/^lift_stage3(_\d+)?$/) };
    for (const s_ of ['l', 'r']) for (let i = 1; i <= 7; i++) { const n = f(new RegExp(`^${s_}_link${i}(_\\d+)?$`)); if (!n) return null; j[s_].push({ n, base: n.quaternion.clone(), ax: new T.Vector3(...PCD.arms.axes[i - 1]) }); }
    if (!j.s2 || !j.s3) return null; j.z2 = j.s2.position.z; j.z3 = j.s3.position.z; return (am.j = j); };
  const amQ = new T.Quaternion();
  // the part in the right hand: its middle in the AMR's own frame (mm ahead, to the left, below the finger tips)
  const PH = PCD?.arms.neck ? { x: -PCD.arms.neck[0] * 1000, y: (PCD.arms.side - PCD.arms.neck[1]) * 1000, z: PCD.arms.neck[2] * 1000 } : null;
  // where the AMR stands, facing yaw (deg), for a part at p that is d ahead of it
  const standAt = (p, yaw, d) => { const a = yaw * Math.PI / 180, c = Math.cos(a), n = Math.sin(a); return [p[0] - d * c + PH.y * n, p[1] - d * n - PH.y * c]; };
  // the AMR as it stands: chassis, lift column (the shoulders 160 mm above the hand where the column allows), both arms, the fingers, and the part in the hand
  function placeAm(s) { const { F, W, am } = s.pc, w = W(am.p), A = PCD.arms; SC.placeObj(am.o, [w[0], w[1], am.z], F.yaw + am.yaw);
    const j = amJoints(am); if (j) { const h = (am.h - am.z) / 1000, low = Math.max(0, Math.min(AM.lift / 1000, A.shoulder - 0.16 - h)), up = h - (A.shoulder - low); j.s2.position.z = j.z2 - low / 2; j.s3.position.z = j.z3 - low / 2;
      const at = (l, v) => { let i = 0; while (i < l.length - 2 && l[i + 1] < v) i++; return [i, Math.max(0, Math.min(1, (v - l[i]) / (l[i + 1] - l[i])))]; }, mix = (a, b, u) => a.map((v, n) => v + (b[n] - v) * u);
      const [i, u] = at(A.out, am.out / 1000), [k, v] = at(A.up, up), x = am.sup * (A.l.length - 1), n = Math.min(A.l.length - 2, Math.floor(x));
      const ang = { r: mix(mix(A.r[i][k], A.r[i][k + 1], v), mix(A.r[i + 1][k], A.r[i + 1][k + 1], v), u), l: mix(A.l[n], A.l[n + 1], x - n) };
      for (const s_ of ['l', 'r']) { j[s_].forEach((q, n) => q.n.quaternion.copy(q.base).multiply(amQ.setFromAxisAngle(q.ax, ang[s_][n] * Math.PI / 180))); L.fingerSet(j[s_][6].n, s_ === 'r' ? am.grip : 30); } }
    if (am.part) { const a = am.yaw * Math.PI / 180, x = am.out + PH.x; am.part.yaw = F.yaw + am.yaw + am.rel; setPos(am.part, W([am.p[0] + Math.cos(a) * x - Math.sin(a) * PH.y, am.p[1] + Math.sin(a) * x + Math.cos(a) * PH.y], am.h - PH.z)); } }
  // the two arms at this moment of their cycle, and the cooler in the 파지 로봇's hand
  const pcM = new T.Matrix4(), pcS = new T.Vector3();
  function robots(s) { const { rob } = s.pc, x = Math.min(rob.t, PCD.cycle) * (PCD.tracks.hold.length - 1) / PCD.cycle, i = Math.min(PCD.tracks.hold.length - 2, Math.floor(x)), f = x - i;
    for (const [nm, tr] of [['hold', PCD.tracks.hold], ['disp', PCD.tracks.disp]]) { const rig = s.cellParts[nm].o.userData.rig; if (rig) L.rigSet(rig, tr[i].map((v, n) => v + (tr[i + 1][n] - v) * f)); }
    const J = PCD.jaws, u = Math.min(1, Math.max(0, rob.t < 40 ? (PCD.grip - rob.t) / 0.4 : (rob.t - PCD.release) / 0.4)); L.jawSet(s.cellParts.hold.o, J.shut + (J.open - J.shut) * u); // round the end flange, between its bolt lobes
    const pt = rob.pt; if (!pt) return; let fl = s.pc.flange; if (!fl) { s.cellParts.hold.o.traverse(o => { if (!fl && /^hold_flange/.test(o.name)) fl = o; }); s.pc.flange = fl; } if (!fl) return;
    root.updateWorldMatrix(true, false); fl.updateWorldMatrix(true, false); pcM.copy(root.matrixWorld).invert().multiply(fl.matrixWorld).multiply(pcIn).decompose(pt.o.position, pt.o.quaternion, pcS); const q = pt.o.position; pt.p = [q.x * 1000, -q.z * 1000, q.y * 1000]; }
  const layDown = (s, pt, jig) => { pt.o.rotation.set(0, 0, 0); pt.yaw = s.pc.F.yaw + PCD.jigYaw; setPos(pt, s.pc.W(jig, jig[2])); };
  // the cart of this cell to load: the one already begun, else an empty one
  const halfDone = x => x.first !== undefined && !x.turned && x.parts.length === x.cap / 2; // one side is full: the lift AMR turns the cart round
  const pasteCart = pc => pc.own.map(sp => pc.k.carts.find(x => x.spot === sp)).filter(x => x && x.parts.length < x.cap && !halfDone(x) && pc.k.car.job?.cart !== x).sort((a, b) => b.parts.length - a.parts.length)[0] || null;
  /* the seconds of the cycle the 파지 로봇 works at the jigs' AMR side: it takes the cooler by the flange that faces the AMR. pc.over = it is there now, the AMR keeps
     out of both jigs; pc.atA / atB = the AMR is there, the robot waits before it starts and before AT_B. While it waits it is not over: the two never wait for each other */
  const AT_A = 9, AT_B = [77, 87];
  /* the AMR's jobs as lists of steps: go (x, y: it turns to where it is going, then drives ahead; straight back where that is behind it. It never slides sideways), yaw, out / h (the right hand), grip (its fingers), sup (the left hand: 0 beside the
     chest … 1 under the cooler), together in one step when given together; run = something done at that moment; wait = until true.
     The right hand picks and sets down by itself (a pocket has room for one arm); the left one holds from below while the AMR drives */
  const grab = (s, take) => [{ grip: AM.shut }, { run: () => { const pt = take(), am = s.pc.am; am.part = pt; am.rel = wrap(pt.yaw - s.pc.F.yaw - am.yaw); } }];
  const both = [{ h: AM.carry }, { sup: 1 }], one = [{ sup: 0 }];
  // in to a part (or a place for one) at p straight ahead, and back out: [in, out]
  const inOut = (p, back, d = AM.stand) => { const q = standAt(p, -90, d), b = [q[0], back ? q[1] + back : AM.lane]; return { q, b, in: { go: q, out: d - PH.x }, back: { go: b, out: AM.near } }; }, face_ = { yaw: -90 };
  function loadJobAm(s) { const pc = s.pc, am = pc.am, B = s.belt, z = pc.beltZ + PH.z, a = inOut(PCD.jigA), b = inOut(pc.belt, 210), az = PCD.jigA[2] + PH.z, d = Math.hypot(a.b[0] - b.b[0], a.b[1] - b.b[1]), off = b.b.map((v, i) => v + (a.b[i] - v) * 650 / d); // off = clear of the belt's end, on its way to jig A
    return [{ h: z + AM.rise, out: AM.near, grip: AM.open }, { wait: () => !B.by || B.by === s, then: () => { B.by = s; B.took = false; } }, { go: b.b }, face_, { wait: () => B.on.length && B.on[0].ready && B.on[0].s >= B.end - 1 }, b.in, { h: z },
      ...grab(s, () => { const e = B.on.shift(); B.took = true; return e.pt; }), { h: z + 60 }, b.back, ...both, { go: off }, { run: () => { B.by = null; B.took = false; } }, { go: a.b }, face_,
      ...one, { h: az + 40 }, { wait: () => !pc.A && !pc.over, then: () => { pc.atA = true; } }, a.in, { h: az }, { run: () => { const pt = am.part; am.part = null; pc.A = pt; pc.Aok = false; layDown(s, pt, PCD.jigA); } }, { grip: AM.open }, { h: az + AM.rise }, a.back, { run: () => { pc.Aok = true; pc.atA = false; } }]; }
  function unloadJobAm(s, cart) { const pc = s.pc, am = pc.am, b = inOut(PCD.jigB), h = PCD.jigB[2] + PH.z, end = { go: inOut(PCD.jigA).b, h: AM.carry };
    const take = [{ go: b.b, h: h + AM.rise, out: AM.near, grip: AM.open }, face_, { wait: () => !pc.over, then: () => { pc.atB = true; } }, b.in, { h }, ...grab(s, () => { const pt = pc.B; pc.B = null; return pt; }), { h: h + 40 }, b.back, { run: () => { pc.atB = false; } }, ...both];
    if (!cart) { const nb = s.ngBin, n = nb.n % 4, z = 650 + n * 165 + PH.z, g = inOut(pc.bin, 400, AM.cart);
      return [...take, { go: g.b }, face_, ...one, { h: z + 40 }, g.in, { h: z }, { run: () => { if (!n) { for (const q of nb.pile || []) { root.remove(q.o); parts.splice(parts.indexOf(q), 1); } nb.pile = []; } nb.pile.push(am.part); am.part = null; nb.n++; } }, { grip: AM.open }, { h: z + AM.rise }, g.back, end]; } // a full stand is emptied
    const c = pc.toCart(cart), i = cart.parts.length, sd = c.side; if (!i) { cart.first = c.col; cart.turned = false; }
    const { l, row } = pocket(cart, i), flip = Math.cos((cart.yaw || 0) * Math.PI / 180 - pc.F.yaw * Math.PI / 180) < 0 ? 3 - row : row, yaw = sd > 0 ? 0 : 180, q = standAt([c.p[0] - sd * 227, c.p[1] - CART.W / 2 + 170 + flip * 290], yaw, AM.cart), zs = CART.base + l * CART.pitch + 30 + PH.z, mid = [c.mid - sd * AM.aside, q[1]]; // it backs into the aisle, a little toward the other cart: room to turn with the cooler ahead of it
    return [...take, { go: mid }, { yaw }, ...one, { h: zs + AM.rise }, { go: q, out: AM.cart - PH.x }, { h: zs },
      { run: () => { const pt = am.part; am.part = null; pt.turn = wrap(pt.yaw - (cart.yaw || 0)); cart.parts.push(pt); placeCart(cart); s.made++; } }, { grip: AM.open }, { h: zs + AM.rise }, { go: mid, out: AM.near }, { run: () => { if (cart.parts.length >= cart.cap) cart.fullT = simT; cart.busy = false; } }, end]; }
  function amStep(s, dt) { const am = s.pc.am; if (!am.job) return false; const q = am.job[0]; let done = true, moved = false;
    if (q.wait && !q.wait()) return true; if (q.then) q.then(); if (q.run) q.run();
    const to = (key, v, rate) => { const d = v - am[key]; if (Math.abs(d) < 1e-6) return; const m = Math.min(Math.abs(d), rate * dt); am[key] += Math.sign(d) * m; moved = true; if (Math.abs(d) > m + 1e-6) done = false; };
    if (q.go) { const dx = q.go[0] - am.p[0], dy = q.go[1] - am.p[1], d = Math.hypot(dx, dy), f = d > 1 ? wrap(Math.atan2(dy, dx) * 180 / Math.PI - am.yaw) : 0, w = Math.abs(f) > 135 ? wrap(f + 180) : f;
      if (Math.abs(w) > 0.2) { am.yaw = wrap(am.yaw + Math.sign(w) * Math.min(Math.abs(w), AM.turn * dt)); moved = true; done = false; }
      else if (d > 1e-6) { const m = Math.min(d, AM.v * dt); am.p[0] += dx / d * m; am.p[1] += dy / d * m; moved = true; if (d > m + 1e-6) done = false; } }
    if (q.out !== undefined) to('out', q.out, AM.armV); if (q.h !== undefined) to('h', q.h, AM.liftV); if (q.grip !== undefined) to('grip', q.grip, AM.gripV); if (q.sup !== undefined) to('sup', q.sup, AM.supV);
    if (q.yaw !== undefined) { const d = wrap(q.yaw - am.yaw), m = Math.min(Math.abs(d), AM.turn * dt); if (m > 1e-6) { am.yaw = wrap(am.yaw + Math.sign(d) * m); moved = true; if (Math.abs(d) > m + 1e-6) done = false; } }
    if (moved) placeAm(s); if (q.on) q.on(); if (done) { am.job.shift(); if (!am.job.length) am.job = null; } return true; }
  function pasteStep(s, dt) { const pc = s.pc, { rob } = pc;
    // the robots: a cooler on A → one cycle; they stop before B while the last one is still there
    if (!rob.on && pc.A && pc.Aok && !pc.atB) { rob.on = true; rob.t = 0; }
    let state = 'idle';
    if (rob.on) { const hold = rob.t >= AT_B[0] && rob.t < AT_B[0] + 0.2 && (pc.B || pc.atB || pc.atA); state = hold ? 'blocked' : 'busy';
      if (!hold) { const t0 = rob.t; rob.t += dt; const past = v => t0 < v && rob.t >= v;
        if (past(PCD.grip)) { rob.pt = pc.A; pc.A = null; }
        if (past(PCD.release)) { const pt = rob.pt; rob.pt = null; layDown(s, pt, PCD.jigB); pc.B = pt; if (rng() > s.ok) { markNg(pt); s.ng++; s.alarmAt = performance.now(); } }
        robots(s); if (rob.t >= PCD.cycle) { rob.on = false; rob.t = 0; robots(s); } } }
    pc.over = rob.on && (rob.t < AT_A || (rob.t >= AT_B[0] && rob.t < AT_B[1])) && state !== 'blocked';
    s.cur = rob.pt; s.t = rob.on ? rob.t : 0; s[state] += dt; s.state = state;
    if (!pc.am.j) placeAm(s); // its model has just arrived
    if (!pc.am.job) { const cart = pasteCart(pc), out = pc.B && (pc.B.ng || cart), stuck = rob.on && rob.t > 60;
      const canLoad = !pc.A && !(rob.on && rob.t < PCD.grip) && s.belt.on.length && !s.belt.by;
      if (out && (stuck || !canLoad)) { if (!pc.B.ng) cart.busy = true; pc.am.job = unloadJobAm(s, pc.B.ng ? null : cart); }
      else if (canLoad) { s.belt.by = s; s.belt.took = false; pc.am.job = loadJobAm(s); } }
    amStep(s, dt); }
  for (const s of st.values()) if (s.cellParts && s.belt && PCD) { pasteInit(s); if (!s.pc) continue; const pc = s.pc, r = pc.F.yaw * Math.PI / 180;
    pc.inv = q => { const x = q[0] - pc.F.at[0], y = q[1] - pc.F.at[1]; return [x * Math.cos(r) + y * Math.sin(r), -x * Math.sin(r) + y * Math.cos(r)]; };
    const spots = pc.own.map(sp => pc.inv(pc.k.spots[sp])), mid = spots.reduce((a, q) => a + q[0], 0) / spots.length; // the aisle runs up the middle between the cell's carts
    pc.toCart = cart => { const p = pc.inv(cart.at); const side = Math.sign(p[0] - mid) || 1; return { p, mid, side, col: -side * Math.cos((cart.yaw || 0) * Math.PI / 180 - r) > 0 ? 1 : 0 }; }; } // col = the cart's own column that faces the aisle
  // routing: split by ratio (smooth weighted round robin)
  function route(s) { if (s.outs.length < 2) return s.outs[0]; let best = null, tot = 0; for (const k of s.outs) { k.credit += k.ratio; tot += k.ratio; if (!best || k.credit > best.credit) best = k; } best.credit -= tot; return best; }
  const free = s => !s.inQ && !s.inRes && !(s.kind === 'store' && s.buf.length >= 40);

  /* the light on the floor ahead of every AMR (user 2026-12-23): along the way it moves (behind a 지게차 that backs out), long while it
     drives, short ahead of its front while it stands. from = the front edge, go / rest = the length (m) */
  const BEAM = { amr: { from: 0.4, go: 3, rest: 0.9 }, forklift: { from: 0.6, go: 4, rest: 1.9 }, arms: { from: 0.35, go: 1.3, rest: 0.7 } };
  let lamps = null;
  function beamStep(dt) {
    if (!lamps) { const by = new Map(), put = (g, k) => { if (g && !by.has(g)) by.set(g, { g, k: BEAM[k], b: null, len: BEAM[k].rest, x: g.position.x, z: g.position.z }); };
      for (const m of movers) if (BEAM[m.item.kind]) put(objs.get(m.id)?.o, m.item.kind);
      for (const c of [...links.map(k => k.car), ...patrols.map(p => p.c), fork, ...[...st.values()].map(s => s.fork)]) if (c && BEAM[c.kind]) put(c.g, c.kind);
      for (const s of st.values()) if (s.pc) put(s.pc.am.o, 'arms');
      lamps = [...by.values()]; for (const e of lamps) { e.b = SC.beamObj(); e.turn = 0; root.add(e.b); } }
    for (const e of lamps) { const p = e.g.position, dx = p.x - e.x, dz = p.z - e.z, v = Math.hypot(dx, dz) / dt; e.x = p.x; e.z = p.z;
      const yaw = e.g.rotation.y, on = v > 0.05; if (on) { e.turn = Math.atan2(-dz, dx) - yaw; } else if (e.len <= e.k.rest + 0.01) e.turn = 0;
      const to = on ? e.k.go : e.k.rest; e.len += Math.sign(to - e.len) * Math.min(Math.abs(to - e.len), 5 * dt);
      const a = yaw + e.turn; e.b.position.set(p.x + Math.cos(a) * e.k.from, 0.017, p.z - Math.sin(a) * e.k.from); e.b.rotation.y = a; e.b.scale.x = e.len; } }

  /* ------------------------------------------------------------------ one step (dt s of factory time) */
  let simT = 0;
  function step(dt) {
    beamStep(dt); simT += dt; if (phaseAt < phases.length) phaseStep(); for (const c of cells) cellStep(c, dt);
    // a cell's finished round: one part out at its outlet, along the conveyor to the next machine (queued at its inlet)
    for (const k of cellLinks) { const c = k.cell; while (c.sent < (c.made || c.rounds) && (k.q.length + 1) * k.pitch < k.len) { c.sent++; const own = c.done.shift(), pt = own || newPart(k.pts[0]), n = k.q.length, u = Math.max(0, 1 - n * k.pitch / k.len); k.q.push(pt);
        animate(pt, [...(own ? [own.p, [own.p[0], own.p[1], 1800], [k.pts[0][0], k.pts[0][1], 1800]] : []), k.pts[0], ...k.pts.slice(1, -1), along(k.pts, u)], Math.max(1, k.len * u / k.v), () => { pt.ready = true; }); }
      const b = k.to; if (k.q.length && k.q[0].ready && !b.inQ && !b.inRes) { b.inQ = k.q.shift(); k.q.forEach((q, i) => { if (q.ready) { const u = Math.max(0, 1 - i * k.pitch / k.len); q.ready = false; animate(q, [q.p, along(k.pts, u)], 1.2, () => { q.ready = true; }); } }); } }
    for (const k of cellCars) { const c = k.cell, a = k.from; if (c.sent < (c.made || c.rounds) && !a.outQ) { c.sent++; const pt = c.done.shift() || newPart(a.outAt || a.P.outlet); a.outQ = pt; pt.link = k; } }
    for (const pt of parts) if (pt.anim) { const a = pt.anim; a.t += dt; if (a.dy) pt.yaw = a.y0 + a.dy * Math.min(1, a.t / a.d); setPos(pt, along(a.pts, a.t / a.d)); if (a.t >= a.d) { pt.anim = null; a.done && a.done(); } }
    for (const s of st.values()) {
      // sources pull the next part off the raw-material pallet
      if (s.src && !s.feeding && (s.kind === 'store' ? !s.outQ : !s.inQ)) { if (!s.raw.parts.length) for (const q of s.raw.slots) s.raw.parts.push(newPart(q, s.raw.yaw)); // a fresh pallet
        const pt = s.raw.parts.pop(); s.feeding = true; const to = s.kind === 'store' ? s.P.outlet : s.P.inlet, lift = [pt.p[0], pt.p[1], Math.max(pt.p[2], to[2]) + 150];
        animate(pt, [pt.p, lift, [to[0], to[1], to[2] + 150], to], 2.5, () => { s.feeding = false; if (s.kind === 'store') { s.outQ = pt; pt.link = route(s); } else s.inQ = pt; }); }
      if (s.kind === 'store') {
        if (s.inQ && !s.inQ.anim && !s.stowing) { const pt = s.inQ; s.stowing = true;
          if (s.sink) { const P = s.fin; if (P.parts.length >= P.slots.length) { for (const q of P.parts) { root.remove(q.o); parts.splice(parts.indexOf(q), 1); } P.parts = []; }
            const q = P.slots[P.parts.length]; P.parts.push(pt); animate(pt, [pt.p, [pt.p[0], pt.p[1], Math.max(pt.p[2], q[2]) + 200], [q[0], q[1], q[2] + 200], q], 2.5, () => { s.inQ = null; s.stowing = false; s.made++; }); }
          else { s.buf.push(pt); s.inQ = null; s.stowing = false; } }
        if (!s.src && !s.sink && !s.outQ && s.buf.length && !s.feeding) { const pt = s.buf.shift(); s.feeding = true; animate(pt, [pt.p, s.P.outlet], 3, () => { s.feeding = false; s.outQ = pt; pt.link = route(s); }); }
        continue; }
      if (s.fur) { furStep(s, dt); continue; }
      if (s.pc) { pasteStep(s, dt); continue; }
      // a machine: take the waiting part, work it along its route for one cycle, hand it to its outlet
      if (!s.cur && s.inQ && !s.inQ.anim) { s.cur = s.inQ; s.inQ = null; s.t = 0; }
      let state = 'idle';
      if (s.cur) { if (s.t < s.ct) { s.t = Math.min(s.ct, s.t + dt); setPos(s.cur, along(s.cur.lane || s.path, s.t / s.ct)); state = 'busy'; }
        else { const pt = s.cur; if (pt.judged !== s.id) { pt.judged = s.id; if (rng() > s.ok) { markNg(pt); s.alarmAt = performance.now(); } }
          if (pt.ng) { const b = s.ngBin, q = [b.at[0], b.at[1], 420 + Math.min(b.n, 4) * 30]; b.n++; s.ng++; s.cur = null; animate(pt, [pt.p, [pt.p[0], pt.p[1], pt.p[2] + 200], [q[0], q[1], Math.max(pt.p[2], q[2]) + 200], q], 2.5); }
          else if (s.sink) { const P = s.fin; if (P.parts.length >= P.slots.length) { for (const q of P.parts) { root.remove(q.o); parts.splice(parts.indexOf(q), 1); } P.parts = []; }
            const q = P.slots[P.parts.length]; P.parts.push(pt); s.cur = null; s.made++; animate(pt, [pt.p, [pt.p[0], pt.p[1], Math.max(pt.p[2], q[2]) + 200], [q[0], q[1], q[2] + 200], q], 2.5); }
          else if (!s.outQ) { s.outQ = pt; pt.link = route(s); s.cur = null; s.made++; }
          else state = 'blocked'; } }
      s[state] += dt; s.state = state;
      if (state === 'busy') { s.mt += dt; for (const g of s.rigs) if (g.userData.rig) { const c = g.userData.cycle || 6; L.poseModel(g, (s.mt % c) / c); } }
      for (const b of s.belts) { if (state === 'busy') b.v += b.p.speed * dt || 300 * dt; b.bd.pose(b.g, b.p, { BELT: b.v }); }
    }
    for (const c of cells) if (c.belt?.users.length) beltStep(c, dt);
    for (const k of links) {
      if (k.join) continue; // its carts are carried by the flow it joined
      if (k.kind === 'direct') { const pt = k.from.outQ; if (pt && pt.link === k && free(k.to)) { k.from.outQ = null; k.to.inRes = true; animate(pt, [pt.p, k.to.P.inlet], 1, () => { k.to.inRes = false; k.to.inQ = pt; }); } continue; }
      if (k.kind === 'conv') {
        const pt = k.from.outQ; if (pt && pt.link === k && (!k.on.length || k.on[k.on.length - 1].s >= k.pitch)) { k.from.outQ = null; k.on.push({ pt, s: 0 }); }
        let moving = false;
        k.on.forEach((e, i) => { const max = i ? k.on[i - 1].s - k.pitch : k.len, ns = Math.min(max, e.s + k.v * dt); if (ns > e.s + 0.01) moving = true; e.s = Math.max(e.s, ns); setPos(e.pt, along(k.pts, e.s / k.len)); });
        if (k.on.length && k.on[0].s >= k.len - 0.5 && free(k.to)) { const e = k.on.shift(); k.to.inQ = e.pt; }
        if (moving) { k.belt = (k.belt || 0) + k.v * dt; for (const b of k.belts) b.bd.pose(b.g, {}, { BELT: k.belt }); }
        continue; }
      if (k.carts) { cartStep(k, dt); continue; }
      const c = k.car;
      if (c.state === 'idle') { const pt = k.from.outQ; if (!travel(c, k.pick, dt)) continue; if (pt && pt.link === k && free(k.to)) { k.from.outQ = null; k.to.inRes = true; c.part = pt; c.state = 'load'; c.t = 0;
          const cp = carryPoint(c); animate(pt, [pt.p, [cp[0], cp[1], Math.max(pt.p[2], cp[2]) + 150], cp], 2, () => { c.state = 'go'; }); } }
      else if (c.state === 'go') { if (travel(c, k.drop, dt)) { c.state = 'unload'; const pt = c.part, to = k.to.P.inlet; animate(pt, [pt.p, [pt.p[0], pt.p[1], Math.max(pt.p[2], to[2]) + 150], to], 2, () => { k.to.inRes = false; k.to.inQ = pt; c.part = null; c.state = 'back'; }); } }
      else if (c.state === 'back') { if (travel(c, k.pick, dt)) c.state = 'idle'; }
      if (c.part && c.state === 'go') setPos(c.part, carryPoint(c));
    }
    for (const P of patrols) patrolStep(P, dt);
    for (const s of st.values()) if (s.fork) forkStep(s, dt);
  }

  /* ------------------------------------------------------------------ 한 사이클: the way of the first part, start → first finished
     part, as the phases of the time bar: one a machine on the longest way through the line, the furnace as 적층 · 진공로 · 냉각.
     A phase starts when its machine first works. Until then its start is worked out from the cards (cycle, transport, how long a
     cart and a charge take to fill), and moves to the real time once the run gets there. The run is the same every time, so the
     real times are kept with the save (js/sim-saves.js) and the bar is exact from the next opening on. */
  const phases = (() => { const ins = new Map(); for (const k of [...cellLinks, ...beltLinks, ...links]) { if (!ins.has(k.to)) ins.set(k.to, []); ins.get(k.to).push(k); }
    const ctOf = id => machines.find(x => x.it.id === id)?.ct || DEF_CT, short = n => String(n || '').replace(/^[\w-]+ (?=\S)/, '').replace(/^\d+(-\d+)?\.\s*/, '');
    // the longest way to a station, back from the end: [{ s | cell, k = the flow into it }]
    const walk = (x, seen) => { let best = []; for (const k of ins.get(x) || []) { if (seen.has(k)) continue; const up = k.cell ? [{ id: k.cell.id, name: k.cell.name, cell: k.cell }] : walk(k.from, new Set([...seen, k])); if (up.length >= best.length) best = [...up, { k }]; }
      const me = { id: x.id, name: x.name, s: x }; if (best.length) me.k = best.pop().k; return [...best, me]; };
    let way = []; for (const s of st.values()) if (s.sink) { const w_ = walk(s, new Set()); if (w_.length > way.length) way = w_; }
    if (!way.length || (way.length === 1 && !way[0].s?.ins.length && !way[0].s?.src)) return [];
    // gap = s a part, the slowest so far (feeders side by side share); a cell with its own program: what it has really kept up so far
    const out = []; let gap = () => 0; const add = (p, f) => { const d = p.d; p.d = () => d() + f(); };
    for (const x of way) { const k = x.k, feeders = k ? Math.max(1, (ins.get(x.s) || []).length) : 1, g = gap, came = () => g() / feeders / (k?.ratio || 1); gap = came;
      const carry = !k ? 0 : k.len ? k.len / (k.v || 300) : k.kind === 'car' ? dist([k.pick[0], k.pick[1], 0], [k.drop[0], k.drop[1], 0]) / (k.car?.speed || 1200) + (k.cap ? 60 : 10) : 1, cart = k?.cap || 1; // a joined flow (joinCarts) has its cart size too
      const q = out[out.length - 1]; if (q) add(q, () => carry + (q.jig ? cart * (k.from.fur?.unloadT || 0) / q.jig : (cart - 1) * came()));
      const s = x.s; if (s?.fur) { const cap = s.fur.F[0].jigIn.cap, F = s.fur.F;
        out.push({ name: '적층', d: () => Math.max(s.fur.stackT, cap * came() * Math.min(F.length, k?.stackers || 1)), on: () => F.some(f => f.jigIn?.parts.length), k: () => Math.max(0, ...F.map(f => f.jigIn ? f.jigIn.parts.length / cap : 0)) },
          { name: '진공로', d: () => s.fur.batchT + 150, on: () => F.some(f => f.state === 'bake') }, { name: '냉각', d: () => s.fur.coolT, jig: cap, on: () => F.some(f => f.out === 'cool') }); }
      else if (s?.kind === 'store') continue;
      else { const ct = ctOf(x.id), own = () => x.cell && x.cell.made >= 3 ? simT / x.cell.made : ct; gap = () => Math.max(came(), own()); out.push({ name: short(x.name), d: own, on: s ? () => s.busy > 0 : () => true }); } }
    if (out.length) out.push({ name: '완성', d: () => 0, end: true, on: () => { for (const s of st.values()) if (s.sink && s.made) return true; return false; } });
    const was = SV.marks(chosen.id); if (was && was.length === out.length) out.forEach((p, i) => { p.known = was[i]; });
    return out; })();
  let phaseAt = 0; // how many phases have started
  function phaseStep() { while (phaseAt < phases.length && phases[phaseAt].on()) phases[phaseAt++].at = simT;
    if (phaseAt === phases.length && phases[0].known == null) SV.setMarks(chosen.id, phases.map(p => Math.round(p.at * 10) / 10)); }
  // the phases' starts: real, known from an earlier run, or expected (a phase under way never ends before now; 적층 by how full the jig is)
  function phaseTimes() { let t = 0; return phases.map((p, i) => { const q = phases[i - 1];
      t = p.at ?? p.known ?? (q ? t + (q.k && i === phaseAt && q.k() > 0.1 ? Math.max(q.d(), (simT - q.at) / q.k()) : q.d()) : 0); if (p.at == null) t = Math.max(t, simT); return t; }); }
  const cycleT = () => { const t = phaseTimes(); return t[t.length - 1] || 0; };

  /* ------------------------------------------------------------------ panel */
  const stations = [...st.values()], mstations = stations.filter(s => s.kind === 'mach');
  const fmt = t => [t / 3600, t / 60 % 60, t % 60].map(v => String(Math.floor(v)).padStart(2, '0')).join(':');
  $('rail').hidden = $('kpi').hidden = false;
  $('pRes').innerHTML = `<div class="hud-big"><div><b data-k="ok">0</b><span>완성 (개)</span></div><div><b data-k="uph">–</b><span>시간당 생산 (개)</span></div><div><b data-k="wip">0</b><span>재공 (개)</span></div><div><b data-k="ng">0</b><span>불량 (개)</span></div></div>
    <div class="hud-kv"><div id="etaRow"><span>첫 완성 예상</span><b data-k="eta"></b></div><div><span>병목</span><b data-k="bnFull">–</b></div>${bn ? `<div><span>계산상 병목</span><b>${esc(`${bn.code} · ${bn.uph.toFixed(1)}개/시간`)}</b></div>` : ''}</div>`;
  // one row a machine: state, figures, how busy; the furnaces of a station under it. A click brings the machine into view
  const KO = { busy: '가동', idle: '대기', blocked: '막힘' }, stOf = s => s.state === 'busy' || s.state === 'blocked' ? s.state : 'idle';
  const cellOn = c => [...Object.values(c.eng.ROB.run), ...Object.values(c.eng.WK.run)].some(r => r.on);
  const plain = n => String(n).replace(/^M\d+\s+/, '').replace(/^\d[\d-]*\.\s*/, '');   // 'M02 2. 도포' → '도포': the code stands before it
  const codeOf = id => machines.find(x => x.it.id === id)?.code || '';
  const rowHtml = (id, name, meter) => `<button type="button" class="hud-row" data-id="${esc(id)}"><span class="h"><i class="hud-dot"></i><span class="n">${esc(name)}</span><span class="s"></span></span><span class="d"></span>${meter ? '<span class="hud-meter"><i></i><i></i></span>' : ''}<span class="sub" hidden></span></button>`;
  $('rows').innerHTML = [...cells.map(c => rowHtml(c.id, `${codeOf(c.id)} ${plain(c.name)}`.trim(), false)), ...mstations.map(s => rowHtml(s.id, `${s.code} ${plain(s.name)}${s.assumed ? ' (가정)' : ''}`, true))].join('') || '<p class="note">흐름에 연결된 설비가 없습니다</p>';
  $('links').innerHTML = [...cellLinks, ...beltLinks, ...links].map(k => `<div style="display:flex;justify-content:space-between;gap:12px"><span style="font-weight:600">${esc(k.from.code)} → ${esc(k.to.code)}</span><span style="color:var(--mute)">${k.kind === 'direct' ? '바로 넘김' : VIA[k.via]}${k.ratio < 1 ? ` · ${Math.round(k.ratio * 100)}%` : ''}</span></div>`).join('') || '<p class="note">이어진 흐름이 없습니다</p>';
  const rowEl = id => { const el = $('rows').querySelector(`[data-id="${id}"]`), q = c => el.querySelector(c); return { dot: q('.hud-dot'), s: q('.s'), d: q('.d'), bars: el.querySelectorAll('.hud-meter i'), sub: q('.sub') }; };
  const cellRows = cells.map(c => ({ c, r: rowEl(c.id) })), rowEls = mstations.map(s => ({ s, r: rowEl(s.id) })), put = (el, t) => { if (el.textContent !== t) el.textContent = t; }, dot = (el, c) => { const n = 'hud-dot ' + c; if (el.className !== n) el.className = n; };
  $('rows').onclick = e => { const r_ = e.target.closest('[data-id]'), o = r_ && (st.get(r_.dataset.id)?.o || objs.get(r_.dataset.id)?.o); if (o) stage.fit(new T.Box3().setFromObject(o).expandByScalar(1.5), 1.2); };
  let bnRing = bn0, bnId = bn ? bn.it.id : null;
  function drawPanel() { const made = stations.filter(s => s.sink).reduce((a, s) => a + s.made, 0), ng = mstations.reduce((a, s) => a + s.ng, 0), wip = parts.filter(p => !p.ng && !stations.some(s => (s.fin && s.fin.parts.includes(p)) || (s.raw && s.raw.parts.includes(p)))).length;
    for (const { c, r } of cellRows) { const on = cellOn(c); dot(r.dot, on ? 'busy' : 'idle'); put(r.s, on ? '가동' : '대기'); put(r.d, `완성 ${c.made || 0} · ${c.rounds + 1}바퀴째`); }
    HUD.set('ok', made); HUD.set('ng', ng); HUD.set('wip', wip); HUD.set('uph', simT > 600 ? (made / simT * 3600).toFixed(1) : '–'); $('etaRow').hidden = !!made || !phases.length; if (phases.length && !made) HUD.set('eta', fmt(cycleT())); if (!dragging) $('clock').textContent = fmt(simT);
    let top = null; for (const { s, r } of rowEls) { const T_ = s.busy + s.blocked + s.idle || 1, b = s.busy / T_, k = s.blocked / T_; r.bars[0].style.width = b * 100 + '%'; r.bars[1].style.width = k * 100 + '%';
      dot(r.dot, stOf(s)); put(r.s, KO[stOf(s)]); put(r.d, `${s.id === bnId ? '병목 · ' : ''}가동률 ${Math.round(b * 100)}%`); if (!top || b > top.b) top = { s, b }; }
    const nowBn = top && simT > 120 ? top : null, bs = nowBn ? nowBn.s : bn; HUD.set('bn', bs ? `${bs.code} ${plain(bs.name)}` : '–', !!bs); HUD.set('bnFull', nowBn ? `${top.s.code} · 가동률 ${Math.round(top.b * 100)}%` : bs ? bs.code : '–', !!bs);
    if (nowBn) {
      if (bnId !== top.s.id) { if (bnRing) bnRing.parent.remove(bnRing); bnRing = ringAt(top.s.o); bnId = top.s.id; } } }

  // view chips: 전체 · X-RAY (see parts inside closed machines)
  let xray = showroom && !!NEXT.xray;
  const chip = (txt, fn, cls = 'hud-sw') => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = txt; b.onclick = () => fn(b); $('views').insertBefore(b, mine.length ? mine[mine.length - 1].nextSibling : $('views').firstChild); mine.push(b); return b; };
  chip('전체 보기', fitAll, 'hud-act');
  // 단색: charcoal · grey · ivory with one amber accent (stage.studio), off by default (the realistic look is the default,
  // user 2026-11-05); status lamps and screens keep their colour
  let mono = !!NEXT.mono;
  const monoChip = () => { const b = chip('단색', () => { mono = !mono; b.classList.toggle('on', mono); stage.studio(stage.world, mono); }); b.classList.toggle('on', mono); b.title = '단색 (차콜 · 회색 · 아이보리) / 원래 색'; };
  stage.tune(stage.world); if (mono) stage.studio(stage.world, true);
  const xrayHot = o => machines.some(x => objs.get(x.it.id)?.o === o);
  const applyXray = b => { if (xray) stage.addTwin(root, xrayHot); stage.ghost(xray); b.classList.toggle('on', xray); };
  const xrayChip = () => { const b = chip('X-RAY', () => { xray = !xray; applyXray(b); }); if (xray) applyXray(b); return b; };
  /* 보기 켜고 끄기 (user 2026-12-20, like the builder's): floor lines, routes, cell areas and the name tags, each on its own chip.
     Remembered in this browser; nothing in the saved simulation changes. */
  const SHOW = Object.assign({ zones: true, walks: true, routes: true, cells: true, carts: false }, read('one.sim.view') || {}, { routes: OneShow.routes }); // AMR 경로 is one setting for all three pages (js/one-show.js); the name tags too (OneHud.mode)
  const applyShow = () => { lanes.visible = SHOW.routes; for (const { o, it } of objs.values()) { const k = it.path === 'markings' ? (it.item.kind === 'aisle' ? 'walks' : 'zones') : it.path === 'nav.paths' ? 'routes' : null;
    if (k) o.visible = SHOW[k]; o.traverse(x => { if (x.userData.cell) x.visible = SHOW.cells; }); } };
  let routeChip = null;
  for (const [k, txt, tip] of [['zones', '구역선', '바닥 구역선과 구역 이름'], ['walks', '보행로', '보행로 · 통로선과 그 이름'], ['routes', 'AMR 경로', 'AMR · 지게차가 다니는 노선'], ['cells', '설비 범위', '바닥의 설비 영역 표시'], ['carts', '대차 수량', '대차에 실린 개수 표시']]) {
    const b = chip(txt, () => { if (k === 'routes') return OneShow.setRoutes(!SHOW.routes); SHOW[k] = !SHOW[k]; try { localStorage.setItem('one.sim.view', JSON.stringify(SHOW)); } catch (e) { /* not remembered */ } b.classList.toggle('on', SHOW[k]); applyShow(); }); b.classList.toggle('on', SHOW[k]); b.title = `${tip} 보이기 · 숨기기`; if (k === 'routes') routeChip = b; }
  const routesOff = OneShow.onRoutes(on => { SHOW.routes = on; routeChip.classList.toggle('on', on); applyShow(); });
  monoChip(); xrayChip();
  applyShow();
  // a model that arrives while X-RAY is on gets its outline too (otherwise it would vanish in the ghost view)
  L.onModel(g => { if (disposed) return; stage.tune(g); if (xray) stage.addTwin(g, xrayHot); if (mono) stage.studio(g, true); });

  // name tags over the machines and the objects that wear one (진공로 …): a dot each, the name for those with a problem, a card
  // on a click (js/one-hud.js). Where a tag stands is measured once a second: models load late, machines do not move
  const tags = $('tags'), v3 = new T.Vector3(), box = new T.Box3(), pins = HUD.pins(tags);
  const note = cls => { const el = document.createElement('div'); el.className = 'hud-note ' + cls; mine.push(el); tags.appendChild(el); return el; };
  const spots = [];
  // area names (params.label of a 구역 marking, 구역 표기 규칙): a tag the same size as the machines', at the area's left end just
  // inside its line on the aisle side; no dot (an area is not run)
  const zoneTags = [];
  /** where an area's name tag sits (구역 표기 규칙): just inside its line on params.labelSide, at its left end — from the marking's
      own position, turn and size (params.length / width), so the tag follows when the area is moved, turned or resized */
  const zoneLabelAt = m => { const p = m.transform.position, a = (m.transform.rotation?.[2] || 0) * Math.PI / 180, L = +m.params.length || 0, W = +m.params.width || 0;
    const lx = -L / 2 + 300, ly = m.params.labelSide === 'back' ? W / 2 - 700 : -W / 2 + 700; return [p[0] + lx * Math.cos(a) - ly * Math.sin(a), p[1] + lx * Math.sin(a) + ly * Math.cos(a), 0]; };
  for (const m of fdoc.markings || []) if (m.params?.label && m.params.labelStyle !== 'floor') { // 바닥 글씨 is painted on the floor, not a tag
    const el = note('zone'); el.textContent = m.params.label;
    zoneTags.push({ el, p: SC.toS(zoneLabelAt(m)), k: m.kind === 'aisle' ? 'walks' : 'zones' }); }
  // 대차 적재 수량 (user 2026-12-19): each cart in a cart flow wears a tag counting what is on it, 1/32 … 32/32
  // 적층 지그 (user 2026-12-21): each jig on its stand wears a tag too: 적층 n/320 on the 적층대, 냉각 with the time left, 냉각품 n while it is emptied
  const jigTags = allJigs.map(j => ({ j, el: note('') }));
  const jigTxt = j => { for (const s of st.values()) for (const F of s.fur?.F || []) { if (j.lock) return null;
      if (F.jigIn === j) return `적층 ${j.parts.length}/${j.cap}`;
      if (F.jigOut === j) return F.out === 'cool' ? `냉각 ${fmt(Math.max(0, s.fur.coolT - F.ct))}` : F.out === 'unload' ? `냉각품 ${j.parts.length}` : '빈 지그'; } return null; };
  const cartTags = allCarts.map(ct => ({ ct, el: note('') }));
  // blocks that wear a name tag like a machine (params.ticket), with a grey dot: they are not run as machines
  // a furnace in use also says what it is doing (user 2026-12-21): 적층 n/320, 투입, 가동 with the time left, 꺼냄 대기, 출하 n
  const furOf = new Map(); for (const s of st.values()) for (const F of s.fur?.F || []) furOf.set(F.id, { F, R: s.fur });
  const furTxt = ({ F, R }) => F.state === 'bake' ? [`가동 ${fmt(Math.max(0, R.batchT - F.t))}`, 'busy'] : F.state === 'wait' ? ['꺼냄 대기', 'blocked'] : F.state === 'load' ? ['투입', 'idle']
    : F.jigIn ? [`적층 ${F.jigIn.parts.length}/${F.jigIn.cap}`, 'idle'] : ['지그 대기', 'idle'];
  // the furnaces of a station, under its row in the 설비 panel
  const blockName = id => (fdoc.blocks || []).find(b => b.id === id)?.name || '진공로';
  const furRows = []; for (const { s, r } of rowEls) if (s.fur?.F?.length) { r.sub.hidden = false;
    for (const F of s.fur.F) { const el = document.createElement('span'); el.innerHTML = `<i class="hud-dot"></i><span>${esc(blockName(F.id))}</span><em></em>`; r.sub.appendChild(el); furRows.push({ el, f: { F, R: s.fur } }); } }
  const pct = v => `${Math.round(v * 100)}`, use = s => s.busy / (s.busy + s.blocked + s.idle || 1);
  for (const x of machines) { const id = x.it.id, s = st.get(id), c = cells.find(q => q.id === id), name = `${x.code} ${plain(x.name)}`.trim();
    spots.push({ id, o: objs.get(id)?.o, now: () => c ? { name, state: cellOn(c) ? 'busy' : 'idle' } : s ? { name, state: stOf(s), bad: s.id === bnId || s.state === 'blocked', note: s.state === 'blocked' ? '막힘' : s.id === bnId ? '병목' : '' } : { name, state: 'idle' },
      card: () => c ? { rows: [['상태', cellOn(c) ? '가동' : '대기'], ['완성 (개)', c.made || 0], ['바퀴', c.rounds + 1]] } : s ? { rows: [['상태', KO[stOf(s)], s.state === 'blocked'], ['생산 (개)', s.made], ['불량 (개)', s.ng], ['가동률 (%)', pct(use(s))]], pct: use(s) } : { rows: [['상태', '흐름 없음']] } }); }
  for (const b of fdoc.blocks || []) if (b.params?.ticket) { const fur = furOf.get(b.id);
    spots.push({ id: b.id, o: objs.get(b.id)?.o, now: () => { if (!fur) return { name: b.name, state: 'idle' }; const [t, k] = furTxt(fur); return { name: b.name, state: k, bad: k === 'blocked', note: t }; },
      card: () => { if (!fur) return { rows: [['상태', '사용 안 함']] }; const { F, R } = fur, [t, k] = furTxt(fur), j = F.state === 'bake' ? null : F.jigIn; return { rows: [['상태', F.state === 'bake' ? '가동' : j ? '적층' : t, k === 'blocked'], ...(F.state === 'bake' ? [['남은 시간', fmt(Math.max(0, R.batchT - F.t))]] : j ? [['적층 (개)', `${j.parts.length}/${j.cap}`]] : [])], pct: F.state === 'bake' ? F.t / R.batchT : j ? j.parts.length / j.cap : null }; } }); }
  // where every tag stands, in the scene (ONE MONITOR draws them over its own picture)
  let spotAt = 0; const spotsNow = () => { const t = performance.now(); if (!spotAt || t - spotAt > 1000) { spotAt = t; for (const p of spots) { if (!p.o) continue; box.setFromObject(p.o); if (box.isEmpty()) { p.at = null; continue; } p.at = box.getCenter(p.at || new T.Vector3()); p.at.y = box.max.y + 0.1; } }
    return spots.filter(p => p.at).map(p => ({ id: p.id, at: p.at, card: p.card, ...p.now() })); };
  const updateTags = () => { const W = tags.clientWidth, H = tags.clientHeight, see = p => { v3.copy(p).project(stage.view); return v3.z > -1 && v3.z < (stage.view === camera ? 1 : stage.tagZ) && /* a view that follows an object: the near ones only */ Math.abs(v3.x) < 1.05 && Math.abs(v3.y) < 1.05; };
    const px = () => [(v3.x + 1) / 2 * W, (1 - v3.y) / 2 * H], place = (el, on) => { let x, y; if (on) { [x, y] = px(); const z = el.classList.contains('zone'), w = el.textContent.length * 9 + 18; on = pins.claim(z ? x : x - w / 2, z ? y - 12 : y - 24, z ? x + w : x + w / 2, z ? y + 12 : y); }
      const d = on ? '' : 'none'; if (el.style.display !== d) el.style.display = d; if (on) el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) ${el.classList.contains('zone') ? 'translate(0,-50%)' : 'translate(-50%,-100%)'}`; };
    for (const { el, f } of furRows) { const [t, c] = furTxt(f); put(el.lastChild, t); dot(el.firstChild, c); }
    pins.set(spotsNow().map(p => { p.on = see(p.at); [p.x, p.y] = px(); return p; }));
    for (const { ct, el } of cartTags) { if (SHOW.carts) put(el, `대차 ${ct.parts.length}/${ct.cap}`); place(el, SHOW.carts && see(SC.toS([ct.at[0], ct.at[1], ct.z + 1700]))); }
    for (const { j, el } of jigTags) { const t = SHOW.carts && jigTxt(j); if (t) put(el, t); place(el, !!t && see(SC.toS([j.at[0], j.at[1], j.z + 1900]))); }
    for (const z of zoneTags) place(z.el, HUD.mode === 'all' && SHOW[z.k] && see(z.p)); };

  // clock: play / pause, speed
  const onKey = e => { if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); $('play').click(); } };
  const live = links.length > 0 || cells.length > 0; let playing = NEXT.playing ?? live, speed = NEXT.speed ?? (cells.length ? 1 : 10); // a cell running its program is watched at real speed
  const PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2l10 6-10 6z"/></svg>', PAUSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2h3v12H4zM9 2h3v12H9z"/></svg>', SPEEDS = [1, 2, 10, 30, 60];
  if (live) { $('player').hidden = false; const icon = () => { $('play').innerHTML = playing ? PAUSE : PLAY; }, rate = () => { $('speed').firstChild.textContent = `×${speed}`; }; icon(); rate();
    $('speed').onclick = () => { speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; rate(); paceT = simT; paceAt = performance.now(); $('pace').hidden = true; };
    $('play').onclick = () => { if (seekTo != null) { stopJump(); return; } playing = !playing; icon(); };
    addEventListener('keydown', onKey); }
  setTimeout(stage.resize, 0);
  // the pace the run really keeps (this computer may be slower than the speed picked): shown when it falls short
  let paceT = simT, paceAt = performance.now(), pace = 0;
  function drawPace(now) { if (now - paceAt < 1000) return; pace = (simT - paceT) / ((now - paceAt) / 1000); paceT = simT; paceAt = now;
    const slow = playing && seekTo == null && !follow && pace < speed * 0.85; $('pace').hidden = !slow; if (slow) $('pace').textContent = `실제 ×${pace < 10 ? pace.toFixed(1) : Math.round(pace)}`; }

  // status effects of the cells' own objects (tower lamps, sensors, operator screens), once a frame
  const wp = new T.Vector3();
  function updateFx() { const now = performance.now();
    for (const s of mstations) { const there = [s.cur, s.inQ].filter(Boolean).map(pt => pt.o.position);
      const f = { state: s.state || 'idle', alarm: s.alarmAt && now - s.alarmAt < 1500, title: s.name, made: s.made, ng: s.ng, k: s.cur ? s.t / s.ct : 0 };
      for (const g of s.rigs) { const fx = g.userData.fx; if (!fx) continue;
        if (fx.kind === 'sensor') { if (!g.userData.at) g.userData.at = g.getWorldPosition(new T.Vector3()); wp.copy(g.userData.at); f.hit = there.some(q => Math.hypot(q.x - wp.x, q.z - wp.z) < 0.9); }
        L.setFx(g, f); } } }

  $('loading').hidden = true;
  // fixed 0.1 s steps (an accumulator): the run is then the same on every screen for the same factory, so a headset that
  // follows the desktop (js/sim-link.js) only needs the desktop's clock, not the parts' positions.
  // follow = { simT, playing, speed (the desktop's measured pace), at }: the desktop's clock as last received; this page
  // steps until it is level (looking ahead at most 0.12 s of real time, so it does not run past a desktop that paused).
  let last = performance.now(), fr = 0, acc = 0, follow = null;
  /* time bar: jump to any moment. Forward = the run steps there at once; back = the run starts again from 0 and steps
     there (same steps, same result: nothing is stored, the run is deterministic). The bar spans one cycle (start → first finished
     part, 한 사이클 above) or whole days, picked with the button at its right end; past the first finished part it goes over to
     days by itself. Under it the phases of the cycle, the one on screen lit. */
  const DAY = 86400; let seekTo = NEXT.seekTo ?? null, dragging = false, span = NEXT.span || 'cycle';
  const seek = $('seek'), spanBtn = $('horizonL'), days = () => Math.max(1, Math.ceil((Math.max(simT, seekTo || 0) + 1) / DAY)) * DAY;
  const horizon = () => { const c = cycleT(), at = Math.max(simT, seekTo || 0); if (!c) return at < 3600 ? 3600 : days(); if (span === 'cycle' && at > c + 1) span = 'day'; return span === 'cycle' ? Math.max(60, Math.ceil(c)) : days(); };
  const segs = phases.slice(0, -1).map(p => { const el = document.createElement('span'); el.textContent = p.name; $('phases').appendChild(el); mine.push(el); return el; });
  const fill = () => { $('fill').style.width = `calc((100% - 16px) * ${Math.min(1, seek.value / seek.max)})`; };
  const drawSeek = () => { if (dragging) return; const h = horizon(), T_ = phaseTimes(), exact = phaseAt === phases.length || phases[0]?.known != null; if (+seek.max !== h) seek.max = h; seek.value = Math.round(seekTo ?? simT); fill();
    const lab = !phases.length ? fmt(h) : span === 'cycle' ? `${exact ? '' : '약 '}${fmt(h)}` : `${h / DAY}일`; if (spanBtn.textContent !== lab) spanBtn.textContent = lab; spanBtn.disabled = !phases.length || phaseAt === phases.length;
    segs.forEach((el, i) => { const a = T_[i] / h * 100, w = (T_[i + 1] - T_[i]) / h * 100; el.style.left = a + '%'; el.style.width = w + '%'; el.classList.toggle('on', i === phaseAt - 1); el.classList.toggle('thin', w < 5); el.title = `${phases[i].name} ${fmt(T_[i])} – ${fmt(T_[i + 1])}`; });
    const now = !phases.length ? '' : phaseAt === phases.length ? '연속 생산' : phases[phaseAt - 1]?.name || ''; if ($('phaseNow').textContent !== now) $('phaseNow').textContent = now; };
  // a jump: the picture stays, a note says how far it is and how long it takes; ▶ (or the note) stops it where it is
  let jumpAt = 0, jumpT = 0;
  const jumpNote = () => { const el = $('jump'), on = seekTo != null; el.hidden = !on; if (!on) { jumpAt = 0; return; } const now = performance.now(); if (!jumpAt) { jumpAt = now; jumpT = simT; }
    const v = (simT - jumpT) / Math.max(1, now - jumpAt) * 1000, left = v > 0 && now - jumpAt > 1000 ? (seekTo - simT) / v : null;
    el.firstChild.textContent = `이동 중 ${fmt(simT)} → ${fmt(seekTo)}${left == null ? '' : left < 60 ? ` · ${Math.ceil(left)}초 남음` : ` · 약 ${Math.round(left / 60)}분 남음`}`; };
  function stopJump() { seekTo = null; jumpNote(); drawPanel(); drawSeek(); }
  function goTo(t) { t = Math.max(0, t); jumpAt = 0;
    if (t >= simT) { seekTo = t; return; }
    reset({ seekTo: t }); }
  let resetting = false;
  function reset(o = {}) { if (resetting) return; resetting = true; window.ONE_SIMB_NEXT = { playing, speed, mono, xray, span, ...o };
    const el = document.createElement('script'); el.src = 'js/sim-build.js'; document.body.appendChild(el); }
  if (live) { seek.hidden = false; seek.step = 1;
    // let go anywhere ends the drag, also back where it began (no change event then: the bar would stay stuck)
    let from = 0; const drop = () => { if (!dragging) return; dragging = false; const v = +seek.value; if (v !== from) goTo(v); drawPanel(); drawSeek(); };
    seek.onpointerdown = () => { from = +seek.value; };
    seek.oninput = () => { dragging = true; fill(); $('clock').textContent = fmt(+seek.value); };
    seek.onchange = drop; seek.onpointerup = () => setTimeout(drop, 0); seek.onpointercancel = drop; seek.onblur = drop;
    spanBtn.onclick = () => { span = span === 'cycle' ? 'day' : 'cycle'; drawSeek(); }; $('jump').lastChild.onclick = stopJump; drawSeek(); }
  const H = 0.1;
  let ready = false, readyT = performance.now();
  const loop = () => { const now = performance.now(), real = Math.min(0.1, (now - last) / 1000); last = now;
    if (!ready) { ready = (partReady && cellsReady()) || now - readyT > 60000; if (ready) { cells.forEach(cellStart); $('loading').hidden = true; } else { $('loading').hidden = false; $('loading').textContent = '설비 모델을 불러오는 중…'; } }
    if (!ready) { /* the clock waits for the models */ }
    else if (seekTo != null) { const end = performance.now() + 150;   // a jump may take whole frames: the view need not be smooth while it runs
      while (simT + H / 2 < seekTo && performance.now() < end) step(H);
      if (simT + H / 2 >= seekTo) seekTo = null; jumpNote(); drawPanel(); }
    else if (follow) { const target = follow.simT + (follow.playing ? Math.min(0.12, (now - follow.at) / 1000) * follow.speed : 0), cap = target - simT > 120 ? 3000 : 60;
      if (target < simT - 1) { reset(); return; }   // the desktop went back in time: start again and catch up
      const end = performance.now() + (target - simT > 120 ? 50 : 25);   // a time budget, not a step count: a headset frame must not freeze
      for (let n = 0; simT + H / 2 < target && n < cap && (n < 2 || performance.now() < end); n++) step(H);
      $('loading').hidden = target - simT < 120; if (!$('loading').hidden) $('loading').textContent = `데스크톱 시각까지 따라가는 중… ${fmt(simT)} / ${fmt(target)}`; }
    // a time budget: a speed this computer cannot keep runs as fast as it can (shown next to the speeds) and the page stays smooth
    else if (playing) { acc = Math.min(acc + real * speed, speed * 0.1 + H); const end = performance.now() + 60; while (acc >= H && performance.now() < end) { step(H); acc -= H; } }
    updateFx(); stage.render(); updateTags(); if (live) { drawPace(now); if (fr++ % 10 === 0) { drawPanel(); drawSeek(); } } };
  if (!mirror) stage.renderer.setAnimationLoop(loop);   // not requestAnimationFrame: a VR session only drives the renderer's loop
  /* the line as plain data for scenario compare / optimisation (js/sim-lab.js, engine buildFactoryLine): the same
     machines, storages and flows this run animates, with the conveyor lengths and carrier drives measured here */
  /* 공정 조건 (the machine's card: 처리 방식, 동시 처리 수, 배치 수용량 · 시간) and the cart load of a carrier flow go along, so
     compare runs the furnace as a furnace and an AMR as a cart a trip */
  const condG = id => { const c = machines.find(x => x.it.id === id)?.cond; return c ? { mode: c.mode, parallel: c.parallel, ...(c.mode === 'batch' && c.batch_size && c.batch_time ? { batch: { size: c.batch_size, time: c.batch_time, full: c.batch_full } } : {}) } : {}; };
  const graph = { name: fdoc.meta.name || '공장', pitch: 420,
    stations: [...stations.map(s => ({ id: s.id, name: s.name, code: s.code, kind: s.kind, ct: s.kind === 'mach' ? (machines.find(x => x.it.id === s.id)?.ctRaw ?? s.ct) : undefined, ok: s.kind === 'mach' ? s.ok : undefined, assumed: !!s.assumed, ...(s.kind === 'mach' ? condG(s.id) : {}) })),
      ...cellLinks.map(k => { const mc = machines.find(x => x.it.id === k.cell.id); return { id: k.cell.id, name: mc ? `${mc.code} ${mc.name}` : '설비', code: k.from.code, kind: 'cell', ct: mc?.ctRaw || DEF_CT, ok: mc ? mc.ok : 1, assumed: !mc?.ct, ...condG(k.cell.id) }; }),
      ...[...new Set(beltLinks.map(k => k.cell))].map(c => { const mc = machines.find(x => x.it.id === c.id); return { id: c.id, name: mc ? `${mc.code} ${mc.name}` : '설비', code: mc?.code || 'CELL', kind: 'cell', ct: mc?.ctRaw || DEF_CT, ok: mc ? mc.ok : 1, assumed: !mc?.ct, ...condG(c.id) }; }),
      // a cell that hands its parts to a carrier (no conveyor of its own out): a station like the others, fed from its own raw material
      ...[...new Map(links.filter(k => k.from.kind === 'cell' && !cellLinks.some(c => c.cell.id === k.from.id)).map(k => [k.from.id, k.from])).values()].map(c => { const mc = machines.find(x => x.it.id === c.id);
        return { id: c.id, name: c.name, code: c.code, kind: 'cell', ct: mc?.ctRaw || DEF_CT, ok: mc ? mc.ok : 1, assumed: !mc?.ct, ...condG(c.id) }; })],
    links: [...cellLinks.map(k => ({ from: k.cell.id, to: k.to.id, kind: 'conv', len: k.len || 1000, speed: k.v || 300, ratio: 1 })), ...beltLinks.map(k => ({ from: k.cell.id, to: k.to.id, kind: 'conv', len: k.len, speed: k.v, ratio: k.ratio })),
      ...links.map(k => k.kind === 'direct' ? { from: k.from.id, to: k.to.id, kind: 'direct', len: 0, speed: 1, ratio: k.ratio }
        : k.kind === 'conv' ? { from: k.from.id, to: k.to.id, kind: 'conv', len: k.len, speed: k.v, ratio: k.ratio }
        : { from: k.from.id, to: k.to.id, kind: 'car', len: Math.max(1, dist([k.pick[0], k.pick[1], 0], [k.drop[0], k.drop[1], 0])), speed: k.car.speed, ratio: k.ratio, via: VIA[k.via] || 'AMR', handling: k.carts && k.cap > 1 ? 60 : 4, load: k.carts ? Math.max(1, k.cap) : 1, count: 1 })] };
  if (SV && chosen) SV.setGraph(chosen.id, graph); // kept with the save: scenario compare runs saves that are not open
  window.ONE_SIMB = { st, links, carts: allCarts, newPart, graph, parts, patrols, cells, step: n => { for (let i = 0; i < n; i++) step(0.1); drawPanel(); }, get t() { return simT; }, get frac() { return acc / H; }, get fork() { return fork; },
    stage, SC, root, objs, solids: cells.map(c => c.g), rect: r, get playing() { return playing; }, get speed() { return speed; }, get pace() { return pace; }, phaseTimes: () => phaseTimes().map((t, i) => ({ name: phases[i].name, t, real: phases[i].at != null })),
    // for ONE MONITOR (mirror): steps without the panel, whether every model is in, and the figures of this page's panel as data
    tags: updateTags, hop(n) { for (let i = 0; i < n; i++) step(0.1); }, get disposed() { return disposed; },
    ready() { let wait = false; root.traverse(o => { if (o.name === 'placeholder') wait = true; }); if (!partReady) wait = true; if (!wait && !ready) { ready = true; cells.forEach(cellStart); beamStep(0.1); } return !wait; },
    spots: spotsNow, // the name tags: { id, at (scene, m), name, state, bad, note, card() }
    info() { const made = stations.filter(s => s.sink).reduce((a, s) => a + s.made, 0);
      return { name: chosen.name, t: simT, cycle: cycleT(), phase: phaseAt === phases.length ? '연속 생산' : phases[phaseAt - 1]?.name || '', phases: phaseTimes().map((t, i) => ({ name: phases[i].name, t })), area: { x: c.x, z: c.z, width: w, depth: d, height: 4 }, made, ng: mstations.reduce((a, s) => a + s.ng, 0), perHour: simT > 600 ? made / simT * 3600 : null, wip: parts.filter(p => !p.ng && !stations.some(s => (s.fin && s.fin.parts.includes(p)) || (s.raw && s.raw.parts.includes(p)))).length,
        rows: [...cells.map(c => ({ name: `${codeOf(c.id)} ${plain(c.name)}`.trim(), state: [...Object.values(c.eng.ROB.run), ...Object.values(c.eng.WK.run)].some(x => x.on) ? 'busy' : 'idle', made: c.made || 0, util: null })),
          ...mstations.map(s => ({ name: `${s.code} ${plain(s.name)}`, state: s.state || 'idle', made: s.made, util: s.busy / (s.busy + s.blocked + s.idle || 1), sub: (s.fur?.F || []).map(F => { const [text, state] = furTxt({ F, R: s.fur }); return { name: blockName(F.id), text, state }; }) }))] }; },
    follow(c) { follow = c ? { ...c, at: performance.now() } : null; if (!c) $('loading').hidden = true; },
    seek: goTo, reset,
    dispose() { disposed = true; routesOff(); stage.renderer.setAnimationLoop(null); removeEventListener('keydown', onKey);
      if (showroom) {
        xr.removeEventListener('sessionstart', enterVR);
        xr.removeEventListener('sessionend', exitVR);
        wall.dispose();
      }
      stage.world.remove(root); for (const g of [bnRing, bn0]) if (g && g.parent) g.parent.remove(g); stage.overlay.remove(slab);
      pins.clear(); for (const el of mine) el.remove(); } };
  document.dispatchEvent(new Event('one-sim-ready'));
  /* 시뮬레이션 목록: 고르면 ?sim=<id>로 열려 바로 재생합니다. 이름 바꾸기(✎)와 지우기(×)도 여기서 합니다. */
  function pickList(note) {
    document.querySelector('.hud-app').classList.add('picking');   // the figures and panels wait for a run
    const box = $('loading'); box.hidden = false; box.classList.add('picker');
    const hi = qs.get('new'), fmtD = s => { const d = new Date(s); return isNaN(d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const draw = () => { const l = SV.list();
      box.innerHTML = `<div class="pick"><h2>시뮬레이션 <small>${l.length}개 · 이 브라우저에 저장</small></h2>
        ${note ? `<p class="pnote">${esc(note)}</p>` : ''}
        ${l.length ? `<ul>${l.map(m => `<li class="${m.id === hi ? 'hi' : ''}" data-id="${esc(m.id)}"><button class="go" data-a="play" title="이 시뮬레이션을 재생합니다"><b>${esc(m.name)}</b><span>${fmtD(m.savedAt)} · 설비 ${m.machines ?? 0}대 · 흐름 ${m.flows ?? 0}개</span></button><button class="ic" data-a="ren" title="이름 바꾸기">✎</button><button class="ic" data-a="del" title="지우기">×</button><button class="btn" data-a="mon" title="ONE MONITOR에서 봅니다">모니터</button><button class="btn pri" data-a="play">▶ 재생</button></li>`).join('')}</ul>`
          : `<p class="pnote">아직 시뮬레이션이 없습니다.<br>ONE BUILDER의 Factory Builder에서 공장을 꾸민 뒤 <b>▶ 시뮬레이션 저장</b>을 누르면 여기에 나옵니다.</p>`}
        <div class="pacts"><a class="btn" href="/build" style="text-decoration:none">ONE BUILDER로 가기</a></div></div>`; };
    box.onclick = e => { const b = e.target.closest('[data-a]'), li = b && b.closest('li'); if (!li) return; const id = li.dataset.id, m = SV.list().find(x => x.id === id); if (!m) return;
      if (b.dataset.a === 'play') location.href = '/sim?sim=' + encodeURIComponent(id);
      else if (b.dataset.a === 'mon') location.href = '/monitor?sim=' + encodeURIComponent(id);
      else if (b.dataset.a === 'ren') { const n = prompt('시뮬레이션 이름', m.name); if (n && n.trim()) { SV.rename(id, n); draw(); } }
      else if (b.dataset.a === 'del' && confirm(`「${m.name}」 시뮬레이션을 지울까요? 되돌릴 수 없습니다. (ONE BUILDER의 공장은 그대로입니다)`)) { SV.remove(id); draw(); } };
    draw();
  }
  // header: the same simulation on ONE MONITOR, from the moment on screen when that is not far in (the monitor counts from 0 again)
  function monBtn() { const a = $('bMon'); a.hidden = false;
    const to = () => { const t = Math.floor(window.ONE_SIMB?.t || 0), pace = 40; a.href = '/monitor?sim=' + encodeURIComponent(chosen.id) + (t >= 5 && t / pace <= 60 ? '&t=' + t : ''); }; to(); a.onpointerdown = a.onfocus = a.onclick = to; }
})();
