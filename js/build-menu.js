// ONE BUILDER의 메뉴: 이름 메뉴(예시 공정 · 불러오기 · 내보내기), 아래 보기 막대, 상태 글씨, 빈 공장의 시작 카드, 기능 찾기(Ctrl+K), 조작 키.
//   js/build-app.js가 BuildMenu(B)로 만들고 화면이 바뀔 때마다 sync()를 부릅니다. 모양은 css/one-build.css.
window.BuildMenu = B => { 'use strict'; const $ = id => document.getElementById(id), app = $('app'), esc = OneHud.esc;
  const ic = d => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const I = { back: 'M9 7L4.5 11.5 9 16M5 11.5h9.5a4.5 4.5 0 0 1 0 9H12', open: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14', exp: 'M12 15V4M7.5 8.5L12 4l4.5 4.5M5 19h14', del: 'M5 7h14M9 7V5h6v2M7 7l1 12h8l1-12', mac: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8', save: 'M6 12.5l4 4 8-9', blank: 'M5 5h14v14H5z' };
  const card = w => { const on = B.ED.factory.doc.meta.name.includes('예시 공정 ' + w) && B.tab === 'factory'; return `<button type="button" class="ex${on ? ' on' : ''}" data-cmd="ex${w}"><img src="assets/build/example-${w}.jpg" alt=""><b>예시 공정 ${w}</b><small>${w === 'A' ? '수동 도포' : '자동 도포'}</small></button>`; };
  const row = (c, i, t, s = '', k = '', dis = false) => `<button type="button" class="mrow ${k}" data-cmd="${c}"${dis ? ' disabled' : ''}>${ic(I[i])}${t}${s ? `<small>${esc(s)}</small>` : ''}</button>`;
  function docMenu(on) { const m = $('docM'), f = B.tab === 'factory', kept = B.keptName();
    if (on) m.innerHTML = f ? `<h3>예시 공정</h3><div class="exs">${card('A')}${card('B')}</div><hr>${row('kept', 'back', '이전 공장 다시 열기', kept || '없음', '', !kept)}${row('open', 'open', '불러오기', 'JSON · GLB')}${row('export', 'exp', '내보내기', 'JSON')}<hr>${row('clear', 'del', '전체 지우기', '', 'danger')}`
      : `<h3>설비 예시</h3>${[...document.querySelectorAll('#pal [data-add^="o:"]')].map(b => `<button type="button" class="mrow" data-mach="${esc(b.dataset.add)}">${ic(I.mac)}${esc(b.querySelector('b').textContent)}</button>`).join('')}<hr>${row('open', 'open', '불러오기', 'JSON · GLB')}${row('export', 'exp', '내보내기', 'JSON')}<hr>${row('clear', 'del', '전체 지우기', '', 'danger')}`;
    m.hidden = !on; $('bDoc').setAttribute('aria-expanded', on); if (on) $('menu').hidden = true; }
  const press = id => $(id).click(), pan = p => { if (app.dataset.p !== p) OneHud.panel(p); };
  const flip = ks => { const on = ks.every(k => B.SHOW[k]); for (const k of ks) if (B.SHOW[k] === on) B.toggleLayer(k); sync(); };
  const tags = () => { if (B.SHOW.mtags || B.SHOW.otags) { for (const k of ['mtags', 'otags']) if (B.SHOW[k]) B.toggleLayer(k); } else B.toggleLayer('mtags'); sync(); };
  const V = v => document.querySelector(`#fits [data-v=${v}]`).click();
  const C = { cell: () => pan('set'), exA: () => B.loadExample('A'), exB: () => B.loadExample('B'), kept: () => B.restoreKept(), open: () => B.openFile(), export: () => B.exportDoc(), clear: () => B.clearAll(), blank: () => { blank = true; sync(); pan('add'); } };
  // 기능 찾기: [이름, 있는 곳, 단축키, 실행, 탭]
  const F = 'factory', M = 'machine', L = [
    ['예시 공정 A', '이름 메뉴', '', C.exA, F], ['예시 공정 B', '이름 메뉴', '', C.exB, F], ['이전 공장 다시 열기', '이름 메뉴', '', C.kept, F], ['불러오기', '이름 메뉴', '', C.open], ['내보내기', '이름 메뉴', '', C.export], ['전체 지우기', '이름 메뉴', '', C.clear],
    ['시뮬레이션 저장', '시뮬레이션', '', () => press('bSim')], ['시뮬레이션 목록', '시뮬레이션', '', () => press('bSimList')], ['저장', '오른쪽 위', 'Ctrl+S', () => press('bSave')], ['도움말', '오른쪽 위', '', () => press('bHelp')],
    ['객체 추가', '추가', '/', () => pan('add')], ['객체 찾기', '목록', 'L', () => { pan('list'); $('olQ').focus(); }], ['설계 검사', '검사', '', () => pan('chk')], ['공장 이름 · 크기', '설정', '', () => pan('set'), F], ['설비 이름 · 크기 · 사이클', '설정', '', () => pan('set'), M], ['티칭 · 신호 · 동작 순서', '동작 시험', '', () => document.querySelector('#mode [data-m=run]').click(), M],
    ['되돌리기', '위', 'Ctrl+Z', () => press('bUndo')], ['다시 실행', '위', 'Ctrl+Y', () => press('bRedo')], ['객체 이동', '위', 'G', () => document.querySelector('#mvSeg [data-mv=obj]').click()], ['설비 이동', '위', 'G', () => document.querySelector('#mvSeg [data-mv=cell]').click()], ['동작 시험', '위', '', () => document.querySelector('#mode [data-m=run]').click(), M],
    ['전체 보기', '아래', 'F', () => V('fit')], ['선택 보기', '아래', 'F', () => V('sel')], ['평면 보기', '아래', '', () => V('plan')], ['X-RAY', '아래', 'X', () => V('xray')], ['이름표', '아래', '', () => tags()], ['흐름', '아래', '', () => flip(['flows']), F], ['AMR 경로', '아래', '', () => flip(['routes']), F],
    ['구역선', '표시', '', () => flip(['zones']), F], ['보행로', '표시', '', () => flip(['walks']), F], ['설비 범위', '표시', '', () => flip(['cells']), F], ['원점', '표시', '', () => press('originChip'), M], ['화면만 보기', '표시', 'H', () => OneHud.bare(true)]];
  let hits = [], hi = 0, blank = false;
  function find(on) { $('finder').hidden = !on; if (on) { docMenu(false); $('fq').value = ''; hi = 0; drawF(); $('fq').focus(); } }
  function drawF() { const q = $('fq').value.replace(/\s/g, '').toLowerCase(); hits = L.filter(c => (!c[4] || c[4] === B.tab) && (c[0] + c[1]).replace(/\s/g, '').toLowerCase().includes(q)).sort((a, b) => q ? (b[0].replace(/\s/g, '').toLowerCase().startsWith(q) - a[0].replace(/\s/g, '').toLowerCase().startsWith(q)) : 0); hi = Math.max(0, Math.min(hi, hits.length - 1));
    $('fl').innerHTML = hits.map((c, i) => `<button type="button" class="mrow${i === hi ? ' hi' : ''}" data-i="${i}">${c[0]}<small>${c[1]}${c[2] ? ' · ' + c[2] : ''}</small></button>`).join('') || '<p>찾는 기능이 없습니다</p>'; $('fl').querySelector('.hi')?.scrollIntoView({ block: 'nearest' }); }
  const runF = i => { const c = hits[i]; if (!c) return; find(false); c[3](); };
  $('fq').oninput = () => { hi = 0; drawF(); };
  $('fq').onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') find(false); else if (e.key === 'Enter') runF(hi); else if (/^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); hi += e.key === 'ArrowDown' ? 1 : -1; drawF(); } };
  $('finder').onclick = e => { const b = e.target.closest('[data-i]'); if (b) runF(+b.dataset.i); else if (e.target === $('finder')) find(false); };
  $('bFind').onclick = () => find(true);
  addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); find($('finder').hidden); } else if (e.key === 'Escape' && !$('docM').hidden) { e.preventDefault(); e.stopPropagation(); docMenu(false); } }, true);
  $('bDoc').onclick = () => docMenu($('docM').hidden);
  addEventListener('pointerdown', e => { if (!e.target.closest('#docM,#bDoc')) docMenu(false); }, true);
  app.addEventListener('click', e => { if (e.target.closest('[data-help]')) press('bHelp'); const m = e.target.closest('[data-mach]'), b = e.target.closest('[data-cmd]'); if (m) { docMenu(false); document.querySelector(`#pal [data-add="${m.dataset.mach}"]`)?.click(); } else if (b) { docMenu(false); C[b.dataset.cmd](); } });
  // 아래 막대: 이름표 · 흐름 · AMR 경로 (전체 · 선택 · 평면 · X-RAY는 js/build-app.js)
  $('fits').addEventListener('click', e => { const v = e.target.closest('[data-v]')?.dataset.v; if (v === 'tags') tags(); else if (v === 'flowsB') flip(['flows']); else if (v === 'routesB') flip(['routes']); setTimeout(sync, 0); });
  $('views').addEventListener('click', () => setTimeout(sync, 0)); addEventListener('keydown', () => setTimeout(sync, 0));
  // 화면이 바뀔 때마다: 설정 패널에 공장 · 설비 속성 넣기, 뒤로 버튼, 상태 글씨, 막대의 켜짐, 시작 카드
  function sync() { const f = B.tab === F, d = B.ED[B.tab].doc, n = f ? B.count() : d.nodes.length;
    const empty = f && !n; if (!empty) blank = false;
    const none = !app.classList.contains('sel'), slot = app.dataset.p === 'set' && none, P = $('props'), home = document.querySelector('aside.r');
    if (slot && P.parentElement !== $('setProps')) $('setProps').append(P); else if (!slot && P.parentElement !== home) home.prepend(P);
    document.querySelector('[data-open=set] path').setAttribute('d', f ? 'M4 20V10l5 3v-3l5 3V6h6v14zM8 17h.01M12 17h.01M16 17h.01' : I.mac); $('setH').textContent = f ? '공장 설정' : '설비 설정';
    const back = !f && $('bBack').dataset.f; $('bBack').classList.toggle('named', !!back); if ($('bBack').lastChild.nodeType === 3) $('bBack').lastChild.remove(); if (back) $('bBack').append('공장'); $('bBack').title = back ? '공장으로 돌아가기' : '처음 화면으로';
    app.classList.toggle('helping', !$('helpBox').hidden);
    $('stat').innerHTML = f ? `<span>객체<b>${n}</b></span><span>설비<b>${d.machines.length}</b></span><span>흐름<b>${d.flows.length}</b></span><span>스냅<b>500 mm</b></span>` : `<span>객체<b>${d.nodes.length}</b></span><span>관절<b>${d.joints.length}</b></span><span>신호<b>${d.io.length}</b></span><span>스냅<b>5 mm</b></span>` + ($('cellWarn').hidden ? '' : '<button type="button" data-cmd="cell">작업 칸 밖</button>');
    $('xrayB').classList.toggle('on', B.xray); $('tagB').classList.toggle('on', B.SHOW.mtags || B.SHOW.otags); $('flowB').classList.toggle('on', B.SHOW.flows); $('routeB').classList.toggle('on', B.SHOW.routes); $('flowB').hidden = $('routeB').hidden = !f; $('tagB').hidden = !f;
    const st = $('start'); if (empty && !blank) { if (st.hidden) st.querySelector('.exs').innerHTML = card('A') + card('B'); st.querySelector('[data-cmd=kept]').hidden = !B.keptName(); } st.hidden = !(empty && !blank); }
  const K = { factory: [['끌기', '옮기기'], ['Ctrl+끌기', '객체 하나만'], ['Shift+클릭', '여러 개'], ['방향키', '조금씩'], ['R', '회전'], ['F', '화면 맞춤'], ['X', 'X-RAY'], ['L', '목록'], ['H', '화면만'], ['Ctrl+K', '기능 찾기']],
    teach: [['구슬 끌기', '손끝 옮기기'], ['Ctrl+구슬 끌기', '손끝 높이'], ['방향키', '손끝 X · Y'], ['PgUp · PgDn', '손끝 높이'], ['− + 길게', '계속 움직이기'], ['Esc', '찍기 끝']] };
  const keys = () => { const t = app.classList.contains('teach'); return `<h3>${t ? '티칭 조작' : '조작 키'}</h3><dl class="keys">${K[t ? 'teach' : 'factory'].map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl><h3>사용법</h3>`; };
  new MutationObserver(sync).observe($('helpBox'), { attributes: true, attributeFilter: ['hidden'] });
  return { sync, keys };
};
