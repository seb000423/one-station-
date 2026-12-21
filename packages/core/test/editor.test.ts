import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Factory, Machine as MachineDoc, FACTORY_SCHEMA, MACHINE_SCHEMA, importLegacy, factoryToLegacy, type LegacyDoc } from '@one-twin/schema';
import { Editor, commandCatalog, factoryCommands, machineCommands, CommandError } from '@one-twin/core';

const ids = () => { let n = 0; return () => `id${++n}`; };
const blank = () => Factory.parse({ schema: FACTORY_SCHEMA, meta: { id: 'f', levels: [{ id: 'L1', name: '1F', height: 6000 }] }, building: { slabs: [{ id: 's', polygon: [[0, 0], [20000, 0], [20000, 14000], [0, 14000]] }] } });

describe('factory edit API', () => {
  it('place, move, snap, rename, set_param, then undo everything back to the start', () => {
    const e = new Editor('factory', blank(), { newId: ids() });
    const start = e.doc;
    const m = e.exec('place_machine', { ref: 'press-station@1', position: [2010, 3990] }) as string;
    expect(e.doc.machines[0]!.tagPrefix).toBe('ST01.M01');
    e.exec('move', { id: m, by: [240, -240], yaw: 90 });
    e.exec('snap', { id: m });
    expect(e.doc.machines[0]!.transform.position).toEqual([2500, 4000, 0]);
    expect(e.doc.machines[0]!.transform.rotation[2]).toBe(90);
    e.exec('rename', { id: m, name: '프레스' });
    e.exec('set_param', { id: m, key: 'tonnage', value: 30 });
    e.exec('set_param', { id: m, key: 'tonnage', value: null });
    expect(e.doc.machines[0]!.params).toEqual({});
    while (e.undo());
    expect(e.doc).toEqual(start);
    while (e.redo());
    expect(e.doc.machines[0]!.name).toBe('프레스');
    e.validate();
  });
  it('set_machine_ref points a placed machine at another version, undoable', () => {
    const e = new Editor('factory', blank(), { newId: ids() });
    const m = e.exec('place_machine', { ref: 'local:cell@1', position: [2000, 4000] }) as string;
    e.exec('set_machine_ref', { id: m, ref: 'local:cell@2' });
    expect(e.doc.machines[0]!.ref).toBe('local:cell@2');
    expect(() => e.exec('set_machine_ref', { id: 'nope', ref: 'local:cell@3' })).toThrow(CommandError);
    e.undo();
    expect(e.doc.machines[0]!.ref).toBe('local:cell@1');
  });
  it('batch: several commands are one undo step and roll back together on error', () => {
    const e = new Editor('factory', blank(), { newId: ids() });
    const a = e.exec('place_machine', { ref: 'press-station@1', position: [2000, 4000] }) as string;
    const b = e.exec('place_machine', { ref: 'press-station@1', position: [6000, 4000] }) as string;
    const before = e.doc; let calls = 0; e.subscribe(() => calls++);
    e.batch('move selection', () => { e.exec('move', { id: a, by: [500, 0] }); e.exec('move', { id: b, by: [500, 0] }); });
    expect(calls).toBe(1);
    expect(e.doc.machines.map(m => m.transform.position[0])).toEqual([2500, 6500]);
    e.undo(); expect(e.doc).toEqual(before);
    e.redo(); expect(e.doc.machines[1]!.transform.position[0]).toBe(6500);
    const mid = e.doc;
    expect(() => e.batch('bad', () => { e.exec('move', { id: a, by: [500, 0] }); e.exec('move', { id: 'nope', by: [1, 0] }); })).toThrow();
    expect(e.doc).toEqual(mid);
  });
  it('flows carry a transport kind; set_flow changes it; duplicates are refused', () => {
    const e = new Editor('factory', blank(), { newId: ids() });
    const a = e.exec('place_machine', { ref: 'press-station@1', position: [2000, 4000] }) as string;
    const b = e.exec('place_machine', { ref: 'press-station@1', position: [6000, 4000] }) as string;
    const f = e.exec('connect_flow', { from: `${a}.outlet`, to: `${b}.inlet` }) as string;
    expect(e.doc.flows[0]!.via).toBe('auto');
    e.exec('set_flow', { id: f, via: 'amr' }); expect(e.doc.flows[0]!.via).toBe('amr');
    expect(() => e.exec('connect_flow', { from: `${a}.outlet`, to: `${b}.inlet`, ratio: 0 })).toThrow(/already exists/);
  });
  it('a new command after undo drops the redo stack', () => {
    const e = new Editor('factory', blank(), { newId: ids() });
    e.exec('add_column', { position: [0, 0] });
    e.undo();
    expect(e.canRedo).toBe(true);
    e.exec('add_column', { position: [500, 0] });
    expect(e.canRedo).toBe(false);
  });
  it('rejects bad arguments with a readable message and leaves the document alone', () => {
    const e = new Editor('factory', blank(), { newId: ids() });
    const before = e.doc;
    expect(() => e.exec('draw_wall', { from: [0, 0] } as never)).toThrow(/to/);
    expect(() => e.exec('draw_wall', { from: [0, 0], to: [0, 0] })).toThrow(CommandError);
    expect(() => e.exec('move', { id: 'nope', by: [1, 1] })).toThrow(/no object/);
    expect(e.doc).toBe(before);
    expect(e.canUndo).toBe(false);
  });
  it('walls move by both ends and turn about their centre', () => {
    const e = new Editor('factory', blank(), { newId: ids() });
    const w = e.exec('draw_wall', { from: [0, 0], to: [4000, 0] }) as string;
    e.exec('move', { id: w, by: [0, 1000] });
    expect(e.doc.building.walls[0]).toMatchObject({ from: [0, 1000], to: [4000, 1000] });
    e.exec('move', { id: w, yaw: 90 });
    expect(e.doc.building.walls[0]).toMatchObject({ from: [2000, -1000], to: [2000, 3000] });
  });
  it('flows: ends must exist, ratios out of one outlet ≤ 1, deleting a machine removes its flows', () => {
    const e = new Editor('factory', blank(), { newId: ids() });
    const a = e.exec('place_machine', { ref: 'a@1', position: [0, 0] }) as string;
    const b = e.exec('place_machine', { ref: 'b@1', position: [3000, 0] }) as string;
    const c = e.exec('place_machine', { ref: 'c@1', position: [3000, 3000] }) as string;
    e.exec('connect_flow', { from: `${a}.out`, to: `${b}.in`, ratio: 0.7 });
    expect(() => e.exec('connect_flow', { from: `${a}.out`, to: `${c}.in`, ratio: 0.5 })).toThrow(/> 1/);
    e.exec('connect_flow', { from: `${a}.out`, to: `${c}.in`, ratio: 0.3 });
    expect(() => e.exec('connect_flow', { from: `x.out`, to: `${c}.in` })).toThrow(/no machine/);
    e.exec('delete', { id: b });
    expect(e.doc.flows.map(f => f.to)).toEqual([`${c}.in`]);
  });
  it('duplicate / mirror / array give machines their own tag prefix', () => {
    const e = new Editor('factory', blank(), { newId: ids() });
    const a = e.exec('place_machine', { ref: 'a@1', position: [1000, 2000], yaw: 30 }) as string;
    e.exec('duplicate', { id: a });
    e.exec('mirror', { id: a, axis: 5000 });
    e.exec('array', { id: a, count: 3, step: [2000, 0] });
    const pre = e.doc.machines.map(m => m.tagPrefix);
    expect(new Set(pre).size).toBe(pre.length);
    const mir = e.doc.machines[2]!;
    expect(mir.transform.position.slice(0, 2)).toEqual([9000, 2000]);
    expect(mir.transform.rotation[2]).toBe(150);
    expect(e.doc.machines.slice(3).map(m => m.transform.position[0])).toEqual([3000, 5000, 7000]);
    e.validate();
  });
  it('set_marking: an aisle turned into a 구역 gets a box line and a name tag, and back', () => {
    const e = new Editor('factory', blank(), { newId: ids() });
    const id = e.exec('add_marking', { kind: 'aisle', polyline: [[6000, 5000], [14000, 5000]], params: { variant: 'aisle', length: 8000, width: 3000 } }) as string;
    e.exec('set_marking', { id, kind: 'zone' });
    let m = e.doc.markings[0]!;
    expect(m.kind).toBe('zone');
    expect(m.polyline).toBeUndefined();
    expect(m.polygon).toEqual([[6000, 3500], [14000, 3500], [14000, 6500], [6000, 6500]]);
    expect(m.params).toMatchObject({ variant: 'zone', label: '보관 구역', labelSide: 'front', line: 'yellow' });
    e.exec('set_marking', { id, kind: 'safety', label: '안전 구역' });
    expect(e.doc.markings[0]!.params.label).toBe('안전 구역');
    e.exec('rename', { id, name: '자재 대기' }); e.exec('set_marking', { id, label: null });
    e.exec('set_marking', { id, kind: 'zone' });
    m = e.doc.markings[0]!;
    expect(m.params.label).toBe('자재 대기');
    e.exec('set_marking', { id, kind: 'aisle' });
    expect(e.doc.markings[0]!.polyline).toEqual([[6000, 5000], [14000, 5000]]);
    e.exec('set_marking', { id, label: null });
    expect(e.doc.markings[0]!.params.label).toBeUndefined();
    e.validate();
  });
  it('column grid, markings, movers, paths, storage, drops, openings, reference, card', () => {
    const e = new Editor('factory', blank(), { newId: ids() });
    expect((e.exec('add_column_grid', { origin: [0, 0], nx: 3, ny: 2, dx: 6000, dy: 7000 }) as string[]).length).toBe(6);
    const w = e.exec('draw_wall', { from: [0, 0], to: [20000, 0] }) as string;
    e.exec('add_opening', { kind: 'shutter', position: [3000, 0], wall: w });
    e.exec('add_marking', { kind: 'aisle', polyline: [[0, 2000], [20000, 2000]], params: { width: 2500 } });
    e.exec('add_mover', { kind: 'amr', position: [1000, 2000] });
    const r = e.exec('add_path', { kind: 'amr', points: [[0, 2000], [20000, 2000]] }) as string;
    e.exec('move', { id: r, by: [0, 1000] });
    expect(e.doc.nav.paths[0]!.points).toEqual([[0, 3000], [20000, 3000]]);
    e.exec('set_path', { id: r, points: [[0, 3000], [10000, 3000], [10000, 8000]], oneway: true });
    expect(e.doc.nav.paths[0]!.oneway).toBe(true);
    expect(e.doc.nav.paths[0]!.points).toHaveLength(3);
    const mv = e.doc.movers[0]!.id;
    e.exec('assign_path', { id: mv, path: r });
    expect(e.doc.movers[0]!.params.path).toBe(r);
    expect(e.doc.movers[0]!.transform.position.slice(0, 2)).toEqual([0, 3000]);
    expect(e.doc.movers[0]!.transform.rotation[2]).toBe(0);
    e.exec('assign_path', { id: mv, path: null });
    expect(e.doc.movers[0]!.params.path).toBeUndefined();
    expect(() => e.exec('assign_path', { id: mv, path: 'nope' })).toThrow();
    e.exec('assign_path', { id: mv, path: r, follow: 'once', reverse: false, dwell: 5 });
    expect(e.doc.movers[0]!.params).toMatchObject({ path: r, follow: 'once', dwell: 5 });
    expect(() => e.exec('assign_path', { id: mv, path: r, reverse: true })).toThrow(); // r is one-way
    e.exec('set_path', { id: r, oneway: false });
    e.exec('assign_path', { id: mv, path: r, reverse: true, follow: 'shuttle' });
    expect(e.doc.movers[0]!.transform.position.slice(0, 2)).toEqual([10000, 8000]);
    expect(e.doc.movers[0]!.transform.rotation[2]).toBe(-90);
    expect(e.doc.movers[0]!.params.follow).toBeUndefined();
    e.exec('assign_path', { id: mv, path: null });
    expect(e.doc.movers[0]!.params).not.toHaveProperty('dwell');
    e.exec('add_storage', { kind: 'rack', position: [18000, 10000], capacity: 40 });
    e.exec('add_drop', { kind: 'air', position: [5000, 5000] });
    e.exec('add_block', { type: 'safety-fence', position: [8000, 8000], params: { length: 3000 } });
    e.exec('set_reference', { reference: { kind: 'image', src: 'plan.png', scale: 20, origin: [0, 0] } });
    const m = e.exec('place_machine', { ref: 'a@1', position: [6000, 6000] }) as string;
    e.exec('set_card', { id: m, card: { cycle_time: 25, operators: 1 } });
    expect(e.doc.machines[0]!.cardOverride).toEqual({ cycle_time: 25, operators: 1 });
    // 공정 조건 on the instance: a furnace is a batch (parts a charge, time of a charge, how many units)
    e.exec('set_card', { id: m, card: { mode: 'batch', batch_size: 320, batch_time: 28800, parallel: 2 } });
    expect(e.doc.machines[0]!.cardOverride).toEqual({ cycle_time: 25, operators: 1, mode: 'batch', batch_size: 320, batch_time: 28800, parallel: 2 });
    expect(() => e.exec('set_card', { id: m, card: { mode: 'oven' as never } })).toThrow();
    expect(() => e.exec('set_card', { id: m, card: { batch_size: 0 } })).toThrow();
    e.exec('delete', { id: w });
    expect(e.doc.building.openings[0]!.wall).toBeNull();
    e.validate();
    expect(e.log()).toHaveLength(22);
  });
  it('edits on a converted saved layout still save back to the old format', () => {
    const ex = JSON.parse(readFileSync(new URL('../../schema/test/fixtures/legacy-layout.json', import.meta.url), 'utf8')) as LegacyDoc;
    const e = new Editor('factory', importLegacy(ex), { newId: ids() });
    const first = e.doc.machines[0]!;
    e.exec('move', { id: first.id, by: [500, 0] });
    const old = factoryToLegacy(e.doc).objects.find(o => o.id === first.id)!;
    const orig = ex.objects!.find(o => o.id === first.id)!;
    expect(old.x! - orig.x!).toBeCloseTo(0.5, 6);
  });
});

