// ==========================================================================
// TRANG 02 — ĐỘNG CƠ ĐÀN ONG PIXEL HARNESS & PHÁN QUYẾT HUMAN-IN-THE-LOOP
// Khởi tạo sạch 100%, không tự nhồi phiên hội đồng giả.
// Thuần DOM API (createElement / textContent / replaceChildren).
// ==========================================================================
(() => {
  'use strict';

  let currentRun = null;
  let currentVault = null;

  function mk(tag, cls, txt) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined) n.textContent = String(txt);
    return n;
  }

  function renderState(run, runs = [], vault = null) {
    currentRun = run || null;
    if (vault) currentVault = vault;

    const activeSlots = currentVault?.summary?.activeSlots || 0;
    const authSlots = currentVault?.summary?.authenticatedSlots || 0;
    document.getElementById('council-slot-summary').textContent = activeSlots > 0
      ? `${activeSlots} ngăn OAuth đang bật (${authSlots} đã xác thực) · Kết nối cục bộ trực tiếp`
      : 'Chưa có ngăn tài khoản nào trong kho · Mở Kho Antigravity để thêm tài khoản';

    const emptyCard = document.getElementById('council-empty-state');
    const activeGrid = document.getElementById('council-active-grid');

    if (!currentRun) {
      emptyCard.hidden = false;
      activeGrid.hidden = true;
      document.getElementById('bee-live-tag').className = activeSlots > 0 ? 'tag sage' : 'tag neutral';
      document.getElementById('bee-live-tag').textContent = activeSlots > 0 ? 'SẴN SÀNG NHẬN LỆNH' : 'CHƯA GẮN TÀI KHOẢN';

      const emptyTitle = document.getElementById('council-empty-title');
      const emptyDesc = document.getElementById('council-empty-desc');
      const emptyCta = document.getElementById('council-empty-cta');
      if (activeSlots === 0) {
        emptyTitle.textContent = 'Kho Antigravity chưa có tài khoản nào.';
        emptyDesc.textContent = 'Hệ thống khởi tạo trống hoàn toàn (không tạo sẵn tài khoản hay phương án mẫu). Hãy bấm nút bên phải để thêm tài khoản OAuth hoặc quét CLI sẵn có trên máy.';
        emptyCta.hidden = false;
      } else {
        emptyTitle.textContent = `Đã sẵn sàng với ${activeSlots} tài khoản cục bộ.`;
        emptyDesc.textContent = 'Nhập nhiệm vụ vào ô phía trên và nhấn Enter để các tài khoản cùng phân tích và trình phương án về cổng phê duyệt HITL.';
        emptyCta.hidden = true;
      }
      return;
    }

    emptyCard.hidden = true;
    activeGrid.hidden = false;

    document.getElementById('hitl-heading').textContent =
      `Cổng Phán quyết Chủ văn phòng · Nhánh ${currentRun.branch}`;
    const statusTag = document.getElementById('hitl-status-tag');
    if (currentRun.status === 'approved') {
      statusTag.className = 'tag sage';
      statusTag.textContent = `Đã duyệt Hướng ${currentRun.winnerId} ✓`;
      document.getElementById('hitl-subheading').textContent =
        `Đã phê duyệt Phương án ${currentRun.winnerId} lúc ${new Date(currentRun.updatedAt).toLocaleTimeString('vi-VN')}.`;
      document.getElementById('bee-live-tag').className = 'tag sage';
      document.getElementById('bee-live-tag').textContent = 'ĐÃ PHÊ DUYỆT';
    } else if (currentRun.status === 'rejected') {
      statusTag.className = 'tag terra';
      statusTag.textContent = 'Đã hủy nhánh';
    } else {
      statusTag.className = 'tag terra';
      statusTag.textContent = `Chờ duyệt Hướng ${currentRun.winnerId}`;
      document.getElementById('hitl-subheading').textContent =
        'Nhánh chính hoàn toàn nguyên vẹn cho tới khi bạn bấm Duyệt & Gộp.';
      document.getElementById('bee-live-tag').className = 'tag amber';
      document.getElementById('bee-live-tag').textContent = `VÒNG ${currentRun.round || 1} · PIXEL HARNESS`;
    }

    const propWrap = document.getElementById('proposal-list');
    const propCards = (currentRun.proposals || []).map((p) => {
      const isWin = p.id === currentRun.winnerId;
      const cell = mk('article', isWin ? 'prop-cell winner' : 'prop-cell');
      const top = mk('div', 'prop-top');
      top.append(mk('span', 'prop-name', p.title), mk('span', 'prop-score', `${p.score} / 100`));
      const desc = mk('p', 'prop-desc', p.summary);
      const votes = mk('div', 'prop-votes');
      votes.append(
        mk('span', isWin ? 'tag sage' : 'tag neutral', isWin ? `Đang chọn · ${p.votes}/${p.totalVoters} phiếu` : `${p.votes}/${p.totalVoters} phiếu`),
        mk('span', 'tag neutral', `Tác giả: ${p.authorLabel}`)
      );
      cell.append(top, desc, votes);
      cell.addEventListener('click', async () => {
        if (p.id === currentRun.winnerId) return;
        const res = await window.VPUi.apiJson('/council/decide', { runId: currentRun.id, action: 'switch', proposalId: p.id });
        renderState(res.current, res.runs, currentVault);
      });
      return cell;
    });
    propWrap.replaceChildren(...propCards);

    const ds = currentRun.diffSummary || { added: 0, removed: 0, files: [] };
    document.getElementById('diff-file-count').textContent = ds.files.length
      ? `Phát hiện ${ds.files.length} tệp đang thay đổi trong kho`
      : 'Chưa ghi thay đổi nào xuống đĩa';
    document.getElementById('diff-branch-tag').textContent = currentRun.branch;
    const filesBody = document.getElementById('diff-files-body');
    if (!ds.files.length) {
      filesBody.replaceChildren(
        mk('div', 'cd-empty-note', `Yêu cầu: "${currentRun.prompt}" — Đang chờ chủ văn phòng duyệt phương án trước khi áp dụng.`)
      );
    } else {
      const fileRows = ds.files.map((f) => {
        const row = mk('div', 'cd-file-row');
        row.append(mk('span', '', f.path));
        const nums = mk('span', '');
        nums.append(mk('span', 'diff-plus', '+' + f.added), mk('span', 'diff-minus', '-' + f.removed));
        row.append(nums);
        return row;
      });
      filesBody.replaceChildren(...fileRows);
    }
    document.getElementById('diff-totals').textContent = `Tổng cộng: +${ds.added} -${ds.removed} dòng`;

    const altId = currentRun.winnerId === 'A' ? 'B' : 'A';
    const switchBtn = document.getElementById('btn-switch-prop');
    switchBtn.textContent = `Đổi sang Phương án ${altId}`;
    switchBtn.dataset.targetProp = altId;

    const chatLink = document.getElementById('btn-open-chat');
    if (currentRun.linkedSessionId) {
      chatLink.href = '/phien.html?session=' + encodeURIComponent(currentRun.linkedSessionId);
      if (document.documentElement.classList.contains('is-embedded')) chatLink.target = '_top';
      chatLink.textContent = `Mở phiên Chat #${currentRun.linkedSessionId.slice(0, 6)} →`;
    }
  }

  async function initData() {
    try {
      const data = await window.VPUi.apiJson('/council/state');
      renderState(data.current, data.runs, data.vault);
    } catch {}
  }

  function mountBeeCanvas() {
    const canvas = document.getElementById('bee-harness-canvas');
    const ctx = canvas.getContext('2d');
    const PX = 3;
    let cssW = 1240, cssH = 184, dpr = 2, GW = 413, GH = 61;

    function syncSize() {
      const r = canvas.parentElement.getBoundingClientRect();
      cssW = Math.max(640, Math.floor(r.width));
      cssH = Math.max(170, Math.floor(r.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(cssW * dpr);
      canvas.height = Math.floor(cssH * dpr);
      GW = Math.floor(cssW / PX);
      GH = Math.floor(cssH / PX);
    }
    syncSize();
    window.addEventListener('resize', syncSize);

    function pRect(gx, gy, gw, gh, color) {
      const s = PX * dpr;
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(gx) * s, Math.round(gy) * s, Math.round(gw) * s, Math.round(gh) * s);
    }

    function drawSprite(x0, y0, rows, pal) {
      const rx = Math.round(x0), ry = Math.round(y0);
      for (let r = 0; r < rows.length; r++) {
        const line = rows[r];
        for (let c = 0; c < line.length; c++) {
          const ch = line[c];
          if (ch !== '.' && pal[ch]) pRect(rx + c, ry + r, 1, 1, pal[ch]);
        }
      }
    }

    const HIVE_SPRITE = [
      '...OOOOO...',
      '..OYYYYYO..',
      '.OGGGGGGGO.',
      '.OYYYYYYYO.',
      'OYYYYYYYYYO',
      'OGGGDDDGGGO',
      '.OYYDDDYYO.',
      '..OYYYYYO..',
      '...OOOOO...',
    ];

    const COMB_SPRITE = [
      '....OOOOOOO....',
      '..OOYYYYYYYOO..',
      '.OYYGGGGGGGYYO.',
      'OYYGYYYYYYYGYOO',
      'OYGYOOOOOOOYGYO',
      'OYGYOSSSSSOYGYO',
      'OYGYOSWWWSSYGYO',
      'OYGYOSSSSSOYGYO',
      'OYGYOOOOOOOYGYO',
      'OYYGYYYYYYYGYOO',
      '.OYYGGGGGGGYYO.',
      '..OOYYYYYYYOO..',
      '....OOOOOOO....',
    ];

    const CROWN_SPRITE = [
      '..C...C...C..',
      '..CC.CCC.CC..',
      '..CCCCCCCCC..',
      '.OOOOOOOOOOO.',
      'OTTTTTTTTTTTO',
      'OTWWWWWWWWWTO',
      'OTWTTTTTTTWTO',
      'OTWTTDDDTTWTO',
      'OTTTTTTTTTTTO',
      '.OOOOOOOOOOO.',
      '..OOOOOOOOO..',
    ];

    const BEE_F1 = [
      '...WW.WW....',
      '..WWWWWWW...',
      '..WWWWWWW...',
      '.OOYYOOYYOO.',
      'OYYYYOOYYEWO',
      'OOYYOOYYOOOO',
      '.OOOOOOOOOO.',
      '...PPPPPP...',
      '...PGGGGP...',
    ];
    const BEE_F2 = [
      '............',
      '....WW.WW...',
      '...WWWWWWW..',
      '.OOYYOOYYOO.',
      'OYYYYOOYYEWO',
      'OOYYOOYYOOOO',
      '.OOOOOOOOOO.',
      '...PPPPPP...',
      '...PGGGGP...',
    ];

    function drawCrispTag(gx, gy, text, bgHex, fgHex, borderHex, alignCenter = false) {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.font = '600 12px "Cascadia Mono", Consolas, monospace';
      const padX = 8, h = 20;
      const tw = Math.ceil(ctx.measureText(text).width);
      const w = tw + padX * 2;
      const x = Math.round(gx * PX - (alignCenter ? w / 2 : 0));
      const y = Math.round(gy * PX);
      ctx.fillStyle = borderHex;
      ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
      ctx.fillStyle = bgHex;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = fgHex;
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x + padX, y + h / 2 + 0.5);
      ctx.restore();
    }

    const t0 = performance.now();
    function frame(now) {
      if (document.hidden) {
        requestAnimationFrame(frame);
        return;
      }
      const t = (now - t0) * 0.001;
      const dark = document.documentElement.getAttribute('data-world') === 'claude-dark';

      ctx.fillStyle = dark ? '#1d1c1a' : '#efe8da';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const dotCol = dark ? 'rgba(255,255,255,0.055)' : 'rgba(42,32,18,0.075)';
      for (let gx = 6; gx < GW; gx += 8) {
        const shift = ((gx / 8) % 2) * 4;
        for (let gy = 4 + shift; gy < GH; gy += 8) pRect(gx, gy, 1, 1, dotCol);
      }

      const pal = {
        O: dark ? '#110f0d' : '#261f18',
        Y: '#eab338',
        G: '#c98518',
        D: '#191512',
        W: '#ffffff',
        E: '#191512',
        S: '#24825a',
        C: '#e8a82e',
        T: '#ad4324',
        P: dark ? '#2d3a33' : '#d6ede2',
      };

      const leftX = 12;
      const midX = Math.round(GW * 0.55);
      const rightX = GW - 42;
      const midY = Math.round(GH * 0.45);

      const activeVaultSlots = (currentVault?.slots || []).filter((s) => s.enabled).slice(0, 4);
      const rawBees = currentRun?.bees?.length
        ? currentRun.bees.slice(0, 4)
        : activeVaultSlots.map((s) => ({
            label: `${s.id.replace('slot-', 'AGY-')} · ${s.modelLabel.replace(/^Gemini \d(\.\d)? |^Claude /, '')}`,
            voteForWinner: true,
            idle: true,
          }));

      if (!rawBees.length) {
        drawSprite(midX - 7, midY - 10, COMB_SPRITE, pal);
        drawCrispTag(
          midX,
          midY + 6,
          'KHO TÀI KHOẢN ĐANG TRỐNG · HÃY THÊM TÀI KHOẢN OAUTH TRƯỚC KHI PHÁT LỆNH',
          dark ? '#2a2825' : '#fbf9f5',
          dark ? '#f4f1eb' : '#1b1814',
          dark ? '#47433d' : '#cfc5b4',
          true
        );
        requestAnimationFrame(frame);
        return;
      }

      const count = rawBees.length;
      const speeds = [0.22, 0.19, 0.24, 0.15];
      const phases = [0.12, 0.52, 0.78, 0.34];

      rawBees.forEach((b, idx) => {
        const ratio = count === 1 ? 0.45 : (0.16 + (idx / (count - 1)) * 0.68);
        const ly = Math.round(GH * ratio);
        const sx = leftX + 82;
        const ex = midX - 11;
        const col = currentRun
          ? (b.voteForWinner ? (dark ? '#4f9e79' : '#24825a') : (dark ? '#5e5950' : '#aba192'))
          : (dark ? '#45413b' : '#c6bcac');
        for (let s = 0; s <= 32; s += 2) {
          const u = s / 32;
          const ease = u * u * (3 - 2 * u);
          pRect(sx + (ex - sx) * u, ly + (midY - ly) * ease, 2, 1, col);
        }
        drawSprite(leftX, ly - 4, HIVE_SPRITE, pal);
        drawCrispTag(leftX + 14, ly - 3.3, b.label, dark ? '#2a2825' : '#fbf9f5', dark ? '#f4f1eb' : '#1b1814', dark ? '#47433d' : '#cfc5b4', false);
      });

      const approved = currentRun?.status === 'approved';
      for (let px = midX + 12; px < rightX - 4; px += 4) {
        pRect(px, midY, 2, 2, !currentRun ? (dark ? '#45413b' : '#c6bcac') : (approved ? '#24825a' : '#ad4324'));
      }

      drawSprite(midX - 7, midY - 6, COMB_SPRITE, pal);
      if (currentRun) {
        const winId = currentRun.winnerId || 'A';
        const winScore = currentRun.winner?.score || 94;
        const winVotes = `${currentRun.winner.votes}/${currentRun.winner.totalVoters}`;
        drawCrispTag(midX, midY + 9, `TỔ ĐỒNG THUẬN · HƯỚNG ${winId} (${winScore}Đ · ${winVotes})`, '#1f6e4c', '#ffffff', dark ? '#110f0d' : '#144932', true);
      } else {
        drawCrispTag(midX, midY + 9, 'TỔ ĐỒNG THUẬN · ĐANG CHỜ LỆNH', dark ? '#2a2825' : '#fbf9f5', dark ? '#f4f1eb' : '#1b1814', dark ? '#47433d' : '#cfc5b4', true);
      }

      drawSprite(rightX - 6, midY - 6, CROWN_SPRITE, { ...pal, T: approved ? '#24825a' : '#ad4324' });
      drawCrispTag(rightX, midY + 9, approved ? 'ĐÃ DUYỆT GỘP ✓' : 'BẠN DUYỆT (HITL)', approved ? '#1f6e4c' : '#ad4324', '#ffffff', dark ? '#110f0d' : '#7a2d16', true);

      if (currentRun) {
        rawBees.forEach((b, idx) => {
          const ratio = count === 1 ? 0.45 : (0.16 + (idx / (count - 1)) * 0.68);
          const ly = Math.round(GH * ratio);
          const sx = leftX + 82;
          const ex = b.voteForWinner ? midX - 18 : Math.round(sx + (midX - sx) * 0.56);
          const u = (phases[idx % 4] + t * speeds[idx % 4]) % 1;
          const ease = u * u * (3 - 2 * u);
          const bx = sx + (ex - sx) * u;
          const by = ly + (midY - ly) * ease + Math.sin(t * 9 + idx * 2) * 1.3 - 5;
          drawSprite(bx, by, Math.floor(t * 16 + idx) % 2 === 0 ? BEE_F1 : BEE_F2, { ...pal, G: b.voteForWinner ? '#24825a' : '#d4912a' });
        });

        const qU = 0.5 + Math.sin(t * 2.2) * 0.30;
        const qx = (midX + 13) + ((rightX - 18) - (midX + 13)) * qU;
        const qy = midY - 6 + Math.cos(t * 7) * 1.4;
        drawSprite(qx, qy, Math.floor(t * 18) % 2 === 0 ? BEE_F1 : BEE_F2, { ...pal, G: approved ? '#24825a' : '#ad4324' });
      }

      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  window.addEventListener('DOMContentLoaded', () => {
    mountBeeCanvas();
    initData();

    const promptEl = document.getElementById('council-prompt-input');
    const dispatchBtn = document.getElementById('council-dispatch-btn');

    async function doDispatch() {
      const prompt = promptEl.value.trim();
      if (!prompt) return;
      const activeModeBtn = document.querySelector('.rb-seg-btn.active');
      const mode = activeModeBtn?.getAttribute('data-mode') || 'council';
      const cap = document.getElementById('bee-stage-caption');
      dispatchBtn.disabled = true;
      if (cap) cap.textContent = 'Đang huy động các tài khoản AI cục bộ phân tích song song...';
      try {
        const res = await window.VPUi.apiJson('/council/dispatch', { prompt, mode });
        renderState(res.current, res.runs, res.vault || currentVault);
        if (cap) {
          const liveN = res.current?.liveAiCount || 0;
          cap.textContent = liveN > 0
            ? `Đã nhận ${liveN} đề xuất trực tiếp từ các tài khoản AI cục bộ · Đang chờ bạn duyệt HITL.`
            : 'Đã tổng hợp phương án từ các ngăn tài khoản cục bộ · Đang chờ bạn duyệt HITL.';
        }
      } catch (e) {
        if (cap) cap.textContent = e.message;
      } finally {
        dispatchBtn.disabled = false;
      }
    }

    dispatchBtn.addEventListener('click', doDispatch);
    promptEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        doDispatch();
      }
    });

    document.getElementById('btn-approve-hitl').addEventListener('click', async () => {
      if (!currentRun) return;
      const res = await window.VPUi.apiJson('/council/decide', { runId: currentRun.id, action: 'approve' });
      renderState(res.current, res.runs, currentVault);
    });

    document.getElementById('btn-switch-prop').addEventListener('click', async (e) => {
      if (!currentRun) return;
      const target = e.currentTarget.dataset.targetProp || 'B';
      const res = await window.VPUi.apiJson('/council/decide', { runId: currentRun.id, action: 'switch', proposalId: target });
      renderState(res.current, res.runs, currentVault);
    });

    document.getElementById('btn-rerun-council').addEventListener('click', async () => {
      if (!currentRun) return;
      const res = await window.VPUi.apiJson('/council/decide', { runId: currentRun.id, action: 'rerun' });
      renderState(res.current, res.runs, currentVault);
    });
  });
})();
