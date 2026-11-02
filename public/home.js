'use strict';
// Trang Tổng quan: chỉ ĐỌC các API sẵn có của văn phòng, làm mới mỗi 6 giây, không ghi gì.
// Mọi chữ lên trang đi qua textContent; các hàm tính bên dưới là hàm thuần để bài test dùng lại.
(() => {
  // Nhãn ngắn không ngắt dòng giữa "Codex · 2106"; nhãn dài (có email) thì để trình duyệt tự ngắt.
  const nbsp = s => { s = String(s == null ? '' : s); return s.length > 20 ? s : s.replace(/ · /g, ' · '); };
  const clip = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
  const two = n => String(n).padStart(2, '0');
  const hhmm = t => { const d = new Date(t); return two(d.getHours()) + ':' + two(d.getMinutes()); };
  const dm = t => { const d = new Date(t); return two(d.getDate()) + '/' + two(d.getMonth() + 1); };
  const resetText = t => hhmm(t) + ' ' + dm(t);
  const fmt = n => n >= 1e6 ? (n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' tr' : n >= 1e3 ? Math.round(n / 1e3).toLocaleString('vi-VN') + ' k' : String(Math.round(n || 0));
  const ageText = (since, now) => { const m = Math.max(0, Math.round((now - since) / 60000)); return m < 1 ? 'vừa xong' : m < 60 ? m + ' phút' : m < 48 * 60 ? Math.round(m / 60) + ' giờ' : Math.round(m / 1440) + ' ngày'; };
  const ms = v => { const t = typeof v === 'number' ? v : Date.parse(v || ''); return Number.isFinite(t) ? t : 0; };

  // ---- Tài khoản: số liệu hạn mức còn hiệu lực (chưa qua giờ đặt lại) ----
  // quota.primary* / secondary* là hai cửa sổ hạn mức; độ dài mỗi cửa sổ nằm ở *WindowMin (5 giờ = 300, 7 ngày = 10080) và có thể thay đổi theo gói.
  // Cửa sổ đã qua giờ đặt lại thì số cũ không còn đúng.
  const windowName = min => !(min > 0) ? 'hiện tại' : min % 1440 === 0 ? min / 1440 + ' ngày' : min % 60 === 0 ? min / 60 + ' giờ' : min + ' phút';
  function quotaOf(account, now) {
    const q = account && account.quota, out = [];
    if (!q) return { pct: null, window: null, resetsAt: null, stale: false, windows: out };
    let stale = false;
    for (const key of ['primary', 'secondary']) {
      const pct = q[key + 'Pct'], at = ms(q[key + 'ResetsAt']);
      if (typeof pct !== 'number') continue;
      if (at && at <= now) { stale = true; continue; }
      out.push({ pct, name: windowName(q[key + 'WindowMin']), resetsAt: at || null });
    }
    const top = out.slice().sort((a, b) => b.pct - a.pct)[0];
    return { pct: top ? top.pct : null, window: top ? top.name : null, resetsAt: top ? top.resetsAt : null, stale, windows: out };
  }
  const realAccounts = usage => ((usage && usage.accounts) || []).filter(a => a && !a.overlap);
  const tokensToday = usage => realAccounts(usage).reduce((n, a) => n + ((a.today && a.today.input) || 0) + ((a.today && a.today.output) || 0), 0);

  // ---- Nhân sự / harness ----
  const isHarness = a => !!(a && a.harness);
  const liveAgents = state => ((state && state.agents) || []).filter(a => a && a.platform !== 'human');
  const activeCount = state => state && state.staffCounts && typeof state.staffCounts.active === 'number' ? state.staffCounts.active : liveAgents(state).filter(a => a.status === 'active' && !a.archived).length;
  // Trạng thái đầu việc harness suy ra từ chữ trạng thái có cấu trúc mà lib/harness-staff.js sinh ra.
  function taskKind(a) {
    const t = String(a.lastText || '');
    if (a.status === 'active') return 'running';
    if (/^Đã gộp/.test(t)) return 'merged';
    if (a.flag === 'blocked') return /^(Xung đột|Mất dấu|Gộp xong)/.test(t) ? 'bad' : 'review';
    if (/^Đạt kiểm/.test(t)) return 'checked';
    return 'pending';
  }
  const taskTitle = a => String(a.name || '').replace(/^Thợ · /, '');
  // Mỗi tài khoản là một làn (lib/harness.js chạy tuần tự trong làn); vai trò có dạng "Thợ harness · <tài khoản> · <model>/<effort>".
  function laneOf(a) { const p = String(a.role || '').split(' · '); return p.length >= 3 ? p[1] : p[p.length - 1] || 'Làn'; }
  // Lượt harness mới nhất của dự án: nhóm thợ h-… theo tên lượt, chọn lượt tạo gần đây nhất.
  function latestRun(state) {
    const runs = new Map();
    for (const a of liveAgents(state).filter(isHarness)) { const k = a.run || '?'; if (!runs.has(k)) runs.set(k, { name: k, tasks: [], at: 0 }); const r = runs.get(k); r.tasks.push(a); r.at = Math.max(r.at, a.createdAt || a.lastActive || 0); }
    const best = [...runs.values()].sort((a, b) => b.at - a.at)[0];
    if (!best) return null;
    const lanes = new Map();
    for (const a of best.tasks) { const l = laneOf(a); if (!lanes.has(l)) lanes.set(l, []); lanes.get(l).push({ key: a.key, title: taskTitle(a), kind: taskKind(a), text: String(a.lastText || '') }); }
    const tasks = best.tasks.map(taskKind);
    return { name: best.name, lanes: [...lanes].map(([name, items]) => ({ name, items })), total: tasks.length, merged: tasks.filter(k => k === 'merged').length, running: tasks.filter(k => k === 'running').length, needs: tasks.filter(k => k === 'review' || k === 'bad').length };
  }

  // ---- Chờ bạn: đề xuất chưa duyệt + đầu việc harness cần duyệt lại / xung đột ----
  function reviewItems(runner, state, now, projectName) {
    const items = [];
    for (const t of (runner && runner.tasks) || []) {
      if (!t || !t.proposal || !t.proposal.review || t.proposal.review.decision !== 'pending') continue;
      const files = Array.isArray(t.proposal.files) ? t.proposal.files.map(f => f && (f.path || f.file || f.name)).filter(Boolean) : [];
      items.push({ kind: 'proposal', what: 'Đề xuất sửa ' + (files.length ? clip(files.slice(0, 2).join(', '), 60) + (files.length > 2 ? ' và ' + (files.length - 2) + ' file nữa' : '') : 'mã của dự án'), where: (projectName || t.projectName || 'Dự án') + ' · lượt giao việc', since: ms(t.createdAt), href: '/agent.html', action: 'Xem diff' });
    }
    for (const a of liveAgents(state).filter(isHarness)) {
      const k = taskKind(a);
      if (a.archived || (k !== 'review' && k !== 'bad')) continue;
      items.push({ kind: 'harness', what: k === 'bad' ? 'Thợ “' + clip(taskTitle(a), 40) + '” vướng, cần bạn xem' : 'Thợ “' + clip(taskTitle(a), 40) + '” chờ bạn duyệt lại', where: (a.run || 'Lượt harness') + ' · ' + clip(a.lastText, 70), since: a.lastActive || 0, href: '/harness.html', action: 'Xem' });
    }
    return items.sort((x, y) => (x.since || now) - (y.since || now));
  }

  // ---- Chờ bạn trên toàn máy: hàng của /session-attention.js (cùng nguồn với số đếm trên thanh điều hướng) đổi sang dạng của khối "Chờ bạn" ----
  function attentionRows(items) {
    return items.map(i => ({ kind: i.kind, what: i.session ? clip(i.title, 60) + ' · ' + String(i.label).toLowerCase() : i.title, where: i.session ? (i.session.project || 'Dự án') + ' · ' + (i.session.platform === 'codex' ? 'Codex' : 'Claude') : clip(i.text, 70), since: i.since, href: i.href || '/attention.html', action: 'Xem' }));
  }

  // ---- Câu cảnh báo quan trọng nhất ----
  function finding({ usage, runner, items, now, down = [] }) {
    const hot = realAccounts(usage).map(a => ({ a, q: quotaOf(a, now) })).filter(x => x.q.pct != null && x.q.pct >= 90).sort((x, y) => y.q.pct - x.q.pct)[0];
    if (hot) {
      const auto = runner && runner.autoChoice;
      return { tone: 'bad', text: nbsp(hot.a.label) + ' đã dùng ' + hot.q.pct + '% hạn mức ' + hot.q.window + '. ' + (auto && auto.label ? 'Việc mới sẽ tự chạy bằng ' + nbsp(auto.label) + '.' : 'Hiện chưa có tài khoản dự phòng để tự chọn.') };
    }
    if (items.length) {
      const first = items[0];
      return { tone: 'warn', text: items.length + ' mục đang chờ bạn; cũ nhất: ' + first.what + ' (chờ ' + ageText(first.since || now, now) + ').' };
    }
    // Một dịch vụ không phản hồi thì không được nói "mọi thứ ổn" ngay cạnh chấm đỏ của nó.
    if (down.length) return { tone: 'warn', text: down.join(', ') + ' không phản hồi; việc gửi qua đó sẽ lỗi cho tới khi bật lại.' };
    return { tone: 'ok', text: 'Mọi thứ ổn: không có mục nào chờ bạn, các tài khoản còn hạn mức.' };
  }

  // ---- Hoạt động hôm nay: sự kiện của văn phòng, bù bằng dòng trạng thái của nhân sự khi còn ít ----
  function activity(state, now) {
    const names = new Map(((state && state.agents) || []).map(a => [a.key, a.name]));
    const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
    const rows = [], seen = new Set();
    for (const e of (state && state.events) || []) {
      if (!e || !e.t || e.t < dayStart.getTime()) continue;
      seen.add(e.from);
      const who = names.get(e.from) || clip(e.from, 40), what = clip(e.title, 110);
      rows.push({ at: e.t, who, what: what.startsWith(who + ': ') ? what.slice(who.length + 2) : what, tone: e.kind === 'harness' && /gộp|đạt/i.test(e.title) ? 'ok' : e.kind === 'harness' ? 'running' : 'neutral' });
    }
    for (const a of liveAgents(state)) {
      if (seen.has(a.key) || !a.lastText || !a.lastActive || a.lastActive < dayStart.getTime()) continue;
      const k = isHarness(a) ? taskKind(a) : a.status === 'active' ? 'running' : 'neutral';
      if (k === 'pending') continue; // đang xếp hàng chưa phải hoạt động
      rows.push({ at: a.lastActive, who: a.name, what: clip(a.lastText, 110), tone: k === 'running' ? 'running' : k === 'merged' || k === 'checked' ? 'ok' : k === 'review' || k === 'bad' ? 'warn' : 'neutral' });
    }
    return rows.sort((x, y) => y.at - x.at).slice(0, 8);
  }

  const api = { quotaOf, tokensToday, activeCount, taskKind, latestRun, reviewItems, attentionRows, finding, activity, ageText, fmt, realAccounts, hhmm, resetText };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }

  // ================= Phần giao diện (chỉ chạy trong trình duyệt) =================
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const SVG = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  const get = url => fetch(url, { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject(new Error(url + ' ' + r.status)));
  const STATUS = { merged: ['Đã gộp', 'done'], running: ['Đang làm', 'live'], checked: ['Đạt kiểm', 'done'], pending: ['Chờ', 'wait'], review: ['Chờ bạn duyệt', 'warn'], bad: ['Vướng', 'bad'] };

  // Chỉ vẽ lại một khối khi nội dung đổi, và không vẽ khi người dùng đang đặt con trỏ bàn phím trong khối đó.
  const sigs = new Map(), dirty = new Set();
  function paint(id, sig, build) {
    const box = $(id), s = JSON.stringify(sig);
    if (sigs.get(id) === s && !dirty.has(id)) return;
    if (box.contains(document.activeElement) && sigs.has(id)) { dirty.add(id); sigs.set(id, null); return; }
    dirty.delete(id); sigs.set(id, s);
    const out = build(); box.replaceChildren(...(Array.isArray(out) ? out : [out]));
  }

  // Sức khỏe dịch vụ: hỏi lại mỗi 30 giây, không hỏi mỗi lần làm mới.
  let health = { at: 0, key: '', value: null };
  async function services(runner, project) {
    const profiles = (runner && runner.profiles) || [], key = (project && project.id) + '|' + profiles.map(p => p.id).join(',');
    if (health.value && health.key === key && Date.now() - health.at < 30000) return health.value;
    const out = [{ name: 'Codex CLI', state: runner && runner.available ? 'ok' : 'bad', text: runner && runner.available ? 'Codex CLI · có trên máy' : 'Codex CLI · không thấy' }];
    const router = profiles.find(p => p.provider === 'http-router');
    if (router && project && project.mode === 'project') {
      let ok = false;
      try { const h = await get('/runner/health?profile=' + encodeURIComponent(router.id) + '&projectId=' + encodeURIComponent(project.id)); ok = !!h.ok; } catch { ok = false; }
      out.push({ name: '9Router', state: ok ? 'ok' : 'bad', text: ok ? '9Router · đang lắng nghe' : '9Router · không phản hồi' });
    }
    health = { at: Date.now(), key, value: out };
    return out;
  }

  let busy = false, lastGood = 0, lastAttention = null;
  async function refresh() {
    if (busy) return; busy = true;
    try {
      const A = window.VPAttention, attention = A ? A.gather(get).catch(() => null) : Promise.resolve(null);
      const [ws, runner, usage, state] = await Promise.allSettled([get('/workspace/status'), get('/runner/status'), get('/accounts/usage'), get('/state')]).then(r => r.map(x => x.status === 'fulfilled' ? x.value : null));
      const now = Date.now();
      if (!ws && !state) { $('stamp').textContent = 'Chưa lấy được dữ liệu, đang thử lại…'; return; }
      lastGood = now;
      const project = ws && ws.active, pname = project ? project.name : 'Văn phòng AI';
      $('project-name').textContent = pname; document.title = 'Tổng quan · ' + pname + ' · Văn phòng AI';
      $('stamp').textContent = 'Cập nhật ' + hhmm(now) + ':' + two(new Date(now).getSeconds());

      const active = activeCount(state), pill = $('project-pill');
      pill.className = 'vp-chip ' + (active ? 'vp-chip-live' : 'vp-chip-idle');
      if (!pill.firstChild || pill.dataset.n !== String(active)) { pill.dataset.n = String(active); pill.replaceChildren(el('i'), document.createTextNode(active ? 'Đang chạy ' + active + ' thợ' : 'Rảnh')); }

      // "Chờ bạn" dùng đúng nguồn của số đếm trên thanh điều hướng (mọi dự án trên máy); thiếu nguồn đó thì chỉ còn đề xuất và harness của dự án này.
      let items = reviewItems(runner, state, now, pname);
      // Lần đầu văn phòng toàn máy cần vài giây để quét; không giữ cả trang chờ, dùng kết quả gần nhất và cập nhật ở lượt sau.
      const d = await Promise.race([attention, new Promise(r => setTimeout(r, 1500))]);
      if (d) lastAttention = d; else attention.then(x => { if (x) lastAttention = x; });
      if (lastAttention) items = attentionRows(A.items(lastAttention.state, lastAttention.runner, A.readSeen(A.SEEN_SCOPE, localStorage), now));
      const svcs = await services(runner, project);
      paint('services', svcs, () => svcs.map(s => { const li = el('li', 'service'); li.append(el('i', s.state), el('span', null, s.text)); return li; }));
      const f = finding({ usage, runner, items, now, down: svcs.filter(s => s.state === 'bad').map(s => s.name) });
      const fe = $('finding'); fe.className = 'finding ' + f.tone; if (fe.textContent !== f.text) fe.textContent = f.text;

      const run = latestRun(state);
      paint('kpis', [active, items.length, tokensToday(usage), run && run.merged, run && run.total], () => [
        ['Thợ đang làm', String(active), active ? 'live' : 'plain', ''],
        ['Chờ bạn', String(items.length), items.length ? 'warn' : 'plain', 'mọi dự án trên máy'],
        ['Token hôm nay', usage ? fmt(tokensToday(usage)) : '—', 'plain', 'không tính phần đọc lại từ bộ nhớ đệm'],
        ['Đã gộp', run ? run.merged + '/' + run.total : '—', 'plain', run ? 'đầu việc của lượt mới nhất' : 'chưa có lượt harness'],
      ].map(([label, value, tone, note]) => { const b = el('div', 'kpi tone-' + tone); b.append(el('span', 'kpi-label', label), el('span', 'kpi-value', value)); if (note) b.append(el('span', 'kpi-note', note)); return b; }));

      $('run-title').textContent = run && run.running ? 'Lượt đang chạy' : 'Lượt gần nhất';
      $('run-sub').textContent = run ? run.name + ' · ' + run.merged + ' đã gộp, ' + run.running + ' đang làm' + (run.needs ? ', ' + run.needs + ' chờ bạn' : '') : '';
      paint('run-legend', 1, () => [['Đã gộp', 'done'], ['Đang làm', 'live'], ['Chờ', 'wait'], ['Cần xem', 'warn']].map(([k, cls]) => { const s = el('span', 'legend-item'); s.append(el('i', 'sw sw-' + cls), el('span', null, k)); return s; }));
      paint('lanes', run, () => {
        if (!run) return el('p', 'empty', 'Chưa có lượt harness nào cho dự án này.');
        const rows = run.lanes.map(lane => {
          const row = el('div', 'lane'), track = el('div', 'track');
          row.append(el('span', 'lane-name', 'Làn ' + nbsp(lane.name)), track);
          lane.items.forEach((t, i) => {
            const [label, cls] = STATUS[t.kind], cap = el('div', 'capsule cap-' + cls);
            cap.append(el('span', 'cap-wave', 'Việc ' + (i + 1)), el('span', 'cap-title', t.title), el('span', 'cap-meta', t.text || label));
            cap.title = t.title + ' · ' + (t.text || label);
            track.append(cap); if (i < lane.items.length - 1) track.append(el('span', 'link-dot'));
          });
          return row;
        });
        const merge = el('div', 'merge'); merge.append(el('b', null, run.merged + ' / ' + run.total), el('span', null, 'đầu việc đã vào nhánh tích hợp')); rows.push(merge);
        return rows;
      });

      paint('queue', items.slice(0, 5).map(i => [i.kind, i.what, i.where, i.since, i.href]), () => {
        if (!items.length) return el('li', 'empty', 'Không có mục nào chờ bạn.');
        return items.slice(0, 5).map(i => {
          const li = el('li', 'q'), text = el('div', 'q-text');
          text.append(el('span', 'q-what', i.what), el('span', 'q-where', i.where + ' · chờ ' + ageText(i.since || now, now)));
          const a = el('a', 'btn-soft', i.action); a.href = i.href; li.append(text, a); return li;
        });
      });
      $('review-all').textContent = items.length > 5 ? 'Xem tất cả (' + items.length + ')' : 'Xem tất cả';

      const accounts = realAccounts(usage);
      paint('quota', accounts.map(a => [a.label, quotaOf(a, now).pct, quotaOf(a, now).resetsAt, a.today && a.today.requests]), () => {
        if (!usage) return el('p', 'empty', 'Chưa lấy được số liệu tài khoản.');
        if (!accounts.length) return el('p', 'empty', 'Chưa có tài khoản nào.');
        return accounts.map(a => {
          const q = quotaOf(a, now), pct = q.pct, bad = pct != null && pct >= 90, r = 30, c = 2 * Math.PI * r;
          const s = svg('svg', { viewBox: '0 0 72 72', width: 72, height: 72, 'aria-hidden': 'true' });
          s.append(svg('circle', { cx: 36, cy: 36, r, class: 'ring-bg' }));
          if (pct != null) s.append(svg('circle', { cx: 36, cy: 36, r, class: 'ring ' + (bad ? 'ring-bad' : 'ring-ok'), 'stroke-dasharray': (c * Math.min(100, pct) / 100).toFixed(1) + ' ' + c.toFixed(1), transform: 'rotate(-90 36 36)' }));
          const ring = el('div', 'gauge-ring'); ring.append(s, el('span', 'gauge-pct' + (bad ? ' bad' : ''), pct == null ? '—' : pct + '%'));
          const req = a.today && a.today.requests ? a.today.requests + ' lượt hôm nay' : 'Chưa dùng hôm nay';
          const note = pct != null ? 'Hạn mức ' + q.window + (q.resetsAt ? ' · đặt lại ' + resetText(q.resetsAt) : '') : q.stale ? 'Số liệu cũ, chờ lần dùng tiếp theo · ' + req : 'Chưa có số liệu hạn mức · ' + req;
          const text = el('div', 'gauge-text'); text.append(el('b', null, nbsp(a.label)), el('span', null, note));
          const g = el('div', 'gauge'); g.append(ring, text); g.setAttribute('role', 'group'); g.setAttribute('aria-label', a.label + (pct == null ? ', chưa có số liệu' : ', đã dùng ' + pct + '%'));
          return g;
        });
      });

      const feed = activity(state, now);
      paint('activity', feed.map(r => [r.at, r.who, r.what, r.tone]), () => {
        if (!feed.length) return el('li', 'empty', 'Hôm nay chưa có hoạt động nào.');
        return feed.map(r => {
          const li = el('li', 'feed-row'), body = el('div', 'feed-body'), top = el('div', 'feed-top');
          top.append(el('b', null, r.who), el('span', 'feed-time', hhmm(r.at)));
          body.append(top, el('span', 'feed-what', r.what));
          li.append(el('i', 'feed-dot dot-' + r.tone), body); return li;
        });
      });
    } catch (e) {
      $('stamp').textContent = 'Lỗi khi làm mới: ' + clip(e && e.message, 60);
    } finally { busy = false; }
  }
  refresh(); setInterval(refresh, 6000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastGood > 4000) refresh(); });
})();