describe('machine edit API', () => {
  it('set_parent attaches a node on top of another, detaches with null, and refuses cycles', () => {
    const e = new Editor('machine', { schema: MACHINE_SCHEMA, meta: { id: 'm', name: 't', bbox: [1000, 1000, 1000] } } as never, { newId: ids() });
    const cv = e.exec('add_block', { blockType: 'roller-conveyor', position: [0, 0, 0] }) as string;
    const rb = e.exec('add_block', { blockType: 'robot-6axis', position: [0, 0, 0] }) as string;
    e.exec('set_parent', { id: rb, parent: cv });
    expect(e.doc.nodes.find(n => n.id === rb)!.parent).toBe(cv);
    expect(() => e.exec('set_parent', { id: cv, parent: rb })).toThrow(/itself or its own child/);
    e.exec('set_parent', { id: rb, parent: null });
    expect(e.doc.nodes.find(n => n.id === rb)!.parent).toBeNull();
  });
  it('duplicate copies a node with its children, axes and tags under the next code', () => {
    const e = new Editor('machine', { schema: MACHINE_SCHEMA, meta: { id: 'm', name: 't', bbox: [1000, 1000, 1000] } } as never, { newId: ids() });
    const p = e.exec('add_block', { blockType: 'model-part', position: [0, 0, 0], params: { tag: 'P2', door: 95 },
      joints: [{ id: 'P2_DOOR', type: 'rot', axis: [0, 0, 1], mode: 'onoff', min: 0, max: 95, vmax: 19, amax: 95 }],
      io: [{ tag: 'P2_DOOR_OPEN', dir: 'out', type: 'bool', binding: { kind: 'joint', target: 'P2_DOOR' } }] }) as string;
    e.exec('add_block', { blockType: 'photo-sensor', parent: p, position: [0, 0, 100], params: { tag: 'PS1' } });
    const c = e.exec('duplicate', { id: p, offset: [1000, 0, 0] }) as string;
    const n = e.doc.nodes.find(x => x.id === c)!;
    expect(n.params.tag).toBe('P1');
    expect(n.transform.position).toEqual([1000, 0, 0]);
    expect(e.doc.nodes.filter(x => x.parent === c).map(x => x.params.tag)).toEqual(['PS2']);
    expect(e.doc.joints.find(j => j.node === c)!.id).toBe('P1_DOOR');
    expect(e.doc.io.find(t => t.tag === 'P1_DOOR_OPEN')!.binding).toEqual({ kind: 'joint', target: 'P1_DOOR' });
    e.undo();
    expect(e.doc.nodes).toHaveLength(2);
  });
  it('set_meta fixes the work cell', () => {
    const e = new Editor('machine', { schema: MACHINE_SCHEMA, meta: { id: 'm', name: 't', bbox: [1000, 1000, 1000] } } as never, { newId: ids() });
    expect(e.doc.meta.cellFixed).toBe(false);
    e.exec('set_meta', { bbox: [4000, 1200, 1800], cellFixed: true });
    expect(e.doc.meta).toMatchObject({ bbox: [4000, 1200, 1800], cellFixed: true });
  });
  it('set_sequence stores the steps and checks tags, outputs and next ids', () => {
    const e = new Editor('machine', { schema: MACHINE_SCHEMA, meta: { id: 'm', name: 't', bbox: [1000, 1000, 1000] } } as never, { newId: ids() });
    e.exec('bind_tag', { tag: 'CV1_RUN', dir: 'out', type: 'bool' });
    e.exec('bind_tag', { tag: 'PS1_ON', dir: 'in', type: 'bool' });
    const steps = [{ id: 's1', name: '투입', set: [{ tag: 'CV1_RUN', value: true }] }, { id: 's2', wait: [{ tag: 'PS1_ON', value: true }], set: [{ tag: 'CV1_RUN', value: false }], delay: 2, next: ['s1'] }];
    e.exec('set_sequence', { steps });
    expect(e.doc.sequence.steps).toHaveLength(2);
    expect(e.doc.sequence.steps[1]!.wait[0]!.op).toBe('==');
    expect(() => e.exec('set_sequence', { steps: [{ id: 'a', set: [{ tag: 'PS1_ON', value: true }] }] })).toThrow(/only outputs/);
    expect(() => e.exec('set_sequence', { steps: [{ id: 'a', wait: [{ tag: 'NOPE', value: true }] }] })).toThrow(/unknown tag/);
    expect(() => e.exec('set_sequence', { steps: [{ id: 'a', next: ['b'] }] })).toThrow(/not a step/);
    e.undo();
    expect(e.doc.sequence.steps).toEqual([]);
  });
  it('blocks, joints, tags, cascading delete', () => {
    const e = new Editor('machine', { schema: MACHINE_SCHEMA, meta: { id: 'm', name: 'Pick & place', bbox: [1200, 800, 1600] } } as never, { newId: ids() });
    const frame = e.exec('add_block', { blockType: 'frame-table', position: [0, 0, 0] }) as string;
    const cyl = e.exec('add_block', { blockType: 'cylinder-guide', parent: frame, position: [101.2, 0, 802.4] }) as string;
    expect(e.doc.nodes[1]!.transform.position).toEqual([100, 0, 800]); // 5 mm grid inside a machine
    e.exec('add_joint', { id: 'j1', node: cyl, type: 'lin', axis: [0, 0, -1], mode: 'onoff', min: 0, max: 50, vmax: 300, amax: 3000 });
    e.exec('bind_tag', { tag: 'CYL_FWD', dir: 'out', type: 'bool', binding: { kind: 'joint', target: 'j1' } });
    expect(() => e.exec('bind_tag', { tag: 'cyl_fwd', dir: 'out', type: 'bool' })).toThrow();
    expect(() => e.exec('bind_tag', { tag: 'X', dir: 'out', type: 'bool', binding: { kind: 'joint', target: 'nope' } })).toThrow(/no joint/);
    e.exec('delete', { id: frame });
    expect(e.doc.nodes).toEqual([]);
    expect(e.doc.joints).toEqual([]);
    expect(e.doc.io).toEqual([]);
    e.undo();
    expect(e.doc.io).toHaveLength(1);
  });
  it('delete takes the block\'s unbound tags too, so the same code can be placed again', () => {
    const e = new Editor('machine', { schema: MACHINE_SCHEMA, meta: { id: 'm', name: 'lamp', bbox: [1200, 800, 1600] } } as never, { newId: ids() });
    const io = () => [{ tag: 'TL1_RED', dir: 'out' as const, type: 'bool' as const }, { tag: 'TL1_GRN', dir: 'out' as const, type: 'bool' as const }];
    const tl = e.exec('add_block', { blockType: 'tower-lamp', params: { tag: 'TL1' }, position: [0, 0, 0], io: io() }) as string;
    const cam = e.exec('add_block', { blockType: 'vision-camera', params: { tag: 'CAM1' }, position: [500, 0, 0], io: [{ tag: 'CAM1_TRIG', dir: 'out', type: 'bool' }, { tag: 'CAM1_OK', dir: 'in', type: 'bool', binding: { kind: 'process', target: 'CAM1_TRIG' } }] }) as string;
    e.exec('set_sequence', { steps: [{ id: 's1', wait: [{ tag: 'CAM1_OK', value: true }], set: [{ tag: 'TL1_GRN', value: true }] }] });
    e.exec('delete', { id: tl });
    expect(e.doc.io.map(t => t.tag)).toEqual(['CAM1_TRIG', 'CAM1_OK']);
    expect(e.doc.sequence.steps[0]!.set).toEqual([]);
    expect(() => e.exec('add_block', { blockType: 'tower-lamp', params: { tag: 'TL1' }, position: [0, 0, 0], io: io() })).not.toThrow();
    e.exec('delete', { id: cam });
    expect(e.doc.io.map(t => t.tag)).toEqual(['TL1_RED', 'TL1_GRN']);
  });
});

