// ONE SIMULATION 따라가기: a second viewport that rides with a moving object (AMR, 양팔 AMR, 지게차 AMR, 대차).
// 보기 > 「따라가기」 or a click on a moving object opens it in the corner; ⤢ swaps it with the main picture, and the corner then
// shows the plant. 시점: 뒤에서 (behind and above) · 탑승 (from its front) · 위에서. Drag turns the view round the
// object, the wheel changes the distance, a double click puts both back. Drawing: js/one-stage.js setInset / setView.
//   OneFollow(cur, stage, o) → { set, pick, list, state, big, view, dispose }   cur() = the run (window.ONE_SIMB), stage = what draws it,
//   o = { canvas, chipIn (where the switch goes), host (the canvas's box on the page), T (three) }.
// ONE SIMULATION starts it at the end of this file; ONE MONITOR gives a stage over its own viewer (js/monitor-follow.js).
// What moves in a run and what it is doing, for this page and ONE MONITOR (js/control-run.js). In a fixed order, so number i is the
// same object after the run has started again.
window.OneMovers = {
  list(S) { const out = [], n = {}, add = (kind, o, sub) => { const w = { amr: 'AMR', forklift: '지게차 AMR', worker: '작업자', cart: '대차', arms: '양팔 AMR' }[kind]; n[w] = (n[w] || 0) + 1; out.push({ kind, ...o, name: `${w} ${n[w]}`, sub }); };
    for (const k of S.links) if (k.car && k.car.kind === 'amr' && !k.join) add('amr', { c: k.car }, `${k.from.code} → ${k.to.code}`);
    for (const p of S.patrols) add('amr', { c: p.c, p }, '');
    if (S.fork) add('forklift', { c: S.fork }, '');
    for (const s of S.st.values()) if (s.fork) add('forklift', { c: s.fork }, '');
    for (const k of S.links) if (k.car && k.car.kind !== 'amr' && !k.join) add(k.car.kind, { c: k.car }, `${k.from.code} → ${k.to.code}`);
    for (const s of S.st.values()) if (s.pc) { const { am, F, W } = s.pc; add('arms', { c: { am, g: am.o, get p() { return W(am.p); }, get yaw() { return F.yaw + am.yaw; }, get part() { return am.part; } } }, ''); }
    for (const ct of S.carts) add('cart', { ct }, '');
    for (const t of out) if (n[t.name.replace(/ \d+$/, '')] === 1) t.name = t.name.replace(/ \d+$/, ''); // the only one of its kind: no number
    return out; },
  carrier(S, ct) { for (const k of S.links) if (k.car && k.car.cart === ct) return k.car; return null; },
  doing(S, { kind, c, ct, p }) {
    if (kind === 'cart') { const by = this.carrier(S, ct); return `${by && ['out', 'spin', 'carry'].includes(by.state) ? '이동 중 · ' : ''}${ct.parts.length}/${ct.cap}`; }
    if (kind === 'arms') return c.am.part ? '운반' : !c.am.job || c.am.job[0].wait ? '대기' : '이동';
    if (c.waiting) return S.t - c.waitAt > 600 ? '길 막힘' : '양보 대기'; // ten minutes: the routes leave it no way past
    if (p) return p.parked || p.wait > 0 ? '정지' : '운행';
    if (c === S.fork) return c.jig ? `지그 운반 · ${c.jig.parts.length}/${c.jig.cap}` : c.job ? '이동' : '대기';
    if (c.cart) return ({ align: '대차 들기', raise: '대차 들기', square: '대차 내리기', lower: '대차 내리기' })[c.state] || `대차 운반 · ${c.cart.parts.length}/${c.cart.cap}`;
    return { wait: '대기', idle: '대기', fetch: '대차로 이동', collect: '빈 대차 대기', load: '싣기', unload: '내리기', go: '운반', back: '복귀' }[c.state] || '';
  },
};

