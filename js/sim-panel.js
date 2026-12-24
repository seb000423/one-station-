// Bottom-centre simulation panel of ONE MONITOR (console2.html), in the frame of css/one-hud.css:
// play/pause, current step, step picker, speed, restart and a seekable progress bar with time.
// The host owns the simulation; the panel only shows state (update) and reports clicks (callbacks).
(() => {
  const css = `
  .spnl{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);z-index:11;width:min(800px,calc(100% - 32px));height:64px;padding:0 14px 0 10px;display:flex;align-items:center;gap:14px}
  .spnl[hidden],.hud-app.bare .spnl{display:none!important}
  .spnl button{font:inherit;color:inherit;cursor:pointer;border:0;flex:none}
  .spnl .sp-play{width:44px;height:44px;border-radius:50%;background:var(--key);color:var(--key-ink);display:grid;place-items:center}
  .spnl .sp-play svg{width:16px;height:16px;fill:currentColor}
  .spnl .sp-now{display:grid;flex:none;min-width:80px;max-width:170px}
  .spnl .sp-time{font-size:18px;line-height:22px;font-weight:650;letter-spacing:-.02em;white-space:nowrap}
  .spnl .sp-title{font-size:12px;line-height:15px;color:var(--mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.spnl .sp-title:empty,.spnl .sp-title[hidden]{display:none}
  .spnl select{height:20px;width:100%;padding:0;margin-left:-4px;background:none;border:0;color:var(--mute);font:inherit;font-size:12px;cursor:pointer}.spnl select[hidden]{display:none}
  .spnl .sp-bar{position:relative;flex:1;min-width:60px;height:44px;cursor:pointer;touch-action:none}
  .spnl .sp-marks span{position:absolute;top:0;bottom:0;padding:26px 4px 0 0;font-size:12px;line-height:16px;color:var(--mute);overflow:hidden;white-space:nowrap;text-overflow:ellipsis;pointer-events:none}
  .spnl .sp-marks span::before{content:"";position:absolute;left:0;right:3px;top:17px;height:4px;border-radius:2px;background:var(--track)}
  .spnl .sp-marks span.on{color:var(--fg);font-weight:600}.spnl .sp-marks span.thin{color:transparent;text-overflow:clip}
  .spnl .sp-bar>i{position:absolute;left:0;top:17px;height:4px;border-radius:2px;background:var(--accent)}
  .spnl .sp-bar>b{position:absolute;top:11px;width:16px;height:16px;margin-left:-8px;border-radius:50%;background:#fff;border:4px solid var(--accent);box-shadow:0 2px 6px rgba(20,28,38,.25)}
  .spnl .sp-bar.off{cursor:default}.spnl .sp-bar.off>b{display:none}
  .spnl .sp-end{font-size:13px;color:var(--mute);white-space:nowrap}
  .spnl .sp-speed{min-width:50px;height:40px;border-radius:10px;background:var(--soft);font-size:14px;font-weight:600}.spnl .sp-speed:hover,.spnl .sp-rate button:hover:not(:disabled){background:var(--track)}
  .spnl .sp-rate{display:flex;border-radius:10px;background:var(--soft);overflow:hidden;flex:none}.spnl .sp-rate button{min-width:32px;height:40px;background:none;font-size:14px;font-weight:600}.spnl .sp-rate button:disabled{opacity:.35;cursor:default}
  .spnl .sp-restart{width:36px;height:36px;margin-left:-8px;border-radius:10px;background:none;display:grid;place-items:center;color:var(--mute)}.spnl .sp-restart:hover{background:var(--soft);color:var(--fg)}
  .spnl .sp-restart svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
  @media (max-width:760px){.spnl{gap:8px}.spnl .sp-end,.spnl .sp-restart{display:none}}`;
  const ICON = {
    play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg>',
    pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z"/></svg>',
    restart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/></svg>'
  };
  const esc = t => String(t).replace(/[<>&"]/g, '');
  const fmt = t => { if (!(t >= 0)) return '--:--'; t = Math.floor(t); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60, p = v => String(v).padStart(2, '0'); return (h ? h + ':' + p(m) : p(m)) + ':' + p(s); };

  // opts: { speeds: [..], speed, onToggle(), onRestart(), onSpeed(v), onStep(i), onSeek(frac 0..1) }
  // rate mode (opts.base): a slider over the real speed from opts.base up to 20× in steps of 0.5; it reads ×1.0 at opts.base (×1.2, ×1.4 … = real / base); onSpeed gets the real speed
  function mount(parent, opts = {}) {
    if (!document.getElementById('spnlCss')) { const st = document.createElement('style'); st.id = 'spnlCss'; st.textContent = css; document.head.appendChild(st); }
    const speeds = opts.speeds || [1, 4, 16, 32], base = opts.base || 0;
    let speed = opts.speed || (base || speeds[0]), stepKey = '', seekable = false;
    const shown = v => (v / base).toFixed(1);
    const el = document.createElement('div'); el.className = 'spnl glass'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', '시뮬레이션 진행 상태');
    el.innerHTML = `
      <button type="button" class="sp-play" aria-label="재생">${ICON.play}</button>
      <div class="sp-now"><span class="sp-time">--:--</span><span class="sp-title"></span><select class="sp-step" aria-label="공정 단계 선택" hidden></select></div>
      <div class="sp-bar off" role="slider" aria-label="진행 위치" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="0"><div class="sp-marks"><span style="left:0;width:100%"></span></div><i style="width:0"></i><b style="left:0"></b></div>
      <span class="sp-end"></span>
      ${base ? `<div class="sp-rate" role="group" aria-label="재생 배속"><button type="button" class="sp-dn" aria-label="느리게">−</button><button type="button" class="sp-val" aria-label="기본 배속으로">×${shown(speed)}</button><button type="button" class="sp-up" aria-label="빠르게">+</button></div>` : `<button type="button" class="sp-speed">×${speed}</button>`}
      <button type="button" class="sp-restart" title="처음부터" aria-label="처음부터">${ICON.restart}</button>`;
    parent.appendChild(el);
    const q = s => el.querySelector(s), play = q('.sp-play'), sel = q('.sp-step'), bar = q('.sp-bar');
    play.onclick = () => opts.onToggle && opts.onToggle();
    q('.sp-restart').onclick = () => opts.onRestart && opts.onRestart();
    const MAXR = 20, setRate = v => { speed = Math.min(MAXR, Math.max(base, Math.round(v * 2) / 2)); q('.sp-val').textContent = '×' + shown(speed); q('.sp-dn').disabled = speed <= base; q('.sp-up').disabled = speed >= MAXR; opts.onSpeed && opts.onSpeed(speed); };
    if (base) { q('.sp-dn').onclick = () => setRate(speed - 0.5); q('.sp-up').onclick = () => setRate(speed + 0.5); q('.sp-val').onclick = () => setRate(base); q('.sp-dn').disabled = speed <= base; }
    else q('.sp-speed').onclick = () => { speed = speeds[(speeds.indexOf(speed) + 1) % speeds.length]; q('.sp-speed').textContent = '×' + speed; opts.onSpeed && opts.onSpeed(speed); };
    sel.onchange = () => { if (sel.value !== '' && opts.onStep) opts.onStep(+sel.value); };
    // drag or click on the bar to seek; arrow keys step 5 %
    const seekAt = e => { const r = bar.getBoundingClientRect(); opts.onSeek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))); };
    bar.addEventListener('pointerdown', e => {
      if (!seekable || !opts.onSeek) return; bar.setPointerCapture(e.pointerId); seekAt(e);
      const mv = ev => seekAt(ev), up = () => { bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); };
      bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up);
    });
    bar.addEventListener('keydown', e => {
      if (!seekable || !opts.onSeek || !/Arrow(Left|Right)/.test(e.key)) return; e.preventDefault();
      opts.onSeek(Math.max(0, Math.min(1, +bar.getAttribute('aria-valuenow') / 100 + (e.key === 'ArrowRight' ? 0.05 : -0.05))));
    });
    let last = {}, marks = '';
    // s: { playing, title, marks, steps: [names], step: index|-1, t, total, speed }
    function update(s) {
      if (s.playing !== last.playing) { play.innerHTML = s.playing ? ICON.pause : ICON.play; play.setAttribute('aria-label', s.playing ? '일시정지' : '재생'); }
      if (s.title !== last.title) { q('.sp-title').textContent = s.title || ''; q('.sp-title').title = s.title || ''; }
      if (s.speed != null && s.speed !== speed) { speed = s.speed; if (base) { q('.sp-val').textContent = '×' + shown(speed); } else q('.sp-speed').textContent = '×' + speed; }
      const steps = s.steps || [], key = steps.join('\u0001');
      if (key !== stepKey) {
        stepKey = key;
        sel.innerHTML = steps.length ? steps.map((n, i) => `<option value="${i}">${i + 1}. ${esc(n)}</option>`).join('') : '<option value="">단계 정보 없음</option>';
        sel.disabled = !steps.length || !opts.onStep;
        sel.hidden = !steps.length; // nothing to pick on a scene without cycle steps
        q('.sp-title').hidden = !!steps.length; // the picker shows the current step itself
      }
      const si = s.step >= 0 && s.step < steps.length ? String(s.step) : '';
      if (document.activeElement !== sel && sel.value !== si) { if (si === '') sel.selectedIndex = -1; else sel.value = si; }
      const total = s.total > 0 ? s.total : 0, f = total ? Math.max(0, Math.min(1, s.t / total)) : 0;
      q('.sp-time').textContent = fmt(s.t); q('.sp-end').textContent = total ? fmt(total) : '';
      // marks: [{ name, t }] the starts of the phases under the bar; the last one is where the cycle ends
      const M = (total && s.marks) || [], mk = M.slice(0, -1).map((m, i) => { const a = m.t / total * 100, w = (Math.min(total, M[i + 1].t) - m.t) / total * 100; return `<span class="${s.t >= m.t && s.t < M[i + 1].t ? 'on' : ''}${w < 6 ? ' thin' : ''}" style="left:${a.toFixed(2)}%;width:${Math.max(0, w).toFixed(2)}%">${esc(m.name)}</span>`; }).join('') || '<span style="left:0;width:100%"></span>';
      if (mk !== marks) { marks = mk; q('.sp-marks').innerHTML = mk; }
      seekable = !!(total && opts.onSeek); bar.classList.toggle('off', !seekable);
      q('.sp-bar>i').style.width = q('.sp-bar>b').style.left = (f * 100).toFixed(2) + '%';
      bar.setAttribute('aria-valuenow', Math.round(f * 100));
      last = s;
    }
    return { el, update, get speed() { return speed; } };
  }
  window.SimPanel = { mount, fmt };
})();
