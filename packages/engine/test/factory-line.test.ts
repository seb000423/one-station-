import { describe, expect, it } from 'vitest';
import { buildFactoryLine, factoryCapacity, runScenario, compare, optimize, ctGene, bufferGene, simulateLine, carrierCycle, type FactoryGraph } from '@one-twin/engine';

// raw-material storage → M01 (20 s) → conveyor 6 m → M02 (30 s, 95 % OK) → AMR 20 m → finished-goods storage
const line = (): FactoryGraph => ({
  stations: [
    { id: 'raw', name: '원자재', code: 'ST', kind: 'store' },
    { id: 'm1', name: '조립', code: 'M01', kind: 'mach', ct: 20, ok: 1 },
    { id: 'm2', name: '검사', code: 'M02', kind: 'mach', ct: 30, ok: 0.95 },
    { id: 'fin', name: '완성품', code: 'ST2', kind: 'store' },
  ],
  links: [
    { from: 'raw', to: 'm1', kind: 'direct', len: 0, speed: 1 },
    { from: 'm1', to: 'm2', kind: 'conv', len: 6000, speed: 300 },
    { from: 'm2', to: 'fin', kind: 'car', len: 20000, speed: 1200, via: 'AMR' },
  ],
});

describe('a Factory Builder layout as a DES model', () => {
  it('maps storages, machines, conveyors and carriers to sources, stations, buffers and sinks', () => {
    const m = buildFactoryLine(line());
    const kinds = Object.fromEntries(m.nodes.map(n => [n.id, n.kind]));
    expect(kinds).toMatchObject({ raw: 'source', m1: 'station', m2: 'station', fin: 'sink', CV_m1_m2: 'buffer', CAR_m2_fin: 'station', NG_m2: 'sink' });
    const cv = m.nodes.find(n => n.id === 'CV_m1_m2');
    expect(cv).toMatchObject({ cap: 14, transit: 20 });
  });

  it('deterministic run matches the hand calculation (slowest station)', () => {
    const g = line(), cap = factoryCapacity(g)!;
    // the AMR round trip: 2 × 20 m / 1.2 m/s + 4 s = 37.3 s, slower than M02 (30 s)
    expect(cap.id).toBe('CAR_m2_fin');
    expect(cap.cycle).toBeCloseTo(carrierCycle(g.links[2]!), 6);
    const r = simulateLine(buildFactoryLine(g, { deterministic: true }), 9 * 3600, { warmup: 3600 });
    expect(r.throughputPerHour).toBeCloseTo(cap.perHour, 0);
    expect(r.bottleneck).toBe('CAR_m2_fin');
  });

  it('a machine with no flow in takes raw material, one with no flow out fills a finished-goods pallet', () => {
    const g: FactoryGraph = { stations: [{ id: 'a', name: 'A', code: 'M01', kind: 'mach', ct: 10 }, { id: 'b', name: 'B', code: 'M02', kind: 'mach', ct: 12 }],
      links: [{ from: 'a', to: 'b', kind: 'direct', len: 0, speed: 1 }] };
    const ids = buildFactoryLine(g).nodes.map(n => n.id);
    expect(ids).toEqual(expect.arrayContaining(['SRC_a', 'FIN_b']));
    const r = simulateLine(buildFactoryLine(g, { deterministic: true }), 5 * 3600, { warmup: 3600 });
    expect(r.throughputPerHour).toBeCloseTo(300, 0);
  });

  it('scenarios: a faster bottleneck is judged an improvement on the same seeds', () => {
    const g: FactoryGraph = { ...line(), links: line().links.map(k => (k.kind === 'car' ? { ...k, len: 3000 } : k)) };
    const run = { horizon: 5 * 3600, warmup: 3600, seeds: [1, 2, 3] }, build = (p: object) => buildFactoryLine(g, p);
    const a = runScenario('A', {}, run, build), b = runScenario('B', { stations: { m2: { ct: 22 } } }, run, build);
    expect(a.bottleneck).toBe('m2');
    const th = compare(a, b).find(r => r.kpi === 'throughputPerHour')!;
    expect(th.delta).toBeGreaterThan(0); expect(th.significant).toBe(true);
  });

  it('extra waiting places in front of a station add a buffer node', () => {
    const ids = buildFactoryLine(line(), { extraBuffer: { m2: 3 } }).nodes.map(n => n.id);
    expect(ids).toContain('BUF_m2');
  });

  it('waiting places set on the factory count by default, and a scenario can replace them (also with 0)', () => {
    const g = line(); g.stations[2]!.buf = 2;
    const buf = (p = {}) => buildFactoryLine(g, p).nodes.find(n => n.id === 'BUF_m2');
    expect(buf()).toMatchObject({ cap: 2 });
    expect(buf({ extraBuffer: { m2: 4 } })).toMatchObject({ cap: 4 });
    expect(buf({ extraBuffer: { m2: 0 } })).toBeUndefined();
  });

  it('the optimiser finds a faster M02 worth its cost', () => {
    const g: FactoryGraph = { ...line(), links: line().links.map(k => (k.kind === 'car' ? { ...k, len: 3000 } : k)) };
    const gens = optimize({ genes: [ctGene('m2', 'M02', 30), bufferGene('m2', 'M02 앞')], build: p => buildFactoryLine(g, p), population: 8, generations: 4, horizon: 4 * 3600, warmup: 3600, evalSeeds: [11], costPerUnit: { ct_m2: 1, buf_m2: 0.2 } });
    const last = gens[gens.length - 1]!;
    expect(last.best.genes[0]).toBeGreaterThan(0);
    expect(last.best.score).toBeGreaterThanOrEqual(gens[0]!.best.score);
  });
});
