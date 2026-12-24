/**
 * A factory laid out in Factory Builder as a DES model, so scenario compare and the optimiser run on the line the
 * user drew (the 3D run view in js/sim-build.js shows the same line moving).
 *
 * The page hands over plain data ({@link FactoryGraph}): the machines and storages a flow touches, and one link per
 * flow with what carries the part. Mapping (the same rules the 3D run follows):
 *  - a machine is a station (cycle time from its card, OK rate from its card); its NG parts go to its own NG bin;
 *  - a cell running its own program is fed from its own raw material (a source) and works like a station;
 *  - a storage with nothing flowing in is the raw-material pallet (a source that puts a part on when there is room),
 *    a storage with nothing flowing out is the finished-goods pallet (a sink), one in the middle is a large buffer;
 *  - a machine with nothing flowing in takes its parts from a raw-material pallet, one with nothing flowing out puts
 *    them on a finished-goods pallet;
 *  - a conveyor link is an accumulating conveyor (places = length / pitch, transit = length / speed);
 *  - an AMR / forklift / worker link is one carrier: load, drive there, unload, drive back (a station whose cycle is
 *    that round trip, so a slow carrier shows up as the bottleneck like any machine);
 *  - two ends that touch hand the part over directly.
 * 공정 조건 (how a machine works, set on its card in the builder):
 *  - 단품 (piece): one part a cycle; `parallel` of them side by side share the work (cycle ÷ parallel);
 *  - 수작업 (manual): one part a cycle a person; `parallel` people work at once (cycle ÷ people);
 *  - 배치 (batch): `batch.size` parts gather, are processed together for `batch.time` s and come out together;
 *    `parallel` units (furnaces) take turns loading. One charge can wait in front and one behind (투입 · 출하 자리).
 *  - a carrier link with `load` > 1 carries a cart of that many parts a trip (a batch whose time is the round trip),
 *    `count` carriers work the link; a cart's worth of parts can wait at the far end.
 * `targetPerDay` (목표 생산량, good parts a day): the line's raw material is released at that pace plus what the 불량 on the
 * way takes out (shared between the line's starts), so a line that could make more makes the plan and no more.
 * Scenario parameters ({@link LineParams}) override cycle times / OK rates per station and add waiting places in
 * front of a station (`extraBuffer`).
 */
import type { LineModel, NodeDef, RouteDef } from './line';
import type { Dist } from './rng';
import type { LineParams } from './scenario';

export interface FactoryStation {
  id: string; name: string; code: string;
  /** mach = a machine, cell = a cell running its own program (feeds itself), store = a storage / pallet */
  kind: 'mach' | 'cell' | 'store';
  /** cycle time, s (machines and cells) */ ct?: number;
  /** OK rate 0..1 */ ok?: number;
  /** 공정 조건: how the machine works (default piece) */ mode?: 'piece' | 'manual' | 'batch';
  /** machines side by side (piece), people at once (manual), units taking turns (batch); default 1 */ parallel?: number;
  /** batch: parts a charge, time of a charge (s), start only when full (default true) */ batch?: { size: number; time: number; full?: boolean };
}
export interface FactoryLink {
  from: string; to: string;
  kind: 'direct' | 'conv' | 'car';
  /** mm, outlet to inlet (the conveyor's length, or the carrier's one-way drive) */ len: number;
  /** mm/s (belt speed, or the carrier's driving speed) */ speed: number;
  /** share of the parts leaving `from` that take this link (0..1) */ ratio?: number;
  /** carrier: AMR / forklift / worker (a label) */ via?: string;
  /** carrier: time to load + unload, s */ handling?: number;
  /** carrier: parts a trip (a cart); default 1 */ load?: number;
  /** carrier: how many work this link; default 1 */ count?: number;
}
export interface FactoryGraph { stations: FactoryStation[]; links: FactoryLink[]; /** item length + gap on a conveyor, mm */ pitch?: number }

