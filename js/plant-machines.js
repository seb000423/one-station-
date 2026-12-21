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
  // the work piece (작업 대상): one product taken out of the inspection cell's finished-goods tray (tools/plant-assets, 21 on a tray),
  // its own GLB so it can be set on trays and jigs one by one, picked by robots and carried by conveyors
  D.product = { size: [404, 240, 163], parts: [['P_product', '제품', 'static', [404, 240, 163], [0, 0, 0]]] };
  const PRODUCT = D.product.parts[0], TRAY_GRID = (() => { const out = []; for (const dx of [-505, 0, 505]) for (const dy of [813, 543, 270, -3, -274, -550, -814]) out.push([dx, dy]); return out; })();
  /** No products are set out in advance (user 2026-11-04): products enter the line and travel through the process. The
      조립 셀 is fed from its tray P34 (P_C6_Tray_3): one product on each of its three rows (params.feed). */
  function products(src) { return src === 'assembly' ? [863, 1111, 1359].map(y => [PRODUCT[0], '제품', 'static', PRODUCT[3], [7491, y, 1501], 'product', { feed: true, stage0: 0 }]) : []; }
  /** what some parts of the 조립 셀 do in 동작 시험: P25 dispenser (도포: the pump and needle come down), P26 conveyor rail
      (carries a work to its front end), P27 / P23 inspection and P24 laser marking (timed jobs started by the switch),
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
     작업자 2: bin → P21 (RB2 welds) and the next → P19; each done → P23 final inspection → P24 laser marking → finished
     parts on the front-left table. Walks keep to the floor: the aisle in front of the side tables is y 3800, the way to
     P24 runs down x −5400. */
  /* where the product sits in each jig: the products that came built into the partner's jig model (taken out of the mesh),
     their box centre / bottom in the cell frame — a work let go near it settles exactly there */
  const NEST = { assembly: { P_JIG01: [-2439, 1619, 1616], P_JIG01_2: [1196, 1619, 1616], P_JIG02: [-935, 1619, 1616], P_JIG02_2: [2695, 1619, 1616], P_Moho_dis_Solo: [5490, -1713, 1494], P_t04_FCT01: [5375, 1500, 1522], P_Object192: [-7350, 200, 1468] } }; // P24: between its two blue locators
  function assemblyRun(ids) { const pt = (id, name, tcp) => ({ id, name, j: [], tcp }), J = (point, speed = 50) => ({ op: 'MOVJ', point, speed }), Lm = (point, speed = 300) => ({ op: 'MOVL', point, speed });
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
    const wk2 = { node: ids.wk2, name: '적재함 → P21 / P19 → P23 검사 → P24 각인', points: [pt('W0', '적재함 옆', [-400, 2800, 0]), pt('B1', '초록 적재함 1', [250, 2600, 1495]), pt('B2', '초록 적재함 2', [250, 3000, 1495]), ...jig('P21', -935), ...jig('P19', -2439),
        pt('KA', '뒤 통로 (카트 오른쪽)', [-2900, 3800, 0]), pt('KB', '뒤 통로 (카트 왼쪽)', [-4000, 3800, 0]), pt('ES', 'P23 앞', [-4290, 2300, 0]), pt('E', 'P23 볼트 체결', [-4290, 1539, 1680]), pt('K1', '왼쪽 통로', [-5400, 2300, 0]), pt('K2', '왼쪽 통로 안', [-5400, 300, 0]),
        pt('MS', 'P24 앞', [-6140, 200, 0]), pt('M', 'P24 파란 지그 (레이저 각인)', [-7350, 200, 1644]), pt('PS', '적재 파렛트 앞', [-5600, -350, 0]), pt('O1', '파렛트 1', [-5850, -950, 320]), pt('O2', '파렛트 2', [-5350, -950, 320])],
      lines: [] };
    // the cart between P19 and P23 (x −3700…−3200) is walked round by the back aisle (KA → KB); P24's blue jig, then the pallet beside it
    const finish = (P, O, from) => [WAIT(`${P}_FIN`, true), ...from, J(`${P}S`), Lm(P), G(true), SET(`${P}_CLAMP`, false), J(`${P}B`), J('KA'), J('KB'), J('ES'), Lm('E'), G(false), SET('P23_START', true), WAIT('P23_DONE', true), SET('P23_START', false), Lm('E'), G(true),
      J('K1'), J('K2'), J('MS'), Lm('M'), G(false), SET('P24_START', true), WAIT('P24_DONE', true), SET('P24_START', false), Lm('M'), G(true), J('PS'), Lm(O), G(false), J('K2')];
    wk2.lines.push(WAIT('WK1_PASS', true), Lm('B1'), G(true), SET('WK1_PASS', false), J('P21S'), Lm('P21'), G(false), J('P21B'), SET('P21_CLAMP', true),
      J('W0'), WAIT('WK1_PASS', true), Lm('B2'), G(true), SET('WK1_PASS', false), J('P19S'), Lm('P19'), G(false), J('P19B'), SET('P19_CLAMP', true),
      ...finish('P21', 'O1', []), ...finish('P19', 'O2', [J('K1'), J('KB'), J('KA')]), J('K1'));
    const all = ['RB1', 'RB2', 'RB3', 'WK1', 'WK2'];
    const seq = [{ id: 's1', name: '공정 시작 · RB3 트레이 투입, 작업자 1·2, 용접 로봇 대기', wait: [], set: all.map(t => ({ tag: `${t}_START`, value: true })) },
      { id: 's2', name: '제품 2개 각인 끝 · 적재 파렛트', wait: [{ tag: 'WK2_DONE', op: '==', value: true }], set: all.map(t => ({ tag: `${t}_START`, value: false })), delay: 0.5 },
      { id: 's3', name: '한 바퀴 끝 · ↺ 워크 다시 투입 후 다시 자동 운전', wait: [{ tag: 'WK2_START', op: '==', value: true }], set: [] }];
    return { programs: [rb3, rb1, rb2, wk1, wk2], steps: seq }; }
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
  ];
  const CODE = { robot: 'RB', rotary: 'RT', mech: 'P', static: 'P' };
  let built = null;
  function machineDoc(S, st) {
    const d = D[st.src], n = {}, nodes = [], io = [], joints = [];
    d.parts.filter(p => !SKIP.has(p[0])).concat(products(st.src)).forEach(([node, label, kind, size, pos, src, extra], i) => {
      const k = kind === 'robot' || kind === 'rotary' ? kind : 'static', code = CODE[k], tag = code + (n[code] = (n[code] || 0) + 1);
      const params = { tag, src: src || st.src, node, kind: k, cls: window.OneTwin.core.classify(label, k, pos[2]).cls, w0: size[0], d0: size[1], h0: size[2], w: size[0], d: size[1], h: size[2], ...(k === 'static' ? {} : { cycle: k === 'robot' ? 6 : 4 }), ...(PART_RUN[st.src]?.[node] || {}), ...(extra || {}) };
      const nest = NEST[st.src]?.[node]; if (nest) params.nest = nest.map((v, k) => Math.round(v - pos[k])); // the product's seat, from the part
      nodes.push({ id: `${st.src}-${String(i + 1).padStart(3, '0')}`, type: 'block', blockType: 'model-part', name: label, params, transform: { position: pos, rotation: [0, 0, 0] }, parent: null });
      io.push(...L.BLOCKS['model-part'].io(tag, params)); joints.push(...L.BLOCKS['model-part'].joints(tag, params).map(j => ({ ...j, node: nodes[nodes.length - 1].id })));
    });
    // 결합 (설계 구조 규칙 R3): what sits on or hangs on a part is joined to it, so it moves and rises with it
    const C = window.OneTwin.core, mounts = C.findMounts(nodes.map(x => ({ id: x.id, name: x.name, kind: x.params.kind, cls: x.params.cls, size: [x.params.w, x.params.d, x.params.h], pos: x.transform.position })));
    for (const x of nodes) { const m = mounts.get(x.id); if (m && m.host) x.parent = m.host; }
    let run = null;
    if (st.src === 'assembly') { const byNode = nm => nodes.find(x => x.params.node === nm)?.id;
      for (const [tag, pos, yaw] of [['WK1', [6237, 2500, 0], -90], ['WK2', [-400, 2800, 0], 0]]) { nodes.push({ id: `assembly-${tag.toLowerCase()}`, type: 'block', blockType: 'operator', name: tag === 'WK1' ? '작업자 1' : '작업자 2', params: { tag, h: 1750 }, transform: { position: pos, rotation: [0, 0, yaw] }, parent: null }); io.push(...L.BLOCKS.operator.io(tag, { h: 1750 })); }
      nodes.push({ id: 'assembly-pallet', type: 'block', blockType: 'wood-pallet', name: '적재 파렛트', params: { tag: 'WP1', w: 1200, d: 1000, h: 144 }, transform: { position: [-5600, -1100, 0], rotation: [0, 0, 0] }, parent: null });
      run = assemblyRun({ wk1: 'assembly-wk1', wk2: 'assembly-wk2', rb1: byNode('P_OTC_fd_v8'), rb2: byNode('P_OTC_fd_v8_2'), rb3: byNode('P_Fanuc_M_20IA') }); }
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
  /* opt.autoPaste (예시 공정 B, user 2026-12-20): the same floor, 2 수동 페이스트 도포 replaced by 2 자동 페이스트 도포 — the paste cell
     designed in the robot simulator (four cells in two rows of two, no operator). It stands on the manual station's spot;
     the AMR routes end at its own ports (the station is shorter), the flows are the same as in A so the two compare like for like. */
  function defaultFactory(opt = {}) {
    const { schema: S, core: C } = window.OneTwin, W = 152000, Y0 = 6000, Y1 = 50000;
    const PASTE = opt.autoPaste ? { id: 'plant-autopaste', name: '2. 자동 페이스트 도포', ct: 37 } : { id: 'plant-paste', name: '2. 수동 페이스트 도포', ct: 30 };
    const PX = D[opt.autoPaste ? 'autopaste' : 'paste'].size[0] / 2 + 1067; // from the paste station's centre (x 116 m) to where the AMR stops at its inlet / outlet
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
    const cells = [['4. 감마 검사', 18000, 30000, 'plant-inspection', 4], ['조립 라인 A', 30500, 39500], ['조립 라인 B', 40000, 46500], ['조립 라인 C', 47000, 54500],
      ['조립 라인 D', 55000, 63000], ['조립 라인 E', 67500, 79500], ['1. 감마 조립', 80000, 91000, 'plant-assembly', 1], ['1-2. 감마 조립', 91500, 100400, 'plant-assembly', 5]];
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
    const ZX = { '1. 감마 조립': [80000, 89900], '1-2. 감마 조립': [91600, 100400] };
    for (const [name, x0, x1, ms, no] of cells) { zone(name, ...[(ZX[name] || [x0])[0], 16000, (ZX[name] || [0, x1])[1]], ms === 'plant-assembly' ? 35000 : 33500, ms ? 'back' : null); // a 감마 조립 area takes in its carts behind it
      // turned along the cell: 4's inlet on the main aisle; 1 turned the other way round (user 2026-12-19: it stood reversed),
      // its outlet at the front of the cell
      /* the two 감마 조립 lines face each other (user 2026-12-19, as in the plant): 1 as it is, 1-2 built as its mirror image —
         robots on the outer sides, trays and work tables toward each other. The line ends at its back (the glass booth of the
         final inspection and laser marking, user 2026-12-19): finished parts leave there (params.outAt) onto two carts standing
         side by side right behind it (cartAt / cartAt2: one filling, one waiting), inside the line's area; the lift AMR
         takes them from the main aisle just behind */
      const AS = { 1: { cartLoad: CART_LOAD, outAt: [85700, 32100], cartAt: [84800, 34100], cartAt2: [86200, 34100] },
        5: { cartLoad: CART_LOAD, mirror: true, outAt: [95300, 32100], cartAt: [94800, 34100], cartAt2: [96200, 34100] } };
      if (ms) station(ms, (x0 + x1) / 2, 24750, -90, no, name, ms === 'plant-assembly' ? AS[no] : undefined); }
    zone('재공 대기', 63500, 16000, 67000, 33500);
    /* right of the cells: 2 수동 페이스트 도포 (설비 예시 2) low in its area (the AMRs from 1 and 1-2 come up to its inlet from the lane in
       front of the cells); 3 브레이징 투입 (설비 예시 3) in the front right corner, inlet on the left.
       2 → 3 and 3 → 4 go by AMR on drawn routes that keep to the aisles: from 2 east to x 132.5 m, down to y 16.5 m (between 2
       and 3) and west to 3's inlet; from 3's outlet on the right up to y 16.5 m, west to x 132.5 m, up to the main aisle
       (y 34.5 m) and along it to 4's inlet at the far left */
    /* 예시 공정 B (user 2026-12-21): the four 자동 도포 cells in one row along the area, bases toward the front walkway; behind each
       cell its 투입 and 배출 cart spots (floor zones, as at the furnaces), and behind those an AMR lane (y 31.5 m) with a spur to
       every spot. The lift AMRs from 1 / 1-2 set full carts down on 투입 1–4 and take full carts from 배출 1–4 to 3; each cell's
       양팔 AMR moves the parts between its two carts and the cell (params.lanes, read by the simulation). */
    const PY = 28300, PC = PASTE_ROW.x.map(x => 116250 + x), SPOT_Y = 29600, LANE_Y = 31500, SPARE_Y = 33400;
    const pasteAt = opt.autoPaste ? { cartLoad: CART_LOAD, cartDrop: PC.map(x => [x - 1600, SPOT_Y]), cartSpots: PC.map(x => [x + 1600, SPOT_Y]),
      cartSpare: PC.map(x => [x + 1600, SPARE_Y]), lanes: PC.map(x => ({ pts: [[x - 1600, SPOT_Y, 1900], [x - 140, PY - 534 + 400, 1300], [x - 649, PY - 1550, 1000], [x + 525, PY - 1650, 1000], [x + 460, PY - 534 + 400, 1300], [x + 1600, SPOT_Y, 1900]] })) } : { cartLoad: CART_LOAD };
    zone(PASTE.name, 100500, 26000, 132000, opt.autoPaste ? 34500 : 33300, 'back'); /* B: up to y 34.5 m, its 빈 대차 대기 inside */ station(PASTE.id, opt.autoPaste ? 116250 : 116000, opt.autoPaste ? PY : 29300, 0, 2, PASTE.name, pasteAt);
    /* 빈 대차 대기 N (2026-12-21): across the AMR lane behind 도포 배출 N, an empty cart waiting to go onto the 배출 spot as soon as
       the full one is taken to 3 (the four carts on the 배출 spots alone held 2 to about 96 parts an hour) */
    if (opt.autoPaste) PC.forEach((x, i) => { for (const id of [zone(`도포 투입 ${i + 1}`, x - 2900, SPOT_Y - 850, x - 300, SPOT_Y + 850, 'back'), zone(`도포 배출 ${i + 1}`, x + 300, SPOT_Y - 850, x + 2900, SPOT_Y + 850, 'back'),
      zone(`빈 대차 대기 ${i + 1}`, x + 950, SPARE_Y - 800, x + 2250, SPARE_Y + 800, 'back')]) X('set_param', { id, key: 'labelStyle', value: 'floor' }); });
    /* 공정 조건 (user 2026-12-20, the figures the simulation compares with): 조립 20 s a part; 수동 도포 30 s a part a person, two people
       at once (the number of people is an assumption); 자동 도포 90 s a cell (the target, user 2026-12-21; recorded 146 s), four cells; 검사 30 s a part.
       cycle_time stays the time a part for the 3D run, which moves single parts. */
    X('set_card', { id: ST[PASTE.id], card: opt.autoPaste ? { cycle_time: PASTE_CT, mode: 'piece', parallel: 4 } : { cycle_time: 30, mode: 'manual', parallel: 2 } });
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
    route('AMR 본선 통로', [[24000, 36000], [85500, 36000], [95500, 36000], [101000, 36000], [132500, 36000]]); // y 36 m: behind the carts at the 감마 조립 ends
    route('AMR 브레이징 앞 통로', opt.autoPaste ? [[151000, 18200], [132500, 18200], [112500, 18200], [107700, 18200]] : [[150500, 11000], [150500, 18200], [132500, 18200], [112500, 18200], [112500, 11000]]);
    // a spur from the aisle in front of the furnaces onto each 투입 · 출하 spot (the AMR drives under the cart there)
    inUse.forEach((x, n) => { const i = FUR_USE[n] + 1; route(`AMR 적층 입고 ${i}`, [[x + IN_CART, 18200], [x + IN_CART, BY]], true); route(`AMR 냉각품 출하 ${i}`, [[x + OUT_CART, 18200], [x + OUT_CART, BY]], true); });
    BUF.forEach(([x, y], j) => route(`AMR 적층 입고 대기 ${j + 1}`, [[x, 18200], [x, y]], true));
    if (opt.autoPaste) {
      // 1 → 2 and 1-2 → 2: from the main aisle down x 101 m into the lane behind the cells; 2 → 3: along the lane and down x 132.5 m
      route('AMR 오른쪽 세로 통로', [[132500, 36000], [132500, LANE_Y], [132500, 18200]]);
      route('AMR 도포 통로', [[101000, 36000], [101000, LANE_Y], ...PC.flatMap(x => [[x - 1600, LANE_Y], [x + 1600, LANE_Y]]), [132500, LANE_Y]]);
      PC.forEach((x, i) => { route(`AMR 도포 투입 ${i + 1}`, [[x - 1600, LANE_Y], [x - 1600, SPOT_Y]], true); route(`AMR 도포 배출 ${i + 1}`, [[x + 1600, LANE_Y], [x + 1600, SPOT_Y]], true);
        route(`AMR 빈 대차 대기 ${i + 1}`, [[x + 1600, LANE_Y], [x + 1600, SPARE_Y]], true); });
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
    for (const m of e.doc.machines.filter(x => /^1(-2)?\. 감마 조립$/.test(x.name))) X('connect_flow', { from: `${m.id}.outlet`, to: `${ST[PASTE.id]}.inlet`, via: 'amr' });
    for (const [a, b] of [[PASTE.id, 'plant-brazing'], ['plant-brazing', 'plant-inspection']]) X('connect_flow', { from: `${ST[a]}.outlet`, to: `${ST[b]}.inlet`, via: 'amr' });
    // front: the office and support rooms along the front wall, walled rooms open to the roof (a door each onto the aisle)
    /* 건물 구조 (user 2026-12-21, from the site's A동 floor plan, equipment left out): rooms along the front wall where the plan
       has them (a 보건실 read from a blurred label, one room unnamed there), a stair core at the right end of the row, the
       entrance hall and a showroom behind the lobby annex */
    const rooms = [['휴게실 1', 22400, 36000], ['생산 사무실 (현장)', 36000, 45200], ['생산 사무실 (창고)', 45200, 50800], ['보건실', 50800, 57200],
      ['사무실', 57200, 68800], ['휴게실 2', 68800, 87600], ['계단실', 87600, 94850], ['로비', 94850, 104500], ['전시실', 104500, 113000]], RY = [6150, 12000], DOOR = 1600;
    const inner = (from, to, name) => wall(from, to, name, 250, 3000);
    inner([rooms[0][1], RY[0]], [rooms[0][1], RY[1]], '사무동 벽');
    for (const [name, x0, x1] of rooms) { const dx = x0 + 1200;
      inner([x0, RY[1]], [dx, RY[1]], `${name} 벽`); const back = inner([dx + DOOR, RY[1]], [x1, RY[1]], `${name} 벽`); inner([x1, RY[0]], [x1, RY[1]], `${name} 벽`);
      X('add_opening', { kind: 'door', name: `${name} 문`, position: [dx + DOOR / 2, RY[1]], params: { w: DOOR - 200, h: 2100 } }); }
    /* the plan's walls inside the floor (full height, 250 mm): the back row closed off from the aisle as two halls (split at x 49.6 m,
       no opening onto the aisle, user 2026-12-21), the right column (브레이징 구역 C) left open (user 2026-12-21), the left wing (raw materials,
       incoming inspection) walled off with two shutters; a stair room in the front left corner and a goods lift in the back left */
    const hall = (from, to, name) => wall(from, to, name, 250, 8000);
    hall([15250, 36500], [133125, 36500], '후면 동 벽'); hall([49600, 36500], [49600, Y1], '후면 동 벽');
    const left = hall([15250, Y0], [15250, 36500], '좌측 동 벽');
    for (const [y, name] of [[21000, '좌측 동 셔터 1'], [30000, '좌측 동 셔터 2']]) X('add_opening', { kind: 'shutter', name, position: [15250, y], yaw: 90, wall: left, params: { w: 4500, h: 4500 } });
    inner([0, 10000], [9500, 10000], '계단실 (좌측) 벽'); const sw = inner([9500, Y0], [9500, 10000], '계단실 (좌측) 벽');
    X('add_opening', { kind: 'door', name: '계단실 (좌측) 문', position: [9500, 8000], yaw: 90, wall: sw, params: { w: 1400, h: 2100 } });
    inner([0, 44500], [4200, 44500], '화물 승강기 벽'); const lw2 = inner([4200, 44500], [4200, Y1], '화물 승강기 벽');
    X('add_opening', { kind: 'door', name: '화물 승강기 문', position: [4200, 47250], yaw: 90, wall: lw2, params: { w: 2400, h: 2400 } });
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
    walk('보행로 (감마 조립 라인 사이)', [90750, WY], [90750, 33300], 1200);
    walk('보행로 (로비 · 도포)', [106000, WY], [106000, 25750], 1500);
    walk('보행로 (도포 앞)', [106750, 25000], [131500, 25000], 1500);
    X('add_marking', { kind: 'aisle', name: '보행로 (사무동 앞)', polyline: [[WALK[0], WALK[2]], [WALK[1], WALK[2]]], params: { variant: 'aisle', style: 'walk', label: '보행로', length: WALK[1] - WALK[0], width: WALK[3] } });
    return e.doc;
  }
  /** 예시 공정 B (user 2026-12-20): 예시 공정 A with the manual paste station replaced by the automatic paste cells. */
  const exampleB = () => defaultFactory({ autoPaste: true });
  /** A placed cell → its objects as factory blocks of their own (모델 객체, params.cell = the cell), the cell keeps its card,
      ports and flows (params.exploded). Works on any placed machine made of 모델 객체 blocks; returns the new block ids. */
  function explode(e, machineId, lib = withPlant(JSON.parse(localStorage.getItem('one.build.machines') || '{}'))) {
    const m = e.doc.machines.find(x => x.id === machineId), r = m && /^local:([^@]+)@(\d+)/.exec(m.ref); if (!r) return [];
    const ent = lib[r[1]], doc = ent && (ent.versions[r[2]] || ent.versions[Object.keys(ent.versions).pop()]); if (!doc) return [];
    const t = m.transform, yaw = t.rotation[2] || 0, a = yaw * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a), out = [], mir = !!m.params?.mirror;
    for (const n of doc.nodes) { if (n.blockType !== 'model-part') continue; const q = n.transform.position, qy = mir ? -q[1] : q[1]; // a mirrored cell: its objects mirrored across its X axis
      const params = Object.assign({}, n.params, { cell: machineId }, mir && n.params.kind !== 'robot' ? { mirror: true } : {}); // robots keep their hand (near symmetric) delete params.tag;
      out.push(e.exec('add_block', { type: 'model-part', name: n.name, parent: machineId, position: [t.position[0] + q[0] * c - qy * sn, t.position[1] + q[0] * sn + qy * c, (t.position[2] || 0) + q[2]], yaw: yaw + (mir ? -1 : 1) * (n.transform.rotation[2] || 0), params })); }
    e.exec('set_param', { id: machineId, key: 'exploded', value: true });
    return out;
  }
  /** 기준 설비 부품: one entry per distinct object label of each station (a representative node), for the Machine Builder palette. */
  function partsCatalog() { const out = []; for (const st of STATIONS) { const seen = new Set();
    D[st.src].parts.forEach(([node, label, kind, size, pos], i) => { const key = label.replace(/^OP\d+ /, ''); if (seen.has(key)) return; seen.add(key);
      const k = kind === 'robot' || kind === 'rotary' ? kind : 'static'; out.push({ key: `${st.src}:${i}`, src: st.src, node, kind: k, name: key, station: st.name, size, cls: window.OneTwin.core.classify(label, k, pos[2]).cls }); }); }
    out.unshift({ key: 'product:0', src: 'product', node: PRODUCT[0], kind: 'static', name: '제품 (낱개)', station: '작업 대상', size: PRODUCT[3], cls: 'work' });
    return out; }
  const splittable = doc => !!doc && doc.nodes.length > 0 && doc.nodes.every(n => n.blockType === 'model-part' || n.blockType === 'operator'); // a 작업자 stays with the machine (not a factory block)
  window.OnePlant = { STATIONS, withPlant, builtins, defaultFactory, exampleA: () => defaultFactory(), exampleB, explode, splittable, partsCatalog, size: src => D[src].size };
})();