describe('machine builder commands', () => {
  const blankM = () => new Editor('machine', { schema: MACHINE_SCHEMA, meta: { id: 'm', name: '컨베이어 스테이션', bbox: [4000, 1200, 1800] } } as never, { newId: ids() });
  it('add_block brings its axes and tags in one undo step', () => {
    const e = blankM();
    const cv = e.exec('add_block', { blockType: 'roller-conveyor', name: '롤러 컨베이어 1', position: [0, 0, 0],
      joints: [{ id: 'CV1_BELT', type: 'lin', axis: [1, 0, 0], mode: 'continuous', min: 0, max: 3000, vmax: 300, amax: 1000 }],
      io: [{ tag: 'CV1_RUN', dir: 'out', type: 'bool', binding: { kind: 'joint', target: 'CV1_BELT' } }, { tag: 'CV1_SPEED', dir: 'out', type: 'real' }] }) as string;
    expect(e.doc.joints[0]!.node).toBe(cv);
    expect(e.doc.io.map(t => t.tag)).toEqual(['CV1_RUN', 'CV1_SPEED']);
    e.undo();
    expect(e.doc.nodes).toEqual([]); expect(e.doc.joints).toEqual([]); expect(e.doc.io).toEqual([]);
    e.redo();
    expect(() => e.exec('add_block', { blockType: 'x', position: [0, 0, 0], io: [{ tag: 'CV1_RUN', dir: 'out', type: 'bool' }] })).toThrow(/exists/);
    expect(() => e.exec('add_block', { blockType: 'x', position: [0, 0, 0], io: [{ tag: 'Q_RUN', dir: 'out', type: 'bool', binding: { kind: 'joint', target: 'nope' } }] })).toThrow(/no joint/);
    expect(e.doc.nodes).toHaveLength(1);
  });
  it('move snaps to 5 mm, rename, set_meta, set_card', () => {
    const e = blankM();
    const n = e.exec('add_block', { blockType: 'cylinder', position: [0, 0, 0] }) as string;
    e.exec('move', { id: n, position: [1002, -498, 801], rotation: [0, 0, -90] });
    expect(e.doc.nodes[0]!.transform).toEqual({ position: [1000, -500, 800], rotation: [0, 0, 270] });
    e.exec('rename', { id: n, name: '실린더 1' });
    e.exec('set_meta', { name: '푸셔 스테이션', bbox: [3000, 1000, 1500] });
    expect(() => e.exec('set_meta', { bbox: [0, 1, 1] })).toThrow(/> 0/);
    e.exec('set_card', { cycle_time: 12.5, ok_rate: 0.98 });
    expect(e.doc.card).toMatchObject({ cycle_time: 12.5, ok_rate: 0.98 });
    expect(e.doc.card).toMatchObject({ mode: 'piece', parallel: 1, batch_size: null, batch_full: true }); // the defaults: one part a cycle
    e.exec('set_card', { mode: 'manual', parallel: 3 });
    expect(e.doc.card).toMatchObject({ mode: 'manual', parallel: 3, cycle_time: 12.5 });
    expect(e.doc.meta).toMatchObject({ name: '푸셔 스테이션', bbox: [3000, 1000, 1500] });
    e.validate();
  });
});

