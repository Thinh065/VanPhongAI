'use strict';
(() => {
  const $ = id => document.getElementById(id), el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  let ws = null, busy = false, available = false, selectedPath = '', generation = '', pendingId = null;
  const feedback = (text, bad = false) => { $('harness-feedback').textContent = text; $('harness-feedback').className = bad ? 'ops-error' : ''; };
  const api = async (url, body) => { const r = await fetch(url, body === undefined ? { cache: 'no-store', signal: AbortSignal.timeout(8000) } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(16000) }); const d = await r.json(); if (!r.ok) throw Error(d.error || 'Chưa thực hiện được.'); return d; };
  function buttons() { $('harness-start').disabled = busy || !available || !ws?.active || ws.active.mode !== 'project'; $('harness-browse').disabled = busy; }
  async function browse(folder) { try { const data = await api('/workspace/folders?path=' + encodeURIComponent(folder || 'C:\\Code')); $('harness-browser').hidden = false; $('harness-browse-path').textContent = data.path; $('harness-folder').value = data.path; $('harness-parent').disabled = !data.parent; $('harness-parent').onclick = () => browse(data.parent); $('harness-folders').replaceChildren(...data.folders.map(f => { const row = el('div', 'ops-folder-row'), open = el('button', null, f.name), choose = el('button', null, 'Chọn'); open.type = choose.type = 'button'; open.onclick = () => browse(f.path); choose.onclick = () => { $('harness-folder').value = f.path; select(); }; row.append(open, choose); return row; })); } catch (e) { feedback(e.message, true); } }
  async function select() { if (busy) return; busy = true; buttons(); try { await api('/workspace/activate', { path: $('harness-folder').value.trim() }); $('harness-browser').hidden = true; await refresh(); feedback('Đã chọn dự án. Nhập yêu cầu để giao cho Claude.'); } catch (e) { feedback(e.message, true); } finally { busy = false; buttons(); } }
  const names = { ready: 'Đã lập kế hoạch', running: 'Đang thực hiện', awaiting_review: 'Chờ chủ duyệt gộp', accepted: 'Đã gộp vào dự án' };
  async function refresh() {
    try {
      ws = await api('/workspace/status');
      if (generation && generation !== ws.generation) { $('harness-confirm').checked = false; pendingId = null; if (ws.active?.path !== selectedPath) $('harness-goal').value = ''; }
      generation = ws.generation; selectedPath = ws.active?.path || '';
      if (ws.active?.mode === 'project') { if (document.activeElement !== $('harness-folder')) $('harness-folder').value = selectedPath; $('harness-selected').textContent = 'Đang chọn: ' + selectedPath; } else $('harness-selected').textContent = 'Chưa chọn dự án thật. Chọn folder để giao việc.';
      const runs = new Map();
      if (ws.active && ws.ready) {
        const state = await api('/state'), current = await api('/workspace/status');
        if (current.generation !== ws.generation) return;
        for (const a of state.agents || []) if (a.harness) { const key = a.runId || a.run; if (!runs.has(key)) runs.set(key, []); runs.get(key).push(a); }
      }
      $('harness-runs').replaceChildren(...(runs.size ? [...runs].reverse().map(([key, tasks]) => { const li = el('li', 'ops-row'), top = el('div', 'ops-row-top'), title = el('strong', null, tasks[0].run || key), status = el('span', 'ops-state', names[tasks[0].runStatus] || 'Xem trạng thái tại Claude'), meta = el('div', 'ops-meta', tasks.length + ' thợ · cập nhật ' + new Date(Math.max(...tasks.map(a => a.lastActive || 0))).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Tomsk' })); title.title = key; status.title = tasks.map(a => a.name + ': ' + (a.lastText || 'Chưa có trạng thái')).join('\n'); top.append(title, status); li.append(top, meta); return li; }) : [el('li', 'ops-empty', 'Chưa có lượt harness cho dự án này. Lượt mới xuất hiện khi Claude tạo kế hoạch và bắt đầu harness.')]));
      $('harness-updated').textContent = 'Cập nhật ' + new Date().toLocaleTimeString('vi-VN', { timeZone: 'Asia/Tomsk' });
    } catch { $('harness-updated').textContent = 'Mất kết nối · dữ liệu có thể cũ'; } finally { buttons(); }
  }
  $('harness-browse').onclick = () => browse($('harness-folder').value.trim());
  // Dán đường dẫn rồi Enter (hoặc rời ô) là chọn dự án; Enter trong ô folder không gửi biểu mẫu.
  const typed = () => { const v = $('harness-folder').value.trim(); if (v && v !== selectedPath) select(); };
  $('harness-folder').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); typed(); } });
  $('harness-folder').addEventListener('change', typed);
  $('harness-goal').oninput = () => { pendingId = null; $('harness-confirm').checked = false; };
  $('harness-form').onsubmit = async e => {
    e.preventDefault(); if (busy) return;
    if ($('harness-folder').value.trim() !== selectedPath) { feedback('Nhấn Enter trong ô folder để chọn dự án trước khi giao việc.', true); return; }
    busy = true; buttons(); feedback('Đang mở Claude…');
    try { pendingId ||= crypto.randomUUID(); const result = await api('/desktop/start-harness', { projectId: ws.active.id, generation: ws.generation, goal: $('harness-goal').value.trim(), confirm: $('harness-confirm').checked, requestId: pendingId }); feedback(result.message + ' Tiếp tục trao đổi với Claude trong Terminal.'); $('harness-confirm').checked = false; }
    catch (err) { feedback(err.message, true); } finally { busy = false; buttons(); }
  };
  api('/desktop/status').then(d => { available = d.available; $('harness-availability').textContent = available ? 'Claude Code và Windows Terminal có trên máy.' : 'Cần cài Claude Code và Windows Terminal để mở phiên từ web.'; buttons(); }).catch(() => { $('harness-availability').textContent = 'Chưa kiểm tra được Claude và Terminal.'; });
  refresh(); setInterval(() => { if (!busy) refresh(); }, 5000);
})();
