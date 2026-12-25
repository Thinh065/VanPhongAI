// ==========================================================================
// TRANG 01 — SA BÀN KIẾN TRÚC VĂN PHÒNG 3D & WIDGET TOKEN CỤC BỘ
// Đồng bộ dữ liệu thực tế từ /workspace/status, /agy/slots, /council/state, /attention/state.
// ==========================================================================

import { mountStudioDiorama } from '/stage-3d.js';

const pins = {
  hub: document.getElementById('pin-hub'),
  agy1: document.getElementById('pin-agy1'),
  agy2: document.getElementById('pin-agy2'),
  agy3: document.getElementById('pin-agy3'),
  agy4: document.getElementById('pin-agy4'),
};

function place(el, pt) {
  if (!el || !pt) return;
  const embedded = document.documentElement.classList.contains('is-embedded');
  if (!embedded && window.innerWidth <= 1120) return;
  if (embedded && window.innerWidth <= 620) return;
  const padX = embedded ? 90 : 430;
  const padTop = embedded ? 44 : 88;
  const padBot = embedded ? 36 : 108;
  const x = Math.max(padX, Math.min(window.innerWidth - padX, pt.x));
  const y = Math.max(padTop, Math.min(window.innerHeight - padBot, pt.y));
  el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) translate(-50%, -100%)`;
}

mountStudioDiorama(document.getElementById('studio-canvas'), {
  onProject(pts) {
    place(pins.hub, pts.hub);
    place(pins.agy1, pts.agy1);
    place(pins.agy2, pts.agy2);
    place(pins.agy3, pts.agy3);
    place(pins.agy4, pts.agy4);
  },
});

function mk(tag, cls, txt) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt !== undefined) n.textContent = String(txt);
  return n;
}

function fmtTokens(n) {
  const v = Number(n) || 0;
  if (v >= 1e6) return (v / 1e6).toFixed(1).replace('.', ',') + ' triệu';
  if (v >= 1e3) return (v / 1e3).toFixed(1).replace('.0', '').replace('.', ',') + ' nghìn';
  return v.toLocaleString('vi-VN');
}

async function refreshLive() {
  if (document.hidden) return;
  try {
    const [ws, slotsRes, councilRes, attRes, chatRes] = await Promise.all([
      fetch('/workspace/status').then((r) => r.ok ? r.json() : null).catch(() => null),
      fetch('/agy/slots').then((r) => r.ok ? r.json() : null).catch(() => null),
      fetch('/council/state').then((r) => r.ok ? r.json() : null).catch(() => null),
      fetch('/attention/state').then((r) => r.ok ? r.json() : null).catch(() => null),
      fetch('/chat-sessions/list?summary=1').then((r) => r.ok ? r.json() : null).catch(() => null),
    ]);

    if (slotsRes && Array.isArray(slotsRes.slots)) {
      const sum = slotsRes.summary;
      const projName = ws?.active?.name || 'Toàn máy';
      document.getElementById('brand-project-tag').textContent = `${projName} · ${sum.activeSlots} Acc hoạt động`;
      document.getElementById('kpi-accs').textContent = String(sum.activeSlots).padStart(2, '0') + ' Acc';

      const primaryBtn = document.getElementById('cta-primary-btn');
      const primaryLbl = document.getElementById('cta-primary-label');
      if (sum.totalSlots > 0) {
        primaryBtn.href = '/phien.html';
        if (document.documentElement.classList.contains('is-embedded')) primaryBtn.target = '_top';
        primaryLbl.textContent = 'Mở khung Chat AI';
        document.getElementById('pu-sub-text').textContent = `${sum.activeSlots} tài khoản đang hoạt động`;
      } else {
        primaryBtn.href = '/taikhoan.html';
        primaryLbl.textContent = 'Kết nối tài khoản';
        document.getElementById('pu-sub-text').textContent = 'Chưa gắn ngăn OAuth nào';
      }

      document.getElementById('pu-rem').textContent = fmtTokens(sum.tokens7d || 0);
      document.getElementById('pu-allow').textContent = `token · ${(sum.requests7d || 0).toLocaleString('vi-VN')} lượt gọi`;
      document.getElementById('pu-main-bar').style.width = (sum.totalSlots > 0 ? sum.avgRemainingPct : 0) + '%';
      document.getElementById('pu-pct-label').textContent = sum.totalSlots > 0
        ? `Cache 7 ngày: ${String(sum.cacheHitPct7d || 0).replace('.', ',')}%`
        : 'Chưa có tài khoản';

      const rowsWrap = document.getElementById('pu-slot-rows');
      if (!slotsRes.slots.length) {
        rowsWrap.replaceChildren(
          mk('div', 'pu-empty', 'Kho đang trống. Mở Kho Antigravity để quét CLI sẵn có trên máy hoặc thêm ngăn OAuth mới.')
        );
      } else {
        const rows = slotsRes.slots.slice(0, 4).map((s) => {
          const row = mk('div', 'pu-row');
          const top = mk('div', 'pu-row-top');
          const name = mk('span', 'pu-row-name');
          const dot = mk('i', !s.authReady || s.limitReached ? 'dot amber' : 'dot');
          name.append(dot, document.createTextNode(s.name + (s.planLabel ? ` · ${s.planLabel}` : '')));
          const tok = s.tokens || {};
          const rightTxt = tok.weekTotal > 0
            ? `${fmtTokens(tok.weekTotal)} tok`
            : `${tok.weekRequests || 0} lượt`;
          const num = mk('span', 'pu-row-num', rightTxt);
          top.append(name, num);
          const meter = mk('div', 'smooth-meter thin');
          const bar = mk('i', !s.authReady || s.limitReached ? 'amber' : '');
          bar.style.width = (s.authReady ? s.remaining5hPct : 0) + '%';
          meter.append(bar);
          row.append(top, meter);
          return row;
        });
        rowsWrap.replaceChildren(...rows);
      }

      for (let i = 0; i < 4; i++) {
        const s = slotsRes.slots[i];
        const pinEl = document.getElementById('pin-agy' + (i + 1));
        const pinTxt = document.getElementById('pin-agy' + (i + 1) + '-text');
        if (!pinEl || !pinTxt) continue;
        if (s) {
          pinTxt.textContent = s.name + (s.planLabel ? ` · ${s.planLabel}` : '');
          pinEl.href = '/phien-moi.html?slot=' + encodeURIComponent(s.id);
          if (document.documentElement.classList.contains('is-embedded')) pinEl.target = '_top';
        } else {
          pinTxt.textContent = `Bàn 0${i + 1} · Dự phòng`;
          pinEl.href = '/taikhoan.html';
        }
      }
    }

    const pendingRuns = (councilRes?.runs || []).filter((r) => r.status === 'awaiting_hitl').length;

    if (councilRes?.current) {
      const c = councilRes.current;
      document.getElementById('kpi-score').textContent = `${c.winner.score} / 100`;
      document.getElementById('kpi-score-label').textContent = `Phương án ${c.winnerId}`;
      document.getElementById('pin-hub-text').textContent = `Bàn đồng thuận · Hướng ${c.winnerId} (${c.winner.score}đ)`;
      document.getElementById('pin-hub-sub').textContent = c.status === 'awaiting_hitl' ? 'Chờ duyệt →' : 'Đã chốt ✓';
      document.getElementById('cta-hitl-btn').textContent = pendingRuns > 0 ? `Duyệt bản gộp (${pendingRuns})` : 'Xem Hội đồng Ong';
    } else {
      document.getElementById('kpi-score').textContent = 'Chờ lệnh';
      document.getElementById('kpi-score-label').textContent = '0 lượt chờ duyệt';
      document.getElementById('pin-hub-text').textContent = 'Bàn đồng thuận · Sẵn sàng';
      document.getElementById('pin-hub-sub').textContent = 'Giao việc →';
      document.getElementById('cta-hitl-btn').textContent = 'Mở Hội đồng Ong';
    }

    const addedProjs = ws?.addedProjects || [];
    const norm = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();
    const scopedMachine = (attRes?.sessions || []).filter((m) => {
      if (!addedProjs.length) return true;
      const mf = norm(m.folder);
      return addedProjs.some((ap) => {
        const pf = norm(ap.path);
        return mf === pf || mf.startsWith(pf + '/') || String(m.project || '').toLowerCase() === ap.name.toLowerCase();
      });
    });
    const totalSess = scopedMachine.length + ((chatRes?.sessions || []).length);
    document.getElementById('kpi-sessions').textContent = `${totalSess} phiên`;
  } catch {}
}

refreshLive();
setInterval(refreshLive, 8000);
