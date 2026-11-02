'use strict';
(() => {
  const page = document.querySelector('[data-attention-page]'), peek = document.getElementById('peek-list');
  if (!page && !peek) return;
  const $ = id => document.getElementById(id), el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const norm = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
  const age = t => { const m = Math.max(0, Math.floor((Date.now() - t) / 60000)); return m < 1 ? 'vừa xong' : m < 60 ? m + ' phút trước' : Math.floor(m / 60) + ' giờ trước'; };
  const tool = s => s?.platform === 'codex' ? 'Codex' : 'Claude';
  let state, runner, busy = false, error = '', signature = '', lastDataAt = 0;
  const api = async (url, body) => { const r = await fetch(url, body === undefined ? { cache: 'no-store', signal: AbortSignal.timeout(8000) } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) }); const d = await r.json(); if (!r.ok) throw Error(d.error || 'Chưa thực hiện được.'); return d; };
  const feedback = (text, bad) => { if (!page) return; $('attention-feedback').className = bad ? 'ops-error' : 'ops-info'; $('attention-feedback').textContent = text; };
  async function openSession(session, button) {
    button.disabled = true; const old = button.textContent; button.textContent = 'Đang mở…';
    try { const d = await api('/desktop/open-session', { scope: 'machine', platform: session.platform, sessionId: session.sessionId, requestId: crypto.randomUUID() }); feedback(d.message); }
    catch (e) { if (page) feedback(e.message, true); else button.textContent = 'Chưa mở được'; }
    finally { button.disabled = false; button.textContent = old; }
  }
  function action(session) { const b = el('button', 'btn-soft', 'Mở phiên ' + tool(session)); b.type = 'button'; b.onclick = () => openSession(session, b); return b; }
  function markSeen(seen, id, button) {
    try { seen[id] = Date.now(); const entries = Object.entries(seen).sort((a, b) => b[1] - a[1]).slice(0, 1000); localStorage.setItem('vp-attention:' + window.VPAttention.SEEN_SCOPE, JSON.stringify(Object.fromEntries(entries))); button.blur(); draw(); dispatchEvent(new Event('vp-attention-change')); }
    catch { feedback('Trình duyệt chưa cho lưu mục đã xem.', true); }
  }
  function draw() {
    if (!state) return;
    const seen = window.VPAttention.readSeen(window.VPAttention.SEEN_SCOPE, localStorage), items = window.VPAttention.items(state, runner, seen);
    if (window.VPDock) window.VPDock.setReviewCount(items.length);
    if (peek) {
      const sig = JSON.stringify(items.map(i => [i.id, i.title, i.label])); if (sig === signature) return; signature = sig;
      // Thẻ nhỏ trên văn phòng 3D chỉ hiện khi có việc; số đếm luôn nằm trên thanh điều hướng.
      document.getElementById('attention-peek').hidden = !items.length;
      peek.replaceChildren(...items.slice(0, 3).map(i => { const a = el('a', 'peek-row', i.title); a.href = '/attention.html'; a.title = i.session?.folder || i.text || ''; a.append(el('small', null, [i.session?.name || i.session?.project, i.session?.project, age(i.since)].filter(Boolean).join(' · '))); return a; }));
      document.querySelector('#attention-peek h2').textContent = 'Cần bạn xử lý · ' + items.length; return;
    }
    const folders = new Set(items.map(i => i.session?.folder || i.session?.project).filter(Boolean));
    $('attention-summary').textContent = items.length ? items.length + ' mục cần xem' + (folders.size ? ' ở ' + folders.size + ' folder' : '') : 'Không có phiên nào đang chờ bạn.';
    const q = norm($('attention-search').value), kind = $('attention-filter').value;
    const visible = items.filter(i => (kind === 'all' || i.kind === kind) && norm(i.title + ' ' + i.text + ' ' + (i.session?.project || '') + ' ' + (i.session?.folder || '')).includes(q));
    $('attention-count').textContent = visible.length + ' mục';
    const clearable = visible.filter(i => i.kind === 'reply' || i.kind === 'question');
    $('attention-all-seen').hidden = !clearable.length; $('attention-all-seen').textContent = 'Đã xem tất cả (' + clearable.length + ')';
    $('attention-all-seen').onclick = () => { try { window.VPAttention.markAllSeen(clearable, localStorage); dispatchEvent(new Event('vp-attention-change')); feedback('Đã ẩn ' + clearable.length + ' mục. Phiên vẫn còn ở trang Phiên.'); draw(); } catch { feedback('Trình duyệt chưa cho lưu mục đã xem.', true); } };
    // Polling must not remove a button while somebody is using the keyboard.
    if (!$('attention-list').contains(document.activeElement)) $('attention-list').replaceChildren(...(visible.length ? visible.map(i => {
      const li = el('li', 'ops-row'), top = el('div', 'ops-row-top'), title = el('p', null, i.text || i.title); top.append(title, el('span', 'ops-state ' + i.kind, i.label));
      const actions = el('div', 'ops-actions');
      if (i.session) actions.append(action(i.session));
      else if (i.href) { const a = el('a', 'btn-soft', i.kind === 'harness' ? 'Xem harness' : 'Xem đề xuất'); a.href = i.href; actions.append(a); }
      if (i.kind === 'reply' || i.kind === 'question') { const b = el('button', 'ops-dismiss', 'Đã xem'); b.type = 'button'; b.onclick = () => markSeen(seen, i.id, b); actions.append(b); }
      const project = i.session?.project || '', name = i.title || project;
      const meta = el('div', 'ops-meta', [name, project && name !== project ? project : '', age(i.since)].filter(Boolean).join(' · '));
      title.title = [i.session?.folder, i.exact ? '' : 'Trạng thái suy từ nhật ký'].filter(Boolean).join('\n');
      li.append(top, meta, actions); return li;
    }) : [el('li', 'ops-empty', items.length ? 'Không có mục khớp bộ lọc.' : 'Mọi phiên đang làm việc hoặc đã được bạn xem.')]));
    const sessions = (state.sessions || []).filter(a => norm(a.name + ' ' + a.lastText + ' ' + a.sessionId + ' ' + a.project + ' ' + (a.folder || '')).includes(q)).sort((a, b) => (b.status === 'active') - (a.status === 'active') || b.lastActive - a.lastActive);
    // Cột "Từng phiên AI" đã dời sang trang Phiên; giữ mã cho trang nào còn khối này.
    if ($('session-count')) $('session-count').textContent = sessions.length + ' phiên';
    if ($('session-list') && !$('session-list').contains(document.activeElement)) $('session-list').replaceChildren(...(sessions.length ? sessions.map(a => { const li = el('li', 'ops-row'), top = el('div', 'ops-row-top'), actions = el('div', 'ops-actions'), title = el('strong', null, a.name); title.title = [a.lastText, a.sessionId, a.folder].filter(Boolean).join('\n'); top.append(title, el('span', 'ops-state ' + (a.status === 'active' ? 'live' : ''), a.status === 'active' ? 'Đang làm' : 'Rảnh')); actions.append(action(a)); li.append(top, el('div', 'ops-meta', a.project + ' · ' + age(a.lastActive)), actions); return li; }) : [el('li', 'ops-empty', q ? 'Không có phiên khớp từ tìm.' : 'Chưa có phiên Claude hay Codex nào trong 24 giờ qua.')]));
    $('attention-updated').textContent = error || 'Mọi dự án trên máy · cập nhật lúc ' + new Date(lastDataAt).toLocaleTimeString('vi-VN') + '. Thông báo trực tiếp cần được bật trước. Codex chỉ báo trực tiếp lúc xong lượt; yêu cầu duyệt quyền Codex vẫn có thể bị bỏ sót.';
  }
  async function refresh() { if (busy) return; busy = true; try { const d = await window.VPAttention.gather(api); state = d.state; runner = d.runner; lastDataAt = Date.now(); error = ''; draw(); } catch { error = 'Mất kết nối · dữ liệu dưới đây có thể đã cũ.'; if (page) $('attention-updated').textContent = error; if (peek) { signature = ''; peek.replaceChildren(el('p', null, error)); } } finally { busy = false; } }
  if (page) { $('attention-search').addEventListener('input', draw); $('attention-filter').addEventListener('change', draw); }
  addEventListener('storage', draw); addEventListener('vp-attention-change', draw); document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); }); refresh(); setInterval(refresh, 5000);
})();
