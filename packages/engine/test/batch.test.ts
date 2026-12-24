import { describe, expect, it } from 'vitest';
import { LineSim, simulateLine, type LineModel } from '../src/line';
import { buildFactoryLine, factoryCapacity, lineYield, DAY, type FactoryGraph } from '../src/factory-line';
import { longEnough, meetsTarget, runScenario, runWindow, type LineParams } from '../src/scenario';

const C = (v: number) => ({ kind: 'const' as const, v });

describe('batch node (a furnace, a cart)', () => {
  const line = (over: object = {}): LineModel => ({
    nodes: [{ kind: 'source', id: 'S' }, { kind: 'batch', id: 'F', cap: 10, ct: C(100), ...over }, { kind: 'sink', id: 'K' }],
    routes: [{ from: 'S', to: 'F' }, { from: 'F', to: 'K' }],
  });
  it('gathers a full charge, processes it together and lets it out together', () => {
    const sim = new LineSim(line(), { log: true }).run(250);
    // charges finish at 100 and 200 s: 20 parts out, the third charge is inside
    expect(sim.result().produced).toBe(20);
    expect(sim.log.filter(e => e.kind === 'exit').map(e => e.t)).toEqual([...Array(10).fill(100), ...Array(10).fill(200)]);
    const c = sim.conservation(); expect(c.created).toBe(c.inLine + c.out); expect(c.inLine).toBe(10);
  });
  it('two units take turns: twice the output', () => {
    expect(simulateLine(line({ units: 2 }), 1000.5).produced).toBe(200);
    expect(simulateLine(line(), 1000.5).produced).toBe(100);
  });
  it('waits for a full charge: a slow feed sets the pace', () => {
    // one part every 30 s: a charge of 10 is full after 300 s, then 100 s inside; the next one loads meanwhile
    const m: LineModel = { nodes: [{ kind: 'source', id: 'S', interarrival: C(30) }, { kind: 'batch', id: 'F', cap: 10, ct: C(100) }, { kind: 'sink', id: 'K' }], routes: [{ from: 'S', to: 'F' }, { from: 'F', to: 'K' }] };
    const sim = new LineSim(m, { log: true }).run(1000);
    expect(sim.log.filter(e => e.kind === 'exit').map(e => e.t)).toEqual([...Array(10).fill(400), ...Array(10).fill(700), ...Array(10).fill(1000)]);
  });
  it('full: false starts after the wait with what is there', () => {
    const m: LineModel = { nodes: [{ kind: 'source', id: 'S', interarrival: C(30) }, { kind: 'batch', id: 'F', cap: 10, ct: C(100), full: false, wait: 65 }, { kind: 'sink', id: 'K' }], routes: [{ from: 'S', to: 'F' }, { from: 'F', to: 'K' }] };
    const sim = new LineSim(m, { log: true }).run(200);
    // parts at 30, 60, 90: the charge starts at 95 with three, out at 195
    expect(sim.log.filter(e => e.kind === 'exit').map(e => e.t)).toEqual([195, 195, 195]);
  });
  it('a finished charge leaves as fast as the next place takes it; the unit is free only when it is empty', () => {
    const m: LineModel = { nodes: [{ kind: 'source', id: 'S' }, { kind: 'batch', id: 'F', cap: 4, ct: C(100) }, { kind: 'station', id: 'M', ct: C(50) }, { kind: 'sink', id: 'K' }],
      routes: [{ from: 'S', to: 'F' }, { from: 'F', to: 'M' }, { from: 'M', to: 'K' }] };
    const r = simulateLine(m, 3000.5);
    // the station (50 s a part) is the slower one: 4 parts take 200 s to leave, so a charge every 250 s at best
    expect(r.produced).toBeGreaterThanOrEqual(44); expect(r.produced).toBeLessThanOrEqual(60);
    expect(r.stations.F!.blocked).toBeGreaterThan(0.3);
  });
});