describe('factory slab and roof', () => {
  it('set_slab resizes the floor (or creates one), add_roof places a roof', () => {
    const e = new Editor('factory', blank(), { newId: ids() });
    e.exec('set_slab', { polygon: [[0, 0], [30000, 0], [30000, 20000], [0, 20000]] });
    expect(e.doc.building.slabs[0]!.polygon[2]).toEqual([30000, 20000]);
    expect(() => e.exec('set_slab', { id: 'nope', polygon: [[0, 0], [1, 0], [1, 1]] })).toThrow(/no slab/);
    const r = e.exec('add_roof', { position: [15000, 10000], params: { w: 30000, d: 20000, type: 'gable' } }) as string;
    expect(e.doc.building.roofs[0]!.id).toBe(r);
    e.exec('set_meta', { name: '1공장' });
    expect(e.doc.meta.name).toBe('1공장');
    const empty = Factory.parse({ schema: FACTORY_SCHEMA, meta: { id: 'f', levels: [{ id: 'L1', name: '1F', height: 6000 }] }, building: {} });
    const e2 = new Editor('factory', empty, { newId: ids() });
    e2.exec('set_slab', { polygon: [[0, 0], [10000, 0], [10000, 8000], [0, 8000]] });
    expect(e2.doc.building.slabs).toHaveLength(1);
    e.validate(); e2.validate();
  });
});

