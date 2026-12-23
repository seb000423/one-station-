// Partner plant stations as built-in machines of the library (설비 예시 1~4): every part of a station is its own 모델 객체 block
// (js/one-library.js 'model-part'), so it can be moved, resized and timed one by one in Machine Builder. The machines are
// built from js/plant-data.js on demand; a version the user saves goes next to the built-in v1 in localStorage.
(() => {
  'use strict';
  const D = window.ONE_PLANT_DATA, L = window.OneLibrary;
  /* 자동 페이스트 도포: four cells in one row (user 2026-12-21), not the two rows of two the robot simulator exported (the
     generated js/plant-data-autopaste.js keeps that). Each cell (base, its two robots, its 양팔 AMR) moves as one, 7.5 m apart
     along X, the bases toward −Y (the front walkway); the +Y side is left for its 투입 · 배출 cart spots (예시 공정 B). */
  const PASTE_CT = 90; // 자동 도포 target cycle a cell (s)
  const PASTE_ROW = { x: [-11250, -3750, 3750, 11250], y: -1550, size: [29000, 4300, 2500] };
  if (D.autopaste && !D.autopaste.row) { const base = new Map(D.autopaste.parts.filter(p => /^P_cell_base/.test(p[0])).map(p => [p[0].replace('P_cell_base', ''), p[4]]));
    [...base.keys()].sort().forEach((sfx, i) => { const b = base.get(sfx), dx = PASTE_ROW.x[i] - b[0], dy = PASTE_ROW.y - b[1];
      for (const p of D.autopaste.parts) if (p[0].replace(/^P_(cell_base|robot_hold|robot_disp|amr)/, '') === sfx) p[4] = [p[4][0] + dx, p[4][1] + dy, p[4][2]]; });
    /* 목표 사이클 90 s a cell (user 2026-12-21): the recorded arm motion (146 s) is played faster to fit 90 s */
    for (const p of D.autopaste.parts) if (p[6] && p[6].track) p[6] = Object.assign({}, p[6], { cycle: PASTE_CT });
    D.autopaste.size = PASTE_ROW.size.slice(); D.autopaste.row = true; }
  /* 자동 도포 셀 한 대 (user 2026-12-22: the cells stand at the end of the 감마 조립 lines, two a line): one cell of the station above,
     with the motion worked out in tools/plant-assets/paste-motion.mjs (js/plant-data-pastecell.js): the 파지 로봇 takes the cooler
     off jig A and sets it down on jig B, the 양팔 AMR brings and takes it. The origin is 600 mm in front of the base. */
  const PASTE_AMR = [158, 416];
  if (D.pastecell && !D.pastecell.parts) { const by = nm => D.autopaste.parts.find(q => q[0] === nm), arm = (nm, track, pos) => [nm, by(nm)[1], 'robot', by(nm)[3], pos, 'autopaste', { track, trackSrc: 'pastecell', cycle: PASTE_CT }];
    D.pastecell.size = [3000, 2700, 2500];
    D.pastecell.parts = [['P_cell_base', by('P_cell_base')[1], 'static', by('P_cell_base')[3], [0, -600, 0], 'autopaste'], arm('P_robot_hold', 'hold', [525, -698, 750]), arm('P_robot_disp', 'disp', [-649, -570, 750]),
      ['P_amr', by('P_amr')[1], 'static', by('P_amr')[3], [...PASTE_AMR, -2], 'autopaste']]; }
  // the work piece (작업 대상): one product taken out of the inspection cell's finished-goods tray (tools/plant-assets, 21 on a tray),
  // its own GLB so it can be set on trays and jigs one by one, picked by robots and carried by conveyors
  D.product = { size: [404, 240, 163], parts: [['P_product', '제품', 'static', [404, 240, 163], [0, 0, 0]]] };
  const PRODUCT = D.product.parts[0], TRAY_GRID = (() => { const out = []; for (const dx of [-505, 0, 505]) for (const dy of [813, 543, 270, -3, -274, -550, -814]) out.push([dx, dy]); return out; })();
  /** No products are set out in advance (user 2026-11-04): products enter the line and travel through the process. The
      조립 셀 is fed from its tray P34 (P_C6_Tray_3): one product on each of its three rows (params.feed). */
  function products(src) { return src === 'assembly' ? [863, 1111, 1359].map(y => [PRODUCT[0], '제품', 'static', PRODUCT[3], [7491, y, 1501], 'product', { feed: true, stage0: 0 }]) : []; }
  /** what some parts of the 조립 셀 do in 동작 시험: P25 dispenser (도포: the pump and needle come down), P26 conveyor rail
      (carries a work to its front end), P27 / P23 inspection (P23 = CF 검사, the last step) and P24 laser marking (timed jobs started by the switch; P24 is not used by the program),
      jigs P19–P22 (클램프 · 작업 끝 signals for the weld robots) */
  const PART_RUN = { assembly: { P_Moho_dis_Solo: { proc: 'dispense', cycle: 5, stage: 1 }, P_Rail_blk: { convey: { speed: 300, dir: 1 } }, P_t04_FCT01: { proc: 'check', cycle: 5 }, P_EX: { proc: 'check', cycle: 5, stage: 5 },
    P_Object192: { proc: 'mark', cycle: 6, stage: 6 }, P_OTC_fd_v8: { toolPitch: 25 }, P_OTC_fd_v8_2: { toolPitch: 25 }, P_JIG01: { jig: true, stageAt: { on: 'FIN', stage: 4 } }, P_JIG01_2: { jig: true, stageAt: { on: 'FIN', stage: 3 } }, P_JIG02: { jig: true, stageAt: { on: 'FIN', stage: 4 } }, P_JIG02_2: { jig: true, stageAt: { on: 'FIN', stage: 3 } } },
    // the vacuum furnaces' doors (user 2026-12-21: open the door first, the 지게차 loads through it later): a door on a hinge, 95° open
    brazing: { P_furnace_1: { door: 95 }, P_furnace_2: { door: 95 }, P_furnace_3: { door: 95 }, P_furnace_4: { door: 95 } } };
  /* The 조립 셀 process as the user described it (2026-11-04), on the cell as built (points = targets in mm, cell frame; the
     run solves the robot joints):
     RB3 takes a product from the P34 tray rows → P25 dispenser rest under the needle → 도포 → re-grips → P26 rail, which
     carries it to the front. 작업자 1: rail end → P27 inspection (switch on) → P22 jig (RB1 welds); the next product from
     the rail → P27 → P20 (RB1 welds it next); P22 done first → green bin on the cell base between P22 and P21, then P20's.
     작업자 2: bin → P21 (RB2 welds) and the next → P19; each done → P23 CF 검사, the last step (user 2026-12-22: no laser
     marking at P24, no pallet) → straight into the 대차 behind the line's end. Walks keep to the floor: the aisle in front of
     the side tables is y 3800, past the table at x −6500…−5300 on y 3950. */
  /* where the product sits in each jig: the products that came built into the partner's jig model (taken out of the mesh),
     their box centre / bottom in the cell frame — a work let go near it settles exactly there */
  const NEST = { assembly: { P_JIG01: [-2439, 1619, 1616], P_JIG01_2: [1196, 1619, 1616], P_JIG02: [-935, 1619, 1616], P_JIG02_2: [2695, 1619, 1616], P_Moho_dis_Solo: [5490, -1713, 1494], P_t04_FCT01: [5375, 1500, 1522], P_Object192: [-7350, 200, 1468] } }; // P24: between its two blue locators
  /* 레이저 각인을 살린 감마 조립 (예시 공정 B, user 2026-12-22): the marking booth stands right beside P23 CF 검사 (in the plant it was
     3 m further on, with the pallet and a cabinet between them, both left out), and a short belt carries the marked cooler out of
     the line. MARK.by = how far the booth and what hangs on it moved (mm); its frame is a part of its own in the model
     (tools/plant-assets/split-mark.mjs). */
  const MARK = { by: [2800, -150], parts: new Set(['P_Object192', 'P_monitor03', 'P_black_monitor', 'P_sign_5', 'P_Sensor', 'P_Sensor_2']),
    base: ['P_base_line', '셀 베이스', 'static', [13946, 7311, 3503], [1575, -110, 0]], frame: ['P_mark', '레이저 각인 부스', 'static', [2206, 2428, 3375], [-7446, -186, 4]],
    belt: { from: [-5780, -1050], to: [-8150, -1050], h: 905, drop: 220 } };
  const markPos = q => [q[0] + MARK.by[0], q[1] + MARK.by[1], q[2]];
  const markParts = parts => [...parts.map(q => q[0] === 'P_base' ? MARK.base : MARK.parts.has(q[0]) ? Object.assign(q.slice(), { 4: markPos(q[4]) }) : q), Object.assign(MARK.frame.slice(), { 4: markPos(MARK.frame[4]) })];
  function assemblyRun(ids, mark) { const pt = (id, name, tcp) => ({ id, name, j: [], tcp }), J = (point, speed = 50) => ({ op: 'MOVJ', point, speed }), Lm = (point, speed = 300) => ({ op: 'MOVL', point, speed });
    const G = on => ({ op: 'GRIP', on }), SET = (tag, value) => ({ op: 'SET', tag, value }), WAIT = (tag, value) => ({ op: 'WAIT', tag, value }), H = { id: 'H', name: '홈', j: [0, 0, 0, 0, 0, 0] };
    const rb3 = { node: ids.rb3, name: '트레이 → 도포 → 레일', points: [H, pt('TA1', '트레이 1줄 위', [7491, 863, 1850]), pt('TA2', '트레이 2줄 위', [7491, 1111, 1850]), pt('T1', '트레이 1줄 (손가락 사이)', [7491, 863, 1580]), pt('T2', '트레이 2줄 (손가락 사이)', [7491, 1111, 1580]),
        pt('DA', '받침대 위', [5490, -1713, 1800]), pt('D', '니들 밑 받침대', [5490, -1713, 1578]), pt('RA', '레일 위', [6237, 500, 1550]), pt('R', '레일', [6237, 500, 1321])],
      lines: [] };
    for (const T of ['T1', 'T2']) rb3.lines.push(J('TA' + T[1]), Lm(T, 250), G(true), Lm('TA' + T[1], 250), J('DA'), Lm('D', 200), G(false), Lm('DA', 200), J('H'), SET('P25_START', true), WAIT('P25_DONE', true), SET('P25_START', false), // 도포 중에는 홈 자세로 비켜 있음
      J('DA'), Lm('D', 200), G(true), Lm('DA', 200), J('RA'), Lm('R', 200), G(false), Lm('RA', 200));
    rb3.lines.push(J('H'));
    /* the seams sit where the stage's parts join the product, in the product's frame on the jig (dx from the jig's x, y, z mm):
       P22/P20 브라켓 — the bracket's top edge against the core's front face; P21/P19 파이프 — the front pipe's end into the inlet
       tank, then the flange onto the outlet neck. The torch (25° below level, from the robot's side) comes in along its own axis. */
    const SEAMS = { bracket: [['브라켓', [-15, 1553, 1688], [48, 1553, 1688]]], pipe: [['파이프 끝', [40, 1497, 1690], [40, 1530, 1726]], ['플랜지', [90, 1568, 1712], [150, 1568, 1712]]] };
    const back = ([x, y, z]) => [x, y - 180, z + 85];
    const weld = (node, name, jigs) => { const points = [H], lines = [];
      for (const [P, xr, kind] of jigs) { lines.push(WAIT(`${P}_CLAMP`, true));
        SEAMS[kind].forEach(([what, s, e], i) => { const S = [xr + s[0], s[1], s[2]], E = [xr + e[0], e[1], e[2]], k = `${P}${i ? i + 1 : ''}`;
          points.push(pt(`${k}A`, `${P} ${what} 접근`, back(S)), pt(`${k}S`, `${P} ${what} 용접 시작`, S), pt(`${k}E`, `${P} ${what} 용접 끝`, E), pt(`${k}B`, `${P} ${what} 빠짐`, back(E)));
          lines.push(i ? Lm(`${k}A`, 150) : J(`${k}A`, 40), Lm(`${k}S`, 100), { op: 'ARC', on: true }, Lm(`${k}E`, 30), { op: 'ARC', on: false }, Lm(`${k}B`, 150)); });
        lines.push(SET(`${P}_FIN`, true), J('H', 40)); }
      return { node, name, points, lines }; };
    const rb1 = weld(ids.rb1, 'P22 → P20 브라켓 용접', [['P22', 2695, 'bracket'], ['P20', 1196, 'bracket']]), rb2 = weld(ids.rb2, 'P21 → P19 파이프 용접', [['P21', -935, 'pipe'], ['P19', -2439, 'pipe']]);
    const jig = (P, x) => [pt(`${P}S`, `${P} 앞`, [x, 2480, 0]), pt(P, `${P} 지그`, [x, 1619, 1795]), pt(`${P}B`, `${P} 라이트 커튼 밖`, [x, 2750, 0])];
    const wk1 = { node: ids.wk1, name: '레일 → P27 검사 → P22 / P20 → 적재함', points: [pt('RS', '레일 끝 앞', [6237, 2350, 0]), pt('RE', '레일 끝', [6237, 1712, 1435]), pt('FS', 'P27 앞', [5375, 2350, 0]), pt('F', 'P27 검사 지그 (왼쪽 자리)', [5375, 1500, 1698]),
        pt('C1', '통로 (P27)', [5023, 3800, 0]), pt('C2', '통로 (P22)', [2696, 3800, 0]), pt('C3', '통로 (레일)', [6237, 3800, 0]), pt('C4', '통로 (P20)', [1197, 3800, 0]), ...jig('P22', 2695), ...jig('P20', 1196),
        pt('BS', '적재함 옆', [750, 2800, 0]), pt('B1', '초록 적재함 1', [250, 2600, 1495]), pt('B2', '초록 적재함 2', [250, 3000, 1495])],
      lines: [] };
    const check = () => [J('FS'), Lm('F'), G(false), SET('P27_START', true), WAIT('P27_DONE', true), SET('P27_START', false), Lm('F'), G(true)];
    const fromRail = () => [J('RS'), WAIT('P26_PRESENT', true), Lm('RE'), G(true)];
    wk1.lines.push(...fromRail(), ...check(), J('C1'), J('C2'), J('P22S'), Lm('P22'), G(false), J('P22B'), SET('P22_CLAMP', true),
      J('C2'), J('C3'), ...fromRail(), ...check(), J('C1'), J('C4'), J('P20S'), Lm('P20'), G(false), J('P20B'), SET('P20_CLAMP', true),
      WAIT('P22_FIN', true), J('P22S'), Lm('P22'), G(true), SET('P22_CLAMP', false), J('BS'), Lm('B1'), G(false), SET('WK1_PASS', true),
      WAIT('P20_FIN', true), J('P20S'), Lm('P20'), G(true), SET('P20_CLAMP', false), J('BS'), WAIT('WK1_PASS', false), Lm('B2'), G(false), SET('WK1_PASS', true), J('P20B'));
    const wk2 = { node: ids.wk2, name: '적재함 → P21 / P19 → CF 검사 → 대차', points: [pt('W0', '적재함 옆', [-400, 2800, 0]), pt('B1', '초록 적재함 1', [250, 2600, 1495]), pt('B2', '초록 적재함 2', [250, 3000, 1495]), ...jig('P21', -935), ...jig('P19', -2439),
        pt('KA', '뒤 통로 (카트 오른쪽)', [-2900, 3800, 0]), pt('KB', '뒤 통로 (카트 왼쪽)', [-4000, 3800, 0]), pt('ES', 'P23 앞', [-4290, 2300, 0]), pt('E', 'P23 CF 검사', [-4290, 1539, 1680]), pt('KL', '바깥 통로', [-4700, 3950, 0]), pt('KC', '바깥 통로 (라인 끝)', [-8400, 3950, 0]),
        pt('PS', '대차 앞', [-9350, 1800, 0]), Object.assign(pt('O1', '대차 칸 1', [-9205, 927, 970]), { yaw: 90 }), Object.assign(pt('O2', '대차 칸 2', [-9495, 927, 970]), { yaw: 90 })],
      lines: [] };
    // the cart between P19 and P23 (x −3700…−3200) is walked round by the back aisle (KA → KB); the cart is loaded from its open face, one pocket each
    const finish = (P, O, from) => [WAIT(`${P}_FIN`, true), ...from, J(`${P}S`), Lm(P), G(true), SET(`${P}_CLAMP`, false), J(`${P}B`), J('KA'), J('KB'), J('ES'), Lm('E'), G(false), SET('P23_START', true), WAIT('P23_DONE', true), SET('P23_START', false), Lm('E'), G(true),
      J('KL'), J('KC'), J('PS'), WAIT('CT1_FULL', false), Lm(O), G(false), J('KC'), J('KL')];
    /* with the marking: CF 검사 → P24 레이저 각인 → the belt; the 작업자 lets go of the next one only when the belt's start is free */
    const bx = MARK.belt.from[0] - MARK.belt.drop, by = MARK.belt.from[1];
    if (mark) { wk2.name = '적재함 → P21 / P19 → CF 검사 → 각인 → 컨베이어'; wk2.points = wk2.points.filter(q => !['KL', 'KC', 'PS', 'O1', 'O2'].includes(q.id)).concat(pt('MV', '각인 부스 옆 통로', [-5850, 2300, 0]), pt('MS', 'P24 앞', [-5500, 50, 0]), pt('M', 'P24 레이저 각인', [...markPos([-7350, 200, 1644])]),
      pt('OS', '컨베이어 앞', [bx, by + 800, 0]), Object.assign(pt('O', '컨베이어', [bx, by, MARK.belt.h + 163]), { yaw: 180 })); }
    const finishMark = (P, from) => [WAIT(`${P}_FIN`, true), ...from, J(`${P}S`), Lm(P), G(true), SET(`${P}_CLAMP`, false), J(`${P}B`), J('KA'), J('KB'), J('ES'), Lm('E'), G(false), SET('P23_START', true), WAIT('P23_DONE', true), SET('P23_START', false), Lm('E'), G(true),
      J('MV'), J('MS'), Lm('M'), G(false), SET('P24_START', true), WAIT('P24_DONE', true), SET('P24_START', false), Lm('M'), G(true), J('OS'), WAIT('BT1_FULL', false), Lm('O'), G(false), J('MV'), J('ES'), J('KB')];
    wk2.lines.push(WAIT('WK1_PASS', true), Lm('B1'), G(true), SET('WK1_PASS', false), J('P21S'), Lm('P21'), G(false), J('P21B'), SET('P21_CLAMP', true),
      J('W0'), WAIT('WK1_PASS', true), Lm('B2'), G(true), SET('WK1_PASS', false), J('P19S'), Lm('P19'), G(false), J('P19B'), SET('P19_CLAMP', true),
      ...(mark ? [...finishMark('P21', []), ...finishMark('P19', [J('KA')])] : [...finish('P21', 'O1', []), ...finish('P19', 'O2', [J('KA')])]));
    const all = ['RB1', 'RB2', 'RB3', 'WK1', 'WK2'];
    const seq = [{ id: 's1', name: '공정 시작 · RB3 트레이 투입, 작업자 1·2, 용접 로봇 대기', wait: [], set: all.map(t => ({ tag: `${t}_START`, value: true })) },
      { id: 's2', name: mark ? '제품 2개 각인 끝 · 컨베이어' : '제품 2개 CF 검사 끝 · 대차', wait: [{ tag: 'WK2_DONE', op: '==', value: true }], set: all.map(t => ({ tag: `${t}_START`, value: false })), delay: 0.5 },
      { id: 's3', name: '한 바퀴 끝 · ↺ 워크 다시 투입 후 다시 자동 운전', wait: [{ tag: 'WK2_START', op: '==', value: true }], set: [] }];
    return { programs: [rb3, rb1, rb2, wk1, wk2], steps: seq }; }
  const RENAME = { P_EX: 'CF 검사 지그' };
  const SKIP = new Set(['P_OP140_products']); // the merged finished-goods mesh (products are not set out in advance)
  // in the order the work goes through them
  const STATIONS = [
    { id: 'plant-assembly', src: 'assembly', name: '1. 감마 조립', cycle: 55, ok: 0.995, ops: 1 },
    { id: 'plant-paste', src: 'paste', name: '2. 수동 페이스트 도포', cycle: 120, ok: 0.99, ops: 5 },
    { id: 'plant-brazing', src: 'brazing', name: '3. 브레이징 투입 (진공로)', cycle: 5400, ok: 0.99, ops: 1 },
    { id: 'plant-inspection', src: 'inspection', name: '4. 감마 검사', cycle: 40, ok: 0.98, ops: 1 },
    // 자동 도포 (tools/plant-assets/cell2glb.py): four cells in one station (two rows of two), each a 도포 로봇 and a 파지 로봇 in a glass
    // enclosure; no operator. cycle = one cell's target cycle (90 s a part, user 2026-12-21; recorded 146 s) / 4 cells
    { id: 'plant-autopaste', src: 'autopaste', name: '2. 자동 페이스트 도포', cycle: 23, ok: 0.99, ops: 0 },
    // 예시 공정 B (user 2026-12-22): the line with its marking kept, and one paste cell to stand at its end. variant = made of another station's objects
    { id: 'plant-assembly-mark', src: 'assembly', mark: true, variant: true, name: '1. 감마 조립 (각인 · 컨베이어)', cycle: 55, ok: 0.995, ops: 1 },
    ...(D.pastecell ? [{ id: 'plant-pastecell', src: 'pastecell', variant: true, name: '2. 자동 페이스트 도포 (한 대)', cycle: PASTE_CT, ok: 0.99, ops: 0 }] : []),
    // EGR 쿨러 모듈 라인 (js/plant-code-egrline.js, drawn in code): cycle = the line's target takt (2,800 a day)
    ...(D.egrline ? [{ id: 'plant-egrline', src: 'egrline', name: '5. EGR 쿨러 모듈 라인', cycle: 31, ok: 0.99, ops: 1 }] : []),
  ];
  const CODE = { robot: 'RB', rotary: 'RT', mech: 'P', static: 'P' };
  let built = null;
  function machineDoc(S, st) {
    const d = D[st.src], n = {}, nodes = [], io = [], joints = [];
    (st.mark ? markParts(d.parts) : d.parts).filter(p => !SKIP.has(p[0])).concat(products(st.src)).forEach(([node, label, kind, size, pos, src, extra], i) => {
      const k = kind === 'robot' || kind === 'rotary' ? kind : 'static', code = CODE[k], tag = code + (n[code] = (n[code] || 0) + 1);
      const params = { tag, src: src || st.src, node, kind: k, cls: window.OneTwin.core.classify(label, k, pos[2]).cls, w0: size[0], d0: size[1], h0: size[2], w: size[0], d: size[1], h: size[2], ...(k === 'static' ? {} : { cycle: k === 'robot' ? 6 : 4 }), ...(PART_RUN[st.src]?.[node] || {}), ...(extra || {}) };
      let nest = NEST[st.src]?.[node]; if (nest && st.mark && MARK.parts.has(node)) nest = markPos(nest); if (nest) params.nest = nest.map((v, k) => Math.round(v - pos[k])); // the product's seat, from the part
      nodes.push({ id: `${st.src}-${String(i + 1).padStart(3, '0')}`, type: 'block', blockType: 'model-part', name: RENAME[node] || label, params, transform: { position: pos, rotation: [0, 0, node === 'P_amr' && st.src === 'pastecell' ? -90 : 0] }, parent: null }); // the 양팔 AMR faces its cell
      io.push(...L.BLOCKS['model-part'].io(tag, params)); joints.push(...L.BLOCKS['model-part'].joints(tag, params).map(j => ({ ...j, node: nodes[nodes.length - 1].id })));
    });
    // 결합 (설계 구조 규칙 R3): what sits on or hangs on a part is joined to it, so it moves and rises with it
    const C = window.OneTwin.core, mounts = C.findMounts(nodes.map(x => ({ id: x.id, name: x.name, kind: x.params.kind, cls: x.params.cls, size: [x.params.w, x.params.d, x.params.h], pos: x.transform.position })));
    for (const x of nodes) { const m = mounts.get(x.id); if (m && m.host) x.parent = m.host; }
    let run = null;
    if (st.src === 'assembly') { const byNode = nm => nodes.find(x => x.params.node === nm)?.id;
      for (const [tag, pos, yaw] of [['WK1', [6237, 2500, 0], -90], ['WK2', [-400, 2800, 0], 0]]) { nodes.push({ id: `assembly-${tag.toLowerCase()}`, type: 'block', blockType: 'operator', name: tag === 'WK1' ? '작업자 1' : '작업자 2', params: { tag, h: 1750 }, transform: { position: pos, rotation: [0, 0, yaw] }, parent: null }); io.push(...L.BLOCKS.operator.io(tag, { h: 1750 })); }
      // the cart nearest the open aisle, as the sim's own 대차 stands there (AS below: cartAt)
      if (st.mark) { const { from: a, to: b, h } = MARK.belt, params = { tag: 'BT1', length: a[0] - b[0], w: 450, h, speed: 300, points: ['O'], drop: MARK.belt.drop }; // the belt out of the line: the coolers lie along it
        nodes.push({ id: 'assembly-belt', type: 'block', blockType: 'belt-conveyor', name: '컨베이어', params, transform: { position: [(a[0] + b[0]) / 2, a[1], 0], rotation: [0, 0, 180] }, parent: null });
        io.push(...L.BLOCKS['belt-conveyor'].io('BT1', params), { ...L.BLOCKS['product-cart'].io('BT1')[0] }); joints.push(...L.BLOCKS['belt-conveyor'].joints('BT1', params).map(j => ({ ...j, node: 'assembly-belt' }))); }
      else nodes.push({ id: 'assembly-cart', type: 'block', blockType: 'product-cart', name: '대차', params: { tag: 'CT1', points: ['O1', 'O2'] }, transform: { position: [-9350, 700, 0], rotation: [0, 0, 90] }, parent: null }), io.push(...L.BLOCKS['product-cart'].io('CT1'));
      run = assemblyRun({ wk1: 'assembly-wk1', wk2: 'assembly-wk2', rb1: byNode('P_OTC_fd_v8'), rb2: byNode('P_OTC_fd_v8_2'), rb3: byNode('P_Fanuc_M_20IA') }, st.mark); }
    return S.Machine.parse({ schema: S.MACHINE_SCHEMA, meta: { id: st.id, name: st.name, bbox: d.size, cellFixed: false, fidelity: 'L2', version: 1 },
      card: { cycle_time: st.cycle, ok_rate: st.ok, operators: st.ops, footprint: [d.size[0], d.size[1]], ...(st.src === 'brazing' ? { mode: 'batch', batch_size: 320, batch_time: 8 * 3600 } : {}) }, /* the furnace's time a charge lives on the machine, so Machine Builder sets it */ nodes, io, joints, ...(run ? { programs: run.programs, sequence: { steps: run.steps } } : {}) });
  }
  function builtins() {
    if (built) return built; const S = window.OneTwin.schema; built = {};
    for (const st of STATIONS) built[st.id] = { name: st.name, builtin: true, versions: { 1: machineDoc(S, st) } };
    return built;
  }
  /** The library with the built-in stations in it: a saved entry keeps its own name and versions, v1 stays the original. */
  function withPlant(lib) {
    const out = {}, B = builtins();
    for (const [id, m] of Object.entries(B)) out[id] = lib[id] ? { name: lib[id].name, builtin: true, versions: Object.assign({}, m.versions, lib[id].versions) } : m;
    for (const [id, m] of Object.entries(lib)) if (!out[id]) out[id] = m;
    return out;
  }
  /* 예시 공정 A (A동 1F, the default factory): one building floor laid out like a real plant, 152 × 44 m inside the outer
     walls (y 6–50 m) with an entrance lobby on the front (y 0.5–6 m). Yellow floor lines mark each area:
     · the example process on the four example machines (설비 예시 1–4), where the user marked them (2026-12-19):
       1 감마 조립 in the 7th cell → 2 수동 페이스트 도포 right of the cells → 3 브레이징 투입 in the front right corner →
       4 감마 검사 in the first cell on the left;
     · back row (y 36.8–49.5 m): 브레이징 구역 A (fixed-type furnaces) and 브레이징 구역 B, marked and named on the floor,
       and the continuous-line area on the right, all left empty (no asset on the site yet);
     · middle row (y 16–33.5 m): the other assembly lines, a WIP area;
     · left: raw-material storage, incoming inspection, the electrical room in the back corner;
     · right: four vacuum brazing furnaces with their support units and vertical air tanks;
     · front (y 6.2–12 m): walled office and support rooms along the front wall, a 2.4 m walkway in front of them (y 12.1–14.5 m),
       a 1 m AMR lane (y 15–16 m) before the cells,
       the lobby beside them.
     Only the example machines and the brazing furnaces are set up: every other area (rooms included) is left empty, its
     walls and yellow line kept (user 2026-12-19).
     Built with the edit API like any user edit. */
  /* opt.autoPaste (예시 공정 B): the same floor, 2 수동 페이스트 도포 replaced by four 자동 도포 cells standing at the ends of the two
     감마 조립 lines, two a line (user 2026-12-22, "이대로 만들기"): CF 검사 → 레이저 각인 → a short belt out of the line → the cell's
     양팔 AMR puts the cooler into the cell and, when it is done, on a cart → a lift AMR takes the full cart to the furnaces. */
  function defaultFactory(opt = {}) {
    const { schema: S, core: C } = window.OneTwin, W = 152000, Y0 = 6000, Y1 = 50000;
    const B = !!opt.autoPaste, ASM = B ? 'plant-assembly-mark' : 'plant-assembly';
    const PX = D.paste.size[0] / 2 + 1067; // from the paste station's centre (x 116 m) to where the AMR stops at its inlet / outlet
    const e = new C.Editor('factory', S.Factory.parse({ schema: S.FACTORY_SCHEMA, meta: { id: S.uuidv7(), name: opt.autoPaste ? '예시 공정 B · A동 1F (자동 도포)' : '예시 공정 A · A동 1F', levels: [{ id: 'L1', name: 'A동 1F', height: 8000 }] },
      building: { slabs: [{ id: S.uuidv7(), polygon: [[0, 0], [W, 0], [W, Y1], [0, Y1]] }] } }));
    const X = (...a) => e.exec(...a);
    // outer walls, the lobby annex on the front, a shutter on each side wall and the lobby door
    const wall = (from, to, name, thickness = 300, height = null) => X('draw_wall', { from, to, thickness, height, name });
    const LB = [95000, 117000];
    wall([0, Y0], [LB[0], Y0], '외벽 (앞)'); wall([LB[1], Y0], [W, Y0], '외벽 (앞)'); wall([W, Y0], [W, Y1], '외벽 (오른쪽)'); wall([W, Y1], [0, Y1], '외벽 (뒤)'); wall([0, Y1], [0, Y0], '외벽 (왼쪽)');
    const lw = [wall([LB[0], Y0], [LB[0], 500], '로비 벽', 300, 4500), wall([LB[0], 500], [LB[1], 500], '로비 벽', 300, 4500), wall([LB[1], 500], [LB[1], Y0], '로비 벽', 300, 4500)];
    X('add_opening', { kind: 'door', name: '로비 출입문', position: [106000, 500], wall: lw[1], params: { w: 2400, h: 2400 } });
    X('add_opening', { kind: 'shutter', name: '입고 셔터', position: [0, 29500], yaw: 90, params: { w: 4500, h: 4500 } });
    X('add_opening', { kind: 'shutter', name: '출고 셔터', position: [W, 17000], yaw: 90, params: { w: 4500, h: 4500 } });
    // yellow floor lines: one rectangle per area
    /* 구역 표기 규칙 (user 2026-12-19, one rule for every area): an area's name is a tag the same size on screen as the
       machines' tags, at any zoom: pinned just inside the area's yellow line (user 2026-12-19: a name outside read as equipment outside its area) on the side that faces the aisle ('front' =
       toward the office side, 'back' = toward the back wall), at the area's left end. Areas without a name keep their line
       only. Machines wear their tag (code + the same name as their area) above them. */
    const zone = (name, x0, y0, x1, y1, side) => X('add_marking', { kind: 'zone', name, polygon: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], params: { variant: 'zone', length: x1 - x0, width: y1 - y0, line: 'yellow', ...(side ? { label: name, labelSide: side } : {}) } });
    const block = (type, name, x, y, yaw = 0, params = {}) => X('add_block', { type, name, position: [x, y], yaw, params });
    /* Only the four example machines (설비 예시 1–4) and the vacuum brazing furnaces they are made of are set up; the areas
       of machines the site has no asset for stay empty, their floor lines kept (user 2026-12-19) */
    // back row: 브레이징 구역 A (fixed-type brazing furnaces), 브레이징 구역 B next to it, the continuous-line area on the right
    zone('전기실', 4800, 42000, 12000, 49600);
    zone('브레이징 구역 A', 8000, 36800, 49000, 49600, 'front'); zone('브레이징 구역 B', 50000, 36800, 95000, 49600, 'front'); zone('연속 라인 구역', 95500, 36800, 132000, 49600);
    // right: four vacuum brazing furnaces, each with its support unit (the 진공 브레이징로 / 진공로 부대설비 objects of 설비 예시 3),
    // turned 90° in a column, and the vertical air tanks beside them
    zone('브레이징 구역 C', 133000, 18500, 151600, 49600, 'front');
    const BZ = builtins()['plant-brazing'].versions[1].nodes, part = nm => BZ.find(n => n.name === nm);
    const fur = part('진공 브레이징로'), aux = part('진공로 부대설비');
    [24000, 31500, 39000, 46500].forEach((y, i) => { for (const [n, x, label] of [[fur, 138000, `브레이징 C${i + 1}`], [aux, 143600, `브레이징 C${i + 1} 부대설비`]]) {
      const params = Object.assign({}, n.params, n === fur ? { ticket: true } : {}); delete params.tag; X('add_block', { type: 'model-part', name: label, position: [x, y, 0], yaw: 90, params }); } });
    [27750, 35250, 42750].forEach((y, i) => block('compressor', `에어 탱크 ${i + 1}`, 148000, y, 0, { variant: 'tank' }));
    // left: raw materials (by the receiving shutter) and incoming inspection
    zone('자재 보관', 400, 10500, 15000, 26500);
    zone('수입 검사', 400, 27000, 15000, 33500);
    // middle row: eight cells; 4 감마 검사 and 1 감마 조립 in theirs, the other assembly lines left empty
    /* 1-2 감마 조립 (user 2026-12-19): a second copy of 감마 조립 in the cell right of 1 (where 조립 라인 F was), same turn,
       running its own program. No conveyors (user 2026-12-19): 1 and 1-2 both hand their parts to 2 by AMR (the lift AMR that carries
       the carts), out of the front of the cells into the 1 m AMR lane before them (routes below). */
    const cells = [['4. 감마 검사', 18000, 30000, 'plant-inspection', 4], (D.egrline ? ['5. EGR 쿨러 모듈 라인', 30500, 39500, 'plant-egrline', 6] : ['조립 라인 A', 30500, 39500]), ['조립 라인 B', 40000, 46500], ['조립 라인 C', 47000, 54500],
      ['조립 라인 D', 55000, 63000], ['조립 라인 E', 67500, 79500], ['1. 감마 조립', 80000, 91000, ASM, 1], ['1-2. 감마 조립', 91500, 100400, ASM, 5]];
    // 5 EGR 쿨러 모듈 라인 (user 2026-12-21): in 조립 라인 A's area next to 4 감마 검사, turned along the cell like 4 (no flow to it yet)
    /* one naming rule for the floor and the tags (user 2026-12-19): each process machine is named like its area ("1. 감마 조립"), its
       tag code follows the process number (M01 … M04); objects tagged one by one are named by their area (브레이징 1–4 in 3,
       브레이징 C1–C4 in 구역 C) */
    /* everything between the processes moves on carts (user 2026-12-19: no conveyors, 1 → 2 → 3 → 4 all by 대차): 32 parts a cart,
       a lift AMR drives under the full cart and carries it (params.cartLoad on each machine a flow leaves; see 대차 운반 in
       js/sim-build.js) — two carts per flow: at each 감마 조립 line's end both wait there (one filling, one ready), on the other
       flows one fills at the source while the other is emptied at the next machine; eight in all */
    const CART_LOAD = 32;
    const ST = {}, station = (id, x, y, yaw, no, name, params) => { const m = X('place_machine', { ref: `local:${id}@1`, name, tagPrefix: `ST01.M${String(no).padStart(2, '0')}`, position: [x, y], yaw, ...(params ? { params } : {}) }); explode(e, m); if (no <= 4) ST[id] = m; return m; }; // ST = the process machines 1–4 (a copy keeps its own code)
    // the two 감마 조립 areas stop short of each other: the walkway between the lines runs there (ZX = the area's own x range)
    const ZX = B ? { '1. 감마 조립': [80000, 89900], '1-2. 감마 조립': [91600, 101900] } : { '1. 감마 조립': [80000, 89900], '1-2. 감마 조립': [91600, 100400] };
    for (const [name, x0, x1, ms, no] of cells) { zone(name, ...[(ZX[name] || [x0])[0], 16000, (ZX[name] || [0, x1])[1]], ms === ASM ? (B ? 31000 : 35000) : 33500, ms ? (B && ms === ASM ? 'front' : 'back') : null); // a 감마 조립 area takes in its carts behind it (B: the 자동 도포 area of its own cells follows)
      // turned along the cell: 4's inlet on the main aisle; 1 turned the other way round (user 2026-12-19: it stood reversed),
      // its outlet at the front of the cell
      /* the two 감마 조립 lines face each other (user 2026-12-19, as in the plant): 1 as it is, 1-2 built as its mirror image —
         robots on the outer sides, trays and work tables toward each other. The line ends at CF 검사 (user 2026-12-22):
         the worker takes each part from there round the line's end onto two carts standing side by side right behind it (cartAt / cartAt2: one filling, one waiting), inside the line's area; the lift AMR
         takes them from the main aisle just behind */
      // B: the area ends behind the marking booth (its own params), and the parts leave by the belt
      const AS = B ? { 1: { area_w: 15000, area_x: 1250 }, 5: { mirror: true, area_w: 15000, area_x: 1250 } } : { 1: { cartLoad: CART_LOAD, outAt: [85700, 32100], cartAt: [86200, 34100], cartAt2: [84800, 34100] },
        5: { cartLoad: CART_LOAD, mirror: true, outAt: [95300, 32100], cartAt: [95250, 34100], cartAt2: [96650, 34100] } };
      if (ms) station(ms, (x0 + x1) / 2, 24750, -90, no, name, ms === ASM ? AS[no] : undefined); }
    zone('재공 대기', 63500, 16000, 67000, 33500);
    /* right of the cells: 2 수동 페이스트 도포 (설비 예시 2) low in its area (the AMRs from 1 and 1-2 come up to its inlet from the lane in
       front of the cells); 3 브레이징 투입 (설비 예시 3) in the front right corner, inlet on the left.
       2 → 3 and 3 → 4 go by AMR on drawn routes that keep to the aisles: from 2 east to x 132.5 m, down to y 16.5 m (between 2
       and 3) and west to 3's inlet; from 3's outlet on the right up to y 16.5 m, west to x 132.5 m, up to the main aisle
       (y 34.5 m) and along it to 4's inlet at the far left */
    /* 예시 공정 B: the 자동 도포 cells, two at the end of each line on either side of its belt, bases toward the line. Behind each cell
       two carts side by side (params.cartSpots) with an aisle between them for the cell's 양팔 AMR, which loads both from there;
       the lift AMR comes to them from the main aisle. params.ngAt = the bin the 불량 go into, between the base and the belt. */
    const PCELL = [[81900, 1], [87000, -1], [94450, 1], [99550, -1]], CART_Y = 34600, CART_DX = 1300, SPOTS = [];
    if (B) { zone('2. 자동 도포 1 · 2', ZX['1. 감마 조립'][0], 31200, ZX['1. 감마 조립'][1], 35300, 'back'); zone('2. 자동 도포 3 · 4', ZX['1-2. 감마 조립'][0], 31200, ZX['1-2. 감마 조립'][1], 35300, 'back');
      PCELL.forEach(([x, side], i) => { const cx = x + PASTE_AMR[0], spots = [[cx - CART_DX, CART_Y], [cx + CART_DX, CART_Y]]; SPOTS.push(...spots);
        PCELL[i].id = station('plant-pastecell', x, 32300, 0, i ? 6 + i : 2, `2-${i + 1}. 자동 도포`, { area_d: 2600, area_y: 150, cartLoad: CART_LOAD, cartSpots: spots, ngAt: [x + side * 1770, 32100] }); }); }
    else { zone('2. 수동 페이스트 도포', 100500, 26000, 132000, 33300, 'back'); station('plant-paste', 116000, 29300, 0, 2, '2. 수동 페이스트 도포', { cartLoad: CART_LOAD }); }
    /* 공정 조건 (user 2026-12-20, the figures the simulation compares with): 조립 20 s a part; 수동 도포 30 s a part a person, two people
       at once (the number of people is an assumption); 자동 도포 90 s a cell (the target, user 2026-12-21; recorded 146 s), four cells; 검사 30 s a part.
       cycle_time stays the time a part for the 3D run, which moves single parts. */
    if (B) for (const c of PCELL) X('set_card', { id: c.id, card: { cycle_time: PASTE_CT, mode: 'piece' } });
    else X('set_card', { id: ST['plant-paste'], card: { cycle_time: 30, mode: 'manual', parallel: 2 } });
    for (const m of e.doc.machines.filter(x => /^1(-2)?\. 감마 조립$/.test(x.name))) X('set_card', { id: m.id, card: { cycle_time: 20 } });
    X('set_card', { id: ST['plant-inspection'], card: { cycle_time: 30, ...(opt.autoPaste ? { parallel: 2 } : {}) } });
    /* 예시 공정 B (2026-12-21, set to reach 2,800 a day): 4 감마 검사 two at once (30 s each). One makes at most 2,880 a day running
       24 h without a stop, and 2,800 good parts need about 2,860 checked. The 감마 조립 cells run their recorded program 1.6 times as
       fast (params.playRate, js/sim-build.js): at the speed it was recorded the two lines make about 1,970 a day, at 1.5 times
       about 2,880, 2,760 good after the 불량 at 2 and 4 */
    if (opt.autoPaste) for (const m of e.doc.machines.filter(x => /^1(-2)?\. 감마 조립$/.test(x.name))) X('set_param', { id: m.id, key: 'playRate', value: 1.6 });
    // no separate cart waiting area (user 2026-12-19): the carts wait at the end of each 감마 조립 line, two a line
    zone('3. 브레이징 투입', 113500, 6200, 151600, 15800, 'back'); station('plant-brazing', 131500, 11000, 0, 3, '3. 브레이징 투입', { cartLoad: CART_LOAD });
    // the brazing card holds one charge (5400 s); the line moves single parts, so the time a part is 5400 s / 320 parts a charge
    // (장입 수량 320 = 10 carts × 32, from the user's process figures)
    X('set_card', { id: ST['plant-brazing'], card: { cycle_time: Math.round(5400 / 320) } });
    // 공정 조건: a batch — 320 parts a charge (10 carts × 32), 8 h a charge, two furnaces in use (the user's process figures; the
    // station shows four, the number in use is a value to change)
    X('set_card', { id: ST['plant-brazing'], card: { parallel: 3 } }); // three in use (user 2026-12-21: two make 1,920 a day, short of 2,800)
    const FX = []; // the furnaces' x (left → right)
    // the four vacuum furnaces inside 3 브레이징 투입 wear their own name tags too (left → right)
    e.doc.blocks.filter(b => b.parent === ST['plant-brazing'] && b.name === '진공 브레이징로').sort((a, b) => a.transform.position[0] - b.transform.position[0])
      .forEach((b, i) => { X('rename', { id: b.id, name: `브레이징 ${i + 1}` }); X('set_param', { id: b.id, key: 'ticket', value: true });
        /* 투입 · 출하 (user 2026-12-19): in front of each furnace (on the aisle side) a cart spot for the carts going in and one for
           the carts coming out; the 지게차 AMR loads the furnace from 투입 and sets the brazed parts down on 출하 */
        const fx = b.transform.position[0]; FX.push(fx);
      });
    /* 진공로 투입 · 출하 (user 2026-12-21): on 투입 N a jig on its stand (inner side) and the cart beside it (outer side): the parts
       are stacked onto the jig, 32 × 10 layers = 320; the 지게차 AMR takes the full jig into furnace N through its door and later
       out onto the jig on 출하 N, from where the parts go onto a cart just outside 출하 N (the forklift's way to the door keeps
       the inner side of 출하 free). The lift AMR sets the carts from 2 down on 투입 1 · 2 · 4 (the three furnaces in use) and takes
       the carts from 출하 1 · 2 · 4 to 4. The simulation lays the jigs out from the furnaces (js/sim-build.js, 진공로 투입). */
    // which three (user 2026-12-21: three in use): 1, 2 and 4 — in front of 3 the 지게차 backing out with a 2 m jig would run into
    // 브레이징 C1 behind it (구역 C starts at y 20.9 m there)
    /* 예시 공정 B (2026-12-21, set to reach 2,800 a day): all four furnaces. Three make at most 2,880 a day with no time to load and
       unload, about 2,830 in the run, and 2,780 after the 2 % 불량 at 4: short of 2,800. The way in for the lift AMRs, the
       적층 입고 대기 and the 지게차's waiting place move left of furnace 1 to leave the front of furnace 4 free */
    const FUR_USE = opt.autoPaste ? [0, 1, 2, 3] : [0, 1, 2]; X('set_param', { id: ST['plant-brazing'], key: 'furnaces', value: FUR_USE }); // A: 1 · 2 · 3 (user 2026-12-21)
    if (opt.autoPaste) X('set_card', { id: ST['plant-brazing'], card: { parallel: 4 } });
    /* 진공로 앞 구역 (user 2026-12-21), all lying along the way into the furnace, left to right in front of furnace N: 적층 입고 N (the
       cart the lift AMR sets down), 적층대 N (the jig being stacked: 320 parts in 90 min, its count on it), the way in for the 지게차
       AMR, 냉각대 N (the jig out of the furnace cools there, 60 min), 냉각품 출하 N (the cooled parts go onto a cart there, which the
       lift AMR takes to 4). Two jigs a furnace: one is stacked while the other is in the furnace. Carts from 2 that find no free
       적층 입고 wait in 적층 입고 대기 (in front of the unused furnace 4). Offsets in the furnace's frame (js/sim-build.js FUR). */
    const BY = 16750, inUse = FUR_USE.map(i => FX[i]), IN_CART = -3035, OUT_CART = 3965, JIG_IN = -1385, JIG_OUT = 2315;
    inUse.forEach((x, n) => { const i = FUR_USE[n] + 1;
      for (const [name, cx, w, h] of [[`적층 입고 ${i}`, x + IN_CART, 1300, 1600], [`적층대 ${i}`, x + JIG_IN, 1900, 2400], [`냉각대 ${i}`, x + JIG_OUT, 1900, 2400], [`냉각품 출하 ${i}`, x + OUT_CART, 1300, 1600]]) {
        const id = zone(name, cx - w / 2, BY - h / 2, cx + w / 2, BY + h / 2, 'back'); X('set_param', { id, key: 'labelStyle', value: 'floor' }); } });
    // 적층 입고 대기: A in front of the unused furnace 4 (six carts); B left of 투입 1, between the walkway up to 2 and 적층 입고 1 (four)
    const BUF = opt.autoPaste ? [0, 1, 2, 3].map(j => [107700 + j * 1450, BY]) : [0, 1, 2, 3, 4, 5].map(j => [141600 + j * 1450, BY]);
    { const [x0, x1] = opt.autoPaste ? [106950, 112800] : [140800, 149700]; const id = zone('적층 입고 대기', x0, BY - 800, x1, BY + 800, 'back'); X('set_param', { id, key: 'labelStyle', value: 'floor' }); }
    X('set_param', { id: ST['plant-brazing'], key: 'cartBuffer', value: BUF });
    X('set_param', { id: ST['plant-brazing'], key: 'stackTime', value: 5400 }); // 적층 90 min a charge (user 2026-12-21)
    X('set_param', { id: ST['plant-brazing'], key: 'coolTime', value: 3600 }); // 냉각 60 min (assumed, user to confirm)
    // 냉각품 대차 싣기 (B, assumed 2026-12-21, by hand like 적층): the 320 cooled parts go onto the carts in 60 min
    if (opt.autoPaste) X('set_param', { id: ST['plant-brazing'], key: 'unloadTime', value: 3600 });
    /* 예시 공정 B: two jigs are stacked at once (two people). With one, each cart waits for the one before to be emptied and taken
       away, and the stacking gets about 96 parts an hour from 2 */
    if (opt.autoPaste) X('set_param', { id: ST['plant-brazing'], key: 'stackers', value: 2 });
    X('set_param', { id: ST['plant-brazing'], key: 'cartDrop', value: inUse.map(x => [x + IN_CART, BY]) });
    X('set_param', { id: ST['plant-brazing'], key: 'cartSpots', value: inUse.map(x => [x + OUT_CART, BY]) });
    // two kinds of AMR (user 2026-12-19): the lift AMR under the carts (the cart flows), and a 지게차 AMR (fork) at the furnaces,
    // waiting left of 투입 1 facing the furnaces
    X('add_mover', { kind: 'forklift', name: '지게차 AMR', position: opt.autoPaste ? [109300, 20950] : [111000, 15500], yaw: -90, params: { variant: 'amr' } });
    const route = (name, points, spur) => { const id = X('add_path', { kind: 'amr', name, points, oneway: false }); if (spur) X('set_param', { id, key: 'patrol', value: false }); return id; };
    if (B) { // one way round between the main aisle and the furnaces: down x 104 m with the full carts, up x 132.5 m
      route('AMR 본선 통로', [[24000, 36000], [104000, 36000], [132500, 36000]]); route('AMR 브레이징 앞 통로', [[151000, 18200], [132500, 18200], [112500, 18200], [104000, 18200]]); }
    else { route('AMR 본선 통로', [[24000, 36000], [85500, 36000], [95500, 36000], [101000, 36000], [132500, 36000]]); // y 36 m: behind the carts at the 감마 조립 ends
      route('AMR 브레이징 앞 통로', [[150500, 11000], [150500, 18200], [132500, 18200], [112500, 18200], [112500, 11000]]); }
    // a spur from the aisle in front of the furnaces onto each 투입 · 출하 spot (the AMR drives under the cart there)
    inUse.forEach((x, n) => { const i = FUR_USE[n] + 1; route(`AMR 적층 입고 ${i}`, [[x + IN_CART, 18200], [x + IN_CART, BY]], true); route(`AMR 냉각품 출하 ${i}`, [[x + OUT_CART, 18200], [x + OUT_CART, BY]], true); });
    BUF.forEach(([x, y], j) => route(`AMR 적층 입고 대기 ${j + 1}`, [[x, 18200], [x, y]], true));
    if (B) {
      for (const [name, a, b] of [['AMR 도포 → 브레이징 통로', [104000, 36000], [104000, 18200]], ['AMR 오른쪽 세로 통로', [132500, 18200], [132500, 36000]]]) X('set_param', { id: X('add_path', { kind: 'amr', name, points: [a, b], oneway: true }), key: 'patrol', value: false });
      SPOTS.forEach(([x, y], i) => route(`AMR 도포 대차 ${i + 1}`, [[x, 36000], [x, y]], true));
    } else {
      route('AMR 오른쪽 세로 통로', [[132500, 36000], [132500, 29300], [132500, 18200]]); route('AMR 도포 배출', [[Math.round(116000 + PX), 29300], [132500, 29300]]);
      // 1 → 2 and 1-2 → 2: from the carts behind the line's end onto the main aisle, east to x 101 m and down to 2's inlet
      route('AMR 도포 투입', [[101000, 36000], [101000, 29300], [Math.round(116000 - PX), 29300]]); }
    /* AMR 스테이션 (user 2026-12-21): below the walkway in front of 2, off the aisle before the furnaces; the lift AMRs wait
       there between jobs, one slot each (params.amrSlots, read by the simulation) */
    const AS = [112500, 115000, 117500, 120000].map(x => [x, 22800]); // y 22.8 m: clear of the 지게차 AMR turning in front of 투입 1 · 출하 1
    const asz = zone('AMR 스테이션', 111000, 19500, 121500, 23500, 'back'); X('set_param', { id: asz, key: 'labelStyle', value: 'floor' }); X('set_param', { id: asz, key: 'amrSlots', value: AS });
    // a lane along the station with a spur onto each slot, so an AMR leaving its slot passes no other AMR parked on theirs
    route('AMR 스테이션', [[112500, 18200], [112500, 19800], [120000, 19800]], true); AS.forEach(([x, y], i) => route(`AMR 스테이션 ${i + 1}`, [[x, 19800], [x, y]], true));
    const lines = e.doc.machines.filter(x => /^1(-2)?\. 감마 조립$/.test(x.name)), flow = (a, b, via, ratio = 1) => X('connect_flow', { from: `${a}.outlet`, to: `${b}.inlet`, via, ratio });
    if (B) { lines.forEach((m, i) => { for (const c of PCELL.slice(2 * i, 2 * i + 2)) flow(m.id, c.id, 'conveyor', 0.5); }); for (const c of PCELL) flow(c.id, ST['plant-brazing'], 'amr'); }
    else { for (const m of lines) flow(m.id, ST['plant-paste'], 'amr'); flow(ST['plant-paste'], ST['plant-brazing'], 'amr'); }
    flow(ST['plant-brazing'], ST['plant-inspection'], 'amr');
    /* 건물 구조 (user 2026-12-21): only the outer walls, the lobby annex and the shutters in the outer walls. The walls and shutters
       inside the floor (office rooms, the halls behind the main aisle, the left wing, the stair room, the goods lift) were taken out */
    // 보행로: a 2.4 m walkway painted between the office row and the cells (the room doors open onto it), from the raw-material
    // area on the left to the lobby; a green floor with pedestrian marks (통로선 with 통로 표기 = 보행로)
    const WALK = [15500, 106750, 13300, 2400];
    /* 설비 사이 보행로 (user 2026-12-20): the front walkway alone left no marked way to the machines. Branches off it, each in
       floor that is free of machines, carts and AMR routes (none crosses a route):
       · left, between 자재 보관 and 4 감마 검사 (x 16.5 m), up to the main aisle;
       · between the two 감마 조립 lines (x 90.75 m), where their work tables face each other;
       · from the lobby side (x 106 m) up to the front of 2 도포, then along its front (y 25 m). */
    const walk = (name, a, b, width) => { const up = a[0] === b[0], id = X('add_marking', { kind: 'aisle', name, polyline: [a, b], params: { variant: 'aisle', style: 'walk', length: Math.hypot(b[0] - a[0], b[1] - a[1]), width } }); if (up) X('move', { id, yaw: 90 }); };
    const WY = WALK[2] + WALK[3] / 2; // the front walkway's far edge: the branches start there
    walk('보행로 (자재 · 검사 사이)', [16500, WY], [16500, 35000], 1500);
    walk('보행로 (감마 조립 라인 사이)', [90750, WY], [90750, B ? 35300 : 33300], 1200);
    if (!B) walk('보행로 (로비 · 도포)', [106000, WY], [106000, 25750], 1500);
    if (!B) walk('보행로 (도포 앞)', [106750, 25000], [131500, 25000], 1500);
    X('add_marking', { kind: 'aisle', name: '보행로 (사무동 앞)', polyline: [[WALK[0], WALK[2]], [WALK[1], WALK[2]]], params: { variant: 'aisle', style: 'walk', label: '보행로', length: WALK[1] - WALK[0], width: WALK[3] } });
    return e.doc;
  }
  /** 예시 공정 B (user 2026-12-20): 예시 공정 A with the manual paste station replaced by the automatic paste cells. */
  const exampleB = () => defaultFactory({ autoPaste: true });
  /** 구성안 C (user 2026-12-23): one compact cell, only the machines the work goes through: 조립 → 도포 → 브레이징 → 검사. One 감마 조립 line with its
      two 자동 도포 cells at the end, two vacuum furnaces facing it across one aisle, and 검사 beside the line, its inlet on the same
      aisle. No other machine, area, wall or walkway. Same machines, cards and rules as 예시 공정 B. */
  function compactCell() {
    const { schema: S, core: C } = window.OneTwin, W = 21500, H = 40500, CART_LOAD = 32;
    const e = new C.Editor('factory', S.Factory.parse({ schema: S.FACTORY_SCHEMA, meta: { id: S.uuidv7(), name: '구성안 C · 조립 → 도포 → 브레이징 → 검사', levels: [{ id: 'L1', name: '1F', height: 8000 }] },
      building: { slabs: [{ id: S.uuidv7(), polygon: [[0, 0], [W, 0], [W, H], [0, H]] }] } }));
    const X = (...a) => e.exec(...a), set = (id, o) => { for (const [key, value] of Object.entries(o)) X('set_param', { id, key, value }); };
    const zone = (name, x0, y0, x1, y1, side, floor) => { const id = X('add_marking', { kind: 'zone', name, polygon: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], params: { variant: 'zone', length: x1 - x0, width: y1 - y0, line: 'yellow', ...(side ? { label: name, labelSide: side } : {}) } }); if (floor) set(id, { labelStyle: 'floor' }); return id; };
    const station = (id, x, y, yaw, no, name, params = {}) => { const m = X('place_machine', { ref: `local:${id}@1`, name, tagPrefix: `ST01.M${String(no).padStart(2, '0')}`, position: [x, y], yaw, params }); explode(e, m); return m; };
    const AISLE = 23000, CART_Y = 21600, LX = 6500; // the lift AMR's aisle; the paste cells' carts; the line's middle
    // 1 조립, 2 도포: as in 예시 공정 B, line 1
    zone('1. 조립', 1000, 3000, 10900, 18000, 'front'); zone('2. 도포', 1000, 18200, 10900, 22300, 'back');
    const asm = station('plant-assembly-mark', LX, 11750, -90, 1, '1. 조립', { area_w: 15000, area_x: 1250 }); X('set_card', { id: asm, card: { cycle_time: 20 } }); set(asm, { playRate: 1.6 });
    const paste = [[2900, 1], [8000, -1]].map(([x, side], i) => { const cx = x + PASTE_AMR[0], m = station('plant-pastecell', x, 19300, 0, i ? 5 : 2, `2-${i + 1}. 도포`, { area_d: 2600, area_y: 150, cartLoad: CART_LOAD, cartSpots: [[cx - 1300, CART_Y], [cx + 1300, CART_Y]], ngAt: [x + side * 1770, 19100] });
      X('set_card', { id: m, card: { cycle_time: PASTE_CT, mode: 'piece' } }); return m; });
    // 4 검사: beside the line, its inlet toward the aisle
    zone('4. 검사', 11400, 800, 17000, 20500, 'front'); const IC = [14200, 15600].map(x => [x, CART_Y]), insp = station('plant-inspection', 14200, 11750, -90, 4, '4. 검사', { cartDrop: IC }); X('set_card', { id: insp, card: { cycle_time: 30 } });
    /* 3 브레이징: the first two furnaces of 브레이징 투입 with their support units, doors toward the aisle. Spots in the furnace's frame (js/sim-build.js FUR) */
    const FY = 35700, FX = [6200, 16100], BY = FY - 6201; zone('3. 브레이징', 300, 30900, 21000, 40000, 'back');
    const braz = station('plant-brazing', (FX[0] + FX[1]) / 2, FY, 180, 3, '3. 브레이징', { cartLoad: CART_LOAD, area_w: 20700, area_d: 9100, area_x: 500, area_y: 250 });
    const own = e.doc.blocks.filter(b => b.parent === braz), node = n => own.find(b => b.params.node === n);
    for (const b of own) if (!['P_furnace_1', 'P_furnace_2', 'P_vacuum_side_object', 'P_vacuum_side_object_2'].includes(b.params.node)) X('delete', { id: b.id });
    const at = (n, x, y) => X('move', { id: node(n).id, position: [x, y, node(n).transform.position[2]] });
    FX.forEach((x, i) => { const f = node(`P_furnace_${i + 1}`); at(`P_furnace_${i + 1}`, x, FY); X('rename', { id: f.id, name: `브레이징 ${i + 1}` }); set(f.id, { ticket: true }); });
    at('P_vacuum_side_object', FX[1] - 4517, FY - 3087); at('P_vacuum_side_object_2', FX[1] - 4526, FY + 1820);
    X('set_card', { id: braz, card: { cycle_time: Math.round(5400 / 320), parallel: 2 } });
    for (const [i, x] of FX.entries()) for (const [name, dx, w, h] of [['적층 입고', 3035, 1300, 1600], ['적층대', 1385, 1900, 2400], ['냉각대', -2315, 1900, 2400], ['냉각품 출하', -3965, 1300, 1600]]) zone(`${name} ${i + 1}`, x + dx - w / 2, BY - h / 2, x + dx + w / 2, BY + h / 2, 'front', true);
    set(braz, { furnaces: [0, 1], cartBuffer: [], stackTime: 5400, coolTime: 3600, unloadTime: 3600, stackers: 1, ngAt: false, cartDrop: FX.map(x => [x + 3035, BY]), cartSpots: FX.map(x => [x - 3965, BY]) });
    X('add_mover', { kind: 'forklift', name: '지게차 AMR', position: [10600, 25300], yaw: 90, params: { variant: 'amr' } });
    // lift AMR: the aisle between the line and the furnaces, a lane along the furnaces' carts, one way round between the two
    const route = (name, points, oneway = false, spur = true) => { const id = X('add_path', { kind: 'amr', name, points, oneway }); if (spur) set(id, { patrol: false }); };
    const FA = BY - 1450, L = 1100, R = 20500;
    route('AMR 통로', [[L, AISLE], [R, AISLE]]); route('AMR 브레이징 앞 통로', [[R, FA], [L, FA]]); route('AMR 왼쪽 통로', [[L, AISLE], [L, FA]], true); route('AMR 오른쪽 통로', [[R, FA], [R, AISLE]], true);
    paste.forEach((id, i) => e.doc.machines.find(m => m.id === id).params.cartSpots.forEach(([x, y], j) => route(`AMR 도포 대차 ${2 * i + j + 1}`, [[x, AISLE], [x, y]])));
    FX.forEach((x, i) => { route(`AMR 적층 입고 ${i + 1}`, [[x + 3035, FA], [x + 3035, BY]]); route(`AMR 냉각품 출하 ${i + 1}`, [[x - 3965, FA], [x - 3965, BY]]); });
    IC.forEach(([x, y], i) => route(`AMR 검사 대차 ${i + 1}`, [[x, AISLE], [x, y]])); // without a lane of their own the AMR would drive over the waiting spots, where the other AMR stands
    const AS = [18300, 19900].map(x => [x, 20800]); set(zone('AMR 대기', 17400, 19900, 20800, 21700, 'front', true), { amrSlots: AS }); AS.forEach(([x, y], i) => route(`AMR 대기 ${i + 1}`, [[x, AISLE], [x, y]]));
    for (const m of paste) { X('connect_flow', { from: `${asm}.outlet`, to: `${m}.inlet`, via: 'conveyor', ratio: 0.5 }); X('connect_flow', { from: `${m}.outlet`, to: `${braz}.inlet`, via: 'amr', ratio: 1 }); }
    X('connect_flow', { from: `${braz}.outlet`, to: `${insp}.inlet`, via: 'amr', ratio: 1 });
    return e.doc;
  }
  /** A placed cell → its objects as factory blocks of their own (모델 객체, params.cell = the cell), the cell keeps its card,
      ports and flows (params.exploded). Works on any placed machine made of 모델 객체 blocks; returns the new block ids. */
  function explode(e, machineId, lib = withPlant(JSON.parse(localStorage.getItem('one.build.machines') || '{}'))) {
    const m = e.doc.machines.find(x => x.id === machineId), r = m && /^local:([^@]+)@(\d+)/.exec(m.ref); if (!r) return [];
    const ent = lib[r[1]], doc = ent && (ent.versions[r[2]] || ent.versions[Object.keys(ent.versions).pop()]); if (!doc) return [];
    const t = m.transform, yaw = t.rotation[2] || 0, a = yaw * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a), out = [], mir = !!m.params?.mirror;
    for (const n of doc.nodes) { const belt = n.blockType === 'belt-conveyor'; if (n.blockType !== 'model-part' && !belt) continue; const q = n.transform.position, qy = mir ? -q[1] : q[1]; // a mirrored cell: its objects mirrored across its X axis
      const params = belt ? { variant: 'belt', length: n.params.length, w: n.params.w, h: n.params.h, cell: machineId } : Object.assign({}, n.params, { cell: machineId }, mir && n.params.kind !== 'robot' ? { mirror: true } : {}); // robots keep their hand (near symmetric) delete params.tag;
      out.push(e.exec('add_block', { type: belt ? 'conveyor' : 'model-part', name: n.name, parent: machineId, position: [t.position[0] + q[0] * c - qy * sn, t.position[1] + q[0] * sn + qy * c, (t.position[2] || 0) + q[2]], yaw: yaw + (mir ? -1 : 1) * (n.transform.rotation[2] || 0), params })); }
    e.exec('set_param', { id: machineId, key: 'exploded', value: true });
    return out;
  }
  /** 기준 설비 부품: one entry per distinct object label of each station (a representative node), for the Machine Builder palette. */
  function partsCatalog() { const out = []; for (const st of STATIONS) { if (st.variant) continue; const seen = new Set();
    D[st.src].parts.forEach(([node, label, kind, size, pos], i) => { const key = label.replace(/^OP\d+ /, ''); if (seen.has(key)) return; seen.add(key);
      const k = kind === 'robot' || kind === 'rotary' ? kind : 'static'; out.push({ key: `${st.src}:${i}`, src: st.src, node, kind: k, name: key, station: st.name, size, cls: window.OneTwin.core.classify(label, k, pos[2]).cls }); }); }
    out.unshift({ key: 'product:0', src: 'product', node: PRODUCT[0], kind: 'static', name: '제품 (낱개)', station: '작업 대상', size: PRODUCT[3], cls: 'work' });
    return out; }
  const splittable = doc => !!doc && doc.nodes.length > 0 && doc.nodes.every(n => ['model-part', 'operator', 'product-cart', 'belt-conveyor'].includes(n.blockType)); // a 작업자 and the line's own cart stay with the machine (no factory blocks)
  window.OnePlant = { STATIONS, withPlant, builtins, defaultFactory, exampleA: () => defaultFactory(), exampleB, exampleC: compactCell, explode, splittable, partsCatalog, size: src => D[src].size };
})();