/* the brazing example worked by hand: 조립 20 s → 도포 30 s a person × 2 → 진공로 320 parts × 8 h × 2 → 검사 30 s, plan 2,800 a day */
describe('factory line with 공정 조건', () => {
  const graph = (size = 320, furnaces = 2): FactoryGraph => ({
    stations: [{ id: 'A', name: '조립', code: 'M01', kind: 'mach', ct: 20 }, { id: 'P', name: '도포', code: 'M02', kind: 'mach', ct: 30, mode: 'manual', parallel: 2 },
      { id: 'F', name: '진공로', code: 'M03', kind: 'mach', mode: 'batch', parallel: furnaces, batch: { size, time: 8 * 3600 } }, { id: 'I', name: '검사', code: 'M04', kind: 'mach', ct: 30 }],
    links: [{ from: 'A', to: 'P', kind: 'direct', len: 0, speed: 1 }, { from: 'P', to: 'F', kind: 'direct', len: 0, speed: 1 }, { from: 'F', to: 'I', kind: 'direct', len: 0, speed: 1 }],
  });
  const perDay = (g: FactoryGraph, p: object = {}) => { const r = simulateLine(buildFactoryLine(g, { deterministic: true, targetPerDay: 2800, ...p }), 9 * DAY, { warmup: 3 * DAY }); return (r.produced / r.measured) * DAY; };
  it('two furnaces of 320 make 1,920 a day (2 × 3 charges × 320), not the plan', () => {
    expect(perDay(graph())).toBeGreaterThan(1900); expect(perDay(graph())).toBeLessThanOrEqual(1925);
    expect(factoryCapacity(graph(), { targetPerDay: 2800 })!.id).toBe('F');
    expect(factoryCapacity(graph(), { targetPerDay: 2800 })!.perHour).toBeCloseTo(80, 5);
  });
  it('a third furnace, or 470 parts a charge, makes the plan and no more', () => {
    for (const g of [graph(320, 3), graph(470, 2)]) { const d = perDay(g); expect(d).toBeGreaterThan(2700); expect(d).toBeLessThanOrEqual(2830); }
    expect(factoryCapacity(graph(320, 3), { targetPerDay: 2800 })!.id).toBe('PLAN');
  });
  it('the scenario can change the charge and the number of furnaces', () => {
    expect(perDay(graph(), { stations: { F: { batchSize: 470 } } })).toBeGreaterThan(2700);
    expect(perDay(graph(), { stations: { F: { parallel: 3 } } })).toBeGreaterThan(2700);
  });
  it('one person at 도포 (30 s) is slower than the plan needs (30.9 s is only just enough; with 조립 at 20 s it keeps up)', () => {
    const g = graph(470); g.stations[1]!.parallel = 1;
    expect(perDay(g)).toBeGreaterThan(2650);
    g.stations[1]!.ct = 45; expect(perDay(g)).toBeLessThan(1950); // 45 s a part alone: 1,920 a day
  });
  it('a cart of 32 a trip: one AMR on a 10-minute round trip carries 4,608 a day, so 2,800 passes; a 20-minute trip does not', () => {
    const g = graph(470); g.links[0] = { from: 'A', to: 'P', kind: 'car', len: 298000, speed: 1000, handling: 4, load: 32, via: 'AMR' }; // 600 s
    expect(perDay(g)).toBeGreaterThan(2700);
    g.links[0]!.len = 598000; // 1,200 s a trip: 72 trips a day × 32 = 2,304
    const d = perDay(g); expect(d).toBeGreaterThan(2250); expect(d).toBeLessThanOrEqual(2320);
    expect(perDay(g, { carriers: { CAR_A_P: { count: 2 } } })).toBeGreaterThan(2700);
  });
  it('the plan counts good parts: raw material is released for the 불량 too, so a line with capacity to spare makes 2,800', () => {
    const g = graph(320, 5); g.stations[0]!.ok = 0.95; g.stations[1]!.ok = 0.97;
    const r = simulateLine(buildFactoryLine(g, { targetPerDay: 2800 }), 9 * DAY, { warmup: 3 * DAY, seed: 1 }), d = (r.produced / r.measured) * DAY;
    expect(d).toBeGreaterThan(2720); expect(d).toBeLessThan(2880);
    expect(lineYield(g, g.stations[0]!.id)).toBeCloseTo(0.95 * 0.97 * (g.stations.slice(2).filter(s => s.mode !== 'batch').reduce((a, s) => a * (s.ok ?? 1), 1)), 6);
  });
});

describe('the measure is long enough for a furnace, and the target is judged on what the line can make', () => {
  // assembly → a furnace of 320 parts for 8 h × 3 → inspection: 3 × 3 × 320 = 2,880 a day at most
  const g: FactoryGraph = { stations: [{ id: 'A', name: '조립', code: 'M01', kind: 'mach', ct: 20 }, { id: 'F', name: '진공로', code: 'M03', kind: 'mach', mode: 'batch', parallel: 3, batch: { size: 320, time: 8 * 3600 } }, { id: 'I', name: '검사', code: 'M04', kind: 'mach', ct: 15 }],
    links: [{ from: 'A', to: 'F', kind: 'direct', len: 0, speed: 1 }, { from: 'F', to: 'I', kind: 'direct', len: 0, speed: 1 }] };
  const build = (p: LineParams) => buildFactoryLine(g, p), seeds = [1, 2, 3];
  it('8 h or 16 h of measuring is refused for an 8 h charge, 2 days or more is taken', () => {
    const H8 = 8 * 3600;
    expect([8, 48, 120, 240].map(h => longEnough(runWindow(h), H8))).toEqual([false, true, true, true]);
    expect(longEnough(runWindow(8), 0)).toBe(true); expect(longEnough(runWindow(16), H8)).toBe(true);
    // the optimiser's old default (6 h after 1 h) ended before the first charge came out
    expect(simulateLine(build({}), 7 * 3600, { seed: 1, warmup: 3600 }).produced).toBe(0);
    expect(simulateLine(build({}), runWindow(48).horizon, { seed: 1, warmup: runWindow(48).warmup }).produced).toBeGreaterThan(2500);
  });
  it('meets 2,800 and not 2,900; the edge is unsure', () => {
    const cap = runScenario('x', {}, { ...runWindow(120), seeds }, build), d = cap.kpi.perDay;
    expect(d.mean).toBeGreaterThan(2800); expect(d.mean).toBeLessThanOrEqual(2880 * 1.02);
    expect(meetsTarget(cap, 2700)).toBe('yes'); expect(meetsTarget(cap, 3000)).toBe('no');
    expect(meetsTarget({ ...cap, kpi: { ...cap.kpi, perDay: { mean: 2795, half: 10, min: 0, max: 0 } } }, 2800)).toBe('unsure');
    expect(meetsTarget({ ...cap, kpi: { ...cap.kpi, perDay: { mean: 2772, half: 10, min: 0, max: 0 } } }, 2800)).toBe('no'); // 99 % is not the target
  });
});