describe('command catalogue', () => {
  it('lists every command with a JSON Schema for its arguments', () => {
    const cat = commandCatalog();
    expect(cat.length).toBe(Object.keys(factoryCommands).length + Object.keys(machineCommands).length);
    for (const c of cat) { expect(c.description.length).toBeGreaterThan(3); expect(c.args).toHaveProperty('type', 'object'); }
    expect(cat.map(c => c.name)).toEqual(expect.arrayContaining(['place_machine', 'draw_wall', 'connect_flow', 'snap', 'set_param', 'add_block', 'add_joint', 'bind_tag']));
  });
});

describe('robot teach program', () => {
  it('set_program validates points and tags, delete removes the robot program, undo restores it', () => {
    const e = new Editor('machine', MachineDoc.parse({ schema: MACHINE_SCHEMA, meta: { id: 'm', name: 'm', bbox: [3000, 2000, 2000] } }), { newId: ids() });
    const rb = e.exec('add_block', { blockType: 'robot-6axis', name: 'RB1', position: [0, 0, 0], params: { tag: 'RB1' }, joints: [], io: [{ tag: 'RB1_START', dir: 'out', type: 'bool' }, { tag: 'RB1_DONE', dir: 'in', type: 'bool' }] }) as string;
    const pts = [{ id: 'P1', j: [0, 0, 0, 0, 0, 0] }, { id: 'P2', j: [45, 10, -20, 0, 30, 0], tcp: [800, 100, 500] }];
    e.exec('set_program', { node: rb, points: pts, lines: [{ op: 'MOVJ', point: 'P1', speed: 50 }, { op: 'GRIP', on: true }, { op: 'MOVL', point: 'P2', speed: 300 }, { op: 'WAIT', tag: 'RB1_START', value: true }, { op: 'DELAY', s: 1 }] });
    expect(e.doc.programs).toHaveLength(1); expect(e.doc.programs[0]!.lines).toHaveLength(5);
    expect(() => e.exec('set_program', { node: rb, points: pts, lines: [{ op: 'MOVJ', point: 'P9', speed: 50 }] })).toThrow(/unknown point/);
    expect(() => e.exec('set_program', { node: rb, points: pts, lines: [{ op: 'SET', tag: 'RB1_DONE', value: true }] })).toThrow(/PLC input/);
    e.exec('delete', { id: rb }); expect(e.doc.programs).toHaveLength(0);
    e.undo(); expect(e.doc.programs).toHaveLength(1);
  });
  it('a target-only point (j = [], tcp) with rail travel and the welding arc are kept', () => {
    const e = new Editor('machine', MachineDoc.parse({ schema: MACHINE_SCHEMA, meta: { id: 'm', name: 'm', bbox: [3000, 2000, 2000] } }), { newId: ids() });
    const rb = e.exec('add_block', { blockType: 'robot-6axis', name: 'RB1', position: [0, 0, 0], params: { tag: 'RB1' }, joints: [], io: [] }) as string;
    e.exec('set_program', { node: rb, points: [{ id: 'S1', j: [], tcp: [800, 0, 600], rail: 1200 }], lines: [{ op: 'MOVL', point: 'S1', speed: 100 }, { op: 'ARC', on: true }, { op: 'ARC', on: false }] });
    const p = e.doc.programs[0]!; expect(p.points[0]!.rail).toBe(1200); expect(p.points[0]!.j).toEqual([]); expect(p.lines.map(l => l.op)).toEqual(['MOVL', 'ARC', 'ARC']);
  });
});