/** cycle-time variation (coefficient of variation) used when the run is not deterministic */
export const FACTORY_CV = 0.08;
const STORE_CAP = 1000;

const ctDist = (ct: number, cv: number, det: boolean): Dist => (det || cv <= 0 ? { kind: 'const', v: ct } : { kind: 'normal', mean: ct, sd: ct * cv, min: ct * 0.5 });
/** a carrier's round trip: drive there and back, plus loading and unloading */
export const carrierCycle = (k: FactoryLink): number => (2 * k.len) / Math.max(1, k.speed) + (k.handling ?? 4);
export const linkId = (k: FactoryLink): string => `${k.kind === 'car' ? 'CAR' : 'CV'}_${k.from}_${k.to}`;

export const DAY = 86400;
export interface Tunable { id: string; code: string; name: string; ct: number; ok: number; mode: 'piece' | 'manual' | 'batch'; parallel: number; batchSize: number; batchTime: number }
/** the stations a scenario can change: machines and cells (id, name, cycle, OK rate, 공정 조건) */
export function factoryTunables(g: FactoryGraph): Tunable[] {
  return g.stations.filter(s => s.kind !== 'store').map(s => ({ id: s.id, code: s.code, name: s.name, ct: s.ct ?? 30, ok: s.ok ?? 1, mode: s.mode ?? 'piece', parallel: Math.max(1, s.parallel ?? 1),
    batchSize: s.batch?.size ?? 0, batchTime: s.batch?.time ?? 0 }));
}
/** the carrier links a scenario can change (how many carriers, parts a trip) */
export function factoryCarriers(g: FactoryGraph): { id: string; from: string; to: string; via: string; count: number; load: number; cycle: number }[] {
  return g.links.filter(k => k.kind === 'car').map(k => ({ id: linkId(k), from: k.from, to: k.to, via: k.via ?? 'AMR', count: Math.max(1, k.count ?? 1), load: Math.max(1, k.load ?? 1), cycle: carrierCycle(k) }));
}

/** share of the parts started at `id` that leave the line good: the 양품률 of every machine on the way (a furnace charge is not judged) */
export function lineYield(g: FactoryGraph, id: string, p: LineParams = {}, seen: string[] = []): number {
  const s = g.stations.find(x => x.id === id); if (!s || seen.includes(id)) return 1;
  const own = s.kind === 'store' || (s.mode ?? 'piece') === 'batch' ? 1 : Math.max(0, Math.min(1, p.stations?.[id]?.okRate ?? s.ok ?? 1));
  const out = g.links.filter(k => k.from === id && k.to !== id && g.stations.some(x => x.id === k.to)), tot = out.reduce((a, k) => a + (k.ratio ?? 1), 0);
  return own * (tot > 0 ? out.reduce((a, k) => a + (k.ratio ?? 1) / tot * lineYield(g, k.to, p, [...seen, id]), 0) : 1);
}

