// ONE MONITOR 따라가기: the follow view of ONE SIMULATION (js/follow-view.js) on the realvirtual viewer. The object, its state and the
// camera are worked out on the hidden run (js/monitor-sim.js); here the viewer's own camera takes the place of the big picture,
// and the corner picture is drawn over the viewer's canvas right after its own frame.
//   MonitorFollow.open(session, viewer, { frame, tags, chipIn }) → { before(), after(dt), tagZ, api, close() }
(() => {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  function open(session, v, { frame, tags, chipIn }) {
    const R = v.renderer, T = session.three, canvas = R.domElement; if (R.isWebGPURenderer || !v.camera.isPerspectiveCamera) return null;
    const camera = new T.PerspectiveCamera(v.camera.fov, v.camera.aspect, v.camera.near, v.camera.far), small = v.camera.clone();
    const copy = (to, from) => { to.position.set(from.position.x, from.position.y, from.position.z); to.quaternion.set(from.quaternion.x, from.quaternion.y, from.quaternion.z, from.quaternion.w); for (const k of ['fov', 'aspect', 'near', 'far']) to[k] = from[k]; to.updateProjectionMatrix(); to.updateMatrixWorld(true); };
    let view = null, focus = null, inset = null, kept = null, moved = [], ring = null, shown = '';

    /* the big picture: the viewer's camera is lent to the follow view, its controls rest meanwhile */
    function lend() { if (kept) return; v.cancelCameraAnimation(); kept = { cam: v.camera.clone(), target: v.controls.target.clone() }; v.controls.enabled = false; }
    function giveBack() { if (!kept) return; const a = v.camera.aspect; copy(v.camera, kept.cam); v.camera.aspect = a; v.camera.updateProjectionMatrix(); v.controls.target.copy(kept.target); kept = null; v.controls.enabled = true; v.controls.update(); v.markRenderDirty(); v.markShadowsDirty(); }

    const stage = { camera, controls: {}, renderer: { xr: { get isPresenting() { return !!(R.xr && R.xr.isPresenting); } } }, onFrame: [], onAfter: [], tagZ: 1, wallTop: 1.1, frac: () => session.frac,
      overlay: { add(o) { ring = o; } }, drawn: list => session.views(list),
      setView(c, f) { view = c; focus = f; if (!c) giveBack(); }, setInset(o) { inset = o; v.markRenderDirty(); } };

    /* the ring under the object: drawn over the page, its points put through the picture's camera */
    const svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path'); svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:hidden;z-index:4'; svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('fill', '#ffae42'); path.setAttribute('fill-rule', 'evenodd'); path.setAttribute('opacity', '.95'); svg.appendChild(path); tags.parentElement.insertBefore(svg, tags); const q = new T.Vector3();
    function drawRing() { let d = ''; if (ring && ring.visible) { const big = !!view, r = frame.getBoundingClientRect(), box = big && inset ? inset : { x: 0, y: 0, w: r.width, h: r.height }, c = big ? inset && inset.cam : camera; let ok = !!c;
        if (ok) for (const k of [1.12, 0.8]) { for (let i = 0; i < 40; i++) { const a = i / 20 * Math.PI; q.copy(ring.position); q.x += Math.cos(a) * k * ring.scale.x; q.z += Math.sin(a) * k * ring.scale.x; q.project(c); if (q.z > 1 || (big && (Math.abs(q.x) > 1 || Math.abs(q.y) > 1))) ok = false; d += `${i ? 'L' : 'M'}${(box.x + (q.x + 1) / 2 * box.w).toFixed(1)} ${(box.y + (1 - q.y) / 2 * box.h).toFixed(1)}`; } d += 'Z'; }
        if (!ok) d = ''; else if (!big && inset) { const { x, y, w, h } = inset; svg.style.clipPath = `path(evenodd, "M0 0H${Math.ceil(r.width)}V${Math.ceil(r.height)}H0ZM${x} ${y}H${x + w}V${y + h}H${x}Z")`; } else svg.style.clipPath = ''; }
      if (d !== shown) { shown = d; path.setAttribute('d', d); } }

    /* the corner picture: the same scene with a second camera, through the viewer's own output pass so its colours match. Without
       the floor mirror (that one belongs to the big picture) */
    let rt = null; const mirror = v._groundReflector, on = () => v.__oneMirU && v.__oneMirU.uMirOn;
    function drawInset() { const P = v._postProcessing, C = P && P.useComposer ? P.composer : null, out = C && C.passes.find(p => p.isOutputPass), W = canvas.clientWidth, Hh = canvas.clientHeight; if (!W || !inset || inset.w < 2) return;
      copy(small, inset.cam); small.layers.mask = v.camera.layers.mask; const x = inset.x, y = Hh - inset.y - inset.h, w = inset.w, h = inset.h, dpr = R.getPixelRatio(), { scene } = v, was = scene.matrixWorldAutoUpdate, m = on(), mv = m && m.value, gv = mirror && mirror.visible, sh = R.shadowMap.autoUpdate;
      scene.matrixWorldAutoUpdate = false; R.shadowMap.autoUpdate = false; if (m && m.value) m.value = -1; if (mirror) mirror.visible = false;
      try { const box = () => { R.setRenderTarget(null); R.setViewport(x, y, w, h); R.setScissor(x, y, w, h); R.setScissorTest(true); };
        if (out) { if (!rt) rt = C.renderTarget1.clone(); const pw = Math.round(w * dpr), ph = Math.round(h * dpr); if (rt.width !== pw || rt.height !== ph) rt.setSize(pw, ph); R.setRenderTarget(rt); R.clear(); R.render(scene, small); box(); const s = out.renderToScreen; out.renderToScreen = true; out.render(R, null, rt); out.renderToScreen = s; }
        else { box(); R.render(scene, small); } }
      finally { R.setRenderTarget(null); R.setScissorTest(false); R.setViewport(0, 0, W, Hh); scene.matrixWorldAutoUpdate = was; R.shadowMap.autoUpdate = sh; if (m) m.value = mv; if (mirror) mirror.visible = gv; } }
    const render = v.render; // the viewer draws only when something changed: the corner is drawn again with it, never alone
    v.render = function (...a) { const n = R.info.render.frame; render.apply(this, a); if (inset && R.info.render.frame !== n && !stage.renderer.xr.isPresenting) drawInset(); };

    const api = window.OneFollow(() => session.run, stage, { T, canvas, host: frame, chipIn });
    const shut = e => { if (api.state.big && e.target.closest('[data-view]')) { api.big(false); giveBack(); } }; document.addEventListener('click', shut, true); // 시점 buttons move the big picture's own camera
    let same = '';
    return { api, get tagZ() { return view ? stage.tagZ : 1; },
      // around the session's tick: the objects back at their step, then between two steps for the drawing
      before() { for (const f of stage.onAfter) f(); },
      after(dt) { copy(camera, kept ? kept.cam : v.camera); camera.aspect = v.camera.aspect; camera.updateProjectionMatrix(); // also while off: a click is looked up through it
        if (!api.state.on || !session.run) { if (shown) { shown = ''; path.setAttribute('d', ''); } return; }
        for (const f of stage.onFrame) f(dt);
        if (view) { lend(); copy(v.camera, view); v.controls.target.set(focus.at.x, focus.at.y, focus.at.z); }
        const c = view || inset && inset.cam, k = c ? [...c.matrixWorld.elements, c.fov, inset && inset.w].map(n => (+n).toFixed(4)).join() : ''; if (k !== same) { same = k; v.markRenderDirty(); if (view) v.markShadowsDirty(); }
        drawRing(); },
      close() { api.dispose(); giveBack(); document.removeEventListener('click', shut, true); svg.remove(); delete v.render; inset = null; if (rt) rt.dispose(); } };
  }
  window.MonitorFollow = { open };
})();
