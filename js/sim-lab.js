/* ONE SIMULATION: scenario compare and optimisation (GA) for the factory laid out in Factory Builder.
 * The 3D run (js/sim-build.js) hands over the line as plain data (window.ONE_SIMB.graph: machines, cells, storages and
 * flows with their conveyor lengths and carrier drives); the engine (OneTwin.engine.buildFactoryLine) turns it into the
 * DES model both pages run. Same seeds on both sides, so a difference is the change, not the dice. */
(() => {
  'use strict';
  const E = window.OneTwin && window.OneTwin.engine, $ = id => document.getElementById(id);
  if (!E || !$('pg-cmp')) return;
  const C_A = '#3d86d6', C_B = '#b08a1a', C_DOT = '#5d6064', C_BEST = '#eec539';
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const f1 = v => (Number.isFinite(v) ? v.toFixed(Math.abs(v) < 10 ? 2 : 1) : '–'), f0 = v => Math.round(v).toLocaleString('ko-KR');

  /* ---------------------------------------------------------------- the line (from the 3D run) */
  let G = null, sig = '', TUN = [], CARS = [], byId = {}, NAMES = {};
  const build = p => E.buildFactoryLine(G, p);
  const label = id => NAMES[id] || id;
  function adopt(g) {
    G = g; TUN = E.factoryTunables(g).map(s => ({ ...s, name: s.name.startsWith(s.code + ' ') ? s.name.slice(s.code.length + 1) : s.name }));
    byId = Object.fromEntries(TUN.map(s => [s.id, s])); CARS = E.factoryCarriers(g);
    NAMES = {}; for (const n of build({}).nodes) NAMES[n.id] = n.name || n.id;
    for (const s of TUN) NAMES[s.id] = `${s.code} ${s.name}`;
    buildCompareForms(); buildGenes();
  }
  // the 3D run is rebuilt when it is reset: pick up its line whenever it changes, and offer the pages only for a line
  // with at least one machine and one flow
  setInterval(() => {
    const g = window.ONE_SIMB && window.ONE_SIMB.graph, ok = !!(g && g.links.length && E.factoryTunables(g).length);
    $('modes').hidden = !ok; if (!ok) { if (mode !== 'run') setMode('run'); return; }
    const s = JSON.stringify(g); if (s !== sig) { sig = s; try { adopt(JSON.parse(s)); } catch (e) { console.error('sim-lab', e); $('modes').hidden = true; } }
  }, 500);

  /* ---------------------------------------------------------------- modes */
  const PAGES = { run: null, cmp: $('pg-cmp'), opt: $('pg-opt') };
  let mode = 'run';
  function setMode(m) {
    mode = m;
    for (const [k, el] of Object.entries(PAGES)) if (el) el.hidden = k !== m;
    document.querySelectorAll('#modes button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
  }
  document.querySelectorAll('#modes button').forEach(b => (b.onclick = () => setMode(b.dataset.m)));

  /* ---------------------------------------------------------------- tooltip */
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; document.body.appendChild(tip);
  document.addEventListener('mousemove', e => {
    const g = e.target.closest && e.target.closest('[data-tip]');
    if (!g) { tip.hidden = true; return; }
    tip.innerHTML = g.dataset.tip; tip.hidden = false;
    const r = tip.getBoundingClientRect();
    tip.style.left = Math.min(innerWidth - r.width - 8, e.clientX + 12) + 'px'; tip.style.top = Math.max(8, e.clientY - r.height - 10) + 'px';
  });

  /* ---------------------------------------------------------------- a small SVG chart frame */
  function nice(lo, hi, n = 4) {
    if (!(hi - lo > 1e-9)) { hi = lo + 1; lo = lo - 1; }
    const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].map(m => m * p).find(m => m >= raw);
    const a = Math.floor(lo / st) * st, b = Math.ceil(hi / st) * st, ticks = [];
    for (let v = a; v <= b + st / 2; v += st) ticks.push(+v.toFixed(6));
    return { lo: a, hi: b, ticks };
  }
  function frame({ w = 640, h = 240, x, y, xTicks, yTicks, xFmt = String, yFmt = String, xLabel = '', yLabel = '' }) {
    const m = { l: 52, r: 14, t: 12, b: 34 }, X = v => m.l + (v - x[0]) / (x[1] - x[0] || 1) * (w - m.l - m.r), Y = v => h - m.b - (v - y[0]) / (y[1] - y[0] || 1) * (h - m.t - m.b);
    let s = '';
    for (const t of yTicks) s += `<line x1="${m.l}" x2="${w - m.r}" y1="${Y(t)}" y2="${Y(t)}" style="stroke:var(--line,#1c1d1f)"/><text x="${m.l - 6}" y="${Y(t) + 3.5}" text-anchor="end">${yFmt(t)}</text>`;
    for (const t of xTicks) s += `<text x="${X(t)}" y="${h - m.b + 15}" text-anchor="middle">${xFmt(t)}</text>`;
    s += `<line x1="${m.l}" x2="${w - m.r}" y1="${h - m.b}" y2="${h - m.b}" style="stroke:var(--dim,#3a3c40)"/>`;
    if (xLabel) s += `<text x="${(m.l + w - m.r) / 2}" y="${h - 4}" text-anchor="middle">${esc(xLabel)}</text>`;
    if (yLabel) s += `<text x="12" y="${(m.t + h - m.b) / 2}" text-anchor="middle" transform="rotate(-90 12 ${(m.t + h - m.b) / 2})">${esc(yLabel)}</text>`;
    return { X, Y, svg: body => `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img">${s}${body}</svg>` };
  }
  const dot = (cx, cy, r, fill, tipHtml, ring = 'var(--panel,#0a0a0b)') => `<g data-tip="${esc(tipHtml)}"><circle cx="${cx}" cy="${cy}" r="9" fill="transparent"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${ring}" stroke-width="2"/></g>`;

  /* ================================================================ scenario compare */
  /* Each side is a saved simulation, picked by its name (user 2026-12-20): the one open now or another from the saved list
     (js/sim-saves.js). A save's line is the one its own 3D run measured (kept with the save the first time it is opened; a
     save not opened yet is opened once in a hidden frame to measure it). Values typed here go on top of the save's own. */
  const SV = window.OneSimSaves, curId = () => new URLSearchParams(location.search).get('sim') || (SV && SV.current) || null, saves = () => (SV ? SV.list() : []);
  // seconds a part at this machine alone (a furnace: time of a charge ÷ parts in it ÷ furnaces)
  const eff = s => (s.mode === 'batch' && s.batchSize ? s.batchTime / s.batchSize : s.ct) / Math.max(1, s.parallel);
  const slowest = () => TUN.slice().sort((a, b) => eff(b) / Math.max(0.01, b.ok) - eff(a) / Math.max(0.01, a.ok));
  const PAR = { piece: '동시 처리 수 (대)', manual: '동시 작업 인원 (명)', batch: '대수 (기)' };
  const sideData = g => { const tun = E.factoryTunables(g).map(s => ({ ...s, name: s.name.startsWith(s.code + ' ') ? s.name.slice(s.code.length + 1) : s.name })), names = {};
    for (const n of E.buildFactoryLine(g, {}).nodes) names[n.id] = n.name || n.id; for (const t of tun) names[t.id] = `${t.code} ${t.name}`;
    return { G: g, TUN: tun, CARS: E.factoryCarriers(g), byId: Object.fromEntries(tun.map(t => [t.id, t])), NAMES: names }; };
  const SIDES = [{ key: 'A', color: C_A, id: null, d: null, note: '' }, { key: 'B', color: C_B, id: null, d: null, note: '' }];
  const sideOf = k => SIDES[k === 'A' ? 0 : 1], nameOf = id => saves().find(x => x.id === id)?.name || G?.name || '시뮬레이션';
  /** the line of a saved simulation: the open one's is here; another's is kept with the save, or measured now in a hidden frame */
  function graphOf(id) {
    if (!id || id === curId()) return Promise.resolve(G);
    const have = SV.graph(id); if (have) return Promise.resolve(have);
    return new Promise((res, rej) => { const f = document.createElement('iframe'); f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
      f.style.cssText = 'position:fixed;left:-2000px;top:0;width:960px;height:600px;border:0;visibility:hidden';
      f.src = `${location.pathname}?sim=${encodeURIComponent(id)}&measure=1`; document.body.appendChild(f);
      const t0 = Date.now(), iv = setInterval(() => { const g = SV.graph(id); if (!g && Date.now() - t0 < 40000) return; clearInterval(iv); f.remove(); g ? res(g) : rej(new Error('이 시뮬레이션의 라인을 읽지 못했습니다 · 목록에서 한 번 열어 본 뒤 다시 골라 주세요')); }, 400); });
  }
  function formHtml(side) {
    let h = `<div class="card" data-side="${side.key}"><h3><span class="sw" style="background:${side.color}"></span>${esc(nameOf(side.id))}</h3>`;
    if (!side.d) return h + `<p class="note">${esc(side.note || '불러오는 중…')}</p></div>`;
    const { TUN: tun, CARS: cars, byId: by, NAMES: nm } = side.d;
    h += '<div class="fields">';
    const inp = (s, k, label, def, attr) => `<span class="lab" title="${esc(s.name)}"><b>${esc(s.code)}</b>${label}</span><input type="number" ${attr} data-k="${k}" data-id="${esc(s.id)}" data-def="${def}" value="${def}">`;
    for (const s of tun) {
      // what there is to change follows how the machine works (its 공정 조건 from the builder)
      if (s.mode === 'batch' && s.batchSize) { h += inp(s, 'bsz', `${esc(s.name)} 1회 수용량 (개)`, s.batchSize, 'min="1" step="10"') + inp(s, 'bh', '1회 가동 시간 (시간)', +(s.batchTime / 3600).toFixed(2), 'min="0.1" step="0.5"'); }
      else h += inp(s, 'ct', `${esc(s.name)} ${s.mode === 'manual' ? '1인 작업 시간' : '사이클'} (s)`, s.ct, 'min="0.5" step="0.5"');
      h += inp(s, 'par', PAR[s.mode], s.parallel, 'min="1" max="50" step="1"');
      if (s.mode !== 'batch') h += inp(s, 'ok', '양품률 (%)', +(s.ok * 100).toFixed(2), 'min="50" max="100" step="0.5"');
      h += inp(s, 'buf', s.mode === 'batch' ? '투입 대기 추가 자리 (개)' : '앞 대기 자리 (개)', 0, `min="0" max="${s.mode === 'batch' ? 2000 : 20}" step="1"`);
    }
    for (const c of cars) { const s = { id: c.id, code: c.via, name: nm[c.id] || c.id }, n2 = `${esc(by[c.from]?.code || '')} → ${esc(by[c.to]?.code || '')}`;
      h += inp(s, 'cnt', `${n2} 대수 (대)`, c.count, 'min="1" max="20" step="1"') + inp(s, 'load', `${n2} 1회 적재 (개)`, c.load, 'min="1" max="500" step="1"'); }
    return h + '</div></div>';
  }
  const inputs = k => [...document.querySelectorAll(`#scnForms .card[data-side="${k}"] input[data-k]`)];
  const mark = el => el.classList.toggle('chg', Math.abs(+el.value - +el.dataset.def) > 1e-9);
  function readSide(k) {
    const p = { stations: {}, extraBuffer: {}, carriers: {} };
    for (const el of inputs(k)) {
      const v = +el.value; if (!Number.isFinite(v) || Math.abs(v - +el.dataset.def) < 1e-9) continue;
      const id = el.dataset.id, f = el.dataset.k;
      if (f === 'buf') p.extraBuffer[id] = Math.max(0, Math.min(2000, Math.round(v)));
      else if (f === 'cnt' || f === 'load') (p.carriers[id] ??= {})[f === 'cnt' ? 'count' : 'load'] = Math.max(1, Math.round(v));
      else { const o = (p.stations[id] ??= {}); if (f === 'ct') o.ct = Math.max(0.5, v); else if (f === 'par') o.parallel = Math.max(1, Math.round(v)); else if (f === 'bsz') o.batchSize = Math.max(1, Math.round(v)); else if (f === 'bh') o.batchTime = Math.max(60, v * 3600); else o.okRate = Math.max(0.5, Math.min(1, v / 100)); }
    }
    return p;
  }
  function writeSide(k, p) {
    for (const el of inputs(k)) {
      const st = p.stations?.[el.dataset.id], b = p.extraBuffer?.[el.dataset.id], c = p.carriers?.[el.dataset.id], f = el.dataset.k, d = el.dataset.def;
      el.value = f === 'ct' ? (st?.ct ?? d) : f === 'ok' ? (st?.okRate !== undefined ? +(st.okRate * 100).toFixed(1) : d) : f === 'par' ? (st?.parallel ?? d) : f === 'bsz' ? (st?.batchSize ?? d)
        : f === 'bh' ? (st?.batchTime !== undefined ? +(st.batchTime / 3600).toFixed(2) : d) : f === 'cnt' ? (c?.count ?? d) : f === 'load' ? (c?.load ?? d) : (b ?? 0);
      mark(el);
    }
  }
  const changed = p => Object.keys(p.stations).length + Object.keys(p.extraBuffer).length + Object.keys(p.carriers).length > 0;
  function drawSide(side) { const el = document.querySelector(`#scnForms .card[data-side="${side.key}"]`); if (el) el.outerHTML = formHtml(side); else $('scnForms').insertAdjacentHTML('beforeend', formHtml(side)); }
  let pickSeq = 0;
  function setSide(side, id) { const my = ++pickSeq; side.id = id; side.d = null; side.note = ''; side.my = my; drawSide(side); $('cmpOut').hidden = true;
    graphOf(id).then(g => { if (side.my !== my) return; side.d = sideData(g); drawSide(side); autoRun(); }, e => { if (side.my !== my) return; side.note = e.message; drawSide(side); $('cmpBusy').textContent = e.message; $('condFold').open = true; }); }
  /* the result first (user 2026-12-20): as soon as both saves are read the comparison runs by itself; a furnace that runs for
     hours picks the 5-day measure unless the user has chosen one */
  let shiftPicked = false; $('shift').addEventListener('change', () => { shiftPicked = true; });
  function autoRun() { const [A, B] = SIDES; if (!A.d || !B.d) return;
    const longest = Math.max(0, ...[A, B].flatMap(sd => sd.d.TUN.map(t => (t.mode === 'batch' ? t.batchTime : 0)))); if (!shiftPicked) $('shift').value = longest >= 3600 ? '120' : '8';
    runCompare(); }
  $('scnForms').addEventListener('input', e => { if (e.target.matches('input[data-k]')) mark(e.target); });
  for (const k of ['A', 'B']) $('sv' + k).addEventListener('change', e => setSide(sideOf(k), e.target.value));
  function buildCompareForms() {
    // A = the saved simulation open now; B = the one picked before if it is still there, else the next in the list
    const list = saves(), cur = curId(), [A, B] = SIDES, keepB = B.id && list.some(x => x.id === B.id) ? B.id : (list.find(x => x.id !== cur)?.id ?? cur);
    const opts = (list.length ? list : [{ id: cur || '', name: nameOf(cur) }]).map(x => `<option value="${esc(x.id)}">${esc(x.name)}${x.id === cur ? ' (지금 연 것)' : ''}</option>`).join('');
    $('svA').innerHTML = opts; $('svB').innerHTML = opts; $('svA').value = cur || ''; $('svB').value = keepB || '';
    $('scnForms').innerHTML = ''; setSide(A, cur); setSide(B, keepB);
    $('cmpBusy').textContent = list.length < 2 ? '시뮬레이션이 하나뿐입니다 · ONE BUILDER에서 다른 안을 저장하면 여기서 골라 비교합니다' : '';
  }

  // the day's output is the headline (the hero above the table); the table holds the rest
  const KPI = [
    { k: 'leadTime', label: '리드타임', unit: '시간', fmt: v => (v / 3600).toFixed(1), up: false },
    { k: 'wip', label: '평균 재공', unit: '개', fmt: f0, up: false },
    { k: 'throughputPerHour', label: '시간당 생산', unit: '개/시간', fmt: v => v.toFixed(1), up: true },
    { k: 'ngRate', label: '불량률', unit: '%', fmt: v => v.toFixed(2), up: false },
  ];

  $('runCmp').onclick = () => runCompare();
  function runCompare() {
    if (!G) return;
    const reps = +$('reps').value, shift = +$('shift').value, target = Math.max(0, +$('target').value || 0);
    const run = { ...E.runWindow(shift), seeds: Array.from({ length: reps }, (_, i) => i + 1), target };
    const [A, B] = SIDES; if (!A.d || !B.d) { $('cmpBusy').textContent = '시뮬레이션의 라인을 아직 불러오는 중입니다'; return; }
    const pa = readSide('A'), pb = readSide('B');
    // named by the saved simulations; values changed here are said so, and the same save twice is told apart
    let na = nameOf(A.id) + (changed(pa) ? ' · 값 변경' : ''), nb = nameOf(B.id) + (changed(pb) ? ' · 값 변경' : ''); if (na === nb) { na += ' (A)'; nb += ' (B)'; }
    if (target) { pa.targetPerDay = target; pb.targetPerDay = target; }
    const longest = Math.max(0, ...[[A, pa], [B, pb]].flatMap(([sd, p]) => sd.d.TUN.map(s => (s.mode === 'batch' ? Math.max(s.batchTime, p.stations[s.id]?.batchTime || 0) : 0))));
    if (!E.longEnough(run, longest)) { $('cmpBusy').textContent = `한 번에 ${(longest / 3600).toFixed(1)}시간 도는 설비가 있습니다 · 측정을 일 단위(2일 이상)로 골라 주세요`; return; }
    $('runCmp').disabled = true; $('cmpBusy').textContent = `계산 중… (${reps}회 × 2안, ${(run.horizon / 3600)}시간씩)`;
    setTimeout(() => {
      try {
        const t0 = performance.now();
        const a = E.runScenario(na, pa, run, p => E.buildFactoryLine(A.d.G, p)), b = E.runScenario(nb, pb, run, p => E.buildFactoryLine(B.d.G, p)), rows = E.compare(a, b);
        // whether a save can make the target is read from a run that is not held to it (E.meetsTarget)
        const free = (nm, p, sd) => (target ? E.runScenario(nm, { ...p, targetPerDay: undefined }, run, q => E.buildFactoryLine(sd.d.G, q)) : null), cap = { A: free(na, pa, A), B: free(nb, pb, B) };
        renderCompare(a, b, rows, run, pa, pb, cap);
        $('cmpBusy').textContent = `완료 · ${((performance.now() - t0) / 1000).toFixed(1)}초`;
      } catch (e) { console.error(e); $('cmpBusy').textContent = '계산하지 못했습니다: ' + e.message; }
      $('runCmp').disabled = false;
    }, 30);
  };

  function renderCompare(a, b, rows, run, pa, pb, cap) {
    $('cmpOut').hidden = false;
    const noLt = r => r.runs.every(x => !x.leadTime.n);
    const pm = (s, k, r) => (k.k === 'leadTime' && noLt(r) ? '–' : k.fmt(s.mean));
    const [SA, SB] = SIDES, lab = (sd, id) => (id === 'PLAN' ? '목표 생산량' : sd.d.NAMES[id] || id);
    /* the headline: what each save makes a day, against the plan, and what holds it back; the difference between them */
    { const side = (r, sd, col) => { const v = r.kpi.perDay.mean, max = cap[sd.key]?.kpi.perDay, met = max ? E.meetsTarget(cap[sd.key], run.target) : null;
        const say = { yes: ['good', 'busy', '목표 달성'], no: ['bad', 'down', max ? `목표 미달 (${f0(Math.max(1, run.target - max.mean))}개 부족)` : ''], unsure: ['', 'blocked', '판단 보류 (오차 범위 안) · 반복을 늘려 보세요'] }[met];
        return `<div class="side" style="--c:${col}"><div class="nm" title="${esc(r.name)}">${esc(r.name)}</div><div class="big">${f0(v)}<small>(개/일)</small></div>
          ${run.target ? `<div class="meter"><i style="width:${Math.min(100, v / run.target * 100)}%;background:var(--${say[1]})"></i></div><div class="st ${say[0]}"><b>${say[2]}</b> · 최대 ${f0(max.mean)}개/일</div>` : ''}
          <div class="bn">병목 <b>${esc(lab(sd, r.bottleneck))}</b></div></div>`; };
      const d = rows.find(x => x.kpi === 'perDay'), sg = d.delta > 0 ? '+' : d.delta < 0 ? '−' : '';
      $('hero').innerHTML = side(a, SA, C_A) + `<div class="mid"><span>차이 (개/일)</span><b class="${!d.significant ? '' : d.delta > 0 ? 'good' : 'bad'}">${sg}${f0(Math.abs(d.delta))}</b><span>${!d.significant ? '차이 없음' : `${d.pct >= 0 ? '+' : ''}${d.pct.toFixed(1)}%`}</span></div>` + side(b, SB, C_B); }
    let h = `<tr><th></th><th><span style="color:${C_A}">■</span> A</th><th><span style="color:${C_B}">■</span> B</th><th>차이</th><th></th></tr>`;
    for (const k of KPI) {
      const r = rows.find(x => x.kpi === k.k), better = k.up ? r.delta > 0 : r.delta < 0;
      const v = !r.significant ? '<span class="verdict">차이 없음</span>' : better ? '<span class="verdict up">▲ 개선</span>' : '<span class="verdict down">▼ 악화</span>';
      const sign = r.delta > 0 ? '+' : r.delta < 0 ? '−' : '';
      h += `<tr><td>${k.label} <small style="color:var(--dim);margin-left:2px">(${k.unit})</small></td><td>${pm(a.kpi[k.k], k, a)}</td><td>${pm(b.kpi[k.k], k, b)}</td><td>${sign}${k.fmt(Math.abs(r.delta))}</td><td>${v}</td></tr>`;
    }
    $('kt').innerHTML = h;
    /* each repeat's own figure, side by side (user 2026-12-20: the dot chart was hard to read): what a day makes with that
       seed in A and in B, and the difference; the mean at the bottom */
    { const day = r => r.runs.map(x => (x.produced / x.measured) * 86400), va = day(a), vb = day(b), df = (x, y) => { const d = y - x; return `<td class="${Math.abs(d) < 0.5 ? '' : d > 0 ? 'good' : 'bad'}">${d > 0 ? '+' : d < 0 ? '−' : ''}${f0(Math.abs(d))}</td>`; };
      const avg = xs => xs.reduce((p, q) => p + q, 0) / xs.length;
      $('seedChart').innerHTML = `<table class="kt"><tr><th>반복</th><th><span style="color:${C_A}">■</span> A</th><th><span style="color:${C_B}">■</span> B</th><th>차이</th></tr>`
        + run.seeds.map((sd, i) => `<tr><td>${i + 1}회차</td><td>${f0(va[i])}</td><td>${f0(vb[i])}</td>${df(va[i], vb[i])}</tr>`).join('')
        + `<tr style="font-weight:600"><td>평균</td><td>${f0(avg(va))}</td><td>${f0(avg(vb))}</td>${df(avg(va), avg(vb))}</tr></table>`; }

    const hand = (s, p, sd) => {
      const label = id => lab(sd, id), c = E.factoryCapacity(sd.d.G, p), sim = s.kpi.throughputPerHour.mean;
      return `<div style="margin-bottom:10px"><b style="color:inherit;font-family:var(--sans)">${esc(s.name)}</b><br>
        ${c ? `가장 느린 공정 ${esc(label(c.id))} ${c.cycle.toFixed(1)}초 → 손계산 상한 <b>${c.perHour.toFixed(1)}</b> (개/시간)<br>
        시뮬 <b>${sim.toFixed(1)}</b> (개/시간)${c.perHour > 0 ? ` (변동·불량·대기로 ${Math.max(0, (1 - sim / c.perHour) * 100).toFixed(1)}% 낮음)` : ''}<br>` : ''}
        시뮬 병목 <b>${esc(label(s.bottleneck))}</b></div>`;
    };
    $('hand').innerHTML = hand(a, pa, SA) + hand(b, pb, SB);

    /* the two saves need not be the same line: a machine is matched by its code (M02 in A and M02 in B are the same place even
       when one is the manual station and the other the automatic cell), a carrier by its ends; both names are shown when they differ */
    const rowsOf = (r, sd) => Object.fromEntries(Object.entries(r.utilisation).map(([id, u]) => { const t = sd.d.byId[id]; return [t ? t.code : lab(sd, id), { u, name: lab(sd, id) }]; })), ua = rowsOf(a, SA), ubn = rowsOf(b, SB), load = x => (x ? x.u.busy + x.u.down : 0);
    const ids = [...new Set([...Object.keys(ua), ...Object.keys(ubn)])].sort((x, y) => Math.max(load(ua[y]), load(ubn[y])) - Math.max(load(ua[x]), load(ubn[x]))).slice(0, 8);
    const bar = x => { if (!x) return '<div class="u"><span>–</span></div>'; const u = x.u;
      return `<div class="u" data-tip="${esc(`${x.name}<br>가동 ${(u.busy * 100).toFixed(0)}% · 막힘 ${(u.blocked * 100).toFixed(0)}% · 고장 ${(u.down * 100).toFixed(0)}%`)}"><u style="width:${u.busy * 100}%;background:var(--busy)"></u><u style="width:${u.blocked * 100}%;background:var(--blocked)"></u><u style="width:${u.down * 100}%;background:var(--down)"></u><span>${(u.busy * 100).toFixed(0)}%</span></div>`; };
    let ub = `<span></span><span class="hd"><span style="color:${C_A}">■</span> A</span><span class="hd"><span style="color:${C_B}">■</span> B</span>`;
    for (const id of ids) { const x = ua[id], y = ubn[id], rest = n => (n.startsWith(id + ' ') ? n.slice(id.length + 1) : n), nm = x && y && x.name !== y.name ? `${x.name} / ${rest(y.name)}` : (x || y).name;
      ub += `<span class="id" title="${esc(nm)}" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(nm)}</span>${bar(x)}${bar(y)}`; }
    $('ub').style.gridTemplateColumns = 'minmax(90px,200px) 1fr 1fr'; $('ub').innerHTML = ub;
  }

  /* ================================================================ optimisation (GA) */
  let GENES = [];
  function buildGenes() {
    const sl = slowest(), top = new Set(sl.slice(0, 2).map(s => s.id));
    // default costs scale with the line: a 10 % faster cycle costs 5 % of today's output, a waiting place 1 %
    const cap = E.factoryCapacity(G)?.perHour || 1, cost = f => +Math.max(0.01, cap * f).toPrecision(2);
    GENES = [];
    for (const s of sl.filter(x => x.mode !== 'batch')) GENES.push({ on: top.has(s.id), gene: E.ctGene(s.id, `${s.code} 사이클 단축`, s.ct), cost: cost(0.05), unit: '1단계 (−10%)', show: v => (v ? `−${v * 10}% (${(s.ct * (1 - 0.1 * v)).toFixed(1)} s)` : '그대로') });
    for (const s of sl.slice(0, 3)) GENES.push({ on: s.id === sl[0].id, gene: E.bufferGene(s.id, `${s.code} 앞 대기 자리`, 4), cost: cost(0.01), unit: '자리 1개', show: v => `${v}개` });
    $('genes').innerHTML = GENES.map((g, i) => `<span class="lab"><label style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" data-g="${i}" ${g.on ? 'checked' : ''} style="width:auto">${esc(g.gene.label)} <span style="color:var(--dim)">(${g.gene.min}–${g.gene.max}) · 비용/${esc(g.unit)}</span></label></span><input type="number" step="any" min="0" data-gc="${i}" value="${g.cost}">`).join('');
    if (!hoursPicked) $('ga_hours').value = longestBatch() >= 3600 ? '120' : '8';
    if (ga) { clearTimeout(ga.timer); ga = null; } $('runOpt').disabled = false; $('stopOpt').disabled = true;
    $('optBusy').textContent = ''; $('gaChart').innerHTML = ''; $('paretoChart').innerHTML = ''; $('bestBox').innerHTML = '<span class="busy">시작하면 표시됩니다</span>';
  }
  const SET = [{ k: 'population', label: '세대당 후보 수', v: 12, min: 4, max: 40 }, { k: 'generations', label: '세대 수', v: 10, min: 2, max: 40 }, { k: 'seeds', label: '후보마다 시뮬 반복', v: 2, min: 1, max: 5 }, { k: 'seed', label: '탐색 난수 시드', v: 1, min: 1, max: 99 }];
  $('gaSet').innerHTML = SET.map(s => `<span class="lab">${s.label}</span><input type="number" min="${s.min}" max="${s.max}" step="1" id="ga_${s.k}" value="${s.v}">`).join('');
  // the same measures as scenario compare; a line with a furnace that runs for hours starts at 5 days (buildGenes)
  $('gaSet').insertAdjacentHTML('beforeend', `<span class="lab">측정</span><select id="ga_hours">${[...$('shift').options].map(o => `<option value="${o.value}">${o.textContent}</option>`).join('')}</select>`);
  const longestBatch = () => Math.max(0, ...TUN.map(t => (t.mode === 'batch' ? t.batchTime : 0)));
  let hoursPicked = false; $('ga_hours').addEventListener('change', () => { hoursPicked = true; });
  const setv = k => { const s = SET.find(x => x.k === k); return Math.max(s.min, Math.min(s.max, Math.round(+$('ga_' + k).value || s.v))); };

  let ga = null;
  $('stopOpt').onclick = () => { if (ga) { clearTimeout(ga.timer); ga.stopped = true; finishOpt('멈춤'); } };
  $('runOpt').onclick = () => {
    if (!G) return;
    const sel = GENES.filter((g, i) => (g.cost = Math.max(0, +document.querySelector(`[data-gc="${i}"]`).value || 0), document.querySelector(`[data-g="${i}"]`).checked));
    if (!sel.length) { $('optBusy').textContent = '찾을 항목을 하나 이상 고르세요'; return; }
    const win = E.runWindow(+$('ga_hours').value), longest = longestBatch();
    if (!E.longEnough(win, longest)) { $('optBusy').textContent = `한 번에 ${(longest / 3600).toFixed(1)}시간 도는 설비가 있습니다 · 측정을 일 단위(2일 이상)로 골라 주세요`; return; }
    const opts = {
      genes: sel.map(g => g.gene), base: {}, population: setv('population'), generations: setv('generations'), seed: setv('seed'),
      ...win, evalSeeds: Array.from({ length: setv('seeds') }, (_, i) => 11 + i),
      costPerUnit: Object.fromEntries(sel.map(g => [g.gene.key, g.cost])), build,
    };
    ga = { hours: $('ga_hours').value, it: E.optimizeSteps(opts), gens: [], all: new Map(), sel, opts, timer: null, stopped: false, t0: performance.now() };
    $('runOpt').disabled = true; $('stopOpt').disabled = false;
    const step = () => {
      if (!ga || ga.stopped) return;
      let r; try { r = ga.it.next(); } catch (e) { console.error(e); $('optBusy').textContent = '계산하지 못했습니다: ' + e.message; finishOpt('오류'); return; }
      if (r.done) { finishOpt('완료'); return; }
      const g = r.value; ga.gens.push(g);
      for (const c of g.population) ga.all.set(c.genes.join(','), c);
      $('optBusy').textContent = `세대 ${g.index + 1} / ${opts.generations} · 후보 ${ga.all.size}개 평가`;
      drawGA(); ga.timer = setTimeout(step, 120);
    };
    $('optBusy').textContent = '첫 세대 계산 중…'; drawGA(); ga.timer = setTimeout(step, 30);
  };
  function finishOpt(word) { $('runOpt').disabled = false; $('stopOpt').disabled = true; if (ga) $('optBusy').textContent = `${word} · ${ga.gens.length}세대 · 후보 ${ga.all.size}개 · ${((performance.now() - ga.t0) / 1000).toFixed(1)}초`; }
  const paramsOf = (sel, genes) => { const p = {}; sel.forEach((g, i) => g.gene.apply(p, genes[i])); return p; };
  const describe = (genes, sep) => ga.sel.map((g, i) => `${g.gene.label} ${g.show(genes[i])}`).join(sep);

  function drawGA() {
    const G_ = ga.opts.generations, gens = ga.gens;
    if (!gens.length) { $('gaChart').innerHTML = ''; $('paretoChart').innerHTML = ''; return; }
    const allScores = gens.flatMap(g => g.population.map(c => c.score)), yy = nice(Math.min(...allScores), Math.max(...allScores));
    const F = frame({ w: 680, h: 260, x: [-0.5, G_ - 0.5], y: [yy.lo, yy.hi], xTicks: Array.from({ length: G_ }, (_, i) => i), yTicks: yy.ticks, xFmt: i => (i % Math.ceil(G_ / 10) === 0 ? String(i + 1) : ''), yFmt: v => v.toFixed(0), xLabel: '세대', yLabel: '점수' });
    let body = '';
    for (const g of gens) for (const c of g.population) body += dot(F.X(g.index) + ((c.genes.reduce((a, v) => a * 31 + v, 7) % 9) - 4) * 1.6, F.Y(c.score), 2.6, C_DOT, `세대 ${g.index + 1}<br>${describe(c.genes, ' · ')}<br>생산 ${f1(c.throughput)} − 비용 ${f1(c.cost)} = ${f1(c.score)}`, 'none');
    const line = (vals, color, dash = '') => `<polyline fill="none" stroke="${color}" stroke-width="2" ${dash ? `stroke-dasharray="${dash}"` : ''} points="${vals.map((v, i) => `${F.X(i)},${F.Y(v)}`).join(' ')}"/>`;
    body += line(gens.map(g => g.mean), C_A, '4 3') + line(gens.map(g => g.best.score), C_B);
    const lb = gens[gens.length - 1];
    body += dot(F.X(lb.index), F.Y(lb.best.score), 4.5, C_BEST, `세대 ${lb.index + 1} 최고 ${f1(lb.best.score)}`);
    $('gaChart').innerHTML = `<div class="bar" style="font-size:11.5px;color:var(--mute);margin-bottom:6px"><span><span style="color:${C_B}">━</span> 세대 최고</span><span><span style="color:${C_A}">┅</span> 세대 평균</span><span><span style="color:${C_DOT}">●</span> 후보</span></div>` + F.svg(body);

    // the pick is the best score among the candidates that make anything: a line that makes nothing is never recommended, however cheap
    const able = [...ga.all.values()].filter(c => c.throughput > 0), best = lb.best.throughput > 0 || !able.length ? lb.best : able.reduce((a, c) => (c.score > a.score ? c : a)), base = [...ga.all.values()].find(c => c.genes.every(v => v === 0));
    if (!able.length) { $('bestBox').innerHTML = '<span class="busy">측정 시간 안에 완성품이 나오지 않아 고를 수 없습니다 · 측정을 늘려 주세요</span>'; return; }
    $('bestBox').innerHTML = `<div class="gv">${ga.sel.map((g, i) => `<span>${esc(g.gene.label)}</span><span>${esc(g.show(best.genes[i]))}</span>`).join('')}</div>
      <div class="gv" style="border-top:1px solid var(--line);padding-top:6px"><span>시간당 생산</span><span>${f1(best.throughput)} 개/h</span><span>투자 비용 (환산)</span><span>${f1(best.cost)}</span><span>점수</span><span style="color:var(--accent)">${f1(best.score)}</span>${base ? `<span>현재안 (개선 없음)</span><span>${f1(base.throughput)} 개/h · 점수 ${f1(base.score)}</span>` : ''}</div>
      <div class="bar" style="margin-top:6px"><button class="btn pri" id="bestCmp">시나리오 비교에 넣기</button></div>`;
    // both sides = the saved simulation open now: A as saved, B with the best candidate's values on top
    $('bestCmp').onclick = () => { const [A, B] = SIDES, d = sideData(G), p = paramsOf(ga.sel, best.genes); for (const sd of [A, B]) { sd.my = ++pickSeq; sd.id = curId(); sd.d = d; sd.note = ''; drawSide(sd); } writeSide('B', p); $('svA').value = $('svB').value = curId() || ''; $('condFold').open = true; $('shift').value = ga.hours; shiftPicked = true; /* measured as long as the optimiser did */ setMode('cmp'); runCompare(); };

    const all = [...ga.all.values()], xx = nice(0, Math.max(1, ...all.map(c => c.cost))), ty = nice(Math.min(...all.map(c => c.throughput)), Math.max(...all.map(c => c.throughput)));
    const P = frame({ w: 1100, h: 260, x: [xx.lo, xx.hi], y: [ty.lo, ty.hi], xTicks: xx.ticks, yTicks: ty.ticks, xFmt: v => v.toFixed(0), yFmt: v => v.toFixed(0), xLabel: '투자 비용 (시간당 생산 환산)', yLabel: '개/h' });
    let pb = '';
    for (const c of all) if (c !== best) pb += dot(P.X(c.cost), P.Y(c.throughput), 3, C_DOT, `${describe(c.genes, ' · ')}<br>생산 ${f1(c.throughput)} · 비용 ${f1(c.cost)} · 점수 ${f1(c.score)}`, 'none');
    pb += dot(P.X(best.cost), P.Y(best.throughput), 5.5, C_BEST, `최고안 · ${describe(best.genes, ' · ')}<br>생산 ${f1(best.throughput)} · 비용 ${f1(best.cost)} · 점수 ${f1(best.score)}`);
    $('paretoChart').innerHTML = P.svg(pb);
  }
})();
