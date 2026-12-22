// ONE SIMULATION · ONE MONITOR 공통 화면 동작 (모양은 css/one-hud.css): 왼쪽 메뉴로 패널 하나씩 열기, 「화면만」, 3D 위 이름표.
//   OneHud.panel(p) · OneHud.bare(on) · OneHud.set(key, text, warn) → [data-k=key]인 곳을 모두 바꿈
//   OneHud.mode ('off' | 'bad' | 'all') · OneHud.pins(layer, onPick) → { set(list), sel, clear() }
(() => {
  'use strict';
  const app = document.querySelector('.hud-app'), KEY = 'one.show.tags', $$ = q => [...document.querySelectorAll(q)];
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const X = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
  function panel(p) { app.dataset.p = p && app.dataset.p !== p ? p : ''; $$('.hud-rail [data-open]').forEach(b => { const on = b.dataset.open === app.dataset.p; b.classList.toggle('on', on); b.setAttribute('aria-expanded', on); }); }
  function bare(on) { app.classList.toggle('bare', on); }
  let mode = 'bad'; try { const m = localStorage.getItem(KEY); if (/^(off|bad|all)$/.test(m)) mode = m; } catch (e) { /* storage off */ }
  function setMode(m) { mode = m; try { localStorage.setItem(KEY, m); } catch (e) { /* not remembered */ } drawMode(); }
  const drawMode = () => $$('[data-tags]').forEach(b => { b.classList.toggle('on', b.dataset.tags === mode); b.setAttribute('aria-pressed', b.dataset.tags === mode); });
  app.addEventListener('click', e => { const b = e.target.closest('[data-open],[data-shut],[data-bare],[data-tags]'); if (!b) return;
    if (b.dataset.open) panel(b.dataset.open); else if ('shut' in b.dataset) panel(''); else if (b.dataset.tags) setMode(b.dataset.tags); else bare(!app.classList.contains('bare')); });
  addEventListener('keydown', e => { if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.code === 'KeyH') bare(!app.classList.contains('bare')); else if (e.key === 'Escape') { if (app.classList.contains('bare')) bare(false); else panel(''); } });

  /* list: [{ id, name, note, state: 'busy' | 'idle' | 'blocked', bad, x, y (px), on (in the picture), card: () => ({ rows: [[label, value, warn]], pct }) }] */
  function pins(layer, onPick = () => {}) {
    const els = new Map(), card = document.createElement('section'); card.className = 'hud-card glass'; card.hidden = true; layer.appendChild(card);
    card.innerHTML = `<h3><span></span><button type="button" class="hud-x" aria-label="닫기">${X}</button></h3><div></div>`;
    let sel = null, html = ''; const pick = id => { sel = sel === id ? null : id; onPick(sel); };
    card.addEventListener('click', e => { if (e.target.closest('.hud-x')) pick(sel); });
    let taken = []; const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
    /** keeps a label's place free of others: false = something already stands there */
    const claim = (...r) => { if (taken.some(t => hit(t, r))) return false; taken.push(r); return true; };
    function set(list) { taken = []; list = [...list].sort((a, b) => (b.id === sel) - (a.id === sel) || !!b.bad - !!a.bad); const seen = new Set(), W = layer.clientWidth, H = layer.clientHeight; let cur = null;
      for (const p of list) { seen.add(p.id); let el = els.get(p.id);
        if (!el) { el = document.createElement('div'); el.innerHTML = '<button type="button"><i></i></button><span class="glass"><b></b><em></em></span>'; el.firstChild.onclick = () => pick(p.id); layer.appendChild(el); els.set(p.id, el); }
        const w = (p.name.length + (p.note ? p.note.length + 1 : 0)) * 10 + 28, name = p.on && (mode === 'all' || (mode === 'bad' && p.bad)) && sel !== p.id && claim(p.x - w / 2 - 4, p.y - 74, p.x + w / 2 + 4, p.y - 38);
        const open = sel === p.id && p.on, vis = p.on && (mode !== 'off' || open), cls = `hud-pin ${p.state}${p.bad ? ' bad' : ''}${name ? ' tag' : ''}`;
        el.style.display = vis ? '' : 'none'; if (open) cur = p; if (!vis) continue;
        if (el.className !== cls) el.className = cls; el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
        const [b, m] = el.lastChild.children; if (b.textContent !== p.name) { b.textContent = p.name; el.firstChild.setAttribute('aria-label', p.name); } const n = p.note || ''; if (m.textContent !== n) { m.textContent = n; m.hidden = !n; } }
      for (const [id, el] of els) if (!seen.has(id)) { el.remove(); els.delete(id); if (sel === id) sel = null; }
      card.hidden = !cur; if (!cur) { html = ''; return; }
      const c = cur.card(), h = `<div class="hud-kv">${c.rows.map(([k, v, w]) => `<div><span>${esc(k)}</span><b class="${w ? 'warn' : ''}">${esc(v)}</b></div>`).join('')}</div>${c.pct == null ? '' : `<div class="hud-meter"><i style="width:${Math.round(c.pct * 100)}%"></i></div>`}`;
      const t = card.firstChild.firstChild; if (t.textContent !== cur.name) t.textContent = cur.name; if (h !== html) { html = h; card.lastChild.innerHTML = h; }
      const cw = card.offsetWidth, ch = card.offsetHeight, x = cur.x + 20 + cw > W - 12 ? cur.x - 20 - cw : cur.x + 20, y = Math.max(12, Math.min(H - ch - 100, cur.y - 28)); card.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`; }
    return { set, claim, get sel() { return sel; }, clear() { for (const el of els.values()) el.remove(); els.clear(); card.remove(); } };
  }
  const set = (k, t, warn) => $$(`[data-k="${k}"]`).forEach(el => { if (el.textContent !== String(t)) el.textContent = t; if (warn != null) el.classList.toggle('warn', warn); });
  drawMode();
  window.OneHud = { panel, bare, set, pins, esc, X, get mode() { return mode; } };
})();
