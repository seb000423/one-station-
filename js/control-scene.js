// ONE MONITOR 3D: 실행 장면(js/control-run.js의 S.root)을 어두운 관제용 모습으로 다시 만들어 화면 전체에 그립니다. 움직이지 않는 것은
// 한 덩어리로 묶고, 움직이는 것은 기록된 자세를 그대로 따라갑니다. 실행 장면은 건드리지 않습니다.
//   ControlScene.make(canvas, run, { calm }) → { pose(t), update(state), frame(after), go, pads, zoomBy, flat, lock, hit, ground, xy, follow, thumbs, … }
(() => {
  'use strict';
  const C = { bg: '#0f1217', slab: '#1f252b', zone: '#2c343c', wall: '#39414b', mach: '#c3ccd6', idle: '#8791a0', car: '#ffffff', go: '#53d6c2', bad: '#ff6848', draft: '#f2bd62' };
  const lin = v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;

  function make(el, run, o) {
    const T = window.THREE; T.ColorManagement.legacyMode = false; const { S } = run;
    const gl = new T.WebGLRenderer({ canvas: el, antialias: true, powerPreference: 'high-performance' }); gl.outputEncoding = T.sRGBEncoding; gl.toneMapping = T.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05;
    gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap; gl.shadowMap.autoUpdate = false; gl.info.autoReset = false;
    const scene = new T.Scene(); scene.background = new T.Color(C.bg); const cam = new T.PerspectiveCamera(24, 1, 3, 1400), ctl = new T.OrbitControls(cam, el);
    Object.assign(ctl, { enableDamping: !o.calm(), dampingFactor: 0.12, minDistance: 10, maxDistance: 700, maxPolarAngle: 1.32, minPolarAngle: 0.02, screenSpacePanning: false, zoomSpeed: 0.8, rotateSpeed: 0.6 });
    let dirty = true; const wake = () => { dirty = true; }; ctl.addEventListener('change', wake);

    /* ---- the plant, baked: one mesh for what stands still (a machine each, so it can light up), one for every moving object ---- */
    const moving = new Set(run.tracks.keys()), partSet = new Set(S.parts.map(p => p.o)), skip = window.MonitorSim.skipNode, pathOf = new Map([...S.objs.values()].map(x => [x.o, x.it.path])), owner = new Map();
    for (const m of run.mach) { if (m.hub) continue; owner.set(m.o, 'm' + m.i); if (m.c) owner.set(m.c.g, 'm' + m.i); for (const g of m.s?.rigs || []) owner.set(g, 'm' + m.i); if (m.s?.pc) owner.set(m.s.o, 'm' + m.i); } for (const c of run.cars) owner.set(c.o, 'c' + c.i);
    const kindOf = p => p === 'markings' ? 'mark' : /^building/.test(p) ? 'wall' : p === 'nav.paths' ? 'route' : 'bg';
    const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true }), tones = new Map();
    const tone = m => { let c = tones.get(m); if (c) return c; let a = m.color ? [m.color.r, m.color.g, m.color.b] : [0.7, 0.7, 0.7]; a = a.map(v => v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
      try { if (m.map?.image) { cx.clearRect(0, 0, 1, 1); cx.drawImage(m.map.image, 0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; a = a.map((v, i) => v * d[i] / 255); } } catch { /* a picture that cannot be read keeps the plain colour */ }
      const l = a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11, s = 0.5 + 0.44 * l; c = a.map((v, i) => Math.round(255 * lin(Math.min(1, s * [0.97, 1, 1.02][i] * 0.9 + v * 0.1)))); tones.set(m, c); return c; };
    const batches = new Map(), groups = new Map(), root = new T.Group(), I = new T.Matrix4(); scene.add(root);
    const add = (grp, k, mesh, M) => { let b = batches.get(grp); if (!b) batches.set(grp, b = {}); (b[k] = b[k] || []).push([mesh, M]); };
    const cutAt = 1.1, bx = new T.Box3();
    const walk = (n, grp, M, k) => { if (partSet.has(n) || skip(n)) return; const lane = n.name === 'lanes' || pathOf.get(n) === 'nav.paths', mv = moving.has(n) && !lane; if (!n.visible && !mv && !lane && grp === root) return;
      if (owner.has(n)) k = owner.get(n); else if (lane) k = 'route'; else if (pathOf.has(n) && k[0] !== 'm') k = kindOf(pathOf.get(n));
      let L; if (mv) { const g = new T.Group(); let up = grp; if (!M.equals(I)) { up = new T.Group(); up.matrixAutoUpdate = false; up.matrix.copy(M); grp.add(up); } up.add(g); groups.set(n, g); grp = g; L = I; }
      else { n.updateMatrix(); L = M.clone().multiply(n.matrix); if (/^building\.(walls|openings)$/.test(pathOf.get(n))) { const h = bx.setFromObject(n).max.y; if (h > cutAt) L.premultiply(new T.Matrix4().makeScale(1, cutAt / h, 1)); } }
      if (n.isMesh) add(grp, k, n, L); for (const c of n.children) walk(c, grp, L, k); };
    walk(S.root, root, I, 'bg');

    const v = new T.Vector3(), q = new T.Vector3(), NM = new T.Matrix3(), IM = new T.Matrix4(), M2 = new T.Matrix4();
    function bake(list) { let nv = 0, ni = 0; const jobs = [];
      for (const [mesh, M] of list) { const g = mesh.geometry, ps = g?.attributes.position; if (!ps) continue; const mats = [].concat(mesh.material), count = mesh.isInstancedMesh ? mesh.count : 1, tot = g.index ? g.index.count : ps.count;
        const gs = (g.groups.length && mats.length > 1 ? g.groups : [{ start: 0, count: tot, materialIndex: 0 }]).map(G => ({ a: G.start, b: Math.min(tot, G.start + G.count), m: mats[G.materialIndex] || mats[0] })).filter(G => G.m && G.m.visible !== false && !(G.m.transparent && G.m.opacity < 0.3)); if (!gs.length) continue;
        for (let i = 0; i < count; i++) { let W = M; if (mesh.isInstancedMesh) { mesh.getMatrixAt(i, IM); W = M.clone().multiply(IM); } jobs.push([g, gs, W]); nv += ps.count; for (const G of gs) ni += G.b - G.a; } }
      if (!ni) return null; const P = new Float32Array(nv * 3), N = new Int8Array(nv * 3), K = new Uint8Array(nv * 3), X = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni); let o = 0, j = 0;
      for (const [g, gs, W] of jobs) { const ps = g.attributes.position, ns = g.attributes.normal, n = ps.count; NM.getNormalMatrix(W); const flip = W.determinant() < 0;
        for (let i = 0; i < n; i++) { v.fromBufferAttribute(ps, i).applyMatrix4(W); const a = (o + i) * 3; P[a] = v.x; P[a + 1] = v.y; P[a + 2] = v.z; if (ns) q.fromBufferAttribute(ns, i).applyMatrix3(NM).normalize(); else q.set(0, 1, 0); N[a] = q.x * 127; N[a + 1] = q.y * 127; N[a + 2] = q.z * 127; }
        for (const G of gs) { const c = tone(G.m); for (let i = G.a; i + 2 < G.b; i += 3) for (let t = 0; t < 3; t++) { const r = i + (flip ? 2 - t : t), k = o + (g.index ? g.index.getX(r) : r); X[j++] = k; K[k * 3] = c[0]; K[k * 3 + 1] = c[1]; K[k * 3 + 2] = c[2]; } } o += n; }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(N, 3, true)); g.setAttribute('color', new T.BufferAttribute(K, 3, true)); g.setIndex(new T.BufferAttribute(X.subarray(0, j), 1)); g.computeBoundingSphere(); return g; }
    const mats = {}, mat = k => mats[k] || (mats[k] = k === 'route' ? new T.MeshBasicMaterial({ color: C.go, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false, side: T.DoubleSide }) : new T.MeshStandardMaterial({ vertexColors: k !== 'mark', roughness: k[0] === 'c' ? 0.42 : 0.6, metalness: 0.06, color: k === 'mark' ? '#39424d' : k === 'wall' ? C.wall : k === 'bg' ? '#6d7682' : k[0] === 'c' ? C.car : C.mach,
      ...(k === 'mark' ? { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 } : {}) }));
    const pickable = [], routes = [], carParts = run.cars.map(() => []); let tris = 0;
    for (const [grp, by] of batches) for (const k in by) { const g = bake(by[k]); if (!g) continue; const m = new T.Mesh(g, mat(k)); m.castShadow = k !== 'mark' && k !== 'route'; m.receiveShadow = true; grp.add(m); tris += g.index.count / 3;
      if (k === 'route') { m.position.y += 0.03; m.renderOrder = 1; m.receiveShadow = false; routes.push(m); } if (k[0] === 'm' && k !== 'mark') { m.userData.m = +k.slice(1); pickable.push(m); } if (k[0] === 'c') { m.userData.c = +k.slice(1); pickable.push(m); carParts[+k.slice(1)].push(m); } }
    batches.clear();
    const moved = []; for (const [n, g] of groups) moved.push({ g, tr: run.tracks.get(n), sig: null });
    // parts: every one the same shape, in two colours
    const pg = run.partGeo, pool = [['#e8eef4', 0], [C.bad, 0]].map(([c]) => { const g = new T.BufferGeometry(); for (const k of ['position', 'normal']) if (pg.attributes[k]) g.setAttribute(k, new T.BufferAttribute(new Float32Array(Array.from({ length: pg.attributes[k].count * 3 }, (_, i) => pg.attributes[k][['getX', 'getY', 'getZ'][i % 3]](Math.floor(i / 3)))), 3)); if (pg.index) g.setIndex(new T.BufferAttribute(Uint32Array.from(pg.index.array), 1));
      const m = new T.InstancedMesh(g, new T.MeshStandardMaterial({ color: c, roughness: 0.5 }), 6000); m.frustumCulled = false; m.count = 0; m.castShadow = false; m.receiveShadow = true; scene.add(m); return m; });

    /* ---- light and floor ---- */
    const A = run.S.info().area, X0 = A.x - A.width / 2, X1 = A.x + A.width / 2, Z0 = A.z - A.depth / 2, Z1 = A.z + A.depth / 2, R = Math.hypot(A.width, A.depth) / 2 + 6;
    scene.add(new T.HemisphereLight('#b9c9d8', '#1a1f26', 0.55)); const sun = new T.DirectionalLight('#fff3e4', 2.3); sun.position.set(A.x - 48, 85, A.z + 62); sun.target.position.set(A.x, 0, A.z); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
    Object.assign(sun.shadow.camera, { left: -R, right: R, top: R * 0.72, bottom: -R * 0.72, near: 10, far: 230 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.06; sun.shadow.radius = 3; scene.add(sun, sun.target);
    const rim = new T.DirectionalLight('#86b4d0', 0.8); rim.position.set(A.x + 74, 40, A.z - 95); rim.target.position.set(A.x, 0, A.z); scene.add(rim, rim.target);
    const floor = new T.Mesh(new T.BoxGeometry(A.width, 1, A.depth), new T.MeshStandardMaterial({ color: C.slab, roughness: 0.95 })); floor.position.set(A.x, -0.52, A.z); floor.receiveShadow = true; scene.add(floor);
    for (const m of (S.objs ? [...S.objs.values()] : []).filter(x => x.it.path === 'markings')) { bx.setFromObject(m.o); if (bx.isEmpty()) continue; const w = bx.max.x - bx.min.x, d = bx.max.z - bx.min.z; if (w * d < 14 || Math.min(w, d) < 2) continue;
      const p = new T.Mesh(new T.PlaneGeometry(w, d), new T.MeshStandardMaterial({ color: C.zone, roughness: 0.95, transparent: true, opacity: 0.85, depthWrite: false })); p.rotation.x = -Math.PI / 2; p.position.set((bx.min.x + bx.max.x) / 2, 0.005, (bx.min.z + bx.max.z) / 2); p.receiveShadow = true; scene.add(p); }

    /* ---- light on the floor: a machine picked or stopped, a zone, the road a vehicle came ---- */
    const halo = (r, c, fill) => { const m = 2.2, w = r[2] - r[0] + 2 * m, h = r[3] - r[1] + 2 * m, k = Math.min(24, 1400 / Math.max(w, h)), cv = document.createElement('canvas'); cv.width = w * k; cv.height = h * k; const x = cv.getContext('2d'), line = () => { x.beginPath(); x.roundRect((m - 0.6) * k, (m - 0.6) * k, cv.width - 2 * (m - 0.6) * k, cv.height - 2 * (m - 0.6) * k, 0.6 * k); };
      if (fill) { line(); x.fillStyle = c + '30'; x.fill(); } x.strokeStyle = x.shadowColor = c; for (const [s, a] of [[1.1, 0.7], [0.4, 1]]) { x.globalAlpha = a; x.lineWidth = 0.13 * k; x.shadowBlur = s * k * (fill ? 1 : 0.5); line(); x.stroke(); }
      const t = new T.CanvasTexture(cv); t.encoding = T.sRGBEncoding; t.anisotropy = 8; const p = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false })); p.rotation.x = -Math.PI / 2; p.position.set((r[0] + r[2]) / 2, 0.07, (r[1] + r[3]) / 2); p.visible = false; p.renderOrder = 3; scene.add(p); return p; };
    const drop = p => { if (!p) return; scene.remove(p); p.material.map.dispose(); p.material.dispose(); p.geometry.dispose(); };
    const H = run.mach.map(m => m.hub ? null : { bad: halo(m.rect, C.bad, true), wave: halo(m.rect, C.bad), on: halo(m.rect, C.go) }); let zoneBox = null, zoneSig = '', draftBox = null, draftSig = '';
    const ringTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); x.translate(128, 128); x.strokeStyle = '#fff'; x.lineWidth = 5; x.beginPath(); x.arc(0, 0, 84, 0, 7); x.stroke(); x.lineWidth = 2.5; x.setLineDash([26, 14]); x.beginPath(); x.arc(0, 0, 112, 0, 7); x.stroke(); const t = new T.CanvasTexture(c); t.anisotropy = 8; return t; })();
    const rings = run.cars.map(() => { const p = new T.Mesh(new T.PlaneGeometry(4.6, 4.6), new T.MeshBasicMaterial({ map: ringTex, color: C.go, transparent: true, depthWrite: false, toneMapped: false })); p.rotation.x = -Math.PI / 2; p.renderOrder = 2; p.visible = false; scene.add(p); return p; });
    const ribbon = (cap, col, y) => { const g = new T.BufferGeometry(), p = new Float32Array(cap * 12), a = new Float32Array(cap * 4), ix = []; for (let i = 0; i < cap; i++) ix.push(4 * i, 4 * i + 1, 4 * i + 2, 4 * i + 2, 4 * i + 1, 4 * i + 3); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('al', new T.BufferAttribute(a, 1)); g.setIndex(ix);
      const h = new T.Mesh(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { c: { value: new T.Color(col).convertLinearToSRGB() } }, vertexShader: 'attribute float al;varying float v;void main(){v=al;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform vec3 c;varying float v;void main(){gl_FragColor=vec4(c,v);}' })); h.frustumCulled = false; h.renderOrder = 4; scene.add(h);
      return (pts, w, al) => { let n = 0; const s = Math.max(1, pts.length - cap); for (let i = s; i < pts.length; i++) { const [x0, z0] = pts[i - 1], [x1, z1] = pts[i], l = Math.hypot(x1 - x0, z1 - z0); if (l < 0.02 || l > 12) continue; const u = -(z1 - z0) / l * w / 2, d = (x1 - x0) / l * w / 2;
          p.set([x0 + u, y, z0 + d, x0 - u, y, z0 - d, x1 + u, y, z1 + d, x1 - u, y, z1 - d], n * 12); const a0 = al((i - s) / (pts.length - s)), a1 = al((i - s + 1) / (pts.length - s)); a.set([a0, a0, a1, a1], n * 4); n++; } g.setDrawRange(0, n * 6); g.attributes.position.needsUpdate = g.attributes.al.needsUpdate = true; h.visible = n > 0; }; };
    const tails = run.cars.map(() => ribbon(420, '#cfd8e2', 0.1)), trail = ribbon(1500, C.go, 0.12);

    /* ---- arcs between machines: solid = where the parts come from, dashed = where they go; a cone points the way of the parts ---- */
    let arcs = []; const arcMat = (c, dash, al) => new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { c: { value: new T.Color(c).convertLinearToSRGB() }, r: { value: 0.1 }, n: { value: dash }, al: { value: al } }, vertexShader: 'uniform float r;varying float u;void main(){u=uv.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position-normal*(1.-r),1.);}', fragmentShader: 'uniform vec3 c;uniform float n,al;varying float u;void main(){if(n>0.&&fract(u*n)>.6)discard;gl_FragColor=vec4(c,al);}' });
    function links(l) { for (const a of arcs) for (const m of a) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); } arcs = l.map(k => { const p = m => new T.Vector3((m.rect[0] + m.rect[2]) / 2, Math.min(m.top, 6) + 0.6, (m.rect[1] + m.rect[3]) / 2), a = p(k.a), b = p(k.b), d = a.distanceTo(b), h = Math.max(a.y, b.y) + 1.5 + d * 0.22, q = a.clone().lerp(b, 0.5); q.y = 2 * h - (a.y + b.y) / 2; const cu = new T.QuadraticBezierCurve3(a, q, b);
        const t = new T.Mesh(new T.TubeGeometry(cu, 48, 1, 8), arcMat(k.color, k.dash ? Math.max(5, Math.round(cu.getLength() / 1.8)) : 0, k.al)), n = new T.Mesh(new T.ConeGeometry(1, 2.6, 14), new T.MeshBasicMaterial({ color: k.color, transparent: true, opacity: Math.min(1, k.al + 0.15), toneMapped: false })); t.frustumCulled = false; t.renderOrder = n.renderOrder = 5; n.position.copy(cu.getPoint(0.62)); n.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), cu.getTangent(0.62)); scene.add(t, n); return [t, n]; }); wake(); }

    /* ---- the camera: the plant sits in the part of the screen no panel covers ---- */
    let pad = { l: 0, r: 0, t: 0, b: 0 }, W = 1, HH = 1, fly = null, goal = null; const HOME = [X0, Z0, X1, Z1], DIR = { az: -0.12, po: 0.78 }, v3 = new T.Vector3();
    const offset = () => cam.setViewOffset(W, HH, (pad.r - pad.l) / 2, (pad.b - pad.t) / 2, W, HH);
    const size = () => { const r = el.parentNode.getBoundingClientRect(); if (!r.width || !r.height) return; W = r.width; HH = r.height; gl.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75)); gl.setSize(W, HH, false); cam.aspect = W / HH; offset(); cam.updateProjectionMatrix(); wake(); };
    const test = cam.clone(), pose3 = (r, az, po) => { const c = [(r[0] + r[2]) / 2, 0, (r[1] + r[3]) / 2], w = Math.max(80, W - pad.l - pad.r - 30), h = Math.max(80, HH - pad.t - pad.b - 24), dir = new T.Vector3(Math.sin(po) * Math.sin(az), Math.cos(po), Math.sin(po) * Math.cos(az)), pt = []; for (const x of [r[0], r[2]]) for (const z of [r[1], r[3]]) for (const y of [0, 4]) pt.push([x, y, z]);
      test.fov = cam.fov; test.aspect = W / HH; test.clearViewOffset(); test.updateProjectionMatrix(); let cx = c[0], cz = c[2], d = 60, a = [0, 0, 0, 0];
      for (let k = 0; k < 6; k++) { let lo = 6, hi = 1200; for (let j = 0; j < 22; j++) { d = (lo + hi) / 2; test.position.set(cx, 0, cz).addScaledVector(dir, d); test.lookAt(cx, 0, cz); test.updateMatrixWorld(true); a = [9, 9, -9, -9]; for (const p of pt) { v3.set(...p).project(test); a = [Math.min(a[0], v3.x), Math.min(a[1], v3.y), Math.max(a[2], v3.x), Math.max(a[3], v3.y)]; } if ((a[2] - a[0]) * W / 2 > w || (a[3] - a[1]) * HH / 2 > h) lo = d; else hi = d; }
        v3.set((a[0] + a[2]) / 2, (a[1] + a[3]) / 2, 0.5).unproject(test); const p = v3.sub(test.position).normalize(), s = -test.position.y / p.y; cx = test.position.x + p.x * s; cz = test.position.z + p.z * s; }
      return { at: new T.Vector3(cx, 0, cz), d: Math.min(d, ctl.maxDistance), az, po }; };
    const set = p => { ctl.target.copy(p.at); cam.position.set(Math.sin(p.po) * Math.sin(p.az), Math.cos(p.po), Math.sin(p.po) * Math.cos(p.az)).multiplyScalar(p.d).add(p.at); cam.lookAt(p.at); ctl.update(); wake(); };
    const now = () => { const p = cam.position.clone().sub(ctl.target), d = p.length(); return { at: ctl.target.clone(), d, po: Math.acos(p.y / d), az: Math.atan2(p.x, p.z) }; }, turn = d => ((d + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    const to = (p, quick) => { if (fly) fly.stop(); fly = null; if (quick || o.calm() || !window.Motion) return set(p); const a = now(), da = turn(p.az - a.az); ctl.enabled = false; fly = window.Motion.animate(0, 1, { type: 'spring', bounce: 0, visualDuration: 0.6, onUpdate: f => set({ at: a.at.clone().lerp(p.at, f), d: Math.exp(Math.log(a.d) + (Math.log(p.d) - Math.log(a.d)) * f), az: a.az + da * f, po: a.po + (p.po - a.po) * f }), onComplete() { fly = null; ctl.enabled = !lock; } }); };
    let lock = false, top = false, moved_ = false; const go = (r, quick) => { goal = r; moved_ = false; const tall = (W - pad.l - pad.r) / Math.max(1, HH - pad.t - pad.b) < 1.2 && !goal; to(pose3(goal || HOME, tall ? top ? -Math.PI / 2 : -1.2 : top ? 0 : DIR.az, top ? 0.03 : DIR.po), quick); }; // a tall screen looks along the plant
    el.addEventListener('pointerdown', () => { if (fly) { fly.stop(); fly = null; ctl.enabled = !lock; } }, true); ctl.addEventListener('start', () => { moved_ = true; }); const watch = new ResizeObserver(() => { size(); if (!moved_ && !fly) go(goal, true); }); watch.observe(el.parentNode); size();
    const ray = new T.Raycaster(), nd = new T.Vector2(), cast = (x, y) => { const r = el.getBoundingClientRect(); nd.set((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2); cam.updateMatrixWorld(); ray.setFromCamera(nd, cam); }, plane = new T.Plane(new T.Vector3(0, 1, 0), 0);

    /* ---- the picture of the shown moment ---- */
    const b = new Float32Array(12), pm = new T.Matrix4(), pp = new T.Vector3(), pq = new T.Quaternion(), ps = new T.Vector3(); let posed = -1, shadowAt = 0;
    function pose(t) { if (t === posed) return; posed = t; let any = false;
      for (const m of moved) { const { tr, g } = m; if (!tr.at(t, b)) continue; const k = tr.k, still = m.k === k && (k + 1 >= tr.n || m.t === t); if (still && m.n === tr.n) continue; m.k = k; m.t = t; m.n = tr.n; g.position.set(b[0], b[1], b[2]); g.quaternion.set(b[3], b[4], b[5], b[6]); g.scale.set(b[7], b[8], b[9]); g.visible = b[10] > 0.5; any = true; }
      const n = [0, 0]; for (const tr of run.parts) { if (!tr.at(t, b) || b[10] < 0.5) continue; const i = b[11] > 0.5 ? 1 : 0, im = pool[i]; if (n[i] >= 6000) continue; im.setMatrixAt(n[i]++, pm.compose(pp.set(b[0], b[1], b[2]), pq.set(b[3], b[4], b[5], b[6]), ps.set(b[7], b[8], b[9]))); }
      pool.forEach((im, i) => { im.count = n[i]; im.instanceMatrix.needsUpdate = true; }); const p = performance.now(); if (any && p - shadowAt > 400) { shadowAt = p; gl.shadowMap.needsUpdate = true; } wake(); }

    /* ---- a small picture that rides with a vehicle ---- */
    const eye = new T.PerspectiveCamera(48, 16 / 9, 0.1, 600), cp = new T.Vector3(), cq = new T.Quaternion(), fw = new T.Vector3(); let ride = null, yaw = null;
    const carAt = i => { const g = groups.get(run.cars[i].o); if (!g) return null; g.updateWorldMatrix(true, false); cp.setFromMatrixPosition(g.matrixWorld); return cp; };
    function aim() { const p = carAt(ride.i); if (!p) return; const g = groups.get(run.cars[ride.i].o); g.getWorldQuaternion(cq); fw.set(1, 0, 0).applyQuaternion(cq); const a = Math.atan2(fw.z, fw.x); if (yaw == null) yaw = a; yaw += turn(a - yaw) * 0.12; const x = Math.cos(yaw), z = Math.sin(yaw), tall = run.cars[ride.i].kind === 'amr' ? 1 : 1.5;
      if (ride.view === 'top') { eye.position.set(p.x, 15, p.z + 0.01); eye.up.set(x, 0, z); } else { eye.up.set(0, 1, 0); if (ride.view === 'ride') eye.position.set(p.x + x * 1.1, 1.5 * tall, p.z + z * 1.1); else eye.position.set(p.x - x * 5.4 * tall, 3.4 * tall, p.z - z * 5.4 * tall); }
      eye.lookAt(ride.view === 'top' ? cp.set(p.x, 0, p.z) : cp.set(p.x + x * 6, 0.6, p.z + z * 6)); eye.updateMatrixWorld(); }

    const thumbCam = new T.PerspectiveCamera(22, 1, 0.1, 400);
    /** a picture of each vehicle and machine for its card, drawn once from the same models */
    function thumbs() { const out = { c: [], m: [] }, r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(144, 144); r.outputEncoding = T.sRGBEncoding; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
      const shot = list => { const s = new T.Scene(), k = new T.DirectionalLight('#fff', 2.6), f = new T.DirectionalLight('#9cc', 0.7); k.position.set(-3, 6, 5); f.position.set(5, 2, -4); s.add(k, f, new T.HemisphereLight('#dfe8f0', '#20262e', 0.75)); const bb = new T.Box3();
        for (const m of list) { let on = true; for (let p = m; p; p = p.parent) if (!p.visible) on = false; if (!on) continue; m.updateWorldMatrix(true, false); const c = new T.Mesh(m.geometry, m.material); c.matrixAutoUpdate = false; c.matrix.copy(m.matrixWorld); s.add(c); m.geometry.computeBoundingBox(); bb.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)); } if (bb.isEmpty()) return '';
        const c = bb.getCenter(new T.Vector3()), d = bb.getSize(new T.Vector3()).length() / 2; thumbCam.position.set(c.x - 0.62 * d * 5.1, c.y + 0.5 * d * 5.1, c.z + 0.62 * d * 5.1); thumbCam.near = d; thumbCam.far = d * 12; thumbCam.updateProjectionMatrix(); thumbCam.lookAt(c); r.render(s, thumbCam); return r.domElement.toDataURL('image/png'); };
      run.cars.forEach((c, i) => { out.c[i] = shot(carParts[i]); }); for (const m of run.mach) if (!m.hub) out.m[m.i] = shot(pickable.filter(p => p.userData.m === m.i)); r.dispose(); r.forceContextLoss(); return out; }

    let waves = null; const zAt = (r, c, f) => { if (!r) return null; const h = halo(r, c, f); h.visible = true; return h; };
    const api = { cam, ctl, gl, scene, go, pose, thumbs, carAt, tris, area: [X0, Z0, X1, Z1], get top() { return top; }, get moved() { return moved_; },
      pads(p, re) { const s = JSON.stringify(p); if (s === api.padSig && !re) return; api.padSig = s; pad = p; offset(); cam.updateProjectionMatrix(); if (re && !moved_) go(goal, true); wake(); },
      zoomBy(f) { moved_ = true; const p = now(); p.d = Math.min(ctl.maxDistance, Math.max(ctl.minDistance, p.d * f)); to(p); }, flat(x) { top = x; go(goal); }, lock(x) { lock = x; ctl.enabled = !x; }, routes(on) { for (const m of routes) m.visible = on; wake(); },
      hit(x, y) { cast(x, y); const h = ray.intersectObjects(pickable, false).find(h => { for (let p = h.object; p; p = p.parent) if (!p.visible) return false; return true; }); return h ? h.object.userData : null; },
      ground(x, y) { cast(x, y); const h = ray.ray.intersectPlane(plane, v3); return h ? [Math.min(X1, Math.max(X0, h.x)), Math.min(Z1, Math.max(Z0, h.z))] : null; },
      xy(x, y, z) { v3.set(x, y, z).project(cam); return [(v3.x + 1) / 2 * W, (1 - v3.y) / 2 * HH, v3.z < 1]; },
      pulse(i) { api.calmDown(); if (o.calm() || !H[i] || !window.Motion) return; const w = H[i].wave; w.visible = true; waves = window.Motion.animate(0, 1, { duration: 1.1, repeat: 1, ease: 'easeOut', onUpdate: p => { w.scale.set(1 + p * 0.35, 1 + p * 0.9, 1); w.material.opacity = 1 - p; wake(); }, onComplete() { w.visible = false; wake(); } }); },
      calmDown() { if (waves) waves.stop(); waves = null; for (const h of H) if (h) h.wave.visible = false; },
      update(s) { run.mach.forEach((m, i) => { if (!H[i]) return; const x = s.mach[i], k = mats['m' + i]; H[i].bad.visible = x.bad; H[i].on.visible = x.on && !x.bad; if (k) { k.color.set(x.bad ? '#ffcdbd' : s.dim && !x.on ? C.idle : x.run ? C.mach : '#9aa4b0'); k.emissive.set(x.bad ? '#ff5a30' : C.go); k.emissiveIntensity = x.bad ? 0.16 : x.on ? 0.05 : 0; } });
        s.cars.forEach((c, i) => { const p = carAt(i), r = rings[i], k = mats['c' + i]; r.visible = !!p && (c.on || c.v > 0); if (p) r.position.set(p.x, 0.09, p.z); r.scale.setScalar(run.cars[i].kind === 'forklift' ? 1.35 : 1); r.material.color.set(c.v === 3 ? C.draft : c.on || c.v === 2 ? C.go : '#cfd8e2'); r.material.opacity = c.on ? 1 : 0.6; if (k) { k.emissive.set(c.on ? C.go : '#ffffff'); k.emissiveIntensity = c.on ? 0.22 : c.v ? 0.07 : 0; } tails[i](c.on ? [] : c.tail, 0.13, f => f * f * 0.5); });
        trail(s.trail, 0.3, f => 0.15 + 0.8 * f); const z = JSON.stringify(s.zone); if (z !== zoneSig) { zoneSig = z; drop(zoneBox); zoneBox = zAt(s.zone, C.go); } const d = JSON.stringify(s.draft); if (d !== draftSig) { draftSig = d; drop(draftBox); draftBox = zAt(s.draft, C.draft, true); } wake(); }, links,
      /** { i, view: 'back' | 'ride' | 'top', box: () => the small window's place on the page } or null */
      follow(r) { if (!r || !ride || r.i !== ride.i) yaw = null; ride = r; wake(); },
      frame(after) { if (ctl.enabled) ctl.update(); if (!dirty) return false; dirty = false; if (arcs.length) { const d = cam.position.distanceTo(ctl.target); for (const [t, n] of arcs) { t.material.uniforms.r.value = d * 0.0007; n.scale.setScalar(d * 0.0028); } } gl.info.reset(); gl.setScissorTest(false); gl.setViewport(0, 0, W, HH); gl.render(scene, cam);
        if (ride) { const r = ride.box(), e = el.getBoundingClientRect(), x = r.left - e.left, y = e.bottom - r.bottom; if (r.width > 20) { eye.aspect = r.width / r.height; eye.updateProjectionMatrix(); aim(); const hid = [...rings, ...arcs.flat(), ...H.filter(Boolean).map(h => h.on)].filter(p => p.visible); hid.forEach(p => { p.visible = false; }); gl.setViewport(x, y, r.width, r.height); gl.setScissor(x, y, r.width, r.height); gl.setScissorTest(true); gl.render(scene, eye); gl.setScissorTest(false); hid.forEach(p => { p.visible = true; }); } }
        if (after) after(); return true; }, wake,
      close() { watch.disconnect(); ctl.dispose(); scene.traverse(x => { if (x.geometry) x.geometry.dispose(); for (const m of [].concat(x.material || [])) { if (m.map) m.map.dispose(); m.dispose(); } }); gl.dispose(); } };
    gl.shadowMap.needsUpdate = true; pose(run.t); go(null, true); return api;
  }
  window.ControlScene = { make };
})();
