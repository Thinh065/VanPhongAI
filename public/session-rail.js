'use strict';
// Thanh phiên bên trái, có trên mọi trang (nạp từ workspace-ui.js). Chỉ ĐỌC /attention/state (mọi dự án trên máy) và /attention/session.
// Chọn tài khoản ở đầu thanh; phiên chia nhóm Chờ bạn / Đang làm / Rảnh; phiên Claude có phiên con nằm ngay dưới.
// Bấm một phiên: khung chi tiết mở cạnh thanh (folder, tài khoản, phiên con, trao đổi gần nhất, nút Mở phiên).
// Mọi chữ lên trang đi qua textContent/createElement.
(() => {
  if (document.getElementById('session-rail')) return;
  const A = () => window.VPAttention;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) setText(n, text); return n; };
  function setText(node, text) {
    node.replaceChildren(...String(text).split(/(\d[\d.,:/%+\-]*)/).filter(Boolean).map(part => {
      if (!/^\d/.test(part)) return document.createTextNode(part);
      const n = document.createElement('span'); n.className = 'vp-num'; n.textContent = part; return n;
    }));
  }
  const norm = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
  const age = t => { if (!t) return ''; const m = Math.max(0, Math.floor((Date.now() - t) / 60000)); return m < 1 ? 'vừa xong' : m < 60 ? m + ' phút' : m < 48 * 60 ? Math.floor(m / 60) + ' giờ' : Math.floor(m / 1440) + ' ngày'; };
  const tool = s => s.platform === 'codex' ? 'Codex' : 'Claude';
  const ls = () => { try { return localStorage; } catch { return null; } }; // trình duyệt chặn lưu trữ thì coi như chưa xem mục nào
  const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  const getJson = async url => { const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) }); const d = await r.json(); if (!r.ok) throw Error(d.error || 'Chưa đọc được.'); return d; };
  const post = async (url, body) => { const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) }); const d = await r.json(); if (!r.ok) throw Error(d.error || 'Chưa thực hiện được.'); return d; };
  const folderKey = s => s.folder ? String(s.folder).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() : 'unknown';
  let activePicker = null;
  // Hai bộ lọc dùng chung menu kính, có bàn phím và giữ focus khi dữ liệu được làm mới.
  function makePicker(id, title, change) {
    const root = el('div', 'srail-picker'), label = el('span', 'srail-label', title); label.id = id + '-label';
    const button = el('button', 'srail-picker-trigger'); button.type = 'button'; button.id = id;
    button.setAttribute('aria-haspopup', 'listbox'); button.setAttribute('aria-expanded', 'false'); button.setAttribute('aria-controls', id + '-menu');
    const value = el('span', 'srail-picker-value'), count = el('span', 'srail-picker-count'), arrow = el('i', 'srail-picker-arrow');
    value.textContent = 'Đang tải…'; button.disabled = true;
    value.id = id + '-value'; arrow.setAttribute('aria-hidden', 'true'); button.setAttribute('aria-labelledby', label.id + ' ' + value.id); button.append(value, count, arrow);
    const menu = el('div', 'srail-picker-menu'); menu.id = id + '-menu'; menu.hidden = true; menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-labelledby', label.id);
    root.append(label, button, menu);
    let options = [], signature = '';
    const close = focus => { menu.hidden = true; button.setAttribute('aria-expanded', 'false'); if (activePicker === close) activePicker = null; if (focus) button.focus(); };
    function render() {
      const next = JSON.stringify([options, button.value]); if (next === signature || menu.contains(document.activeElement)) return; signature = next;
      menu.replaceChildren(...options.map((o, i) => {
        const b = el('button', 'srail-picker-option'); b.type = 'button'; b.tabIndex = -1; b.id = id + '-option-' + i; b.dataset.value = o.value;
        b.setAttribute('role', 'option'); b.setAttribute('aria-selected', String(o.value === button.value));
        const line = el('span', 'srail-picker-line'); line.append(el('span', null, o.label), el('small', 'srail-picker-count', o.count)); b.append(line);
        if (o.hint) b.append(el('small', 'srail-picker-hint', o.hint));
        b.onclick = () => { button.value = o.value; close(true); change(); };
        return b;
      }));
    }
    function show(where) {
      if (activePicker && activePicker !== close) activePicker(false);
      render(); menu.hidden = false; button.setAttribute('aria-expanded', 'true'); activePicker = close;
      const buttons = [...menu.children], chosen = where === 'first' ? buttons[0] : where === 'last' ? buttons.at(-1) : buttons.find(b => b.dataset.value === button.value) || buttons[0];
      chosen?.focus(); chosen?.scrollIntoView({ block: 'nearest' });
    }
    button.onclick = () => menu.hidden ? show() : close(false);
    button.onkeydown = e => {
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) { e.preventDefault(); show(e.key === 'Home' ? 'first' : e.key === 'End' ? 'last' : undefined); }
    };
    menu.onkeydown = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); document.activeElement.closest('[role="option"]')?.click(); return; }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault(); const buttons = [...menu.children], at = buttons.indexOf(document.activeElement);
      const n = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (at + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[n]?.focus(); buttons[n]?.scrollIntoView({ block: 'nearest' });
    };
    root.addEventListener('focusout', e => { if (!root.contains(e.relatedTarget)) close(false); });
    document.addEventListener('pointerdown', e => { if (!root.contains(e.target)) close(false); });
    return { root, button, close, setOptions(next, want) {
      options = next; const selected = next.find(o => o.value === want) || next[0]; if (!selected) return;
      button.disabled = false; button.value = selected.value; setText(value, selected.label); count.textContent = selected.count; button.title = selected.hint || selected.label; render();
    } };
  }

  // ---- Khung ----
  const rail = el('aside', 'srail'); rail.id = 'session-rail'; rail.setAttribute('aria-label', 'Các phiên AI');
  const head = el('div', 'srail-head');
  const accountPicker = makePicker('srail-account', 'Tài khoản', () => { store.set('vp-rail:account', acc.value); draw(); }), acc = accountPicker.button;
  const folderPicker = makePicker('srail-folder', 'Folder', () => { store.set('vp-rail:folder', folder.value); draw(); }), folder = folderPicker.button;
  const search = el('input'); search.type = 'search'; search.placeholder = 'Tìm phiên hoặc đường dẫn…'; search.setAttribute('aria-label', 'Tìm phiên hoặc đường dẫn folder');
  // Hàng đầu: tên khối và nút ẩn thanh (giống thanh bên của các ứng dụng khác).
  const top = el('div', 'srail-top'), collapse = el('button', 'srail-collapse', 'Ẩn'); collapse.type = 'button'; collapse.title = 'Ẩn thanh phiên'; collapse.setAttribute('aria-label', 'Ẩn thanh phiên');
  top.append(el('span', 'srail-title', 'Phiên AI'), collapse);
  const filters = el('div', 'srail-filters'); filters.append(accountPicker.root, folderPicker.root, search);
  head.append(top, filters);
  const list = el('div', 'srail-list');
  const foot = el('p', 'srail-foot', 'Đang đọc các phiên…');
  rail.append(head, list, foot);
  const pane = el('section', 'srail-pane'); pane.id = 'session-pane'; pane.hidden = true; pane.setAttribute('aria-label', 'Chi tiết phiên');
  document.body.append(rail, pane);
  document.body.dataset.sessionRail = 'true';

  // Chưa có lựa chọn: thu gọn. Máy hẹp luôn bắt đầu bằng ngăn kéo đóng.
  const narrow = matchMedia('(max-width: 1100px)');
  const toggle = el('button', 'srail-toggle'); toggle.type = 'button'; toggle.setAttribute('aria-controls', 'session-rail');
  const NS = 'http://www.w3.org/2000/svg', glyph = document.createElementNS(NS, 'svg'), frame = document.createElementNS(NS, 'rect'), divider = document.createElementNS(NS, 'path');
  glyph.setAttribute('viewBox', '0 0 20 20'); glyph.setAttribute('aria-hidden', 'true');
  for (const [k, v] of Object.entries({ x: 3, y: 4, width: 14, height: 12, rx: 2 })) frame.setAttribute(k, v);
  divider.setAttribute('d', 'M8 4v12'); glyph.append(frame, divider); toggle.prepend(glyph);
  const badge = el('b', 'srail-toggle-n'); badge.hidden = true; toggle.append(badge);
  const placeToggle = () => { const bar = document.getElementById('workspace-shell'); if (bar && !bar.contains(toggle)) { const brand = bar.querySelector('.ws-brand'); brand ? brand.after(toggle) : bar.prepend(toggle); } };
  placeToggle(); new MutationObserver(placeToggle).observe(document.body, { childList: true });
  let collapsed = store.get('vp-rail:collapsed') !== '0';
  const closePickers = () => { accountPicker.close(false); folderPicker.close(false); };
  // --ws-l: bề rộng thanh bên trái; trang 3D và các trang khác đọc nó để chừa chỗ.
  const offset = () => document.documentElement.style.setProperty('--ws-l', narrow.matches || collapsed ? '0px' : rail.offsetWidth + 'px');
  const sync = () => {
    document.body.classList.toggle('srail-collapsed', collapsed && !narrow.matches);
    const shown = narrow.matches ? document.body.classList.contains('srail-open') : !collapsed;
    toggle.setAttribute('aria-expanded', String(shown)); toggle.title = shown ? 'Ẩn thanh phiên' : 'Hiện thanh phiên'; toggle.setAttribute('aria-label', toggle.title);
    rail.inert = !shown; offset();
  };
  const setOpen = open => { document.body.classList.toggle('srail-open', open); if (!open) closePickers(); sync(); };
  const setCollapsed = c => { collapsed = c; store.set('vp-rail:collapsed', c ? '1' : '0'); if (c) closePickers(); sync(); };
  toggle.onclick = () => narrow.matches ? setOpen(!document.body.classList.contains('srail-open')) : setCollapsed(!collapsed);
  collapse.onclick = () => { if (narrow.matches) setOpen(false); else setCollapsed(true); toggle.focus(); };
  sync(); narrow.addEventListener('change', () => { setOpen(false); sync(); }); addEventListener('resize', offset);

  // ---- Dữ liệu ----
  let state = null, runner = null, selected = store.get('vp-rail:selected') || '', open = new Set(), busy = false, sig = '', lastErr = '';
  search.oninput = draw;
  function accounts() {
    const list = (state && state.accounts) || [], total = ((state && state.sessions) || []).length;
    const opts = [{ value: 'all', label: 'Tất cả tài khoản', count: total }, ...list.map(a => ({ value: a.id, label: a.label, count: a.count }))];
    const want = acc.value || store.get('vp-rail:account') || 'all';
    accountPicker.setOptions(opts, want);
    const folders = new Map(), rows = (state?.sessions || []).filter(s => acc.value === 'all' || s.account === acc.value);
    for (const s of rows) { const key = folderKey(s); if (!folders.has(key)) folders.set(key, { value: key, label: s.project || 'Chưa rõ folder', hint: s.folder || 'Nhật ký chưa ghi đường dẫn', count: 0 }); folders.get(key).count++; }
    folderPicker.setOptions([{ value: 'all', label: 'Tất cả folder', count: rows.length }, ...[...folders.values()].sort((a, b) => a.label.localeCompare(b.label, 'vi') || a.value.localeCompare(b.value))], folder.value || store.get('vp-rail:folder') || 'all');
  }
  function groups() {
    const items = A() ? A().items(state, runner, A().readSeen(A().SEEN_SCOPE, ls())) : [];
    const waiting = new Map(items.filter(i => i.session).map(i => [i.session.key, i]));
    if (window.VPDock) window.VPDock.setReviewCount(items.length);
    badge.hidden = !items.length; badge.textContent = items.length > 99 ? '99+' : String(items.length);
    const q = norm(search.value), a = acc.value, f = folder.value;
    const rows = ((state && state.sessions) || []).filter(s => (a === 'all' || s.account === a) && (f === 'all' || folderKey(s) === f) && norm(s.name + ' ' + s.project + ' ' + s.folder + ' ' + (s.subs || []).map(x => x.title).join(' ')).includes(q));
    const by = k => rows.filter(k).sort((x, y) => (y.lastActive || 0) - (x.lastActive || 0));
    return { waiting, list: [['wait', 'Chờ bạn', by(s => waiting.has(s.key))], ['work', 'Đang làm', by(s => !waiting.has(s.key) && s.status === 'active')], ['idle', 'Rảnh', by(s => !waiting.has(s.key) && s.status !== 'active')]] };
  }
  function draw() {
    if (!state) return;
    accounts();
    const { waiting, list: G } = groups();
    const s = JSON.stringify([acc.value, folder.value, search.value, selected, [...open], G.map(([k, , r]) => [k, r.map(x => [x.key, x.name, x.auto, x.project, x.folder, x.lastActive, waiting.get(x.key)?.label, age(waiting.get(x.key)?.since || x.lastActive), (x.subs || []).length, (x.subs || []).filter(y => y.live).length])])]);
    if (s !== sig && !list.contains(document.activeElement)) {
      sig = s;
      const out = [];
      for (const [k, label, rows] of G) {
        if (!rows.length) continue;
        const gh = el('div', 'srail-group ' + k), gl = el('span', 'srail-group-label'); gl.append(el('i', 'srail-dot ' + k), document.createTextNode(label), el('b', null, String(rows.length))); gh.append(gl);
        if (k === 'wait' && rows.some(x => ['reply', 'question'].includes(waiting.get(x.key)?.kind))) { const all = el('button', 'srail-allseen', 'Đã xem hết'); all.type = 'button'; all.title = 'Ẩn phản hồi và câu hỏi đang lọc; giữ yêu cầu duyệt quyền và yêu cầu nhập trực tiếp'; all.onclick = () => { try { A().markAllSeen(rows.map(x => waiting.get(x.key)), localStorage); dispatchEvent(new Event('vp-attention-change')); } catch { setText(foot, 'Trình duyệt chưa cho lưu mục đã xem.'); } }; gh.append(all); }
        out.push(gh);
        const folderLists = new Map();
        for (const x of rows) {
          const key = folderKey(x);
          if (!folderLists.has(key)) {
            const section = el('section', 'srail-folder-group'); section.dataset.folder = key;
            const heading = el('div', 'srail-folder-heading'); heading.title = (x.folder || 'Nhật ký chưa ghi đường dẫn') + ' · ' + rows.filter(r => folderKey(r) === key).length + ' phiên'; heading.append(el('h3', null, x.project || 'Chưa rõ folder'));
            const contents = el('div'); contents.setAttribute('role', 'list'); section.append(heading, contents); out.push(section); folderLists.set(key, contents);
          }
          const wrap = el('div', 'srail-row ' + k + (x.sessionId === selected ? ' on' : '')); wrap.setAttribute('role', 'listitem');
          const b = el('button', 'srail-item' + (x.sessionId === selected ? ' on' : '')); b.type = 'button';
          b.setAttribute('aria-label', x.name + ' · ' + (x.folder || x.project || 'Chưa rõ folder') + ' · ' + tool(x));
          const wait = waiting.get(x.key), time = age(wait?.since || x.lastActive);
          const top = el('span', 'srail-name'); top.append(el('span', null, x.name));
          const av = el('span', 'srail-av ' + (x.platform === 'codex' ? 'codex' : 'claude'), (String(x.name || tool(x)).trim()[0] || '?').toUpperCase()); av.setAttribute('aria-hidden', 'true');
          b.append(av, top, el('span', 'srail-sub', (wait ? wait.label : tool(x)) + (x.auto ? ' · Tự động' : '') + (time ? ' · ' + time : '')));
          b.title = [x.name, tool(x), x.sessionId, x.folder, x.lastText].filter(Boolean).join(' · ');
          if (x.sessionId === selected) b.setAttribute('aria-current', 'true');
          b.onclick = () => { selected = x.sessionId; store.set('vp-rail:selected', selected); sig = ''; draw(); detail(x, waiting.get(x.key)); if (narrow.matches) setOpen(false); };
          wrap.append(b);
          const subs = x.subs || [];
          if (subs.length) {
            const live = subs.filter(y => y.live).length, isOpen = open.has(x.key);
            const t = el('button', 'srail-subtoggle', String(subs.length)); t.type = 'button'; t.setAttribute('aria-expanded', String(isOpen));
            t.title = subs.length + ' phiên con' + (live ? ' · ' + live + ' đang chạy' : ''); t.setAttribute('aria-label', (isOpen ? 'Ẩn ' : 'Hiện ') + t.title);
            t.onclick = () => { isOpen ? open.delete(x.key) : open.add(x.key); sig = ''; draw(); };
            wrap.append(t);
            if (isOpen) { const ul = el('ul', 'srail-children'); for (const y of subs) { const li = el('li'); li.append(el('i', 'srail-dot ' + (y.live ? 'work' : 'idle')), el('span', null, y.title || 'Phiên con ' + y.id.slice(0, 6)), el('small', null, [y.type, y.model, y.live ? 'đang chạy' : y.finished ? 'xong' : '', age(y.at)].filter(Boolean).join(' · '))); ul.append(li); } wrap.append(ul); }
          }
          folderLists.get(key).append(wrap);
        }
      }
      list.replaceChildren(...(out.length ? out : [el('p', 'srail-empty', search.value ? 'Không có phiên khớp từ tìm.' : 'Chưa có phiên nào trong 24 giờ qua.')]));
    }
    const visible = G.flatMap(([, , rows]) => rows);
    setText(foot, lastErr || visible.length + ' phiên · ' + new Set(visible.map(folderKey)).size + ' folder · 24 giờ qua');
    const cur = (state.sessions || []).find(x => x.sessionId === selected);
    if (!pane.hidden && cur) detail(cur, waiting.get(cur.key), true);
  }

  // ---- Khung chi tiết ----
  let detailSig = '', convo = { id: '', at: 0, rows: [] };
  async function detail(x, wait, quiet) {
    pane.hidden = false; document.body.classList.add('srail-pane-open');
    if (convo.id !== x.sessionId || Date.now() - convo.at > 8000) {
      const id = x.sessionId; convo = { id, at: Date.now(), rows: convo.id === id ? convo.rows : null };
      getJson('/attention/session?platform=' + encodeURIComponent(x.platform) + '&sessionId=' + encodeURIComponent(id)).then(d => { if (convo.id === id) { convo.rows = d.events || []; detailSig = ''; draw(); } }).catch(() => { if (convo.id === id) { convo.rows = convo.rows || []; detailSig = ''; draw(); } });
    }
    const s = JSON.stringify([x.sessionId, x.status, x.lastText, x.lastActive, wait && wait.id, (x.subs || []).length, convo.rows && convo.rows.length]);
    if (quiet && s === detailSig) return; if (pane.contains(document.activeElement) && quiet) return; detailSig = s;
    const close = el('button', 'srail-close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Đóng chi tiết phiên'); close.onclick = closePane;
    const head = el('header', 'srail-pane-head'); const titles = el('div'); titles.append(el('h2', null, x.name), el('p', 'srail-meta', x.project + ' · ' + tool(x) + ' · ' + ((state.accounts || []).find(a => a.id === x.account) || {}).label));
    head.append(titles, close);
    const st = wait ? ['wait', wait.label] : x.status === 'active' ? ['work', 'Đang làm'] : ['idle', 'Rảnh'];
    const chip = el('p', 'srail-state ' + st[0]); chip.append(el('i', 'srail-dot ' + st[0]), el('span', null, st[1] + ' · ' + age(x.lastActive)));
    const facts = el('dl', 'srail-facts');
    for (const [k, v] of [['Folder', x.folder || 'Không rõ'], ['Mã phiên', x.sessionId]]) { facts.append(el('dt', null, k), el('dd', null, v)); }
    const body = [head, chip, facts];
    const subs = x.subs || [];
    if (subs.length) { const sec = el('section', 'srail-sec'); sec.append(el('h3', null, 'Phiên con · ' + subs.length)); const ul = el('ul', 'srail-children'); for (const y of subs) { const li = el('li'); li.append(el('i', 'srail-dot ' + (y.live ? 'work' : 'idle')), el('span', null, y.title || 'Phiên con ' + y.id.slice(0, 6)), el('small', null, [y.type, y.model, y.live ? 'đang chạy' : y.finished ? 'xong' : '', age(y.at)].filter(Boolean).join(' · '))); ul.append(li); } sec.append(ul); body.push(sec); }
    const talk = el('section', 'srail-sec'); talk.append(el('h3', null, 'Trao đổi gần nhất'));
    const rows = convo.id === x.sessionId && convo.rows ? convo.rows : null;
    if (!rows) talk.append(el('p', 'srail-empty', 'Đang đọc…'));
    else if (!rows.length) talk.append(el('p', 'srail-msg', x.lastText || 'Chưa có trao đổi nào trong nhật ký gần đây.'));
    else for (const r of rows) { const m = el('div', 'srail-msg' + (r.mine ? ' mine' : '')); m.append(el('small', null, (r.mine ? 'Bạn' : tool(x)) + ' · ' + age(r.t)), el('p', null, r.text)); talk.append(m); }
    body.push(talk);
    const actions = el('div', 'srail-actions'), openBtn = el('button', 'btn-primary', 'Mở phiên ' + tool(x)), note = el('p', 'srail-note', 'Trả lời và duyệt quyền làm ngay trong phiên; web chỉ đọc nhật ký.');
    openBtn.type = 'button';
    openBtn.onclick = async () => { openBtn.disabled = true; try { const d = await post('/desktop/open-session', { scope: 'machine', platform: x.platform, sessionId: x.sessionId, requestId: crypto.randomUUID() }); note.textContent = d.message || 'Đã mở.'; } catch (e) { note.textContent = e.message; } finally { openBtn.disabled = false; } };
    actions.append(openBtn);
    if (wait && (wait.kind === 'reply' || wait.kind === 'question')) { const seenBtn = el('button', 'btn-soft', 'Đã xem'); seenBtn.type = 'button'; seenBtn.onclick = () => { try { const seen = A().readSeen(A().SEEN_SCOPE, localStorage); seen[wait.id] = Date.now(); localStorage.setItem('vp-attention:' + A().SEEN_SCOPE, JSON.stringify(seen)); dispatchEvent(new Event('vp-attention-change')); sig = ''; draw(); } catch { note.textContent = 'Trình duyệt chưa cho lưu mục đã xem.'; } }; actions.append(seenBtn); }
    body.push(actions, note);
    pane.replaceChildren(...body);
  }
  function closePane() { pane.hidden = true; document.body.classList.remove('srail-pane-open'); selected = ''; store.set('vp-rail:selected', ''); sig = ''; draw(); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pane.hidden) closePane(); });

  async function refresh() {
    if (busy || !A()) return; busy = true;
    try { const d = await A().gather(getJson); state = d.state; runner = d.runner; lastErr = ''; draw(); if (selected && pane.hidden) { const x = state.sessions.find(s => s.sessionId === selected); if (x && !narrow.matches) detail(x, groups().waiting.get(x.key)); } }
    catch { lastErr = 'Mất kết nối · danh sách có thể đã cũ.'; foot.textContent = lastErr; }
    finally { busy = false; }
  }
  addEventListener('storage', draw); addEventListener('vp-attention-change', () => { sig = ''; draw(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  const start = () => { refresh(); setInterval(refresh, 5000); };
  if (A()) start(); else { const t = setInterval(() => { if (A()) { clearInterval(t); start(); } }, 200); }
})();
