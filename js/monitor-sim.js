// ONE MONITOR ← 시뮬레이션 목록: plays a simulation saved in ONE BUILDER (js/sim-saves.js) on the realvirtual view.
// The run itself is ONE SIMULATION's own (js/sim-build.js) in a hidden same-origin frame that does not draw
// (/sim?sim=<id>&mirror=1). Its 3D scene goes to the viewer once as a GLB made in this browser; after that every moving
// object's place, turn and visibility is copied over each frame. So both pages show the same run, and nothing is uploaded.
//   MonitorSim.open(id, viewer, onState) → session { t, playing, speed, info(), restart(), seek(t), close(), tick() }
(() => {
  'use strict';
  const EXPORTER = 'https://cdn.jsdelivr.net/npm/three@0.147.0/examples/js/exporters/GLTFExporter.js';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const H = 0.1; // the run's fixed step (s)

  // objects of the run that move, turn or show / hide: the viewer keeps each as an object of its own, the rest is merged there
  function movingNodes(S) {
    const root = S.root, still = new Set(), out = new Set(), parts = new Set(S.parts.map(p => p.o)), cells = new Set(S.cells.map(c => c.g));
    for (const { it, o } of S.objs.values()) if (it.path === 'nav.paths') out.add(o); else if (it.path !== 'movers') still.add(o); // AMR 경로: switched on and off (js/one-show.js)
    const limbs = g => g.traverse(o => { if (!o.isMesh || o.children.length || !o.visible || /^st\d_/.test(o.name)) out.add(o); });
    for (const o of root.children) { if (parts.has(o)) continue; if (cells.has(o)) for (const c of o.children) { out.add(c); limbs(c); } else if (!still.has(o)) out.add(o); }
    for (const s of S.st.values()) for (const g of s.rigs || []) limbs(g);
    root.traverse(o => { if (o.userData.door || o.name === 'forks' || o.userData.jaw !== undefined) out.add(o); });
    return out;
  }

  const skipNode = o => o.name === 'person' || o.name === 'operator' || o.name === 'placeholder' || o.isLight || o.isSprite || o.isLine;
  // walks the run's scene as it goes to the viewer: visit(o, moves, parent's result); returns the moving objects.
  // keys: each one's place by names (a glTF model's children arrive in no fixed order), to find it again in a new run
  function walk(S, visit, keys = []) {
    const move = movingNodes(S), parts = new Set(S.parts.map(p => p.o)), nodes = [];
    const go = (o, up, inMove, key) => { const mv = move.has(o); if (parts.has(o) || skipNode(o) || (!o.visible && !mv && !inMove)) return;
      const r = visit(o, mv, up, nodes.length); if (mv) { nodes.push(o); keys.push(key); }
      const seen = {}; for (const k of o.children) { const n = seen[k.name] = (seen[k.name] || 0) + 1; go(k, r, mv || inMove, `${key}/${k.name}#${n}`); } };
    go(S.root, null, false, ''); return nodes;
  }

  // the scene as a GLB: node i of the run is named n<i>; the part shapes (good / 불량) are kept apart, below the floor, to be copied
  async function toGlb(w, S, keys) {
    const T = w.THREE; let top = null;
    const geo = new Map(), floats = g => { if (geo.has(g)) return geo.get(g); let r = g;
      const q = Object.entries(g.attributes).filter(([, a]) => a.isInterleavedBufferAttribute || a.normalized || !(a.array instanceof w.Float32Array)); // quantized models: the exporter takes floats only
      if (q.length) { r = g.clone(); for (const [k, a] of q) { const f = new w.Float32Array(a.count * a.itemSize), get = [a.getX, a.getY, a.getZ, a.getW]; for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = get[c].call(a, i); r.setAttribute(k, new T.BufferAttribute(f, a.itemSize)); } }
      geo.set(g, r); return r; };
    // the outer walls stand cut off low and pale, so the line is seen from every side (the look the user picked, 2026-12-22)
    const low = new Set(), cut = 1.1, pale = new T.MeshStandardMaterial({ color: 0xd9dfe8, roughness: 0.7 }), b = new T.Box3(); for (const { it, o } of S.objs.values()) if (/^building\.(walls|openings)$/.test(it.path)) low.add(o);
    const inWall = o => { for (let p = o; p; p = p.parent) if (low.has(p)) return true; return false; };
    const nodes = walk(S, (o, mv, up, n) => { const c = o.isMesh ? new T.Mesh(floats(o.geometry), o.material) : new T.Group(); c.position.copy(o.position); c.quaternion.copy(o.quaternion); c.scale.copy(o.scale);
      if (low.has(o)) { const H = b.setFromObject(o).max.y; if (H > cut) c.scale.y *= cut / H; } if (o.isMesh && inWall(o)) c.material = pale;
      if (mv) { c.name = 'n' + n; c.userData = { realvirtual: { BakeRole: 'chunk' } }; }
      if (up) up.add(c); else top = c; return c; }, keys);
    top.name = 'ONE_SIM';
    const ok = S.newPart([0, 0, 0]), shape = (name, mat) => { const g = new T.Group(); g.name = name; g.position.y = -20; g.userData = { realvirtual: { BakeRole: 'chunk' } }; ok.o.traverse(o => { if (o.isMesh) { const m = new T.Mesh(o.geometry, mat || o.material); m.position.copy(o.position); m.quaternion.copy(o.quaternion); g.add(m); } }); top.add(g); };
    shape('part_ok'); shape('part_ng', new T.MeshStandardMaterial({ color: 0xd2453c, roughness: 0.6 })); S.root.remove(ok.o); S.parts.splice(S.parts.indexOf(ok), 1);
    top.updateMatrixWorld(true);
    const glb = await new Promise((res, rej) => new T.GLTFExporter().parse(top, res, rej, { binary: true, onlyVisible: false, maxTextureSize: 1024 }));
    return { glb, nodes };
  }

  async function open(id, viewer, onState = () => {}) {
    let dead = false, frame = null, url = null, S = null, w = null, nodes = [], keys = [], pairs = [], pool = { ok: [], ng: [] }, seekTo = null, acc = 0, last = 0, stale = false; // stale = something shown was switched while paused
    const gone = () => { if (dead) throw new Error('closed'); };
    const close = () => { dead = true; if (frame) frame.remove(); if (url) URL.revokeObjectURL(url); frame = null; S = null; };
    const ready = async () => { const t0 = Date.now(); for (;;) { gone(); S = w.ONE_SIMB; if (S && !S.disposed && S.ready()) return; if (Date.now() - t0 > 90000) throw new Error('설비 모델을 불러오지 못했습니다'); await sleep(200); } };
    const boot = async () => { onState('시뮬레이션 여는 중…'); if (frame) frame.remove(); frame = document.createElement('iframe'); frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1;
      frame.style.cssText = 'position:fixed;left:0;top:0;width:320px;height:200px;border:0;opacity:0;pointer-events:none;z-index:-1'; frame.src = `/sim?sim=${encodeURIComponent(id)}&mirror=1`; document.body.appendChild(frame);
      await new Promise(r => frame.addEventListener('load', r, { once: true })); w = frame.contentWindow; await ready(); };
    const session = { playing: true, speed: 10, close, routes(on) { if (w && w.OneShow) w.OneShow.setRoutes(on); stale = true; }, get pairs() { return pairs; }, get run() { return S; }, get frac() { return seekTo == null ? acc / H : 1; }, get three() { return w.THREE; }, views, get t() { return S ? S.t : 0; }, get seeking() { return seekTo; }, info: () => S && S.info(), spots: () => (S ? S.spots() : []),
      seek(t) { if (S && t >= S.t) seekTo = t; else session.restart(t); },
      // back in time = the same run again from 0 (it is deterministic); its objects come in the same order, so the viewer's stay
      async restart(t = 0) { if (!S) return; S = null; seekTo = null; acc = 0; try { await boot(); const ks = [], again = walk(S, () => null, ks), by = new Map(ks.map((k, i) => [k, again[i]])); if (keys.some(k => !by.has(k))) throw new Error('다시 시작하지 못했습니다'); for (const p of pairs) p.s = by.get(keys[p.i]); stale = true; /* drawn at the start even while paused */ if (t > 0) seekTo = t; onState(''); } catch (e) { if (!dead) onState(e.message, true); } },
      tick(now = performance.now()) { if (!S || !pairs.length) { last = now; return; } const real = Math.min(0.25, (now - last) / 1000); last = now; const end = performance.now() + 30;
        if (seekTo != null) { while (S.t + H / 2 < seekTo && performance.now() < end) S.hop(1); if (S.t + H / 2 >= seekTo) seekTo = null; }
        else if (session.playing) { acc = Math.min(acc + real * session.speed, 5); while (acc >= H && performance.now() < end) { S.hop(1); acc -= H; } } else if (!stale) return;
        stale = false;
        sync(); } };
    const put = (v, s) => { if (!v.position.equals(s.position) || !v.quaternion.equals(s.quaternion) || !v.scale.equals(s.scale)) { v.position.copy(s.position); v.quaternion.copy(s.quaternion); v.scale.copy(s.scale); return true; } return false; };
    let holder = null, tpl = {};
    // the viewer's objects that show these objects of the run (js/monitor-follow.js)
    function views(list) { const want = new Set(list), out = [], n = { ok: 0, ng: 0 }; for (const { v, s } of pairs) if (want.has(s)) out.push(v);
      for (const p of S.parts) { const k = p.ng ? 'ng' : 'ok', v = pool[k][n[k]++]; if (v && want.has(p.o)) out.push(v); } return out; }
    function sync() {
      for (const { v, s } of pairs) { if (v.visible !== s.visible) v.visible = s.visible; put(v, s); }
      const used = { ok: 0, ng: 0 };
      for (const p of S.parts) { const k = p.ng ? 'ng' : 'ok', i = used[k]++; let v = pool[k][i]; if (!v) { v = tpl[k].clone(true); v.traverse(o => { o.matrixAutoUpdate = true; o.matrixWorldAutoUpdate = true; o.visible = true; }); holder.add(v); pool[k].push(v); } v.visible = true; put(v, p.o); }
      for (const k of ['ok', 'ng']) for (let i = used[k]; i < pool[k].length; i++) pool[k][i].visible = false;
      viewer.markRenderDirty(); if (viewer.markShadowsDirty) viewer.markShadowsDirty();
    }
    try {
      await boot(); onState('3D 장면 만드는 중…'); await new Promise((r, x) => { const s = w.document.createElement('script'); s.src = EXPORTER; s.onload = r; s.onerror = () => x(new Error('3D 변환기를 불러오지 못했습니다')); w.document.head.appendChild(s); });
      const R = await toGlb(w, S, keys); gone(); nodes = R.nodes; url = URL.createObjectURL(new Blob([R.glb], { type: 'model/gltf-binary' }));
      session.bytes = R.glb.byteLength; onState('realvirtual로 보내는 중…'); await viewer.loadModel(url); gone();
      const by = new Map(); viewer.scene.traverse(o => { if (/^n\d+$|^part_(ok|ng)$/.test(o.name) && !by.has(o.name)) by.set(o.name, o); });
      nodes.forEach((s, i) => { const v = by.get('n' + i); if (v) { v.matrixAutoUpdate = true; for (let p = v; p; p = p.parent) p.matrixWorldAutoUpdate = true; pairs.push({ v, s, i }); } });
      tpl = { ok: by.get('part_ok'), ng: by.get('part_ng') }; holder = tpl.ok.parent; for (const k of ['ok', 'ng']) tpl[k].visible = false; for (let p = holder; p; p = p.parent) p.matrixWorldAutoUpdate = true;
      session.moving = pairs.length; session.lost = nodes.length - pairs.length; last = performance.now(); sync(); onState(''); return session;
    } catch (e) { close(); throw e; }
  }
  window.MonitorSim = { open, movingNodes, skipNode };
})();
