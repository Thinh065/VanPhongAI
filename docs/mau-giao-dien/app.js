'use strict';
(() => {
  const D = window.MAU, $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const fmt = n => n >= 1e6 ? (n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' triệu' : n.toLocaleString('vi-VN');
  const STATUS = { merged: ['Đã gộp', 'ok'], running: ['Đang làm', 'running'], pending: ['Chờ đợt trước', 'neutral'], needs_review: ['Chờ duyệt lại', 'warn'] };

  // Thanh trên: dịch vụ thật trên máy.
  for (const s of D.services) { const li = el('li', 'service'); li.append(el('span', 'dot ' + (s.ok ? 'dot-ok' : 'dot-bad')), el('span', null, s.name)); $('services').append(li); }

  const critical = D.accounts.find(a => a.used7d != null && a.used7d >= 90);
  $('project-pill').textContent = D.running ? 'Đang chạy ' + D.running + ' thợ' : 'Rảnh';
  $('finding').textContent = critical
    ? critical.name + ' đã dùng ' + critical.used7d + '% hạn mức 7 ngày (đặt lại ' + critical.resets + '); việc mới sẽ tự chạy bằng Codex · 2106.'
    : 'Không có tài khoản nào sắp hết hạn mức.';
  $('stamp').textContent = 'Cập nhật ' + D.now;

  // Đường chạy harness: mỗi làn một hàng, mỗi đợt một cột, cuối là nhánh tích hợp → main.
  $('run-sub').textContent = D.run.name + ' · ' + D.run.goal + ' · bắt đầu ' + D.run.startedAt + ' · ' + D.done + '/' + D.tasks.length + ' đầu việc đã gộp';
  for (const [k, cls] of [['Đã gộp', 'ok'], ['Đang làm', 'running'], ['Chờ', 'neutral']]) { const s = el('span', 'legend-item'); s.append(el('span', 'swatch swatch-' + cls), el('span', null, k)); $('run-legend').append(s); }
  const lanes = $('lanes');
  lanes.style.setProperty('--waves', D.run.waves.length);
  lanes.append(el('span', 'lane-corner'));
  D.run.waves.forEach(w => lanes.append(el('span', 'wave-head', w.label)));
  lanes.append(el('span', 'wave-head', 'Tích hợp → main'));
  for (const lane of [1, 2]) {
    lanes.append(el('span', 'lane-name', D.run.lanes[lane]));
    D.run.waves.forEach(w => {
      const t = w.tasks.find(x => x.lane === lane), cell = el('div', 'task task-' + (t ? STATUS[t.status][1] : 'empty'));
      if (t) {
        cell.append(el('span', 'task-title', t.title));
        const meta = el('span', 'task-meta', STATUS[t.status][0] + (t.minutes != null ? ' · ' + t.minutes + ' phút' : '') + (t.tests ? ' · ' + t.tests + ' test' : ''));
        cell.append(meta);
      }
      lanes.append(cell);
    });
    if (lane === 1) { const merge = el('div', 'merge'); merge.append(el('span', 'merge-num', D.done + '/' + D.tasks.length), el('span', 'merge-label', 'đã vào nhánh tích hợp'), el('span', 'merge-label', 'Chờ đủ rồi bạn duyệt để gộp vào main')); lanes.append(merge); }
  }

  // Số liệu hôm nay: một khối chia ô, không icon, không sparkline.
  const kpis = [
    ['Thợ đang làm', String(D.running), 'trong lượt ' + D.run.name],
    ['Chờ bạn', String(D.queue.length), 'mục cần xem hoặc duyệt'],
    ['Token hôm nay', fmt(D.tokensToday), 'cộng các lượt ở bảng dưới'],
    ['Đầu việc đã gộp', D.done + ' / ' + D.tasks.length, 'lượt ' + D.run.name],
  ];
  for (const [label, value, sub] of kpis) { const c = el('div', 'kpi'); c.append(el('span', 'kpi-label', label), el('span', 'kpi-value num', value), el('span', 'kpi-sub', sub)); $('kpis').append(c); }

  $('nav-review-count').textContent = D.queue.length;
  for (const q of D.queue) {
    const li = el('li', 'queue-row'), text = el('div', 'queue-text');
    text.append(el('span', 'queue-what', q.what), el('span', 'queue-where', q.where + ' · chờ ' + q.age));
    const b = el('button', 'btn btn-ghost', q.action); b.type = 'button';
    li.append(text, b); $('queue').append(li);
  }

  for (const a of D.accounts) {
    // Một dòng mỗi tài khoản: tên + ghi chú | thanh hạn mức 7 ngày | phần trăm (gạch ngang khi chưa có số liệu).
    const li = el('li', 'quota-row'), name = el('div', 'quota-text');
    name.append(el('span', 'quota-name', a.name), el('span', 'quota-note', a.kind + ' · ' + (a.resets ? 'đặt lại ' + a.resets : a.note)));
    const track = el('div', 'track'); track.setAttribute('aria-label', 'Hạn mức 7 ngày đã dùng'); const fill = el('span', 'fill' + (a.used7d >= 90 ? ' fill-neg' : '')); fill.style.width = (a.used7d || 0) + '%'; track.append(fill);
    li.append(name, track, el('span', 'quota-value num' + (a.used7d >= 90 ? ' neg' : ''), a.used7d == null ? '—' : a.used7d + '%'));
    $('quota').append(li);
  }

  for (const r of D.activity) {
    const tr = el('tr');
    tr.append(el('td', 'time muted', r.at), el('td', null, r.who), el('td', null, r.what));
    const res = el('td'); res.append(el('span', 'pill pill-' + r.tone, r.result)); tr.append(res);
    tr.append(el('td', 'num' + (r.tokens == null ? ' muted' : ''), r.tokens == null ? '—' : r.tokens.toLocaleString('vi-VN')));
    $('activity').append(tr);
  }
})();
