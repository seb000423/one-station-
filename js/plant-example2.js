// 예시 공정 2: a whole plant about three times the size of 예시 공정 1 (120 × 45 m against 64 × 28 m), laid out like a real
// parts-making and assembly plant, built with the edit API like any user edit (원칙 4). Generic names only (공개 저장소).
// X = 투입 → 배출: receiving docks and raw-material racks on the west wall, three making areas (프레스·용접 / 주조·가공·
// 열처리 / 사출·SMT), two different assembly lines (A: 수작업 2열 병렬, B: 리크 시험 포함), finished-goods racks and
// shipping docks on the east wall. Between the bands a 6 m main aisle with a column line down its middle; AMRs keep to
// two lanes either side of the columns and to drawn spurs into each pick-up / drop-off point; forklifts serve the racks.
// In ONE SIMULATION every flow runs: parts come off the raw-material pallets, ride the conveyors, are carried by AMRs and
// forklifts, and are stacked on the finished-goods pallets.
(() => {
  'use strict';
  const W = 120000, D = 45000;
  function bigFactory() {
    const { schema: S, core: C } = window.OneTwin;
    const e = new C.Editor('factory', S.Factory.parse({ schema: S.FACTORY_SCHEMA, meta: { id: S.uuidv7(), name: '예시 공정 2 · 부품 가공·조립 공장', levels: [{ id: 'L1', name: '1F', height: 9000 }] },
      building: { slabs: [{ id: S.uuidv7(), polygon: [[0, 0], [W, 0], [W, D], [0, D]] }] } }));
    const x = (cmd, a) => e.exec(cmd, a);

    /* ---------------------------------------------------------------- building */
    const wS = x('draw_wall', { from: [0, 0], to: [W, 0], thickness: 300, name: '남측 외벽' }), wE = x('draw_wall', { from: [W, 0], to: [W, D], thickness: 300, name: '동측 외벽 (출하)' });
    const wN = x('draw_wall', { from: [W, D], to: [0, D], thickness: 300, name: '북측 외벽' }), wW = x('draw_wall', { from: [0, D], to: [0, 0], thickness: 300, name: '서측 외벽 (입고)' });
    // columns: 12 m bays along the long walls, and one line down the middle of the main aisle (between the AMR lanes)
    for (let cx = 0; cx <= W; cx += 12000) for (const cy of [0, D]) x('add_column', { position: [cx, cy], size: [500, 500] });
    for (const cx of [24000, 48000, 72000, 96000]) x('add_column', { position: [cx, 22500], size: [600, 600], name: '중앙 기둥' });
    for (const cy of [17000, 28000]) x('add_opening', { kind: 'dock', position: [0, cy], yaw: 90, wall: wW, params: { w: 3000, h: 3200 }, name: '입고 도크' });
    for (const cy of [17000, 28000]) x('add_opening', { kind: 'dock', position: [W, cy], yaw: 90, wall: wE, params: { w: 3000, h: 3200 }, name: '출하 도크' });
    x('add_opening', { kind: 'shutter', position: [0, 22500], yaw: 90, wall: wW, params: { w: 4000, h: 4500 }, name: '입고 셔터' });
    x('add_opening', { kind: 'shutter', position: [W, 22500], yaw: 90, wall: wE, params: { w: 4000, h: 4500 }, name: '출하 셔터' });
    x('add_opening', { kind: 'door', position: [62000, D], wall: wN, name: '출입문 (휴게동)' });
    x('add_opening', { kind: 'exit', position: [40000, 0], wall: wS, name: '비상구' });
    x('add_opening', { kind: 'exit', position: [80000, 0], wall: wS, name: '비상구' });
    x('add_opening', { kind: 'exit', position: [30000, D], wall: wN, name: '비상구' });

    /* ---------------------------------------------------------------- floor markings */
    const zone = (name, x0, y0, x1, y1, kind = 'zone') => x('add_marking', { kind, name, polygon: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], params: { variant: kind, length: x1 - x0, width: y1 - y0 } });
    x('add_marking', { kind: 'aisle', name: '중앙 통로 (AMR 양방향)', polyline: [[3000, 22500], [117000, 22500]], params: { variant: 'aisle', length: 114000, width: 6000 } });
    zone('입고·원자재 구역', 1000, 1000, 14000, 44000);
    zone('프레스·용접 구역', 15500, 3000, 41000, 14000);
    zone('사출·SMT 구역', 47000, 2000, 61000, 13500);
    zone('조립 라인 A', 64500, 4000, 90500, 14000);
    zone('주조·가공·열처리 구역', 15500, 29500, 46000, 42500);
    zone('조립 라인 B', 63000, 32500, 90500, 37500);
    zone('완제품·출하 구역', 93000, 1000, 119000, 44000);
    zone('용접 로봇 안전 구역 1', 26800, 9200, 31200, 12800, 'safety');
    zone('용접 로봇 안전 구역 2', 26800, 4200, 31200, 7800, 'safety');

    /* ---------------------------------------------------------------- machines (library cards; cycle times balanced per line) */
    const M = (def, name, at, ct, extra = {}) => { const id = x('place_machine', { ref: `lib:${def}@1`, name, position: at, yaw: 0 }); if (ct) x('set_card', { id, card: { cycle_time: ct, ...extra } }); return id; };
    // 프레스·용접 (south band): two presses, each feeding its own arc-weld cell, both into one vision check
    const P1 = M('press', '프레스 1 (블랭킹)', [19000, 11000], 20), P2 = M('press', '프레스 2 (포밍)', [19000, 6000], 20);
    const W1 = M('arc-weld-robot', '용접 로봇 셀 1', [29000, 11000], 45), W2 = M('arc-weld-robot', '용접 로봇 셀 2', [29000, 6000], 45);
    const V1 = M('vision-inspection', '용접 비전 검사', [38000, 8500], 12);
    // 사출·SMT (south band, middle)
    const SMT = M('smt-line', 'SMT 라인 (제어 보드)', [54000, 4000], 30), IM = M('injection-molding', '사출성형기 (하우징)', [54000, 11000], 40);
    // 주조·가공·열처리 (north band): one die-casting cell → three machining centres in parallel → a continuous furnace
    const DC = M('die-casting', '다이캐스팅 셀', [21000, 36000], 55);
    const MC = [40000, 36000, 32000].map((cy, i) => M('machining-center', `머시닝센터 ${i + 1}`, [32000, cy], 150));
    const HT = M('heat-treat-furnace', '연속 열처리로', [42000, 36000], 50);
    // 조립 라인 A (south): robot loading → nut runner → two manual stations side by side → vision → packing
    const HR1 = M('handling-robot', 'A1 투입 로봇', [68000, 9000], 10), NR1 = M('nutrunner', 'A2 너트 체결', [72000, 9000], 10);
    const MS1 = M('manual-station', 'A3 수작업 조립 (좌)', [77000, 11500], 22), MS2 = M('manual-station', 'A3 수작업 조립 (우)', [77000, 6500], 22);
    const V2 = M('vision-inspection', 'A4 최종 비전 검사', [82000, 9000], 8, { ok_rate: 0.97 }), PK1 = M('manual-station', 'A5 포장', [86500, 9000], 10);
    // 조립 라인 B (north): robot loading → nut runner → leak test → manual → vision → packing (no parallel step)
    const HR2 = M('handling-robot', 'B1 투입 로봇', [66000, 35000], 12), NR2 = M('nutrunner', 'B2 너트 체결', [70000, 35000], 15);
    const LT = M('leak-tester', 'B3 리크 시험', [74000, 35000], 20), MS3 = M('manual-station', 'B4 수작업 마무리', [78500, 35000], 20);
    const V3 = M('vision-inspection', 'B5 최종 비전 검사', [82500, 35000], 8, { ok_rate: 0.97 }), PK2 = M('manual-station', 'B6 포장', [86500, 35000], 12);

    /* ---------------------------------------------------------------- storage */
    const rack = (name, at, bays, levels, yaw = 0) => x('add_storage', { kind: 'rack', name, position: at, yaw, params: { variant: 'pallet', bays, levels } });
    // the racks that feed / take the line (one bay each, picked at their east / west end)
    const RA = rack('원자재 랙 A (강판)', [9000, 9000], 1, 4), RC = rack('원자재 랙 C (수지·전자 부품)', [9000, 14500], 1, 4), RB = rack('원자재 랙 B (주조 소재)', [9000, 36000], 1, 4);
    const FG1 = rack('완제품 랙 1 (라인 A)', [100000, 9000], 1, 4), FG2 = rack('완제품 랙 2 (라인 B)', [100000, 35000], 1, 4);
    const SM = x('add_storage', { kind: 'floor', name: '가공품 슈퍼마켓', position: [50000, 30000], params: { w: 4000, d: 3000 } });
    // bulk storage along the walls (stock, not part of the flow)
    rack('원자재 보관 랙 (남)', [8000, 2200], 4, 4); rack('원자재 보관 랙 (북)', [8000, 42800], 4, 4);
    rack('금형 보관 랙', [21000, 42800], 3, 2, 0);
    rack('완제품 보관 랙 (남)', [106500, 2200], 4, 4); rack('완제품 보관 랙 (북)', [106500, 42800], 3, 4);
    rack('출하 대기 랙', [108000, 9000], 2, 3); rack('출하 대기 랙', [108000, 14000], 2, 3);
    x('add_storage', { kind: 'floor', name: '출하 대기 구역', position: [112000, 31000], params: { w: 5600, d: 3000 } });
    x('add_storage', { kind: 'floor', name: '입고 검수 구역', position: [8000, 25500], params: { w: 5600, d: 3000 } });

    /* ---------------------------------------------------------------- flows (what carries each step) */
    const F = (a, b, via, ratio) => x('connect_flow', { from: `${a}.outlet`, to: `${b}.inlet`, via, ...(ratio ? { ratio } : {}) });
    // a split shares its outlet by ratio (they add up to 1)
    // receiving: forklifts take pallets off the raw-material racks (the movers below are placed in this order)
    F(RA, P1, 'forklift', 0.5); F(RA, P2, 'forklift', 0.5); F(RB, DC, 'forklift');
    F(P1, W1, 'conveyor'); F(P2, W2, 'conveyor'); F(W1, V1, 'conveyor'); F(W2, V1, 'conveyor');
    MC.forEach((m, i) => F(DC, m, 'conveyor', [0.33, 0.33, 0.34][i])); for (const m of MC) F(m, HT, 'conveyor');
    F(HR1, NR1, 'conveyor'); F(NR1, MS1, 'conveyor', 0.5); F(NR1, MS2, 'conveyor', 0.5); F(MS1, V2, 'conveyor'); F(MS2, V2, 'conveyor'); F(V2, PK1, 'conveyor');
    F(HR2, NR2, 'conveyor'); F(NR2, LT, 'conveyor'); F(LT, MS3, 'conveyor'); F(MS3, V3, 'conveyor'); F(V3, PK2, 'conveyor');
    // AMRs: between the areas, along the lanes and spurs below
    F(V1, HR1, 'amr'); F(RC, SMT, 'amr', 0.5); F(RC, IM, 'amr', 0.5); F(SMT, HR1, 'amr'); F(IM, HR2, 'amr'); F(HT, SM, 'amr'); F(SM, HR2, 'amr');
    // shipping: packed goods by forklift onto the finished-goods racks
    F(PK1, FG1, 'forklift'); F(PK2, FG2, 'forklift');

    /* ---------------------------------------------------------------- AMR lanes + spurs (only where the AMR flows go: in ONE
       SIMULATION a drawn route no flow uses gets an AMR of its own going back and forth, which would be motion for nothing) */
    const R = (name, points) => x('add_path', { kind: 'amr', name, points });
    R('AMR 남측 차선', [[11100, 20500], [30000, 20500], [39700, 20500], [44500, 20500], [47900, 20500], [49100, 20500], [52100, 20500], [57900, 20500], [58900, 20500], [60000, 20500], [64350, 20500], [66350, 20500]]);
    R('AMR 북측 차선', [[11100, 24500], [30000, 24500], [44500, 24500], [47900, 24500], [52100, 24500], [60000, 24500], [64350, 24500]]);
    for (const cx of [11100, 30000, 60000]) R(`AMR 차선 연결 ${cx / 1000} m`, [[cx, 20500], [cx, 24500]]);
    R('AMR 지선 · 원자재 랙 C', [[11100, 20500], [11100, 14500]]);
    R('AMR 지선 · 용접 비전 검사', [[39700, 20500], [39700, 8500]]);
    R('AMR 지선 · SMT·사출 투입', [[49100, 20500], [49100, 11000], [49100, 4000]]); R('AMR 지선 · 사출 투입', [[49100, 11000], [50100, 11000]]);
    R('AMR 지선 · SMT 배출', [[58900, 20500], [58900, 4000]]); R('AMR 지선 · 사출 배출', [[57900, 20500], [57900, 11000]]);
    R('AMR 지선 · 라인 A 투입', [[66350, 20500], [66350, 9000]]);
    R('AMR 지선 · 열처리로 배출', [[44500, 24500], [44500, 36000]]);
    R('AMR 지선 · 슈퍼마켓 입고', [[47900, 24500], [47900, 30000]]); R('AMR 지선 · 슈퍼마켓 출고', [[52100, 24500], [52100, 30000]]);
    R('AMR 지선 · 라인 B 투입', [[64350, 24500], [64350, 35000]]);

    /* ---------------------------------------------------------------- movers (in flow order: each starts by its own job) */
    const mv = (kind, name, at, yaw = 0) => x('add_mover', { kind, name, position: at, yaw, params: kind === 'amr' ? { variant: 'amr' } : {} });
    mv('forklift', '지게차 1 (입고)', [12300, 9000]); mv('forklift', '지게차 2 (입고)', [13300, 7000]); mv('forklift', '지게차 3 (입고)', [12300, 36000]);
    mv('forklift', '지게차 4 (출하)', [89500, 9000]); mv('forklift', '지게차 5 (출하)', [89500, 35000]); mv('forklift', '지게차 6 (도크)', [114000, 20000], 180);
    [[39700, 8500], [11100, 14500], [11100, 18000], [58900, 4000], [57900, 11000], [44500, 36000], [52100, 30000]].forEach((p, i) => mv('amr', `AMR ${i + 1}`, p, 90));
    for (const [n, at, yaw] of [['작업자 (A3 좌)', [77000, 12900], -90], ['작업자 (A3 우)', [77000, 5100], 90], ['작업자 (A5 포장)', [86500, 10400], -90], ['작업자 (B4)', [78500, 36400], -90], ['작업자 (B6 포장)', [86500, 36400], -90], ['작업자 (입고 검수)', [8000, 27500], -90]])
      mv('worker', n, at, yaw);

    /* ---------------------------------------------------------------- support: people, power, safety, line status */
    const B = (type, name, at, params = {}, yaw = 0) => x('add_block', { type, name, position: at, yaw, params });
    B('office', '생산 사무실', [111000, 40000], { w: 10000, d: 6000, h: 3000 });
    B('office', '품질 관리실', [100000, 41000], { w: 6000, d: 4000, h: 3000 });
    B('amenity', '휴게실', [58000, 41500], { variant: 'break', w: 8000, d: 5000, h: 3000 });
    B('amenity', '탈의실', [66500, 41500], { variant: 'locker', w: 6000, d: 5000, h: 3000 });
    B('amenity', '화장실', [72500, 42000], { variant: 'toilet', w: 4000, d: 4000, h: 3000 });
    B('workbench', '보전 작업대', [44000, 42800], { w: 2000, d: 800 }); B('workbench', '공구 선반', [47000, 42800], { w: 2000, d: 800 });
    B('compressor', '컴프레서', [36000, 43000]); B('compressor', '컴프레서 (예비)', [38500, 43000]);
    B('distribution-panel', '분전반 (주조·가공)', [27000, 43400], { bays: 4 }); B('distribution-panel', '분전반 (조립)', [80000, 43400], { bays: 3 });
    B('distribution-panel', '분전반 (프레스·용접)', [24000, 1000], { bays: 4 }, 180); B('distribution-panel', '분전반 (사출·SMT)', [62000, 1000], { bays: 3 }, 180);
    for (const [n, at] of [['안돈 · 프레스·용접', [34000, 14500]], ['안돈 · 라인 A', [77000, 15000]], ['안돈 · 라인 B', [77000, 31000]], ['안돈 · 주조·가공', [38000, 29000]]]) B('andon-board', n, at, { mount: 2800 });
    for (const cx of [20000, 44000, 68000, 92000]) for (const cy of [1000, 44000]) B('fire-equipment', '옥내 소화전', [cx, cy], { variant: 'hydrant' }, cy > 1000 ? 180 : 0);
    for (const cx of [24600, 48600, 72600, 96600]) B('fire-equipment', '소화기', [cx, 22500], { variant: 'extinguisher' });
    for (const cy of [20000, 25000]) B('safety-guard', '가드레일 (도크 앞)', [3500, cy], { variant: 'guardrail', length: 3000 });
    B('safety-guard', '안전 펜스 (용접 셀 뒤)', [29000, 13300], { variant: 'fence', length: 4400 }); B('safety-guard', '안전 펜스 (용접 셀 뒤)', [29000, 3700], { variant: 'fence', length: 4400 });
    return e.doc;
  }
  window.OneExamples = Object.assign(window.OneExamples || {}, { bigFactory });
})();
