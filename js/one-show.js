// 보기 설정 하나로 쓰기: AMR 경로 켜고 끄기는 ONE BUILDER · ONE SIMULATION · ONE MONITOR가 같은 값을 읽고, 한 화면에서 바꾸면
// 열려 있는 다른 화면도 바로 따라 바뀝니다. 이 브라우저에만 남고 저장한 공장이나 시뮬레이션은 바뀌지 않습니다.
//   OneShow.routes · OneShow.setRoutes(on) · OneShow.onRoutes(fn) → 그만 듣기
(() => {
  'use strict';
  const KEY = 'one.show.routes', fns = new Set();
  const read = () => { try { const v = localStorage.getItem(KEY); if (v != null) return v !== '0';
    for (const k of ['one.build.show', 'one.sim.show']) { const o = JSON.parse(localStorage.getItem(k) || 'null'); if (o && o.routes === false) return false; } } catch (e) { /* storage off */ } return true; }; // the pages' own settings from before
  let on = read(); const tell = v => { if (v === on) return; on = v; for (const f of [...fns]) f(on); };
  addEventListener('storage', e => { if (e.key === KEY || e.key === null) tell(read()); });
  window.OneShow = { get routes() { return on; }, setRoutes(v) { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) { /* not remembered */ } tell(!!v); }, onRoutes(f) { fns.add(f); return () => fns.delete(f); } };
})();