export function buildFactoryLine(g: FactoryGraph, p: LineParams = {}): LineModel {
  const det = !!p.deterministic, pitch = g.pitch ?? 420;
  const nodes: NodeDef[] = [], routes: RouteDef[] = [], seen = new Set<string>();
  const add = (n: NodeDef) => { if (!seen.has(n.id)) { seen.add(n.id); nodes.push(n); } };
  const byId = new Map(g.stations.map(s => [s.id, s]));
  const links = g.links.filter(k => byId.has(k.from) && byId.has(k.to) && k.from !== k.to);
  const ins = (id: string) => links.filter(k => k.to === id), outs = (id: string) => links.filter(k => k.from === id);
  // where a link delivers into a station: its entry node (a waiting place in front of it when the scenario adds some)
  const entry = new Map<string, string>(), exit = new Map<string, string>();
  // where the line starts: machines and cells nothing flows into (they share the plan between them)
  // the plan counts good parts at the end of the line, so each start releases enough more to make up for the 불량 on the way
  const heads = g.stations.filter(s => s.kind !== 'store' && !ins(s.id).length && outs(s.id).length);
  const good = det ? Math.max(1, heads.length) : heads.reduce((a, s) => a + lineYield(g, s.id, p), 0) || 1;
  for (const s of g.stations) {
    const o = p.stations?.[s.id] ?? {}, hasIn = ins(s.id).length > 0, hasOut = outs(s.id).length > 0;
    if (!hasIn && !hasOut) continue;
    if (s.kind === 'store') {
      if (!hasIn) { add({ kind: 'source', id: s.id, name: s.name }); exit.set(s.id, s.id); }
      else if (!hasOut) { add({ kind: 'sink', id: s.id, name: s.name }); entry.set(s.id, s.id); }
      else { add({ kind: 'buffer', id: s.id, name: s.name, cap: STORE_CAP }); entry.set(s.id, s.id); exit.set(s.id, s.id); }
      continue;
    }
    const par = Math.max(1, Math.round(o.parallel ?? s.parallel ?? 1)), extra = Math.round(p.extraBuffer?.[s.id] ?? 0);
    const bSize = Math.round(o.batchSize ?? s.batch?.size ?? 0), bTime = o.batchTime ?? s.batch?.time ?? 0;
    // the line's raw material: released at the plan's pace when a target is set
    const source = (to: string) => { const src = `SRC_${s.id}`, paced = !!p.targetPerDay && !hasIn;
      add(paced ? { kind: 'source', id: src, name: `${s.code} 원자재`, interarrival: { kind: 'const', v: DAY * good / p.targetPerDay! }, hold: true } : { kind: 'source', id: src, name: `${s.code} 원자재` }); routes.push({ from: src, to }); };
    if ((s.mode ?? 'piece') === 'batch' && bSize >= 1 && bTime > 0) {
      // a furnace: one charge waits in front (투입 자리), one behind (출하 자리)
      const qi = `QIN_${s.id}`, qo = `QOUT_${s.id}`;
      add({ kind: 'buffer', id: qi, name: `${s.code} 투입 대기`, cap: bSize + Math.max(0, extra) });
      add({ kind: 'batch', id: s.id, name: s.name, cap: bSize, units: par, ct: ctDist(bTime, det ? 0 : 0.02, det), full: s.batch?.full !== false });
      add({ kind: 'buffer', id: qo, name: `${s.code} 출하 대기`, cap: bSize });
      routes.push({ from: qi, to: s.id }, { from: s.id, to: qo });
      entry.set(s.id, qi); exit.set(s.id, qo);
      if (!hasIn || s.kind === 'cell') source(qi);
      if (!hasOut) { const snk = `FIN_${s.id}`; add({ kind: 'sink', id: snk, name: `${s.code} 완성품` }); routes.push({ from: qo, to: snk }); }
      continue;
    }
    const ct = Math.max(0.1, (o.ct ?? s.ct ?? 30) / par), ok = Math.max(0, Math.min(1, o.okRate ?? s.ok ?? 1)), ngId = `NG_${s.id}`;
    const st: NodeDef = { kind: 'station', id: s.id, name: s.name, ct: ctDist(ct, o.cv ?? FACTORY_CV, det) };
    if (!det && ok < 1) { st.okRate = ok; st.ng = ngId; add({ kind: 'sink', id: ngId, name: `${s.code} NG` }); }
    if (!det && o.mtbf && o.mttr) { st.mtbf = { kind: 'exp', mean: o.mtbf }; st.mttr = { kind: 'exp', mean: o.mttr }; }
    add(st); exit.set(s.id, s.id);
    // raw material for a machine / cell with nothing flowing in
    if (!hasIn || s.kind === 'cell') source(s.id);
    if (!hasOut) { const snk = `FIN_${s.id}`; add({ kind: 'sink', id: snk, name: `${s.code} 완성품` }); routes.push({ from: s.id, to: snk }); }
    if (extra > 0) { const b = `BUF_${s.id}`; add({ kind: 'buffer', id: b, name: `${s.code} 앞 대기`, cap: extra }); routes.push({ from: b, to: s.id }); entry.set(s.id, b); }
    else entry.set(s.id, s.id);
  }
  for (const k of links) {
    const a = exit.get(k.from), b = entry.get(k.to); if (!a || !b) continue;
    const ratio = k.ratio ?? 1;
    if (k.kind === 'direct') { routes.push({ from: a, to: b, ratio }); continue; }
    const id = linkId(k), A = byId.get(k.from)!, B = byId.get(k.to)!;
    if (k.kind === 'conv') add({ kind: 'buffer', id, name: `${A.code} → ${B.code} 컨베이어`, cap: Math.max(1, Math.floor(k.len / pitch)), transit: k.len / Math.max(1, k.speed) });
    else {
      const c = p.carriers?.[id] ?? {}, count = Math.max(1, Math.round(c.count ?? k.count ?? 1)), load = Math.max(1, Math.round(c.load ?? k.load ?? 1)), nm = `${A.code} → ${B.code} ${k.via ?? 'AMR'}`;
      if (load > 1) { // a cart a trip: carts are filled where the flow starts while the carrier is away (two stand there), and
        // a full one is left at the far end (two carts' worth of parts can wait there), so the carrier only drives
        const q0 = `P_${id}`, q = `Q_${id}`;
        add({ kind: 'buffer', id: q0, name: `${A.code} 뒤 대차`, cap: load * 2 });
        add({ kind: 'batch', id, name: nm, cap: load, units: count, ct: ctDist(carrierCycle(k), det ? 0 : 0.05, det) });
        add({ kind: 'buffer', id: q, name: `${B.code} 앞 대차`, cap: load * 2 });
        routes.push({ from: a, to: q0, ratio }, { from: q0, to: id }, { from: id, to: q }, { from: q, to: b }); continue;
      }
      add({ kind: 'station', id, name: nm, ct: ctDist(carrierCycle(k) / count, det ? 0 : 0.05, det) });
    }
    routes.push({ from: a, to: id, ratio }, { from: id, to: b });
  }
  return { nodes, routes };
}

