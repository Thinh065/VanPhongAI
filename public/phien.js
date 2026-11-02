'use strict';
// Trang Phiên: mọi phiên Claude/Codex trên máy (24 giờ qua), nhóm Cần bạn / Đang làm / Rảnh, khung chi tiết bên phải.
// Chỉ ĐỌC /attention/state và /attention/session; "Cần bạn" lấy từ nguồn chung VPAttention.items() như thanh điều hướng.
// Mọi chữ lên trang đi qua textContent/createElement.
(() => {
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const norm = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
  const age = t => {
    if (!t) return '—';
    const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
    return s < 60 ? s + ' giây' : s < 3600 ? Math.floor(s / 60) + ' phút' : s < 48 * 3600 ? Math.floor(s / 3600) + ' giờ' : Math.floor(s / 86400) + ' ngày';
  };
  const clock = t => new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const tool = s => s.platform === 'codex' ? 'Codex' : 'Claude';
  // Folder chứa dự án, rút gọn: "C:\Code\van-phong-ai" → "C:/Code"; tên dự án đã đứng trước nên không lặp lại.
  const shortPath = f => { const p = String(f || '').replace(/\\/g, '/').replace(/\/+$/, '').split('/').filter(Boolean).slice(0, -1); return p.length > 2 ? '…/' + p.slice(-2).join('/') : p.join('/'); };
  const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  const storage = () => { try { return localStorage; } catch { return null; } };
  const getJson = async url => { const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) }); const d = await r.json(); if (!r.ok) throw Error(d.error || 'Chưa đọc được.'); return d; };
  const post = async (url, body) => { const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) }); const d = await r.json(); if (!r.ok) throw Error(d.error || 'Chưa thực hiện được.'); return d; };
  const A = () => window.VPAttention;
  const TABS = [['all', 'Tất cả'], ['wait', 'Cần bạn'], ['work', 'Đang làm'], ['idle', 'Rảnh']];
  const GROUPS = [['wait', 'Cần bạn'], ['work', 'Đang làm'], ['idle', 'Rảnh']];
  const URGENT = new Set(['permission', 'input']);

  const list = $('phien-list'), pane = $('ph-pane'), search = $('ph-search'), tabsBox = $('ph-tabs'), accBox = $('ph-accounts'), summary = $('ph-summary'), other = $('ph-other');
  let state = null, runner = null, lastOk = 0, lastErr = '', busy = false;
  let tab = TABS.some(([k]) => k === store.get('vp-phien:tab')) ? store.get('vp-phien:tab') : 'all';
  let account = store.get('vp-phien:account') || 'all';
  let showAuto = store.get('vp-phien:auto') !== '0';
  const autoFilter = $('ph-auto');
  autoFilter.setAttribute('aria-pressed', String(showAuto));
  autoFilter.onclick = () => { showAuto = !showAuto; store.set('vp-phien:auto', showAuto ? '1' : '0'); autoFilter.setAttribute('aria-pressed', String(showAuto)); render(true); };
  let selected = null, paneTab = 'talk', listSig = '', paneSig = '', paneKey = '';
  let detail = { id: '', at: 0, data: null, err: '' };

  // ---- Dữ liệu ----
  function view() {
    const items = A() && state ? A().items(state, runner, A().readSeen(A().SEEN_SCOPE, storage())) : [];
    const waiting = new Map();
    for (const i of items) if (i.session) { if (!waiting.has(i.session.key)) waiting.set(i.session.key, []); waiting.get(i.session.key).push(i); }
    if (window.VPDock) window.VPDock.setReviewCount(items.length);
    const sessions = state?.sessions || [];
    const accounts = state?.accounts || [];
    if (account !== 'all' && !accounts.some(a => a.id === account)) account = 'all';
    const q = norm(search.value.trim());
    const base = sessions.filter(s => (showAuto || !s.auto) && (account === 'all' || s.account === account) && (!q || norm([s.name, s.project, s.folder].join(' ')).includes(q)));
    const kind = s => waiting.has(s.key) ? 'wait' : s.status === 'active' ? 'work' : 'idle';
    const counts = { all: base.length, wait: 0, work: 0, idle: 0 };
    for (const s of base) counts[kind(s)]++;
    const rows = base.filter(s => tab === 'all' || kind(s) === tab);
    const order = (x, y) => {
      if (kind(x) === 'wait') { const a = waiting.get(x.key)[0], b = waiting.get(y.key)[0]; const p = i => URGENT.has(i.kind) ? 0 : 1; return p(a) - p(b) || (y.lastActive || 0) - (x.lastActive || 0); }
      return (y.lastActive || 0) - (x.lastActive || 0);
    };
    const groups = GROUPS.map(([k, label]) => [k, label, rows.filter(s => kind(s) === k).sort(order)]);
    return { items, waiting, sessions, accounts, base, counts, groups, kind, loose: items.filter(i => !i.session) };
  }
  const accountLabel = s => (state?.accounts || []).find(a => a.id === s.account)?.label || tool(s);

  // ---- Thanh lọc ----
  function drawFilters(v) {
    const tabs = TABS.map(([k, label]) => {
      const b = el('button', 'ph-tab' + (k === 'wait' && v.counts.wait ? ' warn' : '')); b.type = 'button'; b.dataset.tab = k;
      b.setAttribute('aria-pressed', String(k === tab));
      b.append(el('span', null, label), el('span', 'ph-n', String(v.counts[k])));
      b.onclick = () => { tab = k; store.set('vp-phien:tab', k); render(true); };
      return b;
    });
    swap(tabsBox, tabs, JSON.stringify([tab, v.counts]));
    const opts = [{ id: 'all', label: 'Mọi tài khoản', count: v.sessions.length }, ...v.accounts.filter(a => a.count)];
    const chips = opts.map(a => {
      const b = el('button', 'ph-acc'); b.type = 'button'; b.setAttribute('aria-pressed', String(a.id === account));
      b.append(el('span', null, a.label), el('span', 'ph-n', String(a.count)));
      b.onclick = () => { account = a.id; store.set('vp-phien:account', a.id); render(true); };
      return b;
    });
    swap(accBox, [el('span', 'ph-acc-label', 'Tài khoản'), ...chips], JSON.stringify([account, opts]));
  }
  // Thay con của một khối chỉ khi nội dung đổi; giữ focus trên nút cùng vị trí.
  function swap(box, nodes, sig) {
    if (box.dataset.sig === sig) return;
    const at = [...box.children].indexOf(document.activeElement);
    box.dataset.sig = sig; box.replaceChildren(...nodes);
    if (at >= 0 && box.children[at]) box.children[at].focus({ preventScroll: true });
  }

  // ---- Danh sách ----
  // Khi chuột hoặc focus đang ở trong danh sách, lần tự làm mới không đổi thứ tự/vị trí hàng (tránh bấm nhầm phiên):
  // chỉ cập nhật chữ, chấm, thời gian của từng hàng tại chỗ theo ID; thứ tự mới áp khi chuột rời và focus ra khỏi danh sách.
  // Thao tác của chính người dùng ngoài danh sách (tab, tài khoản, tìm) thì vẽ lại ngay.
  let pointerIn = false, held = false;
  const frozen = () => pointerIn || list.contains(document.activeElement);
  const release = () => { if (held && !frozen()) { listSig = ''; render(); } };
  list.addEventListener('pointerenter', () => { pointerIn = true; });
  list.addEventListener('pointerleave', () => { pointerIn = false; release(); });
  list.addEventListener('focusout', e => { if (!list.contains(e.relatedTarget)) setTimeout(release); });
  function patch(v) {
    const now = new Map();
    for (const [k, , rows] of v.groups) for (const s of rows) now.set(s.platform + ':' + s.sessionId, [s, k, v.waiting.get(s.key)]);
    for (const old of list.querySelectorAll('.ph-row')) {
      const hit = now.get(old.dataset.id); if (!hit) continue;
      const fresh = row(...hit);
      old.className = fresh.className; old.setAttribute('aria-label', fresh.getAttribute('aria-label'));
      if (fresh.hasAttribute('aria-current')) old.setAttribute('aria-current', 'true'); else old.removeAttribute('aria-current');
      old.replaceChildren(...fresh.childNodes);
    }
  }
  function render(user) {
    if (!state) return;
    const v = view();
    drawFilters(v);
    const folders = new Set(v.sessions.map(s => String(s.folder || s.project).toLowerCase())).size;
    summary.textContent = v.sessions.length + ' phiên · ' + folders + ' folder · 24 giờ qua' + (lastErr ? ' · ' + lastErr : ' · cập nhật ' + clock(lastOk));
    summary.classList.toggle('bad', !!lastErr);
    other.hidden = !v.loose.length;
    if (v.loose.length) {
      const a = el('a', null, 'Mở trang Cần bạn xử lý'); a.href = '/attention.html';
      other.replaceChildren(el('span', null, v.loose.length + ' mục khác (Harness, đề xuất sửa mã) đang chờ bạn. '), a);
    }
    const sig = JSON.stringify([tab, account, showAuto, search.value, selected && selected.id, v.groups.map(([k, , r]) => [k, r.map(s => [s.key, s.name, s.auto, s.project, s.folder, s.lastText, age(s.lastActive), s.account, (s.subs || []).length, (s.subs || []).filter(x => x.live).length, (v.waiting.get(s.key) || []).map(i => i.id)])])]);
    if (sig !== listSig && !user && frozen() && list.querySelector('.ph-row')) { patch(v); held = true; }
    else if (sig !== listSig) {
      listSig = sig; held = false;
      const y = scrollY, focusId = document.activeElement?.closest?.('.ph-row')?.dataset.id;
      const out = [];
      for (const [k, label, rows] of v.groups) {
        if (!rows.length) continue;
        const head = el('div', 'ph-group ' + k); head.append(el('span', null, label), el('span', 'ph-n', String(rows.length)));
        const seenable = rows.flatMap(s => v.waiting.get(s.key) || []).filter(i => i.kind === 'reply' || i.kind === 'question');
        if (k === 'wait' && seenable.length) {
          const all = el('button', 'ph-link', 'Đã xem hết (' + seenable.length + ')'); all.type = 'button';
          all.title = 'Ẩn phản hồi và câu hỏi đang lọc trên trình duyệt này; yêu cầu duyệt quyền và chờ nhập vẫn giữ';
          all.onclick = () => { try { A().markAllSeen(seenable, localStorage); dispatchEvent(new Event('vp-attention-change')); } catch {} };
          head.append(all);
        }
        out.push(head);
        for (const s of rows) out.push(row(s, k, v.waiting.get(s.key)));
      }
      if (!out.length) {
        const msg = v.sessions.length ? (search.value.trim() ? 'Không có phiên khớp "' + search.value.trim() + '".' : 'Không có phiên nào trong nhóm này.') : 'Chưa có phiên Claude hoặc Codex nào trong 24 giờ qua.';
        out.push(el('p', 'ph-empty', msg));
      }
      list.replaceChildren(...out);
      if (scrollY !== y) scrollTo({ top: y, behavior: 'instant' }); // làm mới không làm cuộn trang nhảy
      if (focusId) list.querySelector('.ph-row[data-id="' + CSS.escape(focusId) + '"]')?.focus({ preventScroll: true });
    }
    if (selected) drawPane(v);
  }
  function row(s, k, wait) {
    const b = el('button', 'ph-row ' + k + (wait && URGENT.has(wait[0].kind) ? ' urgent' : '')); b.type = 'button';
    b.dataset.id = s.platform + ':' + s.sessionId;
    const on = selected && selected.id === b.dataset.id; if (on) { b.classList.add('on'); b.setAttribute('aria-current', 'true'); }
    const dot = el('i', 'ph-dot ' + k); dot.setAttribute('aria-hidden', 'true');
    // Dòng phụ gọn: dự án · tài khoản · phiên con (nếu có). Đường dẫn đầy đủ nằm trong chú thích và khung chi tiết.
    const subs = s.subs || [], live = subs.filter(x => x.live).length;
    const where = el('small', null, [s.project || 'Chưa rõ folder', accountLabel(s), s.auto ? 'Tự động' : '', subs.length ? (live ? live + ' phiên con đang chạy' : subs.length + ' phiên con') : ''].filter(Boolean).join(' · '));
    if (s.folder) where.title = s.folder;
    const who = el('span', 'ph-who'); who.append(el('b', null, s.name), where);
    const said = el('span', 'ph-said');
    if (wait) { said.append(el('em', null, wait[0].label + (wait.length > 1 ? ' +' + (wait.length - 1) : '')), el('span', null, wait[0].text || s.lastText || '')); }
    else said.append(el('span', null, s.lastText || (s.status === 'active' ? 'Đang làm việc' : '—')));
    b.append(dot, who, said, el('span', 'ph-age num', age(s.lastActive)));
    b.setAttribute('aria-label', [s.name, s.project, wait ? wait[0].label : k === 'work' ? 'Đang làm' : 'Rảnh', accountLabel(s), age(s.lastActive) + ' trước'].filter(Boolean).join(' · '));
    // Hàng mở đúng phiên theo ID lúc bấm, kể cả khi hàng được cập nhật tại chỗ.
    b.onclick = () => open(state?.sessions?.find(x => x.platform + ':' + x.sessionId === b.dataset.id) || s);
    return b;
  }

  // ---- Khung chi tiết ----
  function open(s, quiet) {
    const id = s.platform + ':' + s.sessionId, was = !!selected;
    if (selected?.id !== id) { paneTab = 'talk'; detail = { id, at: 0, data: null, err: '' }; paneSig = ''; }
    selected = { id, platform: s.platform, sessionId: s.sessionId };
    if (!quiet) { if (was) history.replaceState(null, '', '#' + id); else location.hash = id; }
    listSig = ''; render();
    if (!quiet) pane.querySelector('.ph-close')?.focus({ preventScroll: true });
  }
  function close() {
    if (!selected) return;
    const id = selected.id; selected = null; paneSig = paneKey = '';
    pane.hidden = true; document.body.classList.remove('ph-open'); pane.replaceChildren();
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    listSig = ''; render();
    list.querySelector('.ph-row[data-id="' + CSS.escape(id) + '"]')?.focus({ preventScroll: true });
  }
  function fetchDetail(s) {
    const id = selected.id;
    if (detail.id === id && (detail.loading || Date.now() - detail.at < 5000)) return;
    detail.loading = true;
    getJson('/attention/session?limit=24&platform=' + encodeURIComponent(s.platform) + '&sessionId=' + encodeURIComponent(s.sessionId))
      .then(d => { if (detail.id === id) detail = { id, at: Date.now(), data: d, err: '' }; })
      .catch(e => { if (detail.id === id) detail = { id, at: Date.now(), data: detail.data, err: e.message || 'Chưa đọc được trao đổi.' }; })
      .finally(() => { if (detail.id === id) { detail.loading = false; render(); } });
  }
  function drawPane(v) {
    const s = v.sessions.find(x => x.platform + ':' + x.sessionId === selected.id);
    pane.hidden = false; document.body.classList.add('ph-open');
    if (!s) {
      const sig = 'gone:' + selected.id; if (sig === paneSig) return; paneSig = sig;
      const head = el('header', 'ph-pane-head'); head.append(el('h2', null, 'Phiên không còn trong danh sách'), closeBtn());
      pane.replaceChildren(head, el('p', 'ph-empty', 'Phiên này không còn trong nhật ký 24 giờ qua trên máy.'));
      return;
    }
    fetchDetail(s);
    const wait = v.waiting.get(s.key), k = v.kind(s), d = detail.data;
    const sig = JSON.stringify([selected.id, paneTab, s.name, s.status, s.lastText, age(s.lastActive), s.account, (wait || []).map(i => i.id), s.subs, d, detail.err, Boolean(d) || detail.loading]);
    if (sig === paneSig) return;
    const focusKey = pane.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const scroller = pane.querySelector('.ph-tabpanel'), stick = !scroller || scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40, keep = scroller ? scroller.scrollTop : 0, sameSession = paneKey === selected.id + '|' + paneTab;
    paneSig = sig; paneKey = selected.id + '|' + paneTab;

    const head = el('header', 'ph-pane-head');
    const back = el('button', 'ph-back', '← Danh sách'); back.type = 'button'; back.dataset.key = 'back'; back.onclick = close;
    const title = el('div', 'ph-pane-title'); const dot = el('i', 'ph-dot ' + k); dot.setAttribute('aria-hidden', 'true');
    const h2 = el('h2', null, s.name); h2.id = 'ph-pane-name'; title.append(dot, h2);
    head.append(back, title, closeBtn());
    pane.setAttribute('aria-labelledby', 'ph-pane-name');
    const path = el('p', 'ph-path num', s.folder || 'Nhật ký chưa ghi đường dẫn folder'); path.title = s.folder || '';
    const chips = el('div', 'ph-chips');
    const st = wait ? ['vp-chip vp-chip-warn', wait[0].label] : k === 'work' ? ['vp-chip vp-chip-live', 'Đang làm'] : ['vp-chip vp-chip-idle', 'Rảnh'];
    const chip = el('span', st[0]); if (!wait) chip.append(el('i')); chip.append(el('span', null, st[1])); chips.append(chip, el('span', 'vp-chip', accountLabel(s)), el('span', 'ph-when', 'hoạt động ' + age(s.lastActive) + ' trước'));

    const actions = el('div', 'ph-actions'), note = el('p', 'ph-note', 'Trả lời và duyệt quyền làm ngay trong phiên; web chỉ đọc nhật ký.');
    const openBtn = el('button', 'btn-primary', 'Mở phiên ' + tool(s)); openBtn.type = 'button'; openBtn.dataset.key = 'open';
    openBtn.onclick = async () => { openBtn.disabled = true; note.textContent = 'Đang mở…'; try { const r = await post('/desktop/open-session', { scope: 'machine', platform: s.platform, sessionId: s.sessionId, requestId: crypto.randomUUID() }); note.textContent = r.message || 'Đã mở phiên.'; } catch (e) { note.textContent = e.message; } finally { openBtn.disabled = false; } };
    actions.append(openBtn);
    const seenable = (wait || []).filter(i => i.kind === 'reply' || i.kind === 'question');
    if (seenable.length) {
      const seenBtn = el('button', 'btn-soft', 'Đã xem'); seenBtn.type = 'button'; seenBtn.dataset.key = 'seen';
      seenBtn.title = 'Ẩn khỏi Cần bạn trên trình duyệt này; không trả lời phiên';
      seenBtn.onclick = () => { try { A().markAllSeen(seenable, localStorage); dispatchEvent(new Event('vp-attention-change')); } catch { note.textContent = 'Trình duyệt chưa cho lưu mục đã xem.'; } };
      actions.append(seenBtn);
    } else if (wait) note.textContent = 'Yêu cầu này chỉ hết khi bạn trả lời hoặc duyệt trong phiên.';

    // Số liệu có thật: đếm trên trao đổi đọc được, phiên con từ nhật ký, số lệnh 1 giờ qua (nếu văn phòng toàn máy trả về).
    const talk = d?.events || [], subs = s.subs || [], live = subs.filter(x => x.live).length;
    const stats = el('dl', 'ph-stats');
    const stat = (label, value, sub) => { const c = el('div', 'ph-stat'); c.append(el('dt', null, label), el('dd', 'num' + (value === '—' ? ' none' : ''), value)); if (sub) c.append(el('dd', 'ph-stat-sub', sub)); stats.append(c); };
    stat('Bạn gửi', d ? String(talk.filter(r => r.mine).length) : '—', d ? 'trong ' + talk.length + ' tin' : 'đang đọc');
    stat('Phiên trả', d ? String(talk.filter(r => !r.mine).length) : '—', d ? 'trong ' + talk.length + ' tin' : 'đang đọc');
    stat('Phiên con', s.platform === 'claude' ? String(subs.length) : '—', s.platform === 'claude' ? (live ? live + ' đang chạy' : 'không chạy') : 'Codex không ghi');
    stat('Lệnh 1 giờ qua', d?.tools ? String(d.tools.hour) : '—', d?.tools ? (d.tools.errors ? d.tools.errors + ' lỗi' : 'không lỗi') : 'chưa có số');

    const tabs = el('div', 'ph-ptabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Nội dung phiên');
    const panel = el('div', 'ph-tabpanel'); panel.setAttribute('role', 'tabpanel'); panel.tabIndex = 0;
    for (const [key, label] of [['talk', 'Hội thoại'], ['subs', 'Phiên con' + (subs.length ? ' · ' + subs.length : '')], ['log', 'Hoạt động']]) {
      const t = el('button', 'ph-ptab', label); t.type = 'button'; t.id = 'ph-ptab-' + key; t.dataset.key = 'tab-' + key;
      t.setAttribute('role', 'tab'); t.setAttribute('aria-selected', String(paneTab === key)); t.tabIndex = paneTab === key ? 0 : -1;
      t.onclick = () => { paneTab = key; paneSig = ''; render(); pane.querySelector('#ph-ptab-' + key)?.focus(); };
      tabs.append(t);
    }
    tabs.onkeydown = e => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const keys = ['talk', 'subs', 'log'], i = (keys.indexOf(paneTab) + (e.key === 'ArrowRight' ? 1 : -1) + keys.length) % keys.length;
      e.preventDefault(); paneTab = keys[i]; paneSig = ''; render(); pane.querySelector('#ph-ptab-' + keys[i])?.focus();
    };
    panel.setAttribute('aria-labelledby', 'ph-ptab-' + paneTab);
    if (paneTab === 'talk') drawTalk(panel, s, d);
    else if (paneTab === 'subs') drawSubs(panel, s);
    else drawLog(panel, s, d);

    const top = el('div', 'ph-pane-top'); top.append(head, path, chips, actions, note, stats, tabs);
    pane.replaceChildren(top, panel);
    if (paneTab === 'talk' && (stick || !sameSession)) panel.scrollTop = panel.scrollHeight; else if (sameSession) panel.scrollTop = keep;
    if (focusKey) pane.querySelector('[data-key="' + focusKey + '"]')?.focus({ preventScroll: true });
  }
  function closeBtn() { const b = el('button', 'ph-close', '×'); b.type = 'button'; b.dataset.key = 'close'; b.setAttribute('aria-label', 'Đóng chi tiết phiên (Esc)'); b.onclick = close; return b; }
  function drawTalk(panel, s, d) {
    if (!d && !detail.err) { for (let i = 0; i < 3; i++) panel.append(el('div', 'ph-skel' + (i === 1 ? ' mine' : ''))); return; }
    if (detail.err && !d) { panel.append(el('p', 'ph-empty', 'Chưa đọc được trao đổi: ' + detail.err)); return; }
    const rows = d.events || [];
    if (!rows.length) { panel.append(el('p', 'ph-empty', s.lastText ? 'Nhật ký gần đây chưa có tin trao đổi đầy đủ. Dòng gần nhất: ' + s.lastText : 'Chưa có trao đổi nào trong nhật ký gần đây.')); return; }
    const note = el('p', 'ph-talk-note', rows.length + ' tin gần nhất · đã che khóa và mật khẩu'); panel.append(note);
    for (const r of rows) {
      const m = el('div', 'ph-msg' + (r.mine ? ' mine' : ''));
      const meta = el('small'); meta.append(el('b', null, r.mine ? 'Bạn' : tool(s)), el('span', 'num', ' · ' + age(r.t)));
      m.append(meta, el('p', null, r.text)); panel.append(m);
    }
  }
  function drawSubs(panel, s) {
    const subs = s.subs || [];
    if (s.platform !== 'claude') { panel.append(el('p', 'ph-empty', 'Codex không ghi phiên con vào nhật ký nên không có danh sách ở đây.')); return; }
    if (!subs.length) { panel.append(el('p', 'ph-empty', 'Phiên này chưa tạo phiên con nào.')); return; }
    const ul = el('ul', 'ph-subs-list');
    for (const y of subs) {
      const li = el('li'), dot = el('i', 'ph-dot ' + (y.live ? 'work' : 'idle')); dot.setAttribute('aria-hidden', 'true');
      const text = el('div'); text.append(el('b', null, y.title || 'Phiên con ' + String(y.id).slice(0, 8)), el('small', null, [y.type, y.model].filter(Boolean).join(' · ') || 'Chưa rõ loại'));
      const st = el('span', 'ph-sub-state' + (y.live ? ' live' : ''), y.live ? 'đang chạy' : y.finished ? 'xong' : 'dừng');
      li.append(dot, text, st, el('span', 'ph-age num', age(y.at))); ul.append(li);
    }
    panel.append(ul);
  }
  function drawLog(panel, s, d) {
    const ev = [];
    if (s.signal && s.signal.t) ev.push({ t: s.signal.t, kind: s.signal.event === 'permission' || s.signal.event === 'input' ? 'warn' : '', text: 'Tín hiệu trực tiếp: ' + (s.signal.message || s.signal.event) });
    for (const t of d?.done || []) ev.push({ t, text: 'Kết thúc lượt' });
    for (const r of d?.events || []) ev.push({ t: r.t, kind: r.mine ? 'mine' : '', text: (r.mine ? 'Bạn gửi: ' : tool(s) + ' trả lời: ') + r.text });
    for (const m of d?.messages || []) ev.push({ t: m.t, text: (m.out ? 'Gửi tin cho ' : 'Nhận tin từ ') + m.peer + ': ' + m.text });
    for (const y of s.subs || []) ev.push({ t: y.at, text: 'Phiên con ' + (y.live ? 'đang chạy' : 'cập nhật') + ': ' + (y.title || String(y.id).slice(0, 8)) });
    if (d?.tools) {
      const t = d.tools, line = el('p', 'ph-talk-note');
      line.textContent = t.hour + ' lệnh trong 1 giờ qua' + (t.errors ? ' · ' + t.errors + ' lỗi' : '') + (t.lastAt ? ' · lệnh cuối ' + age(t.lastAt) + ' trước' : '');
      panel.append(line);
    }
    if (!d && !detail.err) { panel.append(el('p', 'ph-empty', 'Đang đọc hoạt động…')); return; }
    if (!ev.length) { panel.append(el('p', 'ph-empty', 'Chưa có sự kiện nào trong nhật ký gần đây.')); return; }
    const ol = el('ol', 'ph-log');
    for (const e of ev.filter(e => e.t).sort((a, b) => b.t - a.t).slice(0, 40)) {
      const li = el('li', e.kind || null); li.append(el('span', 'ph-age num', clock(e.t).slice(0, 5)), el('span', null, e.text)); li.title = clock(e.t); ol.append(li);
    }
    panel.append(ol);
  }

  // ---- Phím và địa chỉ ----
  search.oninput = () => render(true);
  search.onkeydown = e => { if (e.key === 'Escape' && search.value) { e.stopPropagation(); search.value = ''; render(true); } };
  document.addEventListener('keydown', e => {
    const typing = e.target.closest?.('input, textarea, [contenteditable="true"]');
    if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); search.focus(); search.select(); return; }
    if (e.key === 'Escape' && selected && !typing && !document.querySelector('#workspace-actions[open] :focus')) { e.preventDefault(); close(); return; }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.target.classList?.contains('ph-row')) {
      e.preventDefault(); const rows = [...list.querySelectorAll('.ph-row')], i = rows.indexOf(e.target);
      rows[Math.min(rows.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
    }
  });
  function fromHash() {
    const m = /^#(claude|codex):([\w-]{8,80})$/.exec(location.hash);
    if (!m) { if (selected) close(); return; }
    const s = state?.sessions?.find(x => x.platform === m[1] && x.sessionId === m[2]);
    if (s) open(s, true);
    else if (state) { selected = { id: m[1] + ':' + m[2], platform: m[1], sessionId: m[2] }; render(); }
  }
  addEventListener('hashchange', fromHash);
  addEventListener('storage', () => { listSig = paneSig = ''; render(); });
  addEventListener('vp-attention-change', () => { listSig = paneSig = ''; render(); });

  // ---- Làm mới ----
  for (let i = 0; i < 6; i++) list.append(el('div', 'ph-skel-row'));
  async function refresh() {
    if (busy || !A()) return; busy = true;
    try { const d = await A().gather(getJson); const first = !state; state = d.state; runner = d.runner; lastOk = Date.now(); lastErr = ''; if (first) fromHash(); render(); }
    catch { lastErr = 'mất kết nối, danh sách có thể đã cũ'; if (state) render(); else { summary.textContent = 'Chưa đọc được các phiên. Văn phòng có đang chạy không?'; summary.classList.add('bad'); } }
    finally { busy = false; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  const start = () => { refresh(); setInterval(() => { if (!document.hidden) refresh(); }, 5000); };
  if (A()) start(); else { const t = setInterval(() => { if (A()) { clearInterval(t); start(); } }, 100); }
})();
