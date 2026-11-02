// Tìm nhanh (Ctrl+K / ⌘K, nút kính lúp) và thông báo trên máy (nút chuông) cho mọi trang có thanh điều hướng.
// Chỉ đọc /attention/state của chính văn phòng; không gửi gì ra ngoài. Dữ liệu lên trang chỉ qua textContent/createElement.
(function () {
  'use strict';
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase().trim();
  const sessionHref = s => '/phien.html#' + (s.platform === 'claude' ? 'claude' : 'codex') + ':' + encodeURIComponent(s.sessionId || '');
  const NOTIFY_KINDS = ['permission', 'input', 'question', 'reply'];

  // Kết quả tìm: chưa gõ thì phiên chờ bạn, rồi phiên đang làm, rồi phiên khác (mới trước), cuối cùng là các trang; gõ thì trang khớp lên trước.
  function buildRows(state, pages, waiting, q, limit = 30) {
    const wait = waiting || new Map(), rank = s => wait.has(s.key) ? 0 : s.status === 'active' ? 1 : 2;
    const sessions = ((state && state.sessions) || []).slice().sort((a, b) => rank(a) - rank(b) || (b.lastActive || 0) - (a.lastActive || 0)).map(s => {
      const w = wait.get(s.key), status = w ? w.label || 'Chờ bạn' : s.status === 'active' ? 'Đang làm' : 'Rảnh';
      return { kind: 'session', title: s.name || 'Phiên chưa đặt tên', sub: [s.project || 'Chưa rõ dự án', s.platform === 'claude' ? 'Claude' : 'Codex', status].join(' · '), href: sessionHref(s), tone: w ? 'warn' : s.status === 'active' ? 'live' : '' };
    });
    const pageRows = (pages || []).map(([href, name]) => ({ kind: 'page', title: name, sub: 'Trang', href, tone: '' }));
    const needle = norm(q);
    if (!needle) return [...sessions, ...pageRows].slice(0, limit);
    return [...pageRows, ...sessions].filter(r => norm(r.title + ' ' + r.sub).includes(needle)).slice(0, limit);
  }
  // Thông báo: lần đọc đầu chỉ ghi nhớ; sau đó mục nào mới xuất hiện (chưa báo lần nào) thì báo đúng một lần.
  function newAlerts(items, baseline, alerted) {
    const relevant = (items || []).filter(i => i.session && NOTIFY_KINDS.includes(i.kind)), current = new Set(relevant.map(i => i.id));
    if (baseline === null) return { fresh: [], baseline: current };
    const fresh = relevant.filter(i => !baseline.has(i.id) && !alerted.has(i.id));
    for (const i of fresh) alerted.add(i.id);
    return { fresh, baseline: current };
  }
  const api = { norm, buildRows, newAlerts, sessionHref };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  const bar = document.getElementById('workspace-shell');
  if (!bar || window.VPQuickJump) return;
  const searchButton = document.getElementById('ws-quick-jump'), notifyButton = document.getElementById('ws-notify-toggle');
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
  const style = document.createElement('style');
  style.textContent = '.ws-quick{min-width:40px;min-height:40px;justify-content:center;padding:0 var(--sp-2)}.ws-quick svg{width:18px;height:18px}.ws-quick[data-enabled=true]{color:var(--accent-hue)}'
    + '.vp-qj-overlay{position:fixed;inset:0;z-index:10000;display:grid;align-items:start;justify-items:center;padding:12vh var(--sp-4) var(--sp-4);background:rgba(10,8,5,.6)}.vp-qj-overlay[hidden]{display:none}'
    + '.vp-qj-dialog{width:min(640px,100%);max-height:70vh;display:grid;grid-template-rows:auto minmax(0,1fr);border:1px solid var(--edge);border-radius:var(--r-xl);background:var(--surface-1);box-shadow:0 24px 48px rgba(0,0,0,.5);overflow:hidden}'
    + '.vp-qj-dialog input{width:100%;min-height:52px;padding:0 var(--sp-4);border:0;border-bottom:1px solid var(--edge-soft);background:none;color:var(--text);font:400 var(--fs-section) var(--font);outline:none}'
    + '.vp-qj-results{overflow:auto;padding:var(--sp-2);display:grid;gap:2px;align-content:start}.vp-qj-empty{margin:var(--sp-4);color:var(--muted)}'
    + '.vp-qj-row{display:grid;gap:2px;width:100%;min-height:44px;padding:var(--sp-2) var(--sp-3);border:0;border-radius:var(--r-md);background:none;color:var(--text);font:400 var(--fs-body)/1.4 var(--font);text-align:left;cursor:pointer;box-shadow:inset 3px 0 0 var(--qj-c,transparent)}'
    + '.vp-qj-row.warn{--qj-c:var(--warn)}.vp-qj-row.live{--qj-c:var(--live)}.vp-qj-row>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.vp-qj-row small{color:var(--muted);font-size:var(--fs-meta);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.vp-qj-row:hover,.vp-qj-row[aria-selected=true]{background:var(--surface-3)}.vp-qj-row[aria-selected=true]{outline:1px solid var(--accent-hue);outline-offset:-1px}'
    + '.vp-qj-hint{padding:var(--sp-2) var(--sp-4);border-top:1px solid var(--edge-soft);color:var(--muted);font-size:var(--fs-meta)}';
  document.head.append(style);

  // ---- Tìm nhanh ----
  const overlay = make('div', 'vp-qj-overlay'); overlay.hidden = true;
  const dialog = make('section', 'vp-qj-dialog'); dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-label', 'Tìm nhanh trang hoặc phiên');
  const input = make('input'); input.type = 'search'; input.placeholder = 'Tìm phiên, dự án hoặc trang…'; input.setAttribute('aria-label', 'Tìm phiên, dự án hoặc trang'); input.setAttribute('aria-controls', 'vp-qj-results'); input.autocomplete = 'off';
  const list = make('div', 'vp-qj-results'); list.id = 'vp-qj-results'; list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', 'Kết quả');
  const hint = make('p', 'vp-qj-hint', '↑ ↓ để chọn · Enter để mở · Esc để đóng');
  dialog.append(input, list, hint); overlay.append(dialog); document.body.append(overlay);
  let rows = [], selected = 0, previousFocus = null, cache = null, waiting = new Map();
  const pages = () => window.VPWorkspacePages || [];
  const go = href => { close(); location.href = href; };
  async function load() {
    try { const r = await fetch('/attention/state', { cache: 'no-store' }); cache = r.ok ? await r.json() : null; } catch { cache = null; }
    waiting = new Map();
    try { const A = window.VPAttention; if (A && cache) for (const i of A.items(cache, null, A.readSeen(A.SEEN_SCOPE, (() => { try { return localStorage; } catch { return null; } })()))) if (i.session && !waiting.has(i.session.key)) waiting.set(i.session.key, i); } catch {}
  }
  function draw() {
    rows = buildRows(cache, pages(), waiting, input.value); selected = Math.max(0, Math.min(selected, rows.length - 1));
    list.replaceChildren(...(rows.length ? rows.map((r, i) => {
      const b = make('button', 'vp-qj-row' + (r.tone ? ' ' + r.tone : '')); b.type = 'button'; b.id = 'vp-qj-' + i; b.tabIndex = -1;
      b.setAttribute('role', 'option'); b.setAttribute('aria-selected', String(i === selected));
      b.append(make('span', null, r.title), make('small', null, r.sub)); b.onclick = () => go(r.href);
      return b;
    }) : [make('p', 'vp-qj-empty', cache ? 'Không có trang hay phiên nào khớp.' : 'Chưa đọc được danh sách phiên; vẫn tìm được trang.')]));
    if (rows.length) input.setAttribute('aria-activedescendant', 'vp-qj-' + selected); else input.removeAttribute('aria-activedescendant');
  }
  function move(step) {
    if (!rows.length) return;
    selected = (selected + step + rows.length) % rows.length;
    Array.from(list.children).forEach((b, i) => b.setAttribute('aria-selected', String(i === selected)));
    input.setAttribute('aria-activedescendant', 'vp-qj-' + selected);
    const cur = list.children[selected]; if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
  }
  function open() {
    if (!overlay.hidden) return;
    previousFocus = document.activeElement; overlay.hidden = false; input.value = ''; selected = 0;
    draw(); input.focus();
    load().then(() => { if (!overlay.hidden) draw(); });
  }
  function close() { if (overlay.hidden) return; overlay.hidden = true; if (previousFocus && previousFocus.focus) previousFocus.focus(); }
  if (searchButton) searchButton.addEventListener('click', open);
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  input.addEventListener('input', () => { selected = 0; draw(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1); }
    else if (e.key === 'Enter' && rows[selected]) { e.preventDefault(); go(rows[selected].href); }
  });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key).toLowerCase() === 'k') { e.preventDefault(); overlay.hidden ? open() : close(); return; }
    if (overlay.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') { e.preventDefault(); input.focus(); } // bẫy focus: kết quả chọn bằng mũi tên, Tab luôn về ô tìm
  });

  // ---- Thông báo trên máy ----
  let enabled = false, baseline = null; const alerted = new Set();
  const supported = () => typeof Notification !== 'undefined';
  function label() {
    if (!notifyButton) return;
    const msg = !supported() ? 'Trình duyệt này không hỗ trợ thông báo' : Notification.permission === 'denied' ? 'Trình duyệt đã chặn thông báo của trang này' : enabled ? 'Tắt thông báo khi phiên cần bạn' : 'Bật thông báo khi phiên cần bạn';
    notifyButton.title = msg; notifyButton.setAttribute('aria-label', msg); notifyButton.setAttribute('aria-pressed', String(enabled)); notifyButton.dataset.enabled = String(enabled);
  }
  async function poll() {
    if (!enabled || !supported() || !window.VPAttention) return;
    let state; try { const r = await fetch('/attention/state', { cache: 'no-store' }); if (!r.ok) return; state = await r.json(); } catch { return; }
    let items = []; try { const A = window.VPAttention; items = A.items(state, null, A.readSeen(A.SEEN_SCOPE, (() => { try { return localStorage; } catch { return null; } })())); } catch { return; }
    const r = newAlerts(items, baseline, alerted); baseline = r.baseline;
    if (!(document.hidden || !document.hasFocus())) return; // đang nhìn trang thì số trên menu đã đủ
    for (const i of r.fresh.slice(0, 3)) {
      try {
        const n = new Notification(i.session.name || i.title || 'Phiên cần bạn', { body: (i.label || 'Đang chờ bạn') + ' · ' + (i.session.project || 'Chưa rõ dự án'), tag: i.id });
        n.onclick = () => { try { window.focus(); } catch {} location.href = sessionHref(i.session); n.close(); };
      } catch {}
    }
  }
  enabled = store.get('vp-notify') === '1' && supported() && Notification.permission === 'granted';
  label(); if (enabled) poll();
  if (notifyButton) notifyButton.addEventListener('click', async () => {
    if (!supported()) { label(); return; }
    if (enabled) { enabled = false; store.set('vp-notify', '0'); baseline = null; label(); return; }
    try { enabled = (await Notification.requestPermission()) === 'granted'; } catch { enabled = false; } // chỉ hỏi quyền khi người dùng bấm
    store.set('vp-notify', enabled ? '1' : '0'); baseline = null; label(); if (enabled) poll();
  });
  setInterval(poll, 15000);
  window.VPQuickJump = { open, close, poll, get enabled() { return enabled; } };
})();
