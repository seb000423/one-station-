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
  let G = null, sig = '', TUN = [], byId = {}, NAMES = {};
  const build = p => E.buildFactoryLine(G, p);
  const label = id => NAMES[id] || id;
  function adopt(g) {
    G = g; TUN = E.factoryTunables(g).map(s => ({ ...s, name: s.name.startsWith(s.code + ' ') ? s.name.slice(s.code.length + 1) : s.name }));
    byId = Object.fromEntries(TUN.map(s => [s.id, s]));
    NAMES = {}; for (const n of build({}).nodes) NAMES[n.id] = n.name || n.id;
    for (const s of TUN) NAMES[s.id] = `${s.code} ${s.name}`;
    buildCompareForms(); buildGenes();
  }
  // the 3D run is rebuilt when it is reset: pick up its line whenever it changes, and offer the pages only for a line
  // with at least one machine and one flow
  setInterval(() => {
    const g = window.ONE_SIMB && window.ONE_SIMB.graph, ok = !!(g && g.links.length && E.factoryTunables(g).length);
    $('modes').hidden = !ok; if (!ok) { if (mode !== 'run') setMode('run'); return; }
    const s = JSON.stringify({ ...g, scn: null }); if (s !== sig) { sig = s; try { adopt(JSON.parse(s)); } catch (e) { console.error('sim-lab', e); $('modes').hidden = true; } }
    // the 3D run playing a scenario says so, with the way back
    const sc = $('scn'), want = g.scn ? `3D: ${g.scn}` : '';
    if (sc.dataset.on !== want) { sc.dataset.on = want; sc.hidden = !want; sc.style.pointerEvents = 'auto';
      sc.innerHTML = want ? `${esc(want)} · 사이클·양품률 반영 <button class="btn" id="scnOff" style="margin-left:8px;padding:2px 8px;font-size:11px">원래 공장으로</button>` : '';
      if (want) $('scnOff').onclick = () => play3D(null); }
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
    for (const t of yTicks) s += `<line x1="${m.l}" x2="${w - m.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="#1c1d1f"/><text x="${m.l - 6}" y="${Y(t) + 3.5}" text-anchor="end">${yFmt(t)}</text>`;
    for (const t of xTicks) s += `<text x="${X(t)}" y="${h - m.b + 15}" text-anchor="middle">${xFmt(t)}</text>`;
    s += `<line x1="${m.l}" x2="${w - m.r}" y1="${h - m.b}" y2="${h - m.b}" stroke="#3a3c40"/>`;
    if (xLabel) s += `<text x="${(m.l + w - m.r) / 2}" y="${h - 4}" text-anchor="middle">${esc(xLabel)}</text>`;
    if (yLabel) s += `<text x="12" y="${(m.t + h - m.b) / 2}" text-anchor="middle" transform="rotate(-90 12 ${(m.t + h - m.b) / 2})">${esc(yLabel)}</text>`;
    return { X, Y, svg: body => `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img">${s}${body}</svg>` };
  }
  const dot = (cx, cy, r, fill, tipHtml, ring = '#0a0a0b') => `<g data-tip="${esc(tipHtml)}"><circle cx="${cx}" cy="${cy}" r="9" fill="transparent"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${ring}" stroke-width="2"/></g>`;

  /* ================================================================ scenario compare */
  const SIDES = [{ key: 'A', color: C_A, name: '현재안' }, { key: 'B', color: C_B, name: '개선안' }];
  const slowest = () => TUN.slice().sort((a, b) => b.ct / Math.max(0.01, b.ok) - a.ct / Math.max(0.01, a.ok));
  function formHtml(side) {
    let h = `<div class="card"><h3><span class="sw" style="background:${side.color}"></span><input id="nm${side.key}" value="${esc(side.name)}" style="background:transparent;border:0;border-bottom:1px solid var(--line);font-weight:600;font-size:13.5px;flex:1;min-width:0"><button class="btn" data-v3d="${side.key}" title="이 안의 사이클·양품률로 3D 실행 화면을 돌립니다 (공장은 그대로)">3D로 보기</button><button class="btn" data-apply="${side.key}" title="바뀐 값을 Factory Builder의 공장에 적용합니다 (Ctrl+Z로 되돌리기)">공장에 적용</button></h3><div class="fields">`;
    for (const s of TUN) {
      h += `<span class="lab" title="${esc(s.name)}"><b>${esc(s.code)}</b>${esc(s.name)} 사이클 (s)</span><input type="number" min="0.5" step="0.5" data-k="ct" data-id="${esc(s.id)}" data-def="${s.ct}" value="${s.ct}">`;
      h += `<span class="lab" title="${esc(s.name)}"><b>${esc(s.code)}</b>양품률 (%)</span><input type="number" min="50" max="100" step="0.5" data-k="ok" data-id="${esc(s.id)}" data-def="${+(s.ok * 100).toFixed(2)}" value="${+(s.ok * 100).toFixed(2)}">`;
      h += `<span class="lab" title="${esc(s.name)}"><b>${esc(s.code)}</b>앞 대기 자리 (개)</span><input type="number" min="0" max="20" step="1" data-k="buf" data-id="${esc(s.id)}" data-def="${s.buf}" value="${s.buf}">`;
    }
    return h + '</div></div>';
  }
  const inputs = k => [...document.querySelectorAll(`#scnForms .card:nth-child(${k === 'A' ? 1 : 2}) input[data-k]`)];
  const mark = el => el.classList.toggle('chg', Math.abs(+el.value - +el.dataset.def) > 1e-9);
  function readSide(k) {
    const p = { stations: {}, extraBuffer: {} };
    for (const el of inputs(k)) {
      if (el.dataset.k === 'buf') { const v = +el.value, b0 = byId[el.dataset.id]?.buf ?? 0; if (Number.isFinite(v) && Math.round(v) !== b0) p.extraBuffer[el.dataset.id] = Math.max(0, Math.min(20, Math.round(v))); continue; }
      const v = +el.value; if (!Number.isFinite(v) || Math.abs(v - +el.dataset.def) < 1e-9) continue;
      const id = el.dataset.id;
      if (el.dataset.k === 'buf') p.extraBuffer[id] = Math.max(0, Math.min(20, Math.round(v)));
      else { const o = (p.stations[id] ??= {}); if (el.dataset.k === 'ct') o.ct = Math.max(0.5, v); else o.okRate = Math.max(0.5, Math.min(1, v / 100)); }
    }
    return p;
  }
  function writeSide(k, p) {
    for (const el of inputs(k)) {
      const st = p.stations?.[el.dataset.id], b = p.extraBuffer?.[el.dataset.id];
      el.value = el.dataset.k === 'ct' ? (st?.ct ?? el.dataset.def) : el.dataset.k === 'ok' ? (st?.okRate !== undefined ? +(st.okRate * 100).toFixed(1) : el.dataset.def) : (b ?? el.dataset.def);
      mark(el);
    }
  }
  function buildCompareForms() {
    $('scnForms').innerHTML = SIDES.map(formHtml).join('');
    $('scnForms').querySelectorAll('[data-v3d]').forEach(b => (b.onclick = () => { const k = b.dataset.v3d; play3D({ name: $('nm' + k).value || k, params: readSide(k) }); }));
    $('scnForms').querySelectorAll('[data-apply]').forEach(b => (b.onclick = () => { const k = b.dataset.apply; applyToFactory($('nm' + k).value || k, readSide(k)); }));
    document.querySelectorAll('#scnForms input[data-k]').forEach(el => el.addEventListener('input', () => mark(el)));
    const sl = slowest(), b0 = sl[0], b1 = sl[1], r1 = v => +v.toFixed(1);
    const presets = [];
    if (b0) presets.push({ label: `${b0.code} 사이클 20% 단축`, name: `${b0.code} 20% 단축`, p: { stations: { [b0.id]: { ct: r1(b0.ct * 0.8) } } } });
    if (b0 && b1) presets.push({ label: `${b0.code}·${b1.code} 20% 단축`, name: `${b0.code}·${b1.code} 단축`, p: { stations: { [b0.id]: { ct: r1(b0.ct * 0.8) }, [b1.id]: { ct: r1(b1.ct * 0.8) } } } });
    if (b0) presets.push({ label: `${b0.code} 앞 대기 자리 +3`, name: `${b0.code} 앞 버퍼 3`, p: { extraBuffer: { [b0.id]: 3 } } });
    presets.push({ label: '모든 설비 10% 단축', name: '전체 10% 단축', p: { stations: Object.fromEntries(TUN.map(s => [s.id, { ct: r1(s.ct * 0.9) }])) } });
    if (b0) presets.push({ label: `${b0.code} 양품률 −5%p`, name: `${b0.code} 불량 증가`, p: { stations: { [b0.id]: { okRate: Math.max(0.5, b0.ok - 0.05) } } } });
    $('presets').innerHTML = '';
    for (const pr of presets) { const b = document.createElement('button'); b.className = 'btn'; b.textContent = pr.label; b.onclick = () => { writeSide('B', pr.p); $('nmB').value = pr.name; }; $('presets').appendChild(b); }
    if (presets[0]) { writeSide('B', presets[0].p); $('nmB').value = presets[0].name; }
    $('cmpOut').hidden = true; $('cmpBusy').textContent = `${G.name} · 설비 ${TUN.length}대 · 흐름 ${G.links.length}개`;
  }

  const KPI = [
    { k: 'throughputPerHour', label: '시간당 생산', unit: '개/h', fmt: f1, up: true },
    { k: 'perShift', label: '8시간당 생산', unit: '개', fmt: f0, up: true },
    { k: 'leadTime', label: '리드타임 (투입 → 완성)', unit: '분', fmt: v => f1(v / 60), up: false },
    { k: 'wip', label: '평균 재공', unit: '개', fmt: f1, up: false },
    { k: 'ngRate', label: 'NG 비율 (배출 ÷ 전체)', unit: '%', fmt: v => v.toFixed(2), up: false },
    { k: 'scrapped', label: 'NG 배출 수 (측정 구간)', unit: '개', fmt: f1, info: true },
  ];

  $('runCmp').onclick = () => {
    if (!G) return;
    const reps = +$('reps').value, shift = +$('shift').value;
    const run = { horizon: shift * 3600 + 3600, warmup: 3600, seeds: Array.from({ length: reps }, (_, i) => i + 1) };
    const pa = readSide('A'), pb = readSide('B'), na = $('nmA').value || '현재안', nb = $('nmB').value || '개선안';
    $('runCmp').disabled = true; $('cmpBusy').textContent = `계산 중… (${reps}회 × 2안, ${shift + 1}시간씩)`;
    setTimeout(() => {
      try {
        const t0 = performance.now();
        const a = E.runScenario(na, pa, run, build), b = E.runScenario(nb, pb, run, build), rows = E.compare(a, b);
        renderCompare(a, b, rows, run, pa, pb);
        $('cmpBusy').textContent = `완료 · ${((performance.now() - t0) / 1000).toFixed(1)}초`;
      } catch (e) { console.error(e); $('cmpBusy').textContent = '계산하지 못했습니다: ' + e.message; }
      $('runCmp').disabled = false;
    }, 30);
  };

  function renderCompare(a, b, rows, run, pa, pb) {
    $('cmpOut').hidden = false;
    const noLt = r => r.runs.every(x => !x.leadTime.n);
    const pm = (s, k, r) => (k.k === 'leadTime' && noLt(r) ? '–<small>측정 구간에 완성 없음</small>' : `${k.fmt(s.mean)}<small>± ${k.fmt(s.half)}</small>`);
    let h = `<tr><th>지표</th><th><span style="color:${C_A}">■</span> ${esc(a.name)}</th><th><span style="color:${C_B}">■</span> ${esc(b.name)}</th><th>차이 (B − A)</th><th>판정</th></tr>`;
    for (const k of KPI) {
      const r = rows.find(x => x.kpi === k.k), better = k.up ? r.delta > 0 : r.delta < 0;
      const v = k.info ? '<span class="verdict">생산량에 따라 변함</span>' : !r.significant ? '<span class="verdict">차이 없음 (잡음 범위)</span>' : better ? '<span class="verdict up">▲ 개선</span>' : '<span class="verdict down">▼ 악화</span>';
      const sign = r.delta > 0 ? '+' : r.delta < 0 ? '−' : '±';
      h += `<tr><td>${k.label} <small style="color:var(--dim)">${k.unit}</small></td><td>${pm(a.kpi[k.k], k, a)}</td><td>${pm(b.kpi[k.k], k, b)}</td><td>${sign}${k.fmt(Math.abs(r.delta))}<small>± ${k.fmt(r.half)}</small> <small>(${r.pct >= 0 ? '+' : ''}${r.pct.toFixed(1)}%)</small></td><td>${v}</td></tr>`;
    }
    $('kt').innerHTML = h;
    $('ktNote').textContent = `평균 ± 95% 신뢰구간, 시드 ${run.seeds.join('·')} (두 안 같은 시드). 측정 ${(run.horizon - run.warmup) / 3600}시간, 앞 1시간은 워밍업으로 빼고 셉니다. 판정은 시드별 차이의 신뢰구간이 0을 포함하지 않을 때만 '개선/악화'입니다. 사이클 변동 ±${Math.round(E.FACTORY_CV * 100)}%, 불량은 설비 카드의 양품률로 냅니다.`;

    { const xs = run.seeds, va = a.runs.map(r => r.throughputPerHour), vb = b.runs.map(r => r.throughputPerHour);
      const yy = nice(Math.min(...va, ...vb) * 0.97, Math.max(...va, ...vb) * 1.03);
      const F = frame({ w: 520, h: 230, x: [0.5, xs.length + 0.5], y: [yy.lo, yy.hi], xTicks: xs.map((_, i) => i + 1), yTicks: yy.ticks, xFmt: i => '시드 ' + xs[i - 1], yFmt: v => v.toFixed(0), yLabel: '개/h' });
      let body = '';
      xs.forEach((sd, i) => { const x = F.X(i + 1); body += `<line x1="${x - 7}" x2="${x + 7}" y1="${F.Y(va[i])}" y2="${F.Y(vb[i])}" stroke="#3a3c40" stroke-width="1.5"/>`; });
      xs.forEach((sd, i) => { const x = F.X(i + 1); body += dot(x - 7, F.Y(va[i]), 4.5, C_A, `시드 ${sd} · ${esc(a.name)} ${f1(va[i])} 개/h`) + dot(x + 7, F.Y(vb[i]), 4.5, C_B, `시드 ${sd} · ${esc(b.name)} ${f1(vb[i])} 개/h<br>차이 ${(vb[i] - va[i] >= 0 ? '+' : '')}${f1(vb[i] - va[i])}`); });
      $('seedChart').innerHTML = `<div class="bar" style="font-size:11.5px;color:var(--mute);margin-bottom:6px"><span><span style="color:${C_A}">●</span> ${esc(a.name)}</span><span><span style="color:${C_B}">●</span> ${esc(b.name)}</span></div>` + F.svg(body); }

    const hand = (s, p) => {
      const c = E.factoryCapacity(G, p), sim = s.kpi.throughputPerHour.mean;
      return `<div style="margin-bottom:10px"><b style="color:inherit;font-family:var(--sans)">${esc(s.name)}</b><br>
        ${c ? `가장 느린 공정 ${esc(label(c.id))} ${c.cycle.toFixed(1)} s → 손계산 상한 <b>${f1(c.perHour)}</b> 개/h<br>
        시뮬 <b>${f1(sim)}</b> 개/h${c.perHour > 0 ? ` (변동·불량·대기로 ${Math.max(0, (1 - sim / c.perHour) * 100).toFixed(1)}% 낮음)` : ''}<br>` : ''}
        시뮬 병목 <b>${esc(label(s.bottleneck))}</b></div>`;
    };
    $('hand').innerHTML = hand(a, pa) + hand(b, pb) + '<span style="color:var(--dim)">흐름이 나뉘는 라인은 나뉜 비율만큼 설비 부담이 줄어, 손계산 상한보다 시뮬이 높을 수 있습니다. AMR·지게차·작업자 흐름은 싣고 → 가고 → 내리고 → 돌아오는 한 바퀴를 한 공정처럼 셉니다.</span>';

    const ids = Object.keys(a.utilisation).sort((x, y) => Math.max(b.utilisation[y].busy + b.utilisation[y].down, a.utilisation[y].busy + a.utilisation[y].down) - Math.max(b.utilisation[x].busy + b.utilisation[x].down, a.utilisation[x].busy + a.utilisation[x].down)).slice(0, 10);
    const bar = (u, nm, id) => `<div class="u" data-tip="${esc(`${label(id)} · ${nm}<br>가동 ${(u.busy * 100).toFixed(1)}% · 막힘 ${(u.blocked * 100).toFixed(1)}% · 고장 ${(u.down * 100).toFixed(1)}%`)}"><u style="width:${u.busy * 100}%;background:var(--busy)"></u><u style="width:${u.blocked * 100}%;background:var(--blocked)"></u><u style="width:${u.down * 100}%;background:var(--down)"></u><span>${(u.busy * 100).toFixed(0)}%</span></div>`;
    let ub = `<span></span><span class="hd">${esc(a.name)}</span><span class="hd">${esc(b.name)}</span>`;
    for (const id of ids) ub += `<span class="id" title="${esc(label(id))}" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(label(id))}</span>${bar(a.utilisation[id], a.name, id)}${bar(b.utilisation[id], b.name, id)}`;
    $('ub').style.gridTemplateColumns = '160px 1fr 1fr'; $('ub').innerHTML = ub;
  }

  /* ================================================================ 3D view and applying a plan */
  // play a plan in the 3D run view: the run restarts with that plan's cycle times / OK rates (the factory is not changed)
  function play3D(scn) { setMode('run'); if (window.ONE_SIMB && window.ONE_SIMB.reset) window.ONE_SIMB.reset({ scn, far: 0, seekTo: null }); }
  // what a plan changes against the factory as it is: [{ id, code, name, card: { cycle_time, ok_rate }, buf, rows: [text] }]
  function planChanges(p) {
    const out = [];
    for (const s of TUN) {
      const o = p.stations?.[s.id] || {}, card = {}, rows = []; let buf;
      if (o.ct !== undefined && Math.abs(o.ct - s.ct) > 1e-9) { card.cycle_time = +o.ct; rows.push(`사이클 ${s.ct} → ${+o.ct} s`); }
      if (o.okRate !== undefined && Math.abs(o.okRate - s.ok) > 1e-9) { card.ok_rate = +o.okRate; rows.push(`양품률 ${+(s.ok * 100).toFixed(2)} → ${+(o.okRate * 100).toFixed(2)} %`); }
      const b = p.extraBuffer?.[s.id]; if (b !== undefined && Math.round(b) !== s.buf) { buf = Math.round(b); rows.push(`앞 대기 자리 ${s.buf} → ${buf}개`); }
      if (rows.length) out.push({ id: s.id, code: s.code, name: s.name, card, buf, rows });
    }
    return out;
  }
  // confirm, then hand the change to Factory Builder: it applies it there as one undoable step (Ctrl+Z) when it opens
  function applyToFactory(name, p) {
    const ch = planChanges(p), dlg = document.createElement('div');
    dlg.style.cssText = 'position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px';
    dlg.innerHTML = `<div class="card" style="width:min(520px,100%);max-height:80vh;overflow:auto;background:var(--panel);border:1px solid var(--line);padding:16px 18px">
      <h3 style="margin:0 0 10px">'${esc(name)}'을 공장에 적용</h3>
      ${ch.length ? `<p class="note" style="margin:0 0 10px">Factory Builder의 '${esc(G.name)}'에서 아래 값이 바뀝니다. 한 번에 적용되고 Ctrl+Z 한 번으로 되돌릴 수 있습니다.</p>
        <div style="display:grid;gap:8px;font-size:12.5px">${ch.map(c => `<div><b style="font-family:var(--mono)">${esc(c.code)}</b> ${esc(c.name)}<div style="color:var(--mute);margin-top:2px">${c.rows.map(esc).join('<br>')}</div></div>`).join('')}</div>`
        : '<p class="note">지금 공장과 달라진 값이 없습니다.</p>'}
      <div class="bar" style="margin-top:14px;justify-content:flex-end"><button class="btn" data-x>취소</button>${ch.length ? '<button class="btn pri" data-ok>적용하고 Factory Builder 열기</button>' : ''}</div></div>`;
    document.body.appendChild(dlg);
    dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-x]')) dlg.remove();
      if (e.target.closest('[data-ok]')) { try { localStorage.setItem('one.build.applyScn', JSON.stringify({ factory: G.id, name, at: Date.now(), changes: ch.map(({ id, card, buf }) => ({ id, card, buf })) })); } catch (err) { alert('브라우저 저장소에 쓸 수 없습니다: ' + err.message); return; }
        location.href = '/build.html'; } });
  }

  /* ================================================================ optimisation (GA) */
  let GENES = [];
  function buildGenes() {
    const sl = slowest(), top = new Set(sl.slice(0, 2).map(s => s.id));
    // default costs scale with the line: a 10 % faster cycle costs 5 % of today's output, a waiting place 1 %
    const cap = E.factoryCapacity(G)?.perHour || 1, cost = f => +Math.max(0.01, cap * f).toPrecision(2);
    GENES = [];
    for (const s of sl) GENES.push({ on: top.has(s.id), gene: E.ctGene(s.id, `${s.code} 사이클 단축`, s.ct), cost: cost(0.05), unit: '1단계 (−10%)', show: v => (v ? `−${v * 10}% (${(s.ct * (1 - 0.1 * v)).toFixed(1)} s)` : '그대로') });
    for (const s of sl.slice(0, 3)) GENES.push({ on: s.id === sl[0].id, gene: E.bufferGene(s.id, `${s.code} 앞 대기 자리`, 4), cost: cost(0.01), unit: '자리 1개', show: v => `${v}개` });
    $('genes').innerHTML = GENES.map((g, i) => `<span class="lab"><label style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" data-g="${i}" ${g.on ? 'checked' : ''} style="width:auto">${esc(g.gene.label)} <span style="color:var(--dim)">(${g.gene.min}–${g.gene.max}) · 비용/${esc(g.unit)}</span></label></span><input type="number" step="any" min="0" data-gc="${i}" value="${g.cost}">`).join('');
    if (ga) { clearTimeout(ga.timer); ga = null; } $('runOpt').disabled = false; $('stopOpt').disabled = true;
    $('optBusy').textContent = ''; $('gaChart').innerHTML = ''; $('paretoChart').innerHTML = ''; $('bestBox').innerHTML = '<span class="busy">시작하면 표시됩니다</span>';
  }
  const SET = [{ k: 'population', label: '세대당 후보 수', v: 12, min: 4, max: 40 }, { k: 'generations', label: '세대 수', v: 10, min: 2, max: 40 }, { k: 'seeds', label: '후보마다 시뮬 반복', v: 2, min: 1, max: 5 }, { k: 'hours', label: '시뮬 시간 (h, 워밍업 1h 별도)', v: 6, min: 2, max: 16 }, { k: 'seed', label: '탐색 난수 시드', v: 1, min: 1, max: 99 }];
  $('gaSet').innerHTML = SET.map(s => `<span class="lab">${s.label}</span><input type="number" min="${s.min}" max="${s.max}" step="1" id="ga_${s.k}" value="${s.v}">`).join('');
  const setv = k => { const s = SET.find(x => x.k === k); return Math.max(s.min, Math.min(s.max, Math.round(+$('ga_' + k).value || s.v))); };

  let ga = null;
  $('stopOpt').onclick = () => { if (ga) { clearTimeout(ga.timer); ga.stopped = true; finishOpt('멈춤'); } };
  $('runOpt').onclick = () => {
    if (!G) return;
    const sel = GENES.filter((g, i) => (g.cost = Math.max(0, +document.querySelector(`[data-gc="${i}"]`).value || 0), document.querySelector(`[data-g="${i}"]`).checked));
    if (!sel.length) { $('optBusy').textContent = '찾을 항목을 하나 이상 고르세요'; return; }
    const opts = {
      genes: sel.map(g => g.gene), base: {}, population: setv('population'), generations: setv('generations'), seed: setv('seed'),
      horizon: setv('hours') * 3600 + 3600, warmup: 3600, evalSeeds: Array.from({ length: setv('seeds') }, (_, i) => 11 + i),
      costPerUnit: Object.fromEntries(sel.map(g => [g.gene.key, g.cost])), build,
    };
    ga = { it: E.optimizeSteps(opts), gens: [], all: new Map(), sel, opts, timer: null, stopped: false, t0: performance.now() };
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

    const best = lb.best, base = [...ga.all.values()].find(c => c.genes.every(v => v === 0));
    $('bestBox').innerHTML = `<div class="gv">${ga.sel.map((g, i) => `<span>${esc(g.gene.label)}</span><span>${esc(g.show(best.genes[i]))}</span>`).join('')}</div>
      <div class="gv" style="border-top:1px solid var(--line);padding-top:6px"><span>시간당 생산</span><span>${f1(best.throughput)} 개/h</span><span>투자 비용 (환산)</span><span>${f1(best.cost)}</span><span>점수</span><span style="color:var(--accent)">${f1(best.score)}</span>${base ? `<span>현재안 (개선 없음)</span><span>${f1(base.throughput)} 개/h · 점수 ${f1(base.score)}</span>` : ''}</div>
      <div class="bar" style="margin-top:6px;flex-wrap:wrap"><button class="btn pri" id="bestCmp">시나리오 비교에 넣기</button><button class="btn" id="best3d">이 안을 3D로 보기</button><button class="btn" id="bestApply">이 안을 공장에 적용</button></div>`;
    $('best3d').onclick = () => play3D({ name: '최적화 최고안', params: paramsOf(ga.sel, best.genes) });
    $('bestApply').onclick = () => applyToFactory('최적화 최고안', paramsOf(ga.sel, best.genes));
    $('bestCmp').onclick = () => { writeSide('A', {}); $('nmA').value = '현재안'; writeSide('B', paramsOf(ga.sel, best.genes)); $('nmB').value = '최적화 최고안'; setMode('cmp'); };

    const all = [...ga.all.values()], xx = nice(0, Math.max(1, ...all.map(c => c.cost))), ty = nice(Math.min(...all.map(c => c.throughput)), Math.max(...all.map(c => c.throughput)));
    const P = frame({ w: 1100, h: 260, x: [xx.lo, xx.hi], y: [ty.lo, ty.hi], xTicks: xx.ticks, yTicks: ty.ticks, xFmt: v => v.toFixed(0), yFmt: v => v.toFixed(0), xLabel: '투자 비용 (시간당 생산 환산)', yLabel: '개/h' });
    let pb = '';
    for (const c of all) if (c !== best) pb += dot(P.X(c.cost), P.Y(c.throughput), 3, C_DOT, `${describe(c.genes, ' · ')}<br>생산 ${f1(c.throughput)} · 비용 ${f1(c.cost)} · 점수 ${f1(c.score)}`, 'none');
    pb += dot(P.X(best.cost), P.Y(best.throughput), 5.5, C_BEST, `최고안 · ${describe(best.genes, ' · ')}<br>생산 ${f1(best.throughput)} · 비용 ${f1(best.cost)} · 점수 ${f1(best.score)}`);
    $('paretoChart').innerHTML = P.svg(pb);
  }
})();