/** hand calculation: the slowest place (machine, furnace or carrier) sets the line's rate; `cycle` = seconds a part at that rate */
export function factoryCapacity(g: FactoryGraph, p: LineParams = {}): { id: string; name: string; cycle: number; perHour: number } | null {
  const m = buildFactoryLine(g, { ...p, deterministic: true });
  const mean = (d: Dist | number): number => (typeof d === 'number' ? d : d.kind === 'const' ? d.v : d.kind === 'normal' ? d.mean : 0);
  let worst: { id: string; name: string; cycle: number; perHour: number } | null = null;
  for (const n of m.nodes) {
    // a station fed by several flows or splitting its output still makes one part per cycle
    const c = n.kind === 'station' ? mean(n.ct) : n.kind === 'batch' ? mean(n.ct) / (n.cap * (n.units ?? 1)) : 0;
    if (!c) continue;
    if (!worst || c > worst.cycle) worst = { id: n.id, name: n.name ?? n.id, cycle: c, perHour: 3600 / c };
  }
  // the plan holds the line back only when the slowest place also keeps up with the extra parts that make up for the 불량
  const heads = g.stations.filter(x => x.kind !== 'store' && !g.links.some(k => k.to === x.id) && g.links.some(k => k.from === x.id));
  const good = p.deterministic || !heads.length ? 1 : heads.reduce((a, x) => a + lineYield(g, x.id, p), 0) / heads.length;
  if (worst && p.targetPerDay && worst.perHour * good > p.targetPerDay / 24) return { id: 'PLAN', name: '목표 생산량', cycle: DAY / p.targetPerDay, perHour: p.targetPerDay / 24 };
  return worst;
}