window.OneFollow = (cur, stage, o) => {
  'use strict';
  const { canvas, chipIn, T = window.THREE, host = canvas.parentElement } = o, $ = id => document.getElementById(id), app = document.querySelector('.hud-app'), { camera, controls } = stage;
  const tanHalf = () => Math.tan(camera.fov * Math.PI / 360), bare = () => app.classList.contains('bare');
  const H = 0.1, MARK = 5; // the run's step (s); MARK = layer of the ring under the followed object, only in the plant picture
  const VIEWS = { back: '뒤에서', ride: '탑승', top: '위에서' };
  const DIST = { amr: 4.4, forklift: 6.2, worker: 4, cart: 4.4, arms: 4.4 };

  /* ---------------------------------------------------------------- what can be followed */
  const targets = () => window.OneMovers.list(cur()), carrier = ct => window.OneMovers.carrier(cur(), ct), doing = t => window.OneMovers.doing(cur(), t);

  /* ---------------------------------------------------------------- state */
  let clipped = '', on = false, big = false, no = 0, view = 'back', list = [], tg = null;
  const orb = { a: 0, b: 0, k: 1 }, cam = new T.PerspectiveCamera(52, 16 / 9, 0.05, 400), map = camera.clone();
  const pos = new T.Vector3(), fwd = new T.Vector3(1, 0, 0); let head = null, pull = 1, pullTo = 1, rayAt = 0;
  camera.layers.enable(MARK);
  const ring = new T.Mesh(new T.RingGeometry(0.8, 1.12, 48).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0xffae42, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false }));
  ring.layers.set(MARK); ring.renderOrder = 50; ring.visible = false; stage.overlay.add(ring);

  /* the run moves in 0.1 s steps: with the camera on the object that would shake the whole picture, so for the drawing the
     object (and what it carries) is put between its last two steps, and put back afterwards */
  const step = { t: -1, p: new T.Vector3(), d: new T.Vector3() }, shift = new T.Vector3(); let moved = [];
  const load = t => { const c = t.c || carrier(t.ct), ct = t.ct || (c && c.cart), out = []; if (c) out.push(c.g); if (ct) out.push(ct.g, ...ct.parts.filter(p => !p.anim).map(p => p.o)); if (c && c.jig) out.push(c.jig.g, ...c.jig.parts.map(p => p.o)); if (c && c.part && !c.part.anim) out.push(c.part.o); return out; };
  function pose(t) { const S = cur(), c = t.c || carrier(t.ct), at = t.ct ? t.ct.at : t.c.p; pos.copy(S.SC.toS([at[0], at[1], 0]));
    if (S.t !== step.t) { const n = Math.round((S.t - step.t) / H); if (step.t >= 0 && n > 0) step.d.copy(pos).sub(step.p).divideScalar(n); else step.d.set(0, 0, 0); if (step.d.length() > 0.5) step.d.set(0, 0, 0); step.t = S.t; step.p.copy(pos); }
    shift.copy(step.d).multiplyScalar(-(1 - Math.min(1, (stage.frac ? stage.frac() : S.frac) || 0))); pos.add(shift);
    return c ? c.yaw : head == null ? (t.ct.yaw || 0) + 90 : null; } // a standing cart: the view keeps its last heading

  /* ---------------------------------------------------------------- camera */
  const ray = new T.Raycaster(); ray.camera = cam; // a name sprite on a machine asks for it
  const eye = new T.Vector3(), aim = new T.Vector3(), v = new T.Vector3(), bx = new T.Box3(), hitP = new T.Vector3();
  let solids = [], solidRoot = null, solidT = 0;
  // what may stand between the object and the camera (walls, machines), with their boxes; measured again while models arrive
  function measure() { const S = cur(); solidRoot = S.root; solidT = performance.now(); solids = [];
    for (const { it, o } of S.objs.values()) { if (!o.visible || /^(movers|markings|nav\.paths)$/.test(it.path)) continue; const b = new T.Box3().setFromObject(o); if (!b.isEmpty() && b.max.y > 1) solids.push({ o, b, top: stage.wallTop && /^building\.(walls|openings)$/.test(it.path) ? stage.wallTop : Infinity }); }
    for (const o of S.solids || []) { const b = new T.Box3().setFromObject(o); if (!b.isEmpty()) solids.push({ o, b, top: Infinity }); } }
  // the outer walls are drawn cut off at stage.wallTop there (ONE MONITOR): above it they hide nothing
  function free(from, to) { const far = from.distanceTo(to); ray.set(from, v.copy(to).sub(from).normalize()); ray.near = 0; ray.far = far; let d = far;
    for (const { o, b, top } of solids) { if (!b.containsPoint(from) && (!ray.ray.intersectBox(b, hitP) || hitP.distanceTo(from) > far)) continue; const h = ray.intersectObject(o, true).find(x => x.object.isMesh && x.object.visible && x.point.y < top); if (h && h.distance < d) d = h.distance; }
    return d / far; }
  function place(t, dt) {
    const yaw = pose(t); if (yaw != null) { if (head == null) head = yaw; const d = ((yaw - head + 540) % 360 + 360) % 360 - 180; head += d * (1 - Math.exp(-dt / 0.35)); }
    const a = head * Math.PI / 180 + orb.a; fwd.set(Math.cos(a), 0, -Math.sin(a)); const D = (DIST[t.kind] || 4.4) * orb.k, by = t.c || carrier(t.ct);
    if (view === 'ride') { const f = t.kind === 'forklift', h = f ? 2.75 : t.kind === 'cart' ? 1.75 : t.kind === 'worker' ? 1.6 : t.kind === 'arms' ? 1.72 : 0.5, r = f ? 0.55 : t.kind === 'cart' || t.kind === 'arms' ? 0.35 : by && by.cart ? 0.68 : 0.42;
      const r0 = head * Math.PI / 180; eye.set(pos.x + Math.cos(r0) * r, h, pos.z - Math.sin(r0) * r); aim.copy(eye).addScaledVector(fwd, 5); aim.y = h + 5 * Math.tan((f ? -0.3 : t.kind === 'cart' ? -0.16 : t.kind === 'arms' ? -0.5 : 0.03) - orb.b); cam.up.set(0, 1, 0); if (cam.fov !== 68) { cam.fov = 68; cam.updateProjectionMatrix(); } }
    else { if (cam.fov !== 48) { cam.fov = 48; cam.updateProjectionMatrix(); }
      if (view === 'top') { aim.copy(pos); eye.copy(pos); eye.y = 8.5 * orb.k; cam.up.copy(fwd); }
      else { const e = Math.min(1.45, Math.max(0.06, 0.48 + orb.b)); aim.copy(pos).addScaledVector(fwd, 0.5); aim.y = t.kind === 'forklift' ? 1.2 : 0.85; eye.copy(aim).addScaledVector(fwd, -D * Math.cos(e)); eye.y = aim.y + D * Math.sin(e); cam.up.set(0, 1, 0);
        const now = performance.now(); if (now - rayAt > 150) { rayAt = now; if (solidRoot !== cur().root || now - solidT > 8000) measure(); const f = free(aim, eye); pullTo = f < 1 ? Math.max(0.3, f - 0.06) : 1; }
        pull += (pullTo - pull) * (1 - Math.exp(-dt / (pullTo < pull ? 0.12 : 0.6))); eye.sub(aim).multiplyScalar(pull).add(aim); if (pull < 0.95) eye.y += (1 - pull) * 0.9; } }
    const near = view === 'ride' ? 0.12 : view === 'top' ? 2 : 0.8; if (cam.near !== near) { cam.near = near; cam.updateProjectionMatrix(); }
    cam.position.copy(eye); cam.lookAt(aim); cam.updateMatrixWorld(); }

  /* ---------------------------------------------------------------- panel */
  const css = document.createElement('style'); css.textContent = `
  .fv{position:absolute;right:var(--edge);top:84px;width:min(38%,470px);box-sizing:border-box;border:4px solid rgba(255,255,255,.94);border-radius:12px;z-index:10;box-shadow:0 1px 2px rgba(20,28,38,.08),0 14px 36px rgba(20,28,38,.2)}
  .fv.big{width:min(38%,440px)}
  .fv .bar{display:flex;align-items:center;gap:2px;background:rgba(255,255,255,.94);padding:2px 2px 6px 4px}
  .fv .pic{aspect-ratio:16/9;cursor:grab;touch-action:none;position:relative}.fv .pic:active{cursor:grabbing}.fv.big .pic{cursor:default}
  .fv select{font:inherit;font-size:14px;font-weight:650;color:inherit;background:none;border:0;height:32px;padding:0 2px;min-width:0;flex:1;text-overflow:ellipsis;cursor:pointer}
  .fv .hud-x{flex:none;width:28px}.fv .hud-seg{flex:none;margin:0 2px 0 4px}.fv .hud-seg button{height:28px;padding:0 9px;font-size:12.5px;white-space:nowrap}
  .fvnow{position:absolute;left:8px;bottom:8px;padding:5px 10px;border-radius:8px;font-size:13px;line-height:18px;font-weight:600;pointer-events:none;white-space:nowrap}
  .fvnow:empty{display:none}
  .fvnow.main{left:50%;bottom:96px;transform:translateX(-50%);z-index:5;font-size:14px;padding:7px 14px}
  .hud-app.bare .fv .bar,.hud-app.bare .fvnow,.hud-app.bare .fv.big{display:none}.hud-app.bare .fv{width:min(34%,440px)}
  .hud-app:has(.page:not([hidden])) .fv,.hud-app:has(.page:not([hidden])) .fvnow{display:none}
  @media (max-width:1180px){.fv{top:150px}}@media (max-width:760px){.fv,.fv.big{top:212px;width:calc(100% - 92px - 2 * var(--edge))}}`; document.head.appendChild(css);
  const IC = d => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`, BIG = IC('M14 5h5v5M19 5l-6 6M10 19H5v-5M5 19l6-6'), SMALL = IC('M19 11h-6V5M13 11l6-6M5 13h6v6M11 13l-6 6');
  const el = document.createElement('section'); el.className = 'fv'; el.hidden = true; el.setAttribute('aria-label', '따라가기');
  el.innerHTML = `<div class="bar"><select aria-label="따라갈 객체"></select><button type="button" class="hud-x" data-n="-1" title="이전 객체" aria-label="이전 객체">${IC('M14 6l-6 6 6 6')}</button><button type="button" class="hud-x" data-n="1" title="다음 객체" aria-label="다음 객체">${IC('M10 6l6 6-6 6')}</button>
    <span class="hud-seg" role="group" aria-label="시점">${Object.entries(VIEWS).map(([k, n]) => `<button type="button" data-v="${k}">${n}</button>`).join('')}</span><button type="button" class="hud-x" data-big></button><button type="button" class="hud-x" data-x title="닫기 (Esc)" aria-label="닫기">${window.OneHud.X}</button></div><div class="pic"><span class="fvnow glass"></span></div>`;
  app.appendChild(el); const pic = el.querySelector('.pic'), sel = el.querySelector('select'), nowEl = el.querySelector('.fvnow');
  const nowBig = document.createElement('div'); nowBig.className = 'fvnow main glass'; nowBig.hidden = true; app.appendChild(nowBig);
  const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'hud-sw'; chip.textContent = '따라가기'; chip.title = '움직이는 객체를 따라가며 보기'; chip.onclick = () => set(!on); chipIn.appendChild(chip);

  function fill() { list = targets(); tg = list[no] || list[0] || null; const g = [['AMR', 'amr'], ['양팔 AMR', 'arms'], ['지게차 AMR', 'forklift'], ['작업자', 'worker'], ['대차', 'cart']];
    sel.innerHTML = g.map(([n, k]) => { const o = list.map((t, i) => t.kind === k ? `<option value="${i}">${t.name}${t.sub ? ` (${t.sub})` : ''}</option>` : '').join(''); return o ? `<optgroup label="${n}">${o}</optgroup>` : ''; }).join(''); sel.value = no; }
  function pick(i) { no = (i + list.length) % list.length; tg = list[no]; sel.value = no; head = null; step.t = -1; pull = pullTo = 1; orb.a = orb.b = 0; }
  function draw() { el.hidden = !on; chip.classList.toggle('on', on); nowBig.hidden = !(on && big); el.classList.toggle('big', big); if (!on) { $('tags').style.clipPath = ''; clipped = ''; } controls.enabled = !(on && big);
    el.querySelectorAll('[data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === view)); const b = el.querySelector('[data-big]'); b.innerHTML = big ? SMALL : BIG; b.title = big ? '작게 보기' : '크게 보기'; b.setAttribute('aria-label', b.title); }
  function set(v_, i) { if (v_ && !cur()) return; if (v_ && !on) { fill(); if (!list.length) return; } on = v_; if (!on) { big = false; ring.visible = false; stage.setInset(null); stage.setView(null); } if (on) pick(i ?? no); draw(); }
  sel.onchange = () => { pick(+sel.value); sel.blur(); };
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.n) pick(no + +b.dataset.n); else if (b.dataset.v) { view = b.dataset.v; orb.a = orb.b = 0; orb.k = 1; } else if ('big' in b.dataset) big = !big; else if ('x' in b.dataset) return set(false); b.blur(); draw(); });
  // Esc: the page's own (화면만, an open panel) first; seen before js/one-hud.js acts on it
  const onKey = e => { if (e.key !== 'Escape' || !on || bare() || app.dataset.p) return; if (big) { big = false; draw(); } else set(false); }; addEventListener('keydown', onKey, true);

  // drag / wheel / double click on the picture that follows (the corner, or the main one when it is big)
  const mine = e => on && (big ? e.currentTarget === canvas : e.currentTarget === pic);
  for (const p of [pic, canvas]) { let d = null, down = null;
    p.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; if (!mine(e)) return; d = [e.clientX, e.clientY]; p.setPointerCapture(e.pointerId); });
    p.addEventListener('pointermove', e => { if (!d) return; orb.a -= (e.clientX - d[0]) * 0.006; orb.b = Math.min(1, Math.max(-0.5, orb.b + (e.clientY - d[1]) * 0.005)); d = [e.clientX, e.clientY]; });
    p.addEventListener('pointercancel', () => { d = null; });
    p.addEventListener('pointerup', e => { d = null; if (p === canvas && !big && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) hit(e); });
    p.addEventListener('wheel', e => { if (!mine(e)) return; e.preventDefault(); orb.k = Math.min(3, Math.max(0.45, orb.k * Math.exp(e.deltaY * 0.001))); }, { passive: false });
    p.addEventListener('dblclick', e => { if (mine(e)) { orb.a = orb.b = 0; orb.k = 1; } }); }
  // a click on a moving object in the plant picture follows it: the nearest one within its size on screen
  function hit(e) { if (!cur()) return; const r = canvas.getBoundingClientRect(), l = targets(); let best = -1, bd = 1; // bd = share of the object's reach
    l.forEach((t, i) => { const at = t.ct ? t.ct.at : t.c.p; v.copy(cur().SC.toS([at[0], at[1], t.kind === 'amr' ? 200 : 900])); const reach = Math.max(14, 0.9 * r.height / 2 / (v.distanceTo(camera.position) * tanHalf())); v.project(camera); const q = Math.hypot((v.x + 1) / 2 * r.width - (e.clientX - r.left), (1 - v.y) / 2 * r.height - (e.clientY - r.top)); if (q / reach < bd) { bd = q / reach; best = i; } });
    if (best >= 0) { if (!on) set(true, best); else pick(best); } }

  /* ---------------------------------------------------------------- every frame */
  let root = null; const focus = {};
  stage.onFrame.push(dt => { if (!on || stage.renderer.xr.isPresenting) return; const S = cur();
    if (S.root !== root) { root = S.root; fill(); step.t = -1; if (!tg) return set(false); }
    place(tg, dt); moved = stage.drawn ? stage.drawn(load(tg)) : load(tg); for (const o of moved) o.position.add(shift);
    ring.visible = true; ring.position.set(pos.x, 0.03, pos.z); ring.scale.setScalar(Math.max(1, (big ? 0.1 : 0.035) * camera.position.distanceTo(pos) * tanHalf()));
    const shown = el.offsetWidth > 0, r = host.getBoundingClientRect(), p = pic.getBoundingClientRect(), A = big ? r.width / Math.max(1, r.height) : 16 / 9; if (Math.abs(cam.aspect - A) > 1e-3) { cam.aspect = A; cam.updateProjectionMatrix(); }
    cam.layers.mask = camera.layers.mask & ~(1 << MARK); // X-RAY shows in the followed picture too, also when it is the big one; the ring does not
    if (big) { map.copy(camera, false); map.aspect = 16 / 9; map.updateProjectionMatrix(); map.updateMatrixWorld(); map.layers.enable(MARK); }
    v.set(0, 0, -30).applyMatrix4(cam.projectionMatrix); stage.tagZ = v.z;
    // the name tags lie over the canvas: none over the corner picture
    if (!shown) { if (clipped) { clipped = ''; $('tags').style.clipPath = ''; } } else { const x0 = p.left - r.left, y0 = el.getBoundingClientRect().top - r.top, x1 = p.right - r.left, y1 = p.bottom - r.top, clip = [x0, y0, x1, y1].map(Math.round).join(); if (clip !== clipped) { clipped = clip; $('tags').style.clipPath = `path(evenodd, "M0 0H${Math.ceil(r.width)}V${Math.ceil(r.height)}H0ZM${x0} ${y0}H${x1}V${y1}H${x0}Z")`; } }
    focus.at = pos; focus.h = view === 'ride' ? 7 : 3 * orb.k; focus.ao = view !== 'ride';
    stage.setView(big ? cam : null, focus); stage.setInset(!shown ? null : { cam: big ? map : cam, x: p.left - r.left, y: p.top - r.top, w: p.width, h: p.height });
    const s = `${tg.name} · ${doing(tg)}`; if (nowEl.textContent !== (big ? '' : s)) nowEl.textContent = big ? '' : s; if (nowBig.textContent !== s) nowBig.textContent = s; });
  stage.onAfter.push(() => { for (const o of moved) o.position.sub(shift); moved = []; });

  return { set, pick, get list() { return list; }, get state() { return { on, big, no, view }; }, big(b) { big = b; draw(); }, view(v_) { view = v_; draw(); },
    dispose() { set(false); removeEventListener('keydown', onKey, true); for (const x of [el, nowBig, chip, css]) x.remove(); } };
};
(() => {
  // the run can start again (time bar going back): it is read from the current ONE_SIMB each time, the stage stays
  const q = new URLSearchParams(location.search), S = window.ONE_SIMB; if (!S || !S.st || window.ONE_FOLLOW || q.get('mirror') || q.get('measure')) return;
  window.ONE_FOLLOW = window.OneFollow(() => window.ONE_SIMB, S.stage, { canvas: document.getElementById('c'), chipIn: document.getElementById('views') });
})();
