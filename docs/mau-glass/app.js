'use strict';
(() => {
  const D = window.MAU, $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const SVG = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  // Tên tài khoản không được ngắt dòng giữa "Codex · 2106".
  for (const a of D.accounts) a.name = a.name.replace(/ · /g, ' · ');
  const fmt = n => n >= 1e6 ? (n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' tr' : n >= 1e3 ? Math.round(n / 1e3).toLocaleString('vi-VN') + ' k' : String(n);
  const STATUS = { merged: ['Đã gộp', 'done'], running: ['Đang làm', 'live'], pending: ['Chờ đợt trước', 'wait'] };

  for (const s of D.services) { const li = el('li', 'service'); li.append(el('i', s.ok ? 'ok' : 'bad'), el('span', null, s.name)); $('services').append(li); }
  const critical = D.accounts.find(a => a.used7d != null && a.used7d >= 90);
  const pill = $('project-pill'); pill.append(document.createTextNode(D.running ? 'Đang chạy ' + D.running + ' thợ' : 'Rảnh'));
  $('finding').textContent = critical ? critical.name + ' đã dùng ' + critical.used7d + '% hạn mức 7 ngày. Việc mới sẽ tự chạy bằng Codex · 2106.' : 'Các tài khoản đều còn hạn mức.';
  $('stamp').textContent = 'Cập nhật ' + D.now;

  // Bốn con số, mỗi số một bong bóng kính.
  const kpis = [
    ['Thợ đang làm', String(D.running), 'live'], ['Chờ bạn', String(D.queue.length), 'warn'],
    ['Token hôm nay', fmt(D.tokensToday), 'plain'], ['Đã gộp', D.done + '/' + D.tasks.length, 'plain'],
  ];
  for (const [label, value, tone] of kpis) { const b = el('div', 'bubble glass tone-' + tone); b.append(el('span', 'bubble-value', value), el('span', 'bubble-label', label)); $('kpis').append(b); }

  // Đường chạy harness: viên nang theo làn và đợt.
  $('run-sub').textContent = D.run.name + ' · ' + D.run.goal;
  for (const [k, cls] of [['Đã gộp', 'done'], ['Đang làm', 'live'], ['Chờ', 'wait']]) { const s = el('span', 'legend-item'); s.append(el('i', 'sw sw-' + cls), el('span', null, k)); $('run-legend').append(s); }
  const lanes = $('lanes');
  for (const lane of [1, 2]) {
    const row = el('div', 'lane');
    row.append(el('span', 'lane-name', D.run.lanes[lane]));
    const track = el('div', 'track');
    D.run.waves.forEach((w, i) => {
      const t = w.tasks.find(x => x.lane === lane); if (!t) return;
      const [label, cls] = STATUS[t.status], cap = el('div', 'capsule cap-' + cls);
      cap.append(el('span', 'cap-wave', w.label), el('span', 'cap-title', t.title), el('span', 'cap-meta', label + (t.minutes != null ? ' · ' + t.minutes + ' phút' : '') + (t.tests ? ' · ' + t.tests + ' test' : '')));
      track.append(cap);
      if (i < D.run.waves.length - 1) track.append(el('span', 'link-dot'));
    });
    row.append(track); lanes.append(row);
  }
  const merge = el('div', 'merge'); merge.append(el('b', null, D.done + ' / ' + D.tasks.length), el('span', null, 'đầu việc đã vào nhánh tích hợp · đủ 4 thì bạn duyệt để gộp vào main')); lanes.append(merge);

  $('nav-review-count').textContent = D.queue.length;
  for (const q of D.queue) {
    const li = el('li', 'q'), text = el('div', 'q-text');
    text.append(el('span', 'q-what', q.what), el('span', 'q-where', q.where + ' · chờ ' + q.age));
    const b = el('button', 'btn-soft', q.action); b.type = 'button';
    li.append(text, b); $('queue').append(li);
  }

  // Hạn mức: vòng tròn kính, đỏ khi ≥ 90%.
  for (const a of D.accounts) {
    const g = el('div', 'gauge'), r = 30, c = 2 * Math.PI * r, pct = a.used7d;
    const s = svg('svg', { viewBox: '0 0 72 72', width: 72, height: 72, 'aria-hidden': 'true' });
    s.append(svg('circle', { cx: 36, cy: 36, r, class: 'ring-bg' }));
    if (pct != null) s.append(svg('circle', { cx: 36, cy: 36, r, class: 'ring ' + (pct >= 90 ? 'ring-bad' : 'ring-ok'), 'stroke-dasharray': (c * pct / 100).toFixed(1) + ' ' + c.toFixed(1), transform: 'rotate(-90 36 36)' }));
    const ring = el('div', 'gauge-ring'); ring.append(s, el('span', 'gauge-pct' + (pct >= 90 ? ' bad' : ''), pct == null ? '—' : pct + '%'));
    const text = el('div', 'gauge-text'); text.append(el('b', null, a.name), el('span', null, a.resets ? 'Đặt lại ' + a.resets : a.note));
    g.append(ring, text); $('quota').append(g);
  }

  for (const r of D.activity) {
    const li = el('li', 'feed-row'), dot = el('i', 'feed-dot dot-' + r.tone), body = el('div', 'feed-body');
    const top = el('div', 'feed-top'); top.append(el('b', null, r.who), el('span', 'feed-time', r.at));
    body.append(top, el('span', 'feed-what', r.what + ' — ' + r.result + (r.tokens ? ' · ' + r.tokens.toLocaleString('vi-VN') + ' token' : '')));
    li.append(dot, body); $('activity').append(li);
  }
})();
