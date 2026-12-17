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
  /** waiting places in front of it set on the factory (params.buffer_in); a scenario's extraBuffer replaces it */ buf?: number;
}
export interface FactoryLink {
  from: string; to: string;
  kind: 'direct' | 'conv' | 'car';
  /** mm, outlet to inlet (the conveyor's length, or the carrier's one-way drive) */ len: number;
  /** mm/s (belt speed, or the carrier's driving speed) */ speed: number;
  /** share of the parts leaving `from` that take this link (0..1) */ ratio?: number;
  /** carrier: AMR / forklift / worker (a label) */ via?: string;
  /** carrier: time to load + unload, s */ handling?: number;
}
export interface FactoryGraph { stations: FactoryStation[]; links: FactoryLink[]; /** item length + gap on a conveyor, mm */ pitch?: number }

/** cycle-time variation (coefficient of variation) used when the run is not deterministic */
export const FACTORY_CV = 0.08;
const STORE_CAP = 1000;

const ctDist = (ct: number, cv: number, det: boolean): Dist => (det || cv <= 0 ? { kind: 'const', v: ct } : { kind: 'normal', mean: ct, sd: ct * cv, min: ct * 0.5 });
/** a carrier's round trip: drive there and back, plus loading and unloading */
export const carrierCycle = (k: FactoryLink): number => (2 * k.len) / Math.max(1, k.speed) + (k.handling ?? 4);
export const linkId = (k: FactoryLink): string => `${k.kind === 'car' ? 'CAR' : 'CV'}_${k.from}_${k.to}`;

/** the stations a scenario can change: machines and cells (id, name, cycle, OK rate) */
export function factoryTunables(g: FactoryGraph): { id: string; code: string; name: string; ct: number; ok: number; buf: number }[] {
  return g.stations.filter(s => s.kind !== 'store').map(s => ({ id: s.id, code: s.code, name: s.name, ct: s.ct ?? 30, ok: s.ok ?? 1, buf: s.buf ?? 0 }));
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
  for (const s of g.stations) {
    const o = p.stations?.[s.id] ?? {}, hasIn = ins(s.id).length > 0, hasOut = outs(s.id).length > 0;
    if (!hasIn && !hasOut) continue;
    if (s.kind === 'store') {
      if (!hasIn) { add({ kind: 'source', id: s.id, name: s.name }); exit.set(s.id, s.id); }
      else if (!hasOut) { add({ kind: 'sink', id: s.id, name: s.name }); entry.set(s.id, s.id); }
      else { add({ kind: 'buffer', id: s.id, name: s.name, cap: STORE_CAP }); entry.set(s.id, s.id); exit.set(s.id, s.id); }
      continue;
    }
    const ct = Math.max(0.1, o.ct ?? s.ct ?? 30), ok = Math.max(0, Math.min(1, o.okRate ?? s.ok ?? 1)), ngId = `NG_${s.id}`;
    const st: NodeDef = { kind: 'station', id: s.id, name: s.name, ct: ctDist(ct, o.cv ?? FACTORY_CV, det) };
    if (!det && ok < 1) { st.okRate = ok; st.ng = ngId; add({ kind: 'sink', id: ngId, name: `${s.code} NG` }); }
    if (!det && o.mtbf && o.mttr) { st.mtbf = { kind: 'exp', mean: o.mtbf }; st.mttr = { kind: 'exp', mean: o.mttr }; }
    add(st); exit.set(s.id, s.id);
    // raw material for a machine / cell with nothing flowing in
    if (!hasIn || s.kind === 'cell') { const src = `SRC_${s.id}`; add({ kind: 'source', id: src, name: `${s.code} 원자재` }); routes.push({ from: src, to: s.id }); }
    if (!hasOut) { const snk = `FIN_${s.id}`; add({ kind: 'sink', id: snk, name: `${s.code} 완성품` }); routes.push({ from: s.id, to: snk }); }
    const extra = Math.round(p.extraBuffer?.[s.id] ?? s.buf ?? 0);
    if (extra > 0) { const b = `BUF_${s.id}`; add({ kind: 'buffer', id: b, name: `${s.code} 앞 대기`, cap: extra }); routes.push({ from: b, to: s.id }); entry.set(s.id, b); }
    else entry.set(s.id, s.id);
  }
  for (const k of links) {
    const a = exit.get(k.from), b = entry.get(k.to); if (!a || !b) continue;
    const ratio = k.ratio ?? 1;
    if (k.kind === 'direct') { routes.push({ from: a, to: b, ratio }); continue; }
    const id = linkId(k), A = byId.get(k.from)!, B = byId.get(k.to)!;
    if (k.kind === 'conv') add({ kind: 'buffer', id, name: `${A.code} → ${B.code} 컨베이어`, cap: Math.max(1, Math.floor(k.len / pitch)), transit: k.len / Math.max(1, k.speed) });
    else add({ kind: 'station', id, name: `${A.code} → ${B.code} ${k.via ?? 'AMR'}`, ct: ctDist(carrierCycle(k), det ? 0 : 0.05, det) });
    routes.push({ from: a, to: id, ratio }, { from: id, to: b });
  }
  return { nodes, routes };
}

/** hand calculation: the slowest station (machine or carrier) sets the line's rate; parts/h */
export function factoryCapacity(g: FactoryGraph, p: LineParams = {}): { id: string; name: string; cycle: number; perHour: number } | null {
  const m = buildFactoryLine(g, { ...p, deterministic: true });
  let worst: { id: string; name: string; cycle: number; perHour: number } | null = null;
  for (const n of m.nodes) {
    if (n.kind !== 'station') continue;
    const c = typeof n.ct === 'number' ? n.ct : n.ct.kind === 'const' ? n.ct.v : n.ct.kind === 'normal' ? n.ct.mean : 0;
    // a station fed by several flows or splitting its output still makes one part per cycle
    if (!worst || c > worst.cycle) worst = { id: n.id, name: n.name ?? n.id, cycle: c, perHour: c > 0 ? 3600 / c : Infinity };
  }
  return worst;
}
