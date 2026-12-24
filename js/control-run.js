// ONE MONITOR 실행과 기록: ONE SIMULATION의 실행(js/sim-build.js)을 숨긴 화면에서 돌리고, 움직인 것과 상태를 시간과 함께 적어 둡니다.
// 화면(js/control-app.js)과 3D(js/control-scene.js)는 실행을 직접 보지 않고 이 기록만 읽으므로, 지난 시간도 바로 다시 볼 수 있습니다.
//   ControlRun.open(id, say) → run { t, edge, from, playing, speed, goal, frame(dt), go(t), live(), tracks, parts, mach, cars, events, kpi, phases, close() }
//   edge = 계산이 끝난 시각, from = 3D로 되돌려 볼 수 있는 가장 이른 시각, t = 화면이 보고 있는 시각
(() => {
  'use strict';
  const H = 0.1, POSE = 3, STATE = 5, LIMIT = 60, STUCK = 600, W = 12, CAP = 160e6; // steps between samples; seconds until a block counts; numbers a pose takes; bytes of poses kept
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /** one object's poses over time: [x y z, qx qy qz qw, sx sy sz, visible, ng]; a key only where something changed */
  class Track {
    constructor(o, from = 0) { this.o = o; this.n = 0; this.T = new Float32Array(4); this.D = new Float32Array(4 * W); this.seen = from; this.born = from; this.dead = Infinity; this.k = 0; }
    get bytes() { return this.T.byteLength + this.D.byteLength; }
    key(t, v) { if (this.n === this.T.length) { const T = new Float32Array(this.n * 2), D = new Float32Array(this.n * 2 * W); T.set(this.T); D.set(this.D); this.T = T; this.D = D; } this.T[this.n] = t; this.D.set(v, this.n * W); this.n++; }
    put(t, v) { if (this.n) { const b = (this.n - 1) * W, D = this.D; let same = true; for (let i = 0; i < W; i++) if (Math.abs(D[b + i] - v[i]) > 1e-5) { same = false; break; }
        if (same) { this.seen = t; return; } if (this.seen > this.T[this.n - 1] + 1e-3) this.key(this.seen, D.slice(b, b + W)); }
      this.key(t, v); this.seen = t; }
    /** the pose at t into out; false = not there then */
    at(t, out) { if (!this.n || t < this.born || t >= this.dead) return false; const T = this.T; let k = Math.min(this.k, this.n - 1);
      if (T[k] > t || (k + 1 < this.n && T[k + 1] <= t)) { let lo = 0, hi = this.n - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (T[m] <= t) lo = m; else hi = m - 1; } k = lo; } this.k = k;
      const D = this.D, a = k * W, b = a + W; for (let i = 0; i < W; i++) out[i] = D[a + i]; if (k + 1 >= this.n || t <= T[k]) return true;
      const f = (t - T[k]) / (T[k + 1] - T[k]); if (Math.hypot(D[b] - D[a], D[b + 1] - D[a + 1], D[b + 2] - D[a + 2]) > 4) return true; // put somewhere else, not driven there
      for (let i = 0; i < 3; i++) out[i] += (D[b + i] - D[a + i]) * f; const s = D[a + 3] * D[b + 3] + D[a + 4] * D[b + 4] + D[a + 5] * D[b + 5] + D[a + 6] * D[b + 6] < 0 ? -1 : 1; let l = 0;
      for (let i = 3; i < 7; i++) { out[i] += (s * D[b + i] - D[a + i]) * f; l += out[i] * out[i]; } l = Math.sqrt(l) || 1; for (let i = 3; i < 7; i++) out[i] /= l;
      for (let i = 7; i < 10; i++) out[i] += (D[b + i] - D[a + i]) * f; return true; }
    trim(t) { let k = 0; while (k + 1 < this.n && this.T[k + 1] <= t) k++; if (k < 64 && k < this.n / 2) return; const n = this.n - k, c = Math.max(4, n + (n >> 2)), T = new Float32Array(c), D = new Float32Array(c * W); T.set(this.T.subarray(k, this.n)); D.set(this.D.subarray(k * W, this.n * W)); this.T = T; this.D = D; this.n = n; this.k = 0; }
  }
  /** what was so from when on: [{ a, v, … }], the entry at t */
  const at = (l, t) => { let lo = 0, hi = l.length - 1; if (hi < 0 || l[0].a > t) return null; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (l[m].a <= t) lo = m; else hi = m - 1; } return l[lo]; };
  const push = (l, a, o, same) => { const p = l[l.length - 1]; if (p && same(p)) return; if (p && p.a === a) l.pop(); l.push({ a, ...o }); };

  async function open(id, say = () => {}) {
    let dead = false; say('시뮬레이션을 여는 중입니다'); const frame = document.createElement('iframe'); frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;left:0;top:0;width:320px;height:200px;border:0;opacity:0;pointer-events:none;z-index:-1'; frame.src = `/sim.html?sim=${encodeURIComponent(id)}&mirror=1`; document.body.appendChild(frame);
    const close = () => { dead = true; frame.remove(); };
    await new Promise(r => frame.addEventListener('load', r, { once: true })); const w = frame.contentWindow; let S = null; say('설비 모델을 불러오는 중입니다');
    for (const t0 = Date.now(); !((S = w.ONE_SIMB) && w.OneMovers && S.ready()); await sleep(120)) { if (dead) throw new Error('closed'); if (Date.now() - t0 > 90000) { close(); throw new Error('설비 모델을 불러오지 못했습니다'); } }

    /* ---- what is watched ---- */
    const T = w.THREE, box = new T.Box3(), part = S.newPart([0, 0, 0]), partGeo = part.o.children[0].geometry, partMat = part.o.children[0].material; S.root.remove(part.o); S.parts.splice(S.parts.indexOf(part), 1);
    const nodes = [...window.MonitorSim.movingNodes(S)].filter(o => !window.MonitorSim.skipNode(o)), tracks = new Map(nodes.map(o => [o, new Track(o)])), parts = [], partOf = new Map();
    const clean = n => String(n || '').replace(/^M\d+\s+/, '').replace(/^\d+(-\d+)?\.\s*/, '').trim(), mach = [], furs = [];
    for (const s of S.st.values()) for (const F of s.fur?.F || []) furs.push({ s, F, R: s.fur });
    const rectOf = o => { box.setFromObject(o); return box.isEmpty() ? null : { r: [box.min.x, box.min.z, box.max.x, box.max.z], top: box.max.y }; };
    for (const p of S.spots()) { const s = S.st.get(p.id), c = S.cells.find(q => q.id === p.id), f = furs.find(q => q.F.id === p.id), o = S.objs.get(p.id)?.o; if (!s && !c && !f) continue; const b = o && rectOf(o); if (!b) continue;
      mach.push({ id: p.id, name: clean(p.name), code: (p.name.match(/^M\d+/) || [''])[0], hub: !!s?.fur, kind: f ? 'fur' : c ? 'cell' : 'st', s, c, f, o, rect: b.r, top: b.top, seg: [], note: [], made: [] }); }
    // two of a kind get a number: 감마 조립 1, 감마 조립 2
    for (const n of new Set(mach.map(m => m.name))) { const l = mach.filter(m => m.name === n); if (l.length > 1) l.sort((a, b) => a.code.localeCompare(b.code)).forEach((m, i) => { m.group = n; m.name = `${n} ${i + 1}`; }); }
    for (const m of mach) { if (m.kind === 'fur') m.group = '진공로'; m.group = m.group || m.name; if (m.kind === 'fur') m.name = m.name.replace(/^브레이징/, '진공로'); }
    const order = m => { const seen = new Map(); const walk = id => { if (seen.has(id)) return seen.get(id); seen.set(id, 0); const d = S.graph.links.filter(l => l.to === id).reduce((a, l) => Math.max(a, walk(l.from) + 1), 0); seen.set(id, d); return d; }; return walk(m.kind === 'fur' ? m.f.s.id : m.id); };
    for (const m of mach) m.step = order(m) + (m.kind === 'fur' ? 0.5 : 0); mach.sort((a, b) => a.step - b.step || a.name.localeCompare(b.name, 'ko', { numeric: true })); mach.forEach((m, i) => { m.i = i; });
    const machOf = id => mach.find(m => m.id === id), nameOf = st => machOf(st?.id)?.name || clean(st?.name);
    const cars = w.OneMovers.list(S).filter(t => t.kind !== 'cart').map((g, i) => { const k = S.links.find(k => k.car === g.c && !k.join); return { i, g, name: g.name, kind: g.kind, o: g.c.g, route: k ? [nameOf(k.from), nameOf(k.to)] : null, seg: [], txt: [], path: [], run: [] }; });
    const near = (id, back) => S.graph.links.filter(l => (back ? l.to : l.from) === id).map(l => machOf(back ? l.from : l.to)).filter(Boolean);
    for (const m of mach) { const id = m.kind === 'fur' ? m.f.s.id : m.id; m.chain = [...near(id, true), m.kind === 'fur' ? machOf(id) || m : m, ...near(id, false)].filter((x, i, l) => l.indexOf(x) === i); }

    /** the machines a machine's parts come from ('up') and go to ('down'), at most `deep` steps away: [{ a, b, far, step, dir }], a → b the way the parts go */
    const unit = id => { const h = machOf(id); return !h ? [] : h.hub ? mach.filter(m => m.f && m.f.s.id === id) : [h]; }, idOf = m => m.f ? m.f.s.id : m.id;
    function linked(m, deep = 2) { const out = [], drawn = new Set(), seen = new Set([m]); for (const dir of ['up', 'down']) { let edge = [m]; for (let step = 1; step <= deep && edge.length; step++) { const next = [];
        for (const id of new Set(edge.map(idOf))) for (const l of S.graph.links) if ((dir === 'up' ? l.to : l.from) === id) for (const far of unit(dir === 'up' ? l.from : l.to)) { const near_ = edge.find(q => idOf(q) === id), key = dir + near_.i + '>' + far.i; if (far === m || drawn.has(key) || (seen.has(far) && (far.f || !next.includes(far)))) continue; drawn.add(key); if (!seen.has(far)) { seen.add(far); next.push(far); } out.push({ a: dir === 'up' ? far : near_, b: dir === 'up' ? near_ : far, far, step, dir }); } edge = next; } } return out.sort((p, q) => p.step - q.step).slice(0, 8); }
    /** what a stop at m since `a` did to a linked machine by t, only from what the record holds: 'block' it blocked after, 'starve' it worked before and has stood without a new part for LIMIT s (only a guess: a buffer or a planned wait looks the same), '' nothing seen */
    function effect(k, a, t) { const m = k.far, s = at(m.seg, t); if (!s || t < a) return ''; if (k.dir === 'up') return !m.f && s.v === 2 && s.a > a ? 'block' : ''; if (m.f || s.v !== 0) return '';
      const was = m.seg[m.seg.indexOf(s) - 1]?.v === 1 && s.a > a - LIMIT; return was && t - Math.max(a, s.a) > LIMIT && (at(m.made, t)?.v || 0) === (at(m.made, Math.max(a, s.a))?.v || 0) ? 'starve' : ''; }

    /* ---- the record ---- */
    const events = [], kpi = [], v = new Float32Array(W); let n = 0, from = 0, trimAt = 600;
    const read = (o, ng) => { const p = o.position, q = o.quaternion, s = o.scale; v[0] = p.x; v[1] = p.y; v[2] = p.z; v[3] = q.x; v[4] = q.y; v[5] = q.z; v[6] = q.w; v[7] = s.x; v[8] = s.y; v[9] = s.z; v[10] = o.visible ? 1 : 0; v[11] = ng ? 1 : 0; return v; };
    function pose() { const t = S.t; for (const [o, tr] of tracks) tr.put(t, read(o, false)); const now = new Set(S.parts);
      for (const p of now) { let tr = partOf.get(p); if (!tr) { tr = new Track(p.o, t); partOf.set(p, tr); parts.push(tr); } tr.put(t, read(p.o, p.ng)); }
      for (const [p, tr] of partOf) if (!now.has(p)) { tr.dead = t; partOf.delete(p); } }
    const stateOf = m => { if (m.f) { const F = m.f.F; return F.state === 'bake' ? 1 : F.state === 'wait' ? 2 : F.state === 'load' || F.jigIn?.parts.length ? 3 : 0; }
      if (m.c) return [...Object.values(m.c.eng.ROB.run), ...Object.values(m.c.eng.WK.run)].some(x => x.on) ? 1 : 0; return { busy: 1, blocked: 2 }[m.s.state] || 0; }; // 0 멈춤 · 1 가동 · 2 막힘 · 3 준비
    const busyCars = t => cars.filter(c => at(c.seg, t)?.v).length;
    function machines() { const t = S.t;
      for (const m of mach) { const x = stateOf(m); push(m.seg, t, { v: x }, p => p.v === x);
        if (m.f) { const { F, R } = m.f, k = F.state === 'bake' ? 'bake' : F.state === 'wait' ? 'wait' : F.state === 'load' ? 'load' : F.jigIn ? 'fill' : 'none', num = k === 'fill' ? F.jigIn.parts.length : 0; push(m.note, t, { k, n: num, cap: F.jigIn?.cap || 0, end: k === 'bake' ? t - F.t + R.batchT : 0, len: R.batchT }, p => p.k === k && p.n === num); }
        const made = m.c ? m.c.made || 0 : m.s ? m.s.made : 0, ng = m.s ? m.s.ng : 0; push(m.made, t, { v: made, ng }, p => p.v === made && p.ng === ng);
        if (m.hub) continue; const last = m.seg[m.seg.length - 1]; let e = m.ev; if (x !== 2 && e) { e.b = t; m.ev = null; e = null; }
        if (x === 2 && !e && t - last.a > LIMIT) { m.ev = e = { i: events.length, m: m.i, a: last.a, on: t, b: null, text: m.f ? '꺼냄 대기' : '배출 막힘' }; events.push(e); } } }
    function vehicles() { const t = S.t;
      for (const c of cars) { const g = c.g.c, p = c.o.position, last = c.path[c.path.length - 1], q = c.kind === 'arms' ? S.SC.toS([g.p[0], g.p[1], 0]) : p, d = last ? Math.hypot(q.x - last[1], q.z - last[2]) : 0, go = d > 0.02;
        if (!last || go) { c.path.push([t, q.x, q.z, (last ? last[3] : 0) + d]); if (last) c.moved = t; }
        const load = g.cart ? g.cart.parts.length : g.jig ? g.jig.parts.length : g.part || g.am?.part ? 1 : 0, cap = g.cart ? g.cart.cap : g.jig ? g.jig.cap : 0, move = t - (c.moved ?? -9) < 1.5, text = w.OneMovers.doing(S, c.g).split(' · ')[0], rest = /^(대기|정지|)$/.test(text), x = g.waiting ? 3 : (g.cart || g.jig || load) ? 2 : move || !rest ? 1 : 0;
        push(c.seg, t, { v: x }, s => s.v === x); const say_ = rest && move ? '이동' : text || '대기'; push(c.txt, t, { s: say_, load, cap, job: x > 0 && !rest }, s => s.s === say_ && s.load === load && s.cap === cap);
        const stuck = g.waiting && t - g.waitAt > STUCK; if (c.ev && !stuck) { c.ev.b = t; c.ev = null; } if (stuck && !c.ev) { c.ev = { i: events.length, c: c.i, a: g.waitAt, on: t, b: null, text: '길 막힘' }; events.push(c.ev); } }
      { const I = S.info(); push(kpi, t, { made: I.made, ng: I.ng, wip: I.wip }, p => p.made === I.made && p.ng === I.ng && p.wip === I.wip); run.info = I; }
      if (t > trimAt) { trimAt = t + 300; for (const c of cars) { let a = -9; c.path = c.path.filter(p => p[0] > t - 3600 || (p[0] - a >= 4 && ((a = p[0]), true))); } let b = 0; // an hour back, one place every 4 s is enough
        for (const x of tracks.values()) b += x.bytes; for (const x of parts) b += x.bytes; if (b > CAP) { from = Math.max(from, from + (t - from) * 0.35); for (const x of tracks.values()) x.trim(from); for (let i = parts.length; i--;) if (parts[i].dead < from) parts.splice(i, 1); else parts[i].trim(from); if (run.t < from) run.t = from; } } }
    function step(want, ms) { const end = performance.now() + ms; while (S.t + H / 2 < want && performance.now() < end) { S.hop(1); n++; if (n % POSE === 0) pose(); machines(); if (n % STATE === 0) vehicles(); } }

    const run = { id, S, w, T, tracks, parts, partGeo, partMat, mach, cars, events, kpi, LIMIT, info: null, linked, effect, playing: true, speed: 10, t: 0, goal: null, pace: 0, close, at, machOf,
      get edge() { return S.t; }, get from() { return from; }, phases: () => S.phaseTimes(), live: () => S.t - run.t < 3,
      go(t) { t = Math.max(from, t); run.goal = null; if (t <= S.t - H) run.t = t; else run.goal = t; },
      /** once a frame: the shown time goes on, the run is worked out a little ahead of it */
      frame(dt) { if (run.goal != null) { step(run.goal, 45); run.t = Math.max(from, S.t - H * POSE); if (S.t + H / 2 >= run.goal) run.goal = null; return true; }
        if (!run.playing) return false; const want = run.t + dt * run.speed; step(want + 0.7, 14); run.t = Math.min(want, S.t - H * POSE); if (run.t < from) run.t = from; return true; } };
    pose(); machines(); vehicles(); step(1, 200); return run;
  }
  window.ControlRun = { open, at };
})();