describe('a split cell carries its objects', () => {
  it('move / turn / delete / duplicate of the cell take its blocks along; a block of its own does not move', () => {
    const e = new Editor('factory', blank(), { newId: ids() });
    const m = e.exec('place_machine', { ref: 'local:cell@1', position: [10000, 5000] }) as string;
    const a = e.exec('add_block', { type: 'model-part', name: '로봇', position: [11000, 5000, 0], parent: m }) as string;
    const b = e.exec('add_block', { type: 'model-part', name: '지그', position: [10000, 6000, 700], yaw: 90, params: { cell: m } }) as string; // saved before the parent link
    const free = e.exec('add_block', { type: 'fence', position: [0, 0, 0] }) as string;
    const B = (id: string) => e.doc.blocks.find(x => x.id === id)!;
    e.exec('move', { id: m, by: [500, -500] });
    expect(B(a).transform.position).toEqual([11500, 4500, 0]); expect(B(b).transform.position).toEqual([10500, 5500, 700]); expect(B(free).transform.position).toEqual([0, 0, 0]);
    e.exec('move', { id: m, yaw: 90 }); // about the cell origin (10500, 4500): the robot 1000 mm ahead goes 1000 mm to the left
    expect(B(a).transform.position).toEqual([10500, 5500, 0]); expect(B(a).transform.rotation[2]).toBe(90); expect(B(b).transform.position).toEqual([9500, 4500, 700]); expect(B(b).transform.rotation[2]).toBe(180);
    const m2 = e.exec('duplicate', { id: m, offset: [20000, 0] }) as string;
    const kids = e.doc.blocks.filter(x => x.parent === m2); expect(kids.length).toBe(2); expect(kids[0]!.transform.position).toEqual([30500, 5500, 0]); expect(kids[1]!.params.cell).toBe(m2);
    e.exec('delete', { id: m });
    expect(e.doc.blocks.map(x => x.id).sort()).toEqual([free, ...kids.map(k => k.id)].sort());
    e.undo(); expect(e.doc.blocks.length).toBe(5);
    expect(() => e.exec('add_block', { type: 'model-part', position: [0, 0], parent: 'nope' })).toThrow(CommandError);
  });
});
