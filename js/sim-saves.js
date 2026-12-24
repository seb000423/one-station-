// 시뮬레이션: ONE BUILDER의 「▶ 시뮬레이션 저장」이 그때의 공장과 내 설비를 통째로 복사해 두고,
// ONE SIMULATION은 이 목록에서 하나를 골라 재생합니다. 시뮬레이션은 이 브라우저(localStorage)에만 있습니다.
// 키가 one.build. 로 시작하므로 VR 연결(js/sim-link.js)이 헤드셋으로 같이 보냅니다.
//   one.build.sims         목록 [{ id, name, savedAt, machines, flows }] (새것이 앞)
//   one.build.simm.<id>    첫 사이클의 공정 시작 시각 (3D 실행이 잰 값)
//   one.build.sim.<id>     본문 { factory, machines }
//   one.build.sim.current  지금 SIMULATION에서 연 시뮬레이션 (헤드셋이 같은 것을 엽니다)
(() => {
  'use strict';
  const IDX = 'one.build.sims', CUR = 'one.build.sim.current', body = id => 'one.build.sim.' + id;
  const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));   // throws when the browser is full: the caller says so
  const GV = 4, MV = 4;
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const list = () => { const l = read(IDX); return Array.isArray(l) ? l.filter(x => x && x.id) : []; };
  const summary = f => ({ machines: (f.machines || []).length, flows: (f.flows || f.process?.flows || []).length });
  // 예시 공정 A · B: always in ONE MONITOR's list, not stored — drawn from js/plant-machines.js when opened (the page that runs it has
  // window.OnePlant). Kept once made, so a run started again gets the same factory
  const EXAMPLES = [{ id: 'example-a', name: '예시 공정 A', note: '수동 도포', make: 'exampleA' }, { id: 'example-b', name: '예시 공정 B', note: '자동 도포', make: 'exampleB' }, { id: 'example-c', name: '구성안 C', note: '조립 · 도포 · 브레이징 · 검사', make: 'exampleC', unlisted: true }], made = {};
  const example = id => { const m = EXAMPLES.find(x => x.id === id); return m && window.OnePlant ? (made[id] = made[id] || { ...m, factory: window.OnePlant[m.make](), machines: {} }) : null; };
  window.OneSimSaves = {
    list, examples: EXAMPLES,
    get(id) { const ex = example(id); if (ex) return ex; const m = list().find(x => x.id === id), b = m && read(body(id)); return b && b.factory ? { ...m, ...b } : null; },
    save({ name, factory, machines }) {
      const meta = { id: newId(), name: String(name || factory?.meta?.name || '시뮬레이션').slice(0, 80), savedAt: new Date().toISOString(), ...summary(factory || {}) };
      try { write(body(meta.id), { factory, machines: machines || {} }); write(IDX, [meta, ...list()]); }
      catch (e) { try { localStorage.removeItem(body(meta.id)); } catch { /* */ }
        throw new Error('브라우저 저장 공간이 부족합니다 · SIMULATION 목록에서 안 쓰는 시뮬레이션을 지우고 다시 저장해 주세요'); }
      return meta;
    },
    rename(id, name) { const l = list(), m = l.find(x => x.id === id); if (!m || !String(name).trim()) return; m.name = String(name).trim().slice(0, 80); write(IDX, l); },
    remove(id) { try { localStorage.removeItem(body(id)); localStorage.removeItem('one.build.simg.' + id); localStorage.removeItem('one.build.simm.' + id); write(IDX, list().filter(x => x.id !== id)); if (read(CUR) === id) localStorage.removeItem(CUR); } catch { /* */ } },
    /* the save's line as its 3D run measured it (machines, flows, carrier drives), kept so scenario compare can run a save
       that is not the one open; GV = the format's version (an older one is measured again) */
    graph(id) { const g = read('one.build.simg.' + id); return g && g.v === GV ? g.g : null; },
    setGraph(id, g) { try { write('one.build.simg.' + id, { v: GV, g }); } catch { /* full: compare measures it again */ } },
    /* when each phase of the first cycle really started (s), measured by the 3D run: the time bar is exact from the next opening
       on. MV = raise it when the run itself changes (speeds, stacking …), so old times are measured again */
    marks(id) { const m = read('one.build.simm.' + id); return m && m.v === MV && Array.isArray(m.t) ? m.t : null; },
    setMarks(id, t) { try { write('one.build.simm.' + id, { v: MV, t }); } catch { /* full: measured again */ } },
    get current() { return read(CUR); },
    set current(id) { try { if (id) write(CUR, id); else localStorage.removeItem(CUR); } catch { /* */ } },
  };
})();
