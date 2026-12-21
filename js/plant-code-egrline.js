// EGR 쿨러 모듈 라인, drawn in code (no model file): a two-level pallet conveyor with two lifters, 팔레트 고정 · 스토퍼
// units, and four cells on it (비전 검사기 · 누설 시험기 · 중앙 셀 · 평탄도 측정기). Sizes and places follow the line's layout
// (6.95 × 2.9 × 2.3 m); every shape is a generic box / cylinder with canvas textures (aluminium profile slot, brushed metal,
// powder paint, polycarbonate, chain, belt, HMI screen). The cooler on the pallets is a generic shape.
// It registers like a converted plant station: ONE_PLANT_CODE.egrline() gives the scene (one node P_… per part, its meshes
// set on the part's own bottom centre, Y up, m) and ONE_PLANT_DATA.egrline its size and parts (stored mm, Z up).
(() => {
  'use strict';
  const T = window.THREE; if (!T || !window.ONE_PLANT_DATA) return;
  // part label → GLB-style node name
  const NODE = { '메인 컨베이어': 'P_conveyor', '비전 검사기': 'P_vision_cell', '평탄도 측정기': 'P_flatness_cell', '누설 시험기': 'P_leak_cell', '안전 펜스': 'P_centre_cell', '비전 유닛': 'P_vision_unit' };
  const nodeOf = label => NODE[label] || 'P_' + ({ '팔레트': 'pallet', '팔레트 고정': 'lockup', '스토퍼': 'stopper', '리프터': 'lifter', '제품 받침': 'work_support' })[label.replace(/ \d+$/, '')] + '_' + label.match(/\d+$/)[0];
  function build() {
    /* ---------------- procedural textures ---------------- */
    const cv = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); f(x, w, h); const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.encoding = T.sRGBEncoding; t.anisotropy = 4; return t; };
    const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(7);
    const streaks = (x, w, h, a, base) => { for (let i = 0; i < 900; i++) { const y = rnd() * h, l = 20 + rnd() * w * 0.6, x0 = rnd() * w; const v = base + (rnd() - 0.5) * a; x.fillStyle = `rgba(${v},${v},${v + 3},0.35)`; x.fillRect(x0, y, l, 0.6 + rnd()); x.fillRect(x0 - w, y, l, 0.6 + rnd()); } };
    const TEX = {
      // aluminium profile: one T-slot along u, chamfered edges, brushed along the bar
      prof: cv(256, 128, (x, w, h) => { x.fillStyle = '#dfe2e5'; x.fillRect(0, 0, w, h); streaks(x, w, h, 30, 222);
        const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#b9bdc2'); g.addColorStop(0.06, '#e6e9eb'); g.addColorStop(0.94, '#e6e9eb'); g.addColorStop(1, '#b4b8bd'); x.globalAlpha = 0.55; x.fillStyle = g; x.fillRect(0, 0, w, h); x.globalAlpha = 1;
        x.fillStyle = '#9ea3a9'; x.fillRect(0, h * 0.40, w, h * 0.2); x.fillStyle = '#5d6268'; x.fillRect(0, h * 0.44, w, h * 0.12); x.fillStyle = '#f4f6f7'; x.fillRect(0, h * 0.385, w, 2); x.fillRect(0, h * 0.6, w, 2); }),
      brushed: cv(256, 256, (x, w, h) => { x.fillStyle = '#c9cdd1'; x.fillRect(0, 0, w, h); streaks(x, w, h, 60, 200); }),
      paint: cv(256, 256, (x, w, h) => { x.fillStyle = '#eef0f0'; x.fillRect(0, 0, w, h); for (let i = 0; i < 6000; i++) { const v = 225 + rnd() * 25; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(rnd() * w, rnd() * h, 1.2, 1.2); } }),
      door: cv(256, 256, (x, w, h) => { x.fillStyle = '#3a3d41'; x.fillRect(0, 0, w, h); for (let i = 0; i < 5000; i++) { const v = 50 + rnd() * 16; x.fillStyle = `rgb(${v},${v},${v + 2})`; x.fillRect(rnd() * w, rnd() * h, 1.5, 1.5); } }),
      belt: cv(128, 128, (x, w, h) => { x.fillStyle = '#1c1d1f'; x.fillRect(0, 0, w, h); x.fillStyle = '#2b2c2f'; for (let i = 0; i < w; i += 8) x.fillRect(i, 0, 3, h); }),
      chain: cv(256, 64, (x, w, h) => { x.fillStyle = '#4a4d52'; x.fillRect(0, 0, w, h); for (let i = 0; i < w; i += 32) { x.fillStyle = '#8b9096'; x.fillRect(i + 2, 8, 28, h - 16); x.fillStyle = '#2a2c30'; x.beginPath(); x.arc(i + 8, h / 2, 6, 0, 7); x.arc(i + 24, h / 2, 6, 0, 7); x.fill(); } }),
      fins: cv(256, 128, (x, w, h) => { x.fillStyle = '#c3c7cb'; x.fillRect(0, 0, w, h); streaks(x, w, h, 40, 196); x.fillStyle = 'rgba(70,75,82,0.55)'; for (let i = 0; i < w; i += 6) x.fillRect(i, 0, 2, h); }),
      louver: cv(256, 256, (x, w, h) => { x.fillStyle = '#eceeef'; x.fillRect(0, 0, w, h); x.fillStyle = '#a7acb1'; for (let r = 0; r < 6; r++) for (let c = 0; c < 2; c++) x.fillRect(30 + c * 110, 150 + r * 14, 86, 5); x.fillStyle = '#d4d7da'; x.fillRect(90, 30, 76, 40); x.fillStyle = '#7d8288'; x.fillRect(118, 110, 20, 8); }),
      hmi: cv(512, 384, (x, w, h) => { x.fillStyle = '#0f1a26'; x.fillRect(0, 0, w, h); x.fillStyle = '#1d3b5a'; x.fillRect(0, 0, w, 40); x.fillStyle = '#3ddc84'; x.fillRect(w - 90, 12, 70, 16);
        for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) { x.fillStyle = (r + c) % 3 ? '#21486e' : '#2f6d9e'; x.fillRect(20 + c * 120, 60 + r * 70, 104, 54); }
        x.strokeStyle = '#59b3ff'; x.lineWidth = 3; x.beginPath(); for (let i = 0; i <= 40; i++) x.lineTo(20 + i * 11.8, 330 - 40 * Math.sin(i / 4) - i); x.stroke(); x.fillStyle = '#ffae42'; x.fillRect(20, 355, 160, 14); }),
    };
    /* ---------------- materials ---------------- */
    const M = {
      alu: new T.MeshStandardMaterial({ map: TEX.prof, color: '#ffffff', metalness: 0.55, roughness: 0.38 }),
      alu2: new T.MeshStandardMaterial({ map: TEX.brushed, color: '#eef0f2', metalness: 0.55, roughness: 0.35 }),
      steel: new T.MeshStandardMaterial({ map: TEX.brushed, color: '#d0d4d8', metalness: 0.8, roughness: 0.32 }),
      paint: new T.MeshStandardMaterial({ map: TEX.paint, color: '#ffffff', metalness: 0.05, roughness: 0.55 }),
      louver: new T.MeshStandardMaterial({ map: TEX.louver, color: '#ffffff', metalness: 0.05, roughness: 0.55 }),
      door: new T.MeshStandardMaterial({ map: TEX.door, color: '#ffffff', metalness: 0.15, roughness: 0.6 }),
      pc: new T.MeshStandardMaterial({ color: '#3cc865', metalness: 0, roughness: 0.08, transparent: true, opacity: 0.42, depthWrite: false, side: T.DoubleSide }),
      clear: new T.MeshStandardMaterial({ color: '#cfe9dc', metalness: 0, roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false, side: T.DoubleSide }),
      belt: new T.MeshStandardMaterial({ map: TEX.belt, color: '#ffffff', metalness: 0, roughness: 0.85 }),
      chain: new T.MeshStandardMaterial({ map: TEX.chain, color: '#ffffff', metalness: 0.6, roughness: 0.45 }),
      dark: new T.MeshStandardMaterial({ color: '#2c2f33', metalness: 0.2, roughness: 0.55 }),
      black: new T.MeshStandardMaterial({ color: '#16171a', metalness: 0.1, roughness: 0.7 }),
      motor: new T.MeshStandardMaterial({ color: '#6c7178', metalness: 0.45, roughness: 0.45 }),
      orange: new T.MeshStandardMaterial({ color: '#f29b26', metalness: 0.1, roughness: 0.45 }),
      yellow: new T.MeshStandardMaterial({ color: '#f2c230', metalness: 0.05, roughness: 0.5 }),
      cyan: new T.MeshStandardMaterial({ color: '#7ccfe0', metalness: 0.05, roughness: 0.6 }),
      red: new T.MeshStandardMaterial({ color: '#d63a2f', metalness: 0.05, roughness: 0.5 }),
      green: new T.MeshStandardMaterial({ color: '#46c45a', metalness: 0.05, roughness: 0.5 }),
      blue: new T.MeshStandardMaterial({ color: '#3b86c9', metalness: 0.2, roughness: 0.45 }),
      ctrl: new T.MeshStandardMaterial({ color: '#7d8a7f', metalness: 0.3, roughness: 0.5 }),
      pom: new T.MeshStandardMaterial({ color: '#f3f1ea', metalness: 0, roughness: 0.5 }),
      fins: new T.MeshStandardMaterial({ map: TEX.fins, color: '#ffffff', metalness: 0.75, roughness: 0.35 }),
      screen: new T.MeshStandardMaterial({ map: TEX.hmi, color: '#ffffff', emissive: '#ffffff', emissiveMap: TEX.hmi, emissiveIntensity: 0.6, roughness: 0.25 }),
      btnG: new T.MeshStandardMaterial({ color: '#1f6b2a', emissive: '#3ddc84', emissiveIntensity: 0.8 }),
      btnR: new T.MeshStandardMaterial({ color: '#6b1f1f', emissive: '#ff4d4f', emissiveIntensity: 0.8 }),
    };
    // hex colours are sRGB: store them linear like the colours of an imported GLB
    for (const m of Object.values(M)) { m.color.convertSRGBToLinear(); if (m.emissive) m.emissive.convertSRGBToLinear(); }
    /* ---------------- geometry helpers (stored mm in, scene m out) ---------------- */
    const S = v => v / 1000;
    const put = (g, geo, m, cx, cy, cz) => { const o = new T.Mesh(geo, m); o.position.set(S(cx), S(cz), -S(cy)); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
    const box = (g, m, x0, x1, y0, y1, z0, z1) => put(g, new T.BoxGeometry(S(x1 - x0), S(z1 - z0), S(y1 - y0)), m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    // aluminium profile: u along the bar (brush and slot), v across each face (one slot per 40 mm)
    function prof(g, x0, x1, y0, y1, z0, z1, m = M.alu) {
      const sz = [x1 - x0, z1 - z0, y1 - y0], L = sz.indexOf(Math.max(...sz)); const geo = new T.BoxGeometry(S(sz[0]), S(sz[1]), S(sz[2]));
      const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
      for (let i = 0; i < p.count; i++) { const nn = [n.getX(i), n.getY(i), n.getZ(i)].map(Math.abs), N = nn.indexOf(1);
        if (N === L) { uv.setXY(i, 0.5, 0.2); continue; } const A = [0, 1, 2].find(a => a !== L && a !== N), pv = [p.getX(i), p.getY(i), p.getZ(i)];
        uv.setXY(i, pv[L] / 0.4, (pv[A] / S(sz[A]) + 0.5) * Math.max(1, Math.round(sz[A] / 40))); }
      return put(g, geo, m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); }
    const cylZ = (g, m, cx, cy, z0, z1, r, seg = 24) => put(g, new T.CylinderGeometry(S(r), S(r), S(z1 - z0), seg), m, cx, cy, (z0 + z1) / 2);
    const cylX = (g, m, x0, x1, cy, cz, r, seg = 20) => { const o = put(g, new T.CylinderGeometry(S(r), S(r), S(x1 - x0), seg), m, (x0 + x1) / 2, cy, cz); o.rotation.z = Math.PI / 2; return o; };
    const cylY = (g, m, cx, y0, y1, cz, r, seg = 20) => { const o = put(g, new T.CylinderGeometry(S(r), S(r), S(y1 - y0), seg), m, cx, (y0 + y1) / 2, cz); o.rotation.x = Math.PI / 2; return o; };
    // level foot (cyan pad + threaded stem) and caster
    const foot = (g, x, y, z1 = 120) => { cylZ(g, M.cyan, x, y, 0, 14, 38); cylZ(g, M.steel, x, y, 14, z1, 9, 12); cylZ(g, M.steel, x, y, z1 - 24, z1 - 8, 16, 6); };
    const caster = (g, x, y) => { box(g, M.steel, x - 30, x + 30, y - 30, y + 30, 100, 108); cylY(g, M.red, x, y - 14, y + 14, 48, 46); box(g, M.steel, x - 20, x + 20, y - 18, y + 18, 60, 100); };
    // a rectangular cage of profiles with horizontal rings at the given heights
    function cage(g, x0, x1, y0, y1, z0, z1, rings = [], s = 40, posts = true) {
      if (posts) for (const x of [x0, x1 - s]) for (const y of [y0, y1 - s]) prof(g, x, x + s, y, y + s, z0, z1);
      for (const z of [z0, ...rings, z1 - s]) { prof(g, x0 + s, x1 - s, y0, y0 + s, z, z + s); prof(g, x0 + s, x1 - s, y1 - s, y1, z, z + s); prof(g, x0, x0 + s, y0 + s, y1 - s, z, z + s); prof(g, x1 - s, x1, y0 + s, y1 - s, z, z + s); } }
    // windowed door (30 mm frame, polycarbonate, handle); face = 'x' (in a YZ plane at x) or 'y'
    function door(g, face, at, a0, a1, z0, z1, out = 1) {
      const t = 28, f = 30; const F = (a, b, c, d) => face === 'y' ? prof(g, a, b, at - t / 2, at + t / 2, c, d) : prof(g, at - t / 2, at + t / 2, a, b, c, d);
      F(a0, a0 + f, z0, z1); F(a1 - f, a1, z0, z1); F(a0 + f, a1 - f, z0, z0 + f); F(a0 + f, a1 - f, z1 - f, z1);
      if (face === 'y') box(g, M.pc, a0 + f, a1 - f, at - 3, at + 3, z0 + f, z1 - f); else box(g, M.pc, at - 3, at + 3, a0 + f, a1 - f, z0 + f, z1 - f);
      const hm = (a0 + a1) / 2 + (a1 - a0) * 0.38, hz = (z0 + z1) / 2, o = out * 30;
      if (face === 'y') { box(g, M.alu2, hm - 8, hm + 8, at + o - 6, at + o + 6, hz - 80, hz + 80); box(g, M.alu2, hm - 6, hm + 6, at, at + o, hz - 80, hz - 66); box(g, M.alu2, hm - 6, hm + 6, at, at + o, hz + 66, hz + 80); }
      else { box(g, M.alu2, at + o - 6, at + o + 6, hm - 8, hm + 8, hz - 80, hz + 80); box(g, M.alu2, at, at + o, hm - 6, hm + 6, hz - 80, hz - 66); box(g, M.alu2, at, at + o, hm - 6, hm + 6, hz + 66, hz + 80); } }
    // pane between profiles (polycarbonate) on a face
    const pane = (g, face, at, a0, a1, z0, z1, m = M.pc) => face === 'y' ? box(g, m, a0, a1, at - 2.5, at + 2.5, z0, z1) : box(g, m, at - 2.5, at + 2.5, a0, a1, z0, z1);
    // painted lower cabinet: 80-series frame, white skins, dark double doors on one face
    function cabinet(g, x0, x1, y0, y1, z0, z1, doorFace, plateOver = {}) {
      const s = 80; for (const x of [x0, x1 - s]) for (const y of [y0, y1 - s]) prof(g, x, x + s, y, y + s, z0, z1);
      for (const z of [z0, z1 - s]) { prof(g, x0 + s, x1 - s, y0, y0 + s, z, z + s); prof(g, x0 + s, x1 - s, y1 - s, y1, z, z + s); prof(g, x0, x0 + s, y0 + s, y1 - s, z, z + s); prof(g, x1 - s, x1, y0 + s, y1 - s, z, z + s); }
      const zi0 = z0 + s, zi1 = z1 - s, faces = { '-x': ['x', x0 + 4, y0 + s, y1 - s, -1], '+x': ['x', x1 - 4, y0 + s, y1 - s, 1], '-y': ['y', y0 + 4, x0 + s, x1 - s, -1], '+y': ['y', y1 - 4, x0 + s, x1 - s, 1] };
      for (const [k, [ax, at, a0, a1, o]] of Object.entries(faces)) {
        if (k === doorFace) { const mid = (a0 + a1) / 2; for (const [b0, b1] of [[a0 + 6, mid - 3], [mid + 3, a1 - 6]]) { ax === 'y' ? box(g, M.door, b0, b1, at - 4, at + 4, zi0 + 6, zi1 - 6) : box(g, M.door, at - 4, at + 4, b0, b1, zi0 + 6, zi1 - 6);
            const hx = b1 === mid - 3 ? b1 - 30 : b0 + 30; ax === 'y' ? box(g, M.alu2, hx - 6, hx + 6, at + o * 8 - 5, at + o * 8 + 5, (zi0 + zi1) / 2 - 50, (zi0 + zi1) / 2 + 50) : box(g, M.alu2, at + o * 8 - 5, at + o * 8 + 5, hx - 6, hx + 6, (zi0 + zi1) / 2 - 50, (zi0 + zi1) / 2 + 50); } }
        else ax === 'y' ? box(g, k === '-y' ? M.louver : M.paint, a0, a1, at - 3, at + 3, zi0, zi1) : box(g, M.paint, at - 3, at + 3, a0, a1, zi0, zi1); }
      box(g, M.alu2, plateOver.x0 ?? x0, plateOver.x1 ?? x1, plateOver.y0 ?? y0, plateOver.y1 ?? y1, z1, z1 + 15); // base plate
      for (const x of [x0 + 40, x1 - 40]) for (const y of [y0 + 40, y1 - 40]) { foot(g, x, y, z0); caster(g, x + (x < (x0 + x1) / 2 ? 90 : -90), y); } }
    // HMI on a swing arm, OP box with buttons, light curtain
    function hmi(g, cx, cy, cz, w = 390, h = 430, face = '+x') { const d = 150; const [ax, sg] = [face[1], face[0] === '+' ? 1 : -1];
      if (ax === 'x') { box(g, M.paint, cx - d / 2, cx + d / 2, cy - w / 2, cy + w / 2, cz - h / 2, cz + h / 2); box(g, M.black, cx + sg * d / 2 - 3, cx + sg * d / 2 + 3, cy - w / 2 + 25, cy + w / 2 - 25, cz - h / 2 + 120, cz + h / 2 - 25); box(g, M.screen, cx + sg * (d / 2 + 3.5) - 0.5, cx + sg * (d / 2 + 3.5) + 0.5, cy - w / 2 + 35, cy + w / 2 - 35, cz - h / 2 + 130, cz + h / 2 - 35);
        for (let i = 0; i < 6; i++) cylX(g, i % 3 === 0 ? M.btnG : i % 3 === 1 ? M.btnR : M.yellow, cx + sg * d / 2, cx + sg * (d / 2 + 12), cy - w / 2 + 60 + (i % 3) * 50, cz - h / 2 + 40 + Math.floor(i / 3) * 40, 12); }
      else { box(g, M.paint, cx - w / 2, cx + w / 2, cy - d / 2, cy + d / 2, cz - h / 2, cz + h / 2); box(g, M.black, cx - w / 2 + 25, cx + w / 2 - 25, cy + sg * d / 2 - 3, cy + sg * d / 2 + 3, cz - h / 2 + 120, cz + h / 2 - 25); box(g, M.screen, cx - w / 2 + 35, cx + w / 2 - 35, cy + sg * (d / 2 + 3.5) - 0.5, cy + sg * (d / 2 + 3.5) + 0.5, cz - h / 2 + 130, cz + h / 2 - 35);
        for (let i = 0; i < 6; i++) cylY(g, i % 3 === 0 ? M.btnG : i % 3 === 1 ? M.btnR : M.yellow, cx - w / 2 + 60 + (i % 3) * 50, cy + sg * d / 2, cy + sg * (d / 2 + 12), cz - h / 2 + 40 + Math.floor(i / 3) * 40, 12); } }
    const opBox = (g, cx, cy, cz) => { box(g, M.black, cx - 60, cx + 60, cy - 50, cy + 50, cz, cz + 60); cylZ(g, M.btnG, cx - 25, cy, cz + 60, cz + 72, 13); cylZ(g, M.btnR, cx + 25, cy, cz + 60, cz + 72, 13); };
    const curtain = (g, x, y, z0, z1) => { box(g, M.orange, x - 15, x + 15, y - 18, y + 18, z0, z1); box(g, M.black, x - 16, x + 16, y - 6, y + 6, z0 + 40, z1 - 40); };
    // air cylinder (vertical, body + rod) and slide unit
    const airCyl = (g, cx, cy, z0, z1, r = 22, rod = 0.4) => { const zr = z0 + (z1 - z0) * rod; cylZ(g, M.alu2, cx, cy, zr, z1, r); cylZ(g, M.black, cx, cy, z1 - 10, z1, r + 2, 16); cylZ(g, M.steel, cx, cy, z0, zr, r * 0.35, 12); };
    /* ---------------- product: EGR cooler (generic shape) ---------------- */
    const flangeGeo = (() => { const s = new T.Shape(); const R = 32, L = 52; s.absarc(-L, 0, 22, Math.PI / 2, 3 * Math.PI / 2); s.absarc(0, -R + 4, R + 6, Math.PI, 0); s.absarc(L, 0, 22, -Math.PI / 2, Math.PI / 2); s.absarc(0, R - 4, R + 6, 0, Math.PI);
      const h = new T.Path(); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; h[i ? 'lineTo' : 'moveTo'](Math.cos(a) * 16, Math.sin(a) * 16); } s.holes.push(h);
      for (const sx of [-1, 1]) { const b = new T.Path(); b.absarc(sx * L, 0, 7, 0, Math.PI * 2, true); s.holes.push(b); }
      return new T.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: false, curveSegments: 10 }).scale(0.001, 0.001, 1).rotateX(-Math.PI / 2); })();
    function cooler(g, cx, cy, z0, along = 'y') { // lies flat: 320 long, 110 wide, 45 high core, raised flanges at both ends
      const [hx, hy] = along === 'y' ? [55, 160] : [160, 55];
      box(g, M.fins, cx - hx, cx + hx, cy - hy, cy + hy, z0 + 18, z0 + 63);
      box(g, M.steel, cx - hx - 4, cx + hx + 4, cy - hy - 4, cy + hy + 4, z0 + 61, z0 + 66);
      for (const s of [-1, 1]) { const ex = along === 'y' ? cx : cx + s * (hx - 30), ey = along === 'y' ? cy + s * (hy - 30) : cy;
        box(g, M.steel, ex - (along === 'y' ? hx + 6 : 30), ex + (along === 'y' ? hx + 6 : 30), ey - (along === 'y' ? 30 : hy + 6), ey + (along === 'y' ? 30 : hy + 6), z0 + 10, z0 + 70);
        cylZ(g, M.steel, ex, ey, z0 + 70, z0 + 110, 20); const f = put(g, flangeGeo, M.steel, ex, ey, z0 + 110); if (along === 'y') f.rotation.y = Math.PI / 2; }
      for (const s of [-1, 1]) box(g, M.steel, cx - (along === 'y' ? hx + 14 : 20) , cx + (along === 'y' ? hx + 14 : 20), cy - (along === 'y' ? 20 : hy + 14) + s * (along === 'y' ? 70 : 0), cy + (along === 'y' ? 20 : hy + 14) + s * (along === 'y' ? 70 : 0), z0, z0 + 14); }

    /* ================= parts ================= */
    const root = new T.Group(); root.name = 'EGR_LINE';
    const part = label => { const g = new T.Group(); g.name = label; root.add(g); return g; };
    const RAIL = [[12, 75], [302, 365]], CH = [[29, 51], [327, 349]], LANE = [834, 444];

    // 메인 컨베이어: two-level double-strand chain conveyor (upper forward at 900, lower return at 510)
    { const g = part('메인 컨베이어');
      for (const x of [-1541, -674, 646, 2099]) { prof(g, x - 40, x + 40, -28, 12, 106, 896); prof(g, x - 40, x + 40, 365, 405, 106, 896);
        for (const z of [106, 404, 794]) prof(g, x - 40, x + 40, 12, 365, z, z + 40);
        for (const y of [-8, 385]) { box(g, M.alu2, x - 90, x + 90, y - 30, y + 30, 92, 106); foot(g, x - 50, y, 92); caster(g, x + 50, y); } }
      for (const z0 of LANE) { for (const [y0, y1] of RAIL) { prof(g, -1751, 2249, y0, y1, z0, z0 + 66); box(g, M.pom, -1751, 2249, y0 + 2, y1 - 2, z0 + 66, z0 + 69); }
        for (const [y0, y1] of CH) box(g, M.chain, -1751, 2249, y0, y1, z0 + 69, z0 + 71 + 4);
        for (const y of [14, 354]) box(g, M.alu2, -1751, 2249, y, y + 10, z0 + 72, z0 + 97);
        for (const x of [-1751, 2249]) for (const [y0, y1] of RAIL) box(g, M.alu2, x - 6, x + 6, y0 - 10, y1 + 10, z0 - 10, z0 + 80); }
      // drives: geared motors under each lane at the +X / -X ends
      for (const [x, z] of [[2160, 834], [-1660, 444]]) { box(g, M.alu2, x - 50, x + 50, 75, 302, z - 12, z); cylY(g, M.steel, x, 40, 340, z + 35, 12); box(g, M.motor, x - 55, x + 55, 380, 470, z - 130, z - 20); cylY(g, M.motor, x, 470, 640, z - 75, 52); cylY(g, M.black, x, 640, 655, z - 75, 54); }
      for (const x0 of [1789, -1581]) { box(g, M.paint, x0, x0 + 350, 405, 605, 424, 814); box(g, M.alu2, x0 + 300, x0 + 312, 605, 617, 560, 680); } }

    // 팔레트 1~8: aluminium base on two chain plates, four work bars, two coolers
    const PAL = [1543, 2012, 893, 516, -16, -406, -929, -1486];
    PAL.forEach((cx, i) => { const g = part('팔레트 ' + (i + 1));
      box(g, M.alu2, cx - 150, cx + 150, 29, 349, 905, 917); box(g, M.dark, cx - 150, cx + 150, 29, 51, 900, 905); box(g, M.dark, cx - 150, cx + 150, 327, 349, 900, 905);
      for (const dx of [-115, -40, 40, 115]) box(g, M.pom, cx + dx - 8, cx + dx + 8, 82, 296, 917, 947);
      cylZ(g, M.steel, cx - 125, 60, 917, 935, 8, 10); cylZ(g, M.steel, cx + 125, 318, 917, 935, 8, 10);
      cooler(g, cx - 72, 189, 947, 'y'); cooler(g, cx + 72, 189, 947, 'y'); });

    // 팔레트 고정 1~6: lift-and-locate unit under the upper lane
    [1539, 889, 512, -21, -411, -934].forEach((cx, i) => { const g = part('팔레트 고정 ' + (i + 1));
      box(g, M.alu2, cx - 100, cx + 100, 80, 300, 765, 780); cylZ(g, M.alu2, cx, 189, 650, 765, 48); cylZ(g, M.black, cx, 189, 640, 652, 50);
      for (const [dx, dy] of [[-75, -80], [75, 80], [-75, 80], [75, -80]]) { cylZ(g, M.steel, cx + dx, 189 + dy, 700, 880, 10, 12); box(g, M.orange, cx + dx - 18, cx + dx + 18, 189 + dy - 18, 189 + dy + 18, 780, 792); }
      box(g, M.alu2, cx - 105, cx + 105, 90, 290, 868, 880); for (const [dx, dy] of [[-80, -90], [80, 90]]) cylZ(g, M.green, cx + dx, 189 + dy, 880, 925, 6, 8);
      box(g, M.alu2, cx - 40, cx + 40, -39, -25, 680, 900); box(g, M.black, cx - 20, cx + 20, -45, -39, 820, 850); });

    // 스토퍼 1~6: cylinder stopper with roller head between the chains
    [1377, 1846, 727, 350, -183, -1653].forEach((cx, i) => { const g = part('스토퍼 ' + (i + 1));
      box(g, M.alu2, cx - 35, cx + 35, 76, 302, 774, 786); box(g, M.alu2, cx - 30, cx + 30, 159, 219, 786, 884); box(g, M.black, cx - 31, cx + 31, 158, 220, 830, 840);
      box(g, M.dark, cx - 18, cx + 18, 164, 214, 884, 900); cylY(g, M.pom, cx - 8, 166, 212, 908, 10); });

    // 리프터 1·2: pallet lift between the two lanes, profile frame, polycarbonate skin
    for (const [i, x0, inner] of [[1, 2249, -1], [2, -2401, 1]]) { const g = part('리프터 ' + i), x1 = x0 + 650, y0 = -136, y1 = 514;
      cage(g, x0, x1, y0, y1, 94, 1144, [500, 934]); box(g, M.alu2, x0, x1, y0, y1, 82, 94);
      for (const [ax, ay] of [[x0, y0 - 60], [x1 - 40, y0 - 60], [x0, y1], [x1 - 40, y1]]) { box(g, M.alu2, ax, ax + 40, ay, ay + 60, 0, 10); box(g, M.alu2, ax, ax + 40, ay + (ay < y0 ? 50 : 0), ay + (ay < y0 ? 60 : 10), 10, 190); }
      box(g, M.pc, x0, x1, y0, y1, 1144, 1149);
      for (const y of [y0 - 5, y1]) box(g, M.pc, x0 + 40, x1 - 40, y, y + 5, 134, 1104);
      const outer = inner < 0 ? x1 : x0 - 5; box(g, M.pc, outer, outer + 5, y0 + 40, y1 - 40, 134, 1104);
      const innerX = inner < 0 ? x0 - 5 : x1; box(g, M.pc, innerX, innerX + 5, y0 + 40, y1 - 40, 934, 1104);
      // vertical axis and carriage with a short chain section (stopped at the upper lane)
      const cxm = (x0 + x1) / 2; prof(g, cxm - 40, cxm + 40, y1 - 120, y1 - 40, 134, 1104); box(g, M.motor, cxm - 45, cxm + 45, y1 - 135, y1 - 25, 1060, 1140);
      box(g, M.alu2, x0 + 50, x1 - 50, 10, 370, 815, 830); for (const [ya, yb] of RAIL) { prof(g, x0 + 50, x1 - 50, ya, yb, 830, 896); } for (const [ya, yb] of CH) box(g, M.chain, x0 + 50, x1 - 50, ya, yb, 896, 903);
      box(g, M.motor, x0 + 60, x0 + 160, 380, 470, 760, 830); }

    // 비전 검사기: infeed belt, transfer, inspection camera, cell on a painted cabinet
    { const g = part('비전 검사기'); const x0 = -3064, x1 = -2024, y0 = -1436, y1 = -236;
      cabinet(g, -2964, x1, y0, y1, 135, 915, '+x', { x0, x1 }); cage(g, x0, x1, y0, y1, 930, 2195, [1805]);
      box(g, M.pc, x0, x1, y0, y1, 2195, 2200);
      for (const [a, b] of [[930 + 40, 1805], [1845, 2155]]) { pane(g, 'x', x0 + 20, y0 + 40, y1 - 40, a, b); pane(g, 'y', y1 - 20, x0 + 40, x1 - 40, a, b); }
      door(g, 'y', y0 + 14, x0 + 50, (x0 + x1) / 2, 980, 1795, -1); door(g, 'y', y0 + 14, (x0 + x1) / 2, x1 - 50, 980, 1795, -1); pane(g, 'y', y0 + 20, x0 + 40, x1 - 40, 1845, 2155);
      pane(g, 'x', x1 - 20, y0 + 40, -900, 970, 1805); pane(g, 'x', x1 - 20, -560, y1 - 40, 1300, 1805); pane(g, 'x', x1 - 20, y0 + 40, y1 - 40, 1845, 2155);
      box(g, M.dark, x1 - 22, x1 - 16, -900, -560, 1700, 1800); curtain(g, x1 + 10, -890, 1000, 1700); curtain(g, x1 + 10, -570, 1000, 1700); box(g, M.orange, x1 + 2, x1 + 30, -890, -570, 1000, 1030);
      opBox(g, x1 + 60, -1000, 930); opBox(g, x1 + 60, -400, 930);
      box(g, M.louver, -2700, -2300, y0 + 40, y0 + 160, 1860, 2140); // top controller
      // infeed belt conveyor sticking out of the -X side, three coolers on it
      for (const y of [-984, -1316]) prof(g, -3349, -2489, y, y + 30, 943, 1003); for (const x of [-2699, -3054]) prof(g, x, x + 60, -1316, -954, 913, 943);
      box(g, M.belt, -3414, -2433, -1285, -985, 990, 999); cylY(g, M.alu2, -3388, -1285, -985, 973, 24); cylY(g, M.alu2, -2459, -1285, -985, 973, 24); box(g, M.motor, -3420, -3360, -1360, -1290, 930, 1010);
      for (const x of [-3229, -2924, -2619]) cooler(g, x, -1135, 999, 'x');
      // transfer: rodless cylinder along Y with a vertical gripper
      prof(g, -2897, -2847, -634, -584, 945, 1329); prof(g, -2897, -2847, -849, -799, 945, 1329); prof(g, -2847, -2797, -1234, -504, 1279, 1329);
      box(g, M.alu2, -2797, -2785, -1274, -494, 1239, 1369); box(g, M.alu2, -2770, -2720, -1275, -493, 1244, 1354); box(g, M.blue, -2720, -2702, -720, -550, 1250, 1350);
      box(g, M.alu2, -2689, -2649, -704, -564, 1237, 1397); airCyl(g, -2662, -632, 1240, 1619, 24, 0.35); box(g, M.dark, -2700, -2620, -690, -575, 1200, 1240);
      // work jig and camera
      box(g, M.alu2, -3011, -2064, -881, -234, 930, 960); for (const x of [-2800, -2450]) { box(g, M.pom, x - 90, x + 90, -700, -400, 960, 990); }
      prof(g, -2393, -2353, -660, -620, 930, 1550); prof(g, -2353, -2100, -660, -620, 1510, 1550); box(g, M.blue, -2200, -2120, -680, -600, 1400, 1500); cylZ(g, M.black, -2160, -640, 1360, 1400, 22);
      box(g, M.clear, -2250, -2070, -730, -550, 1320, 1335);
      // HMI box on its post on the +Y side
      cylZ(g, M.alu2, -2044, -141, 1545, 1845, 15); hmi(g, -2041, 95, 1695, 390, 430, '+x'); }

    // 평탄도 측정기: jig, upper/lower measuring units, marking, controller in the top bay
    { const g = part('평탄도 측정기'); const x0 = 2499, x1 = 3399, y0 = -986, y1 = -236;
      cabinet(g, x0, x1, y0, y1, 135, 915, '+x'); cage(g, x0, x1, y0, y1, 930, 2150, [1700]); box(g, M.pc, x0, x1, y0, y1, 2150, 2155);
      for (const [a, b] of [[970, 1700], [1740, 2110]]) pane(g, 'y', y1 - 20, x0 + 40, x1 - 40, a, b);
      door(g, 'y', y0 + 14, x0 + 50, (x0 + x1) / 2, 980, 1690, -1); door(g, 'y', y0 + 14, (x0 + x1) / 2, x1 - 50, 980, 1690, -1); pane(g, 'y', y0 + 20, x0 + 40, x1 - 40, 1740, 2110);
      door(g, 'x', x1 - 14, y0 + 50, (y0 + y1) / 2, 980, 1690, 1); door(g, 'x', x1 - 14, (y0 + y1) / 2, y1 - 50, 980, 1690, 1); pane(g, 'x', x1 - 20, y0 + 40, y1 - 40, 1740, 2110);
      pane(g, 'x', x0 + 20, y0 + 40, y1 - 40, 1740, 2110); pane(g, 'x', x0 + 20, y0 + 40, -700, 970, 1700); curtain(g, x0 - 15, -690, 1000, 1650); curtain(g, x0 - 15, -280, 1000, 1650);
      box(g, M.alu2, 2539, 2839, -981, -241, 1740, 1743); box(g, M.ctrl, 2560, 2830, -791, -431, 1743, 1894); box(g, M.black, 2830, 2834, -760, -460, 1760, 1880);
      // jig, lower probe block, two upper measuring heads, marking head
      box(g, M.alu2, 2548, 2897, -811, -395, 930, 960); for (const y of [-760, -446]) prof(g, 2560, 2600, y - 20, y + 20, 960, 1055);
      box(g, M.alu2, 2548, 2897, -811, -395, 1040, 1055); cooler(g, 2722, -603, 1055, 'x');
      box(g, M.dark, 2620, 2830, -700, -510, 960, 1005);
      for (const yc of [-515, -705]) { prof(g, 2639, 2679, yc - 20, yc + 20, 1150, 1358); prof(g, 3088, 3128, yc - 20, yc + 20, 1150, 1358); prof(g, 2679, 3088, yc - 20, yc + 20, 1318, 1358);
        for (const x of [2760, 2880, 3000]) airCyl(g, x, yc, 1180, 1318, 14, 0.45); }
      box(g, M.alu2, 2703, 2993, -636, -538, 1270, 1291); airCyl(g, 2850, -587, 1120, 1270, 20, 0.5);
      opBox(g, 2440, -900, 930); opBox(g, 2440, 200, 930); prof(g, 2420, 2460, 160, 240, 0, 930); hmi(g, 3330, -120, 1700, 360, 380, '+y'); }

    // 누설 시험기: square-pipe base, profile hood that bridges the conveyor, sealing heads, labeller, printer, scanner
    { const g = part('누설 시험기'); const x0 = 719, x1 = 1719;
      for (const x of [x0, x1 - 60]) for (const y of [439, 1279]) { box(g, M.paint, x, x + 60, y, y + 60, 129, 724); foot(g, x + 30, y + 30, 129); }
      for (const z of [129, 664]) { box(g, M.paint, x0 + 60, x1 - 60, 439, 499, z, z + 60); box(g, M.paint, x0 + 60, x1 - 60, 1279, 1339, z, z + 60); box(g, M.paint, x0, x0 + 60, 499, 1279, z, z + 60); box(g, M.paint, x1 - 60, x1, 499, 1279, z, z + 60); box(g, M.paint, 1189, 1249, 499, 1279, z, z + 60); }
      box(g, M.alu2, x0, x1, 439, 1339, 739, 759);
      // hood: back part from the base plate, front part from above the conveyor
      for (const x of [x0, x1 - 40]) { prof(g, x, x + 40, 1299, 1339, 759, 2194); prof(g, x, x + 40, 439, 479, 759, 2154); prof(g, x, x + 40, -111, -71, 1044, 2194); }
      for (const z of [1504, 2154]) { prof(g, x0 + 40, x1 - 40, -111, -71, z, z + 40); prof(g, x0 + 40, x1 - 40, 1299, 1339, z, z + 40); prof(g, x0 + 40, x1 - 40, 439, 479, z, z + 40); prof(g, x0, x0 + 40, -71, 1299, z, z + 40); prof(g, x1 - 40, x1, -71, 1299, z, z + 40); }
      for (const x of [x0, x1 - 40]) { prof(g, x, x + 40, 479, 1299, 759, 799); prof(g, x, x + 40, -71, 439, 1044, 1084); }
      prof(g, x0 + 40, x1 - 40, -111, -71, 1044, 1084); prof(g, x0 + 40, x1 - 40, 1299, 1339, 759, 799);
      box(g, M.pc, x0, x1, -111, 1339, 2194, 2199);
      for (const x of [x0 + 2, x1 - 2]) { pane(g, 'x', x, -71, 439, 1084, 1504); pane(g, 'x', x, -71, 1299, 1544, 2154); pane(g, 'x', x, 479, 1299, 799, 1504); }
      pane(g, 'y', 1337, x0 + 40, x1 - 40, 799, 1504); pane(g, 'y', 1337, x0 + 40, x1 - 40, 1544, 2154);
      door(g, 'y', -104, x0 + 40, 1217, 1546, 2152, -1); door(g, 'y', -104, 1221, x1 - 40, 1546, 2152, -1); pane(g, 'y', -91, x0 + 40, x1 - 40, 1084, 1504, M.clear);
      box(g, M.black, x1 - 4, x1 + 2, -70, 438, 1085, 1503);
      box(g, M.paint, 1539, 1719, -111, 69, 2194, 2206); opBox(g, 1630, -20, 2206);
      // sealing heads over the pallet
      box(g, M.alu2, 781, 1065, 52, 386, 1440, 1472); for (const [x, y] of [[850, 120], [1000, 120], [850, 320], [1000, 320]]) cylZ(g, M.steel, x, y, 1100, 1440, 10, 12);
      airCyl(g, 923, 219, 1250, 1440, 40, 0.4); box(g, M.alu2, 800, 1046, 80, 358, 1080, 1100); box(g, M.dark, 830, 1016, 110, 328, 1060, 1080);
      // front frame for the labeller, label printer, scanner column
      for (const [x, y] of [[839, 524], [1149, 524], [839, 854], [1149, 854]]) box(g, M.paint, x, x + 50, y, y + 50, 774, 1089);
      box(g, M.paint, 839, 1199, 334, 904, 1089, 1139); box(g, M.alu2, 769, 1269, 164, 934, 1139, 1154);
      prof(g, 769, 809, 300, 340, 1154, 1391); prof(g, 769, 1482, 300, 340, 1351, 1391); box(g, M.alu2, 1100, 1180, 280, 360, 1250, 1351); airCyl(g, 1140, 320, 1180, 1250, 18, 0.3); box(g, M.dark, 1100, 1180, 290, 350, 1160, 1180);
      box(g, M.dark, 1284, 1557, 489, 1044, 759, 1087); box(g, M.black, 1290, 1551, 485, 489, 900, 1000); box(g, M.alu2, 1300, 1540, 485, 492, 1030, 1050);
      prof(g, 1780, 1820, 380, 420, 722, 1503); prof(g, 1400, 1780, 380, 420, 1463, 1503); box(g, M.black, 1500, 1600, 330, 420, 1380, 1460); box(g, M.btnR, 1520, 1580, 326, 330, 1400, 1440); }

    // 안전 펜스: centre cell (HMI, NG transfer), electric cabinet behind, two NG drawers, side frames
    { const g = part('안전 펜스');
      for (const [x, y] of [[-761, 439], [279, 439], [-761, 979], [279, 979]]) { box(g, M.paint, x, x + 60, y, y + 60, 121, 746); foot(g, x + 30, y + 30, 121); }
      for (const z of [121, 686]) { box(g, M.paint, -701, 279, 439, 499, z, z + 60); box(g, M.paint, -701, 279, 979, 1039, z, z + 60); }
      box(g, M.alu2, -761, 339, 439, 1054, 746, 766);
      box(g, M.louver, -761, 339, 1039, 1389, 221, 1771); box(g, M.paint, -761, 339, 1054, 1389, 121, 221); box(g, M.alu2, 280, 292, 1027, 1039, 900, 1100);
      // hood
      for (const x of [-931, 339]) { prof(g, x, x + 40, 999, 1039, 766, 2201); prof(g, x, x + 40, 439, 479, 766, 2161); prof(g, x, x + 40, -111, -71, 1051, 2201); }
      for (const z of [1561, 2161]) { prof(g, -891, 339, -111, -71, z, z + 40); prof(g, -891, 339, 999, 1039, z, z + 40); prof(g, -931, -891, -71, 999, z, z + 40); prof(g, 339, 379, -71, 999, z, z + 40); }
      prof(g, -891, 339, 999, 1039, 766, 806); prof(g, -931, -891, 479, 999, 766, 806); prof(g, 339, 379, 479, 999, 766, 806); prof(g, -931, 379, 399, 439, 1051, 1091); prof(g, -681, 259, -111, -71, 1051, 1091);
      for (const x of [-721, 259]) { prof(g, x, x + 40, -111, -71, 1091, 1561); prof(g, x, x + 40, -71, 399, 1051, 1091); }
      box(g, M.pc, -931, 379, -111, 1039, 2201, 2206);
      pane(g, 'x', -911, -71, 999, 1601, 2161); pane(g, 'x', 359, -71, 999, 1601, 2161); pane(g, 'x', -911, 479, 999, 806, 1561); pane(g, 'x', 359, 479, 999, 806, 1561);
      pane(g, 'y', 1019, -891, 339, 806, 1561); pane(g, 'y', 1019, -891, 339, 1601, 2161);
      box(g, M.paint, -891, 339, -96, -86, 1601, 2161); box(g, M.black, -520, -60, -100, -96, 1660, 2100); box(g, M.screen, -500, -80, -101, -100, 1680, 2080);
      box(g, M.dark, -840, -640, -104, -96, 1780, 1900); box(g, M.screen, -828, -652, -105, -104, 1790, 1890);
      door(g, 'y', -91, -681, -221, 1091, 1561, -1); door(g, 'y', -91, -221, 259, 1091, 1561, -1);
      // NG transfer frames (both sides) and pick unit
      for (const x of [239, -773]) { box(g, M.paint, x, x + 50, 600, 650, 766, 1261); box(g, M.paint, x, x + 112, 134, 884, 1211, 1261); }
      box(g, M.alu2, -773, 351, 134, 194, 1261, 1301); box(g, M.blue, -300, -200, 120, 200, 1250, 1320); airCyl(g, -250, 300, 1050, 1261, 22, 0.4);
      // side frames
      cage(g, 339, 717, 1039, 1379, 66, 2201, [1100]); door(g, 'y', 1371, 379, 675, 120, 1779, 1); pane(g, 'x', 700, 1079, 1339, 106, 2161);
      cage(g, 299, 717, -551, -71, 1051, 2001, []); pane(g, 'y', -531, 339, 677, 1091, 1961); pane(g, 'x', 697, -511, -111, 1091, 1961);
      cage(g, -1121, -931, -551, -71, 66, 1700, [1051]); pane(g, 'x', -1101, -511, -111, 106, 1660);
      // NG drawers: polycarbonate tray on slides with a handle
      for (const x0 of [306, -1099]) { const x1 = x0 + 410; box(g, M.pc, x0, x1, -1165, -551, 896, 902); for (const x of [x0, x1 - 5]) box(g, M.pc, x, x + 5, -1165, -551, 902, 1225); box(g, M.pc, x0, x1, -1165, -1160, 902, 1100); box(g, M.pc, x0, x1, -556, -551, 902, 1225);
        for (const x of [x0 - 10, x1]) box(g, M.alu2, x, x + 10, -1100, -551, 950, 980); box(g, M.alu2, x0 + 140, x1 - 140, -1190, -1180, 1040, 1055); for (const x of [x0 + 140, x1 - 152]) box(g, M.alu2, x, x + 12, -1180, -1165, 1040, 1055);
        prof(g, x0 + 20, x0 + 60, -580, -540, 0, 896); prof(g, x1 - 60, x1 - 20, -580, -540, 0, 896); foot(g, x0 + 40, -560, 40); foot(g, x1 - 40, -560, 40); } }

    // 비전 유닛: camera and ring light on a profile post over the conveyor
    { const g = part('비전 유닛'); prof(g, 2059, 2139, 405, 445, 814, 1514); for (const x of [2049, 2139]) box(g, M.alu2, x, x + 10, 365, 445, 814, 1014);
      prof(g, 1924, 2134, 365, 405, 1344, 1424); cylY(g, M.steel, 2029, 33, 365, 1384, 6); box(g, M.alu2, 1990, 2070, 360, 375, 1350, 1420);
      box(g, M.blue, 1990, 2040, 60, 130, 1360, 1410); cylZ(g, M.black, 2015, 95, 1330, 1360, 16); box(g, M.dark, 1975, 2055, 140, 200, 1365, 1400); box(g, M.green, 1975, 2055, 136, 140, 1365, 1400); }

    // 제품 받침 1~4: guided cylinders that push the coolers into place in the leak tester
    [[964, 440], [964, -63], [814, 440], [814, -63]].forEach(([cx, cy], i) => { const g = part('제품 받침 ' + (i + 1)); const dir = cy > 189 ? 1 : -1;
      box(g, M.alu2, cx - 50, cx + 50, cy - 118, cy + 118, 858, 870); box(g, M.alu2, cx - 42, cx + 42, cy - 70 + dir * 30, cy + 70 + dir * 30, 995, 1031); box(g, M.alu2, cx - 30, cx + 30, cy - 10, cy + 10, 870, 995);
      box(g, M.pom, cx - 19, cx + 19, cy - dir * 104 - 10, cy - dir * 104 + 10, 971, 983); cylY(g, M.steel, cx - 25, Math.min(cy - dir * 100, cy), Math.max(cy - dir * 100, cy), 1013, 5); cylY(g, M.steel, cx + 25, Math.min(cy - dir * 100, cy), Math.max(cy - dir * 100, cy), 1013, 5); });

    return root; }
  // the scene the model parts are cut from: built once, every part moved onto its own bottom centre
  let scene = null; const parts = [];
  function sceneOf() {
    if (scene) return scene; const root = build(); root.updateMatrixWorld(true);
    const all = new T.Box3().setFromObject(root), c = all.getCenter(new T.Vector3()), floor = all.min.y;
    scene = new T.Group(); scene.name = 'egrline';
    for (const g of [...root.children]) { const b = new T.Box3().setFromObject(g), pc = b.getCenter(new T.Vector3()), s = b.getSize(new T.Vector3());
      const node = new T.Group(); node.name = nodeOf(g.name);
      for (const m of [...g.children]) { m.position.x -= pc.x; m.position.y -= b.min.y; m.position.z -= pc.z; node.add(m); }
      scene.add(node);
      parts.push([node.name, g.name, 'static', [s.x, s.z, s.y].map(v => Math.round(v * 1000)), [Math.round((pc.x - c.x) * 1000), Math.round(-(pc.z - c.z) * 1000), Math.round((b.min.y - floor) * 1000)]]); }
    const S = all.getSize(new T.Vector3()); window.ONE_PLANT_DATA.egrline = { size: [S.x, S.z, S.y].map(v => Math.round(v * 1000)), parts };
    scene.updateMatrixWorld(true); return scene; }
  window.ONE_PLANT_CODE = Object.assign(window.ONE_PLANT_CODE || {}, { egrline: sceneOf });
  sceneOf();
})();
