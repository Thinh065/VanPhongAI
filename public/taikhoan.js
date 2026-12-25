// ==========================================================================
// TRANG 03 — KHO TÀI KHOẢN CỤC BỘ (Antigravity · Claude Code · OpenAI Codex)
// Hiển thị đúng số tài khoản đã gộp, gói thuê bao (Business/Pro) và lượng token thật.
// Thuần DOM API (createElement / textContent / replaceChildren).
// ==========================================================================
(() => {
  'use strict';

  const SEG_COLORS = ['var(--terra-fill)', 'var(--amber-fill)', 'var(--sage-fill)', 'var(--plum-fill)'];
  const FAMILY_GLYPH = { antigravity: 'A', gemini: 'G', claude: '✻', codex: '◈' };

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

  function fmtShortAxis(n) {
    const v = Number(n) || 0;
    if (v >= 1e6) return (v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace('.', ',') + 'M';
    if (v >= 1e3) return Math.round(v / 1e3) + 'k';
    return String(Math.round(v));
  }

  function modelsForFamily(allModels, family) {
    const list = Array.isArray(allModels) ? allModels : [];
    const fam = String(family || '').toLowerCase();
    const provKey = fam === 'codex' ? 'codex' : (fam === 'claude' ? 'claude' : 'antigravity');
    return list.filter((m) => Array.isArray(m.providers) && m.providers.length
      ? m.providers.includes(provKey)
      : (provKey === 'codex' ? m.family === 'codex' : (provKey === 'claude' ? m.family === 'claude' : m.family !== 'codex')));
  }

  function populateSelect(selectEl, list, selectedId, prefix = '', { showEffort = false } = {}) {
    const opts = list.map((item) => {
      const label = item.label || item.id;
      const o = mk('option', '', prefix ? (prefix + ' ' + label) : label);
      o.value = item.id;
      o.selected = item.id === selectedId;
      o.setAttribute('data-title', label);
      o.setAttribute('data-trigger', label);
      if (prefix) o.setAttribute('data-prefix', prefix);
      if (item.group) o.setAttribute('data-group', item.group);
      if (item.desc) o.setAttribute('data-sub', item.desc);
      if (item.dot) o.setAttribute('data-dot', item.dot);
      if (showEffort && item.effort) {
        o.setAttribute('data-tag', item.effort);
        const effLow = String(item.effort).toLowerCase();
        o.setAttribute('data-tag-tone', (effLow === 'xhigh' || effLow === 'max') ? 'plum' : (effLow === 'low' ? 'sage' : 'neutral'));
      }
      return o;
    });
    selectEl.replaceChildren(...opts);
    if (selectedId) selectEl.value = selectedId;
    window.VPUi?.syncSelect?.(selectEl);
  }

  const EFFORT_OPTIONS = [
    { id: 'Low', label: 'Low', desc: 'Fast & concise', dot: 'sage' },
    { id: 'Medium', label: 'Medium', desc: 'Balanced speed & depth', dot: 'neutral' },
    { id: 'High', label: 'High', desc: 'Deep multi-step reasoning', dot: 'amber' },
    { id: 'XHigh', label: 'XHigh', desc: 'Maximum reasoning depth', dot: 'plum' },
  ];

  function updateChart(sum, dayKeys) {
    const daily = Array.isArray(sum.daily7d) && sum.daily7d.length === 7 ? sum.daily7d : [0, 0, 0, 0, 0, 0, 0];
    const peak = Math.max(...daily, 0);
    const maxVal = peak > 0 ? peak * 1.12 : 1;
    document.getElementById('bd-y-top').textContent = peak > 0 ? fmtShortAxis(maxVal) : '0';
    document.getElementById('bd-y-mid').textContent = peak > 0 ? fmtShortAxis(maxVal * 0.66) : '0';
    document.getElementById('bd-y-low').textContent = peak > 0 ? fmtShortAxis(maxVal * 0.33) : '0';

    if (Array.isArray(dayKeys) && dayKeys.length === 7) {
      for (let i = 0; i < 6; i++) {
        const parts = String(dayKeys[i] || '').split('-');
        const el = document.getElementById('bd-x-' + i);
        if (el && parts.length === 3) el.textContent = `${parts[2]}/${parts[1]}`;
      }
    }

    const xs = [52, 140, 228, 316, 404, 492, 580];
    const pts = daily.map((v, i) => {
      const ratio = peak > 0 ? Math.min(1, Math.max(0, v / maxVal)) : 0;
      return [xs[i], Math.round(106 - ratio * 86)];
    });
    const lineD = pts.map((p, i) => (i === 0 ? `M ${p[0]} ${p[1]}` : `L ${p[0]} ${p[1]}`)).join(' ');
    const areaD = `${lineD} L 580 106 L 52 106 Z`;
    document.getElementById('bd-line-path').setAttribute('d', lineD);
    document.getElementById('bd-area-path').setAttribute('d', areaD);
    document.getElementById('bd-dot').setAttribute('cx', '580');
    document.getElementById('bd-dot').setAttribute('cy', String(pts[6][1]));
  }

  function renderVault(data) {
    const sum = data.summary;

    document.getElementById('bento-slot-ratio').textContent =
      String(sum.activeSlots).padStart(2, '0') + ' / ' + String(sum.totalSlots).padStart(2, '0');
    document.getElementById('bento-tokens-7d').textContent = fmtTokens(sum.tokens7d || 0);
    document.getElementById('bento-reqs-7d').textContent = `Token 7 ngày (${(sum.requests7d || 0).toLocaleString('vi-VN')} lượt gọi)`;
    document.getElementById('bento-tokens-today').textContent = sum.tokensToday > 0
      ? fmtTokens(sum.tokensToday)
      : `${(sum.requestsToday || 0).toLocaleString('vi-VN')} lượt`;
    document.getElementById('bento-reqs-today').textContent = `Hôm nay (${(sum.requestsToday || 0).toLocaleString('vi-VN')} lượt phản hồi)`;
    document.getElementById('bento-cache-pct').textContent = String(sum.cacheHitPct7d || 0).replace('.', ',') + '%';

    updateChart(sum, data.dayKeys);

    const poolBar = document.getElementById('pool-segments');
    if (!data.slots.length) {
      poolBar.replaceChildren();
      document.getElementById('pool-caption').textContent = 'Kho đang trống · Chưa gắn tài khoản nào';
    } else {
      const weights = data.slots.map((s) => Math.max(1, (s.tokens?.weekTotal || 0) || (s.tokens?.weekRequests || 1) * 25000));
      const totalW = weights.reduce((a, b) => a + b, 0);
      const segs = data.slots.map((s, idx) => {
        const seg = mk('div', 'pool-seg');
        seg.style.width = Math.max(10, Math.round((weights[idx] / totalW) * 100)) + '%';
        seg.style.background = SEG_COLORS[idx % SEG_COLORS.length];
        return seg;
      });
      poolBar.replaceChildren(...segs);
      document.getElementById('pool-caption').textContent =
        'Đang kết nối: ' + data.slots.map((s) => s.name + (s.planLabel ? ` (${s.planLabel})` : '')).join(' · ');
    }

    const newModelSel = document.getElementById('new-slot-model');
    const newRoleSel = document.getElementById('new-slot-role');
    populateSelect(newModelSel, data.models, data.models[0]?.id, 'Model:');
    populateSelect(newRoleSel, data.roles, data.roles[0]?.id, 'Vai trò:');
    window.VPUi?.enhanceSelect?.(newModelSel, { variant: 'field', minWidth: 270, heading: 'Chọn Model mặc định' });
    window.VPUi?.enhanceSelect?.(newRoleSel, { variant: 'field', minWidth: 240, heading: 'Chọn Vai trò Hội đồng' });

    const grid = document.getElementById('accounts-grid');
    if (!data.slots.length) {
      const empty = mk('article', 'rb-card rb-spotlight vault-empty-card');
      const cat = mk('canvas', 'vault-empty-cat');
      cat.setAttribute('aria-hidden', 'true');
      if (window.VPUi?.mountPerchedCat) window.VPUi.mountPerchedCat(cat);

      const copy = mk('div', 'vault-empty-copy');
      copy.append(
        mk('h2', '', 'Chưa có tài khoản nào trong kho.'),
        mk('p', '', 'Bấm "Quét CLI trên máy" để tự nhận diện tài khoản Antigravity, Claude Code và OpenAI Codex đang đăng nhập sẵn (tự gộp thư mục trùng), hoặc bấm "+ Thêm ngăn OAuth mới" để tạo ngăn HOME cô lập riêng.')
      );

      const acts = mk('div', 'vault-empty-actions');
      const scanBtn = mk('button', 'btn-primary', 'Quét CLI trên máy');
      scanBtn.type = 'button';
      scanBtn.addEventListener('click', () => document.getElementById('btn-discover-cli').click());
      const addBtn = mk('button', 'btn-secondary', '+ Thêm ngăn OAuth mới');
      addBtn.type = 'button';
      addBtn.addEventListener('click', () => {
        document.getElementById('add-slot-drawer').hidden = false;
        document.getElementById('new-slot-name').focus();
      });
      acts.append(scanBtn, addBtn);
      empty.append(cat, copy, acts);
      grid.replaceChildren(empty);
      return;
    }

    const cards = data.slots.map((slot) => {
      const card = mk('article', 'rb-card rb-spotlight rb-pixel-host acc-card');

      const head = mk('div', 'acc-head');
      const idWrap = mk('div', 'acc-id-wrap');
      const med = mk('div', 'acc-medallion', FAMILY_GLYPH[slot.family] || 'A');
      const meta = mk('div', 'acc-meta');
      const nameRow = mk('div', 'acc-name-row');
      nameRow.append(mk('span', 'acc-name', slot.name));
      if (slot.planLabel) {
        nameRow.append(mk('span', 'tag terra', 'Gói ' + slot.planLabel));
      }
      const statusBadgeClass = !slot.enabled
        ? 'tag neutral'
        : (slot.hostLoggedOut ? 'tag terra' : (!slot.authReady ? 'tag amber' : (slot.limitReached ? 'tag amber' : 'tag sage')));
      const statusBadgeText = !slot.enabled
        ? 'Tạm tắt'
        : (slot.hostLoggedOut ? 'Đã đăng xuất trên máy' : (!slot.authReady ? 'Chưa đăng nhập' : (slot.limitReached ? 'Chạm trần 5h' : 'Đang hoạt động')));
      nameRow.append(mk('span', statusBadgeClass, statusBadgeText));
      if (slot.authReady && slot.quotaSource === 'live_cli') {
        nameRow.append(mk('span', 'tag neutral', 'Số liệu trực tiếp CLI'));
      } else if (slot.authReady && slot.quotaSource === 'estimated_logs') {
        nameRow.append(mk('span', 'tag neutral', 'Token thật · % ước tính'));
      }

      const emailRow = mk('div', 'acc-email', `${slot.maskedEmail} · ${slot.slotRef}${slot.lastActiveModel ? ' · Model gần nhất: ' + slot.lastActiveModel : ''}`);
      meta.append(nameRow, emailRow);
      idWrap.append(med, meta);

      const tools = mk('div', 'acc-tools');
      const oauthBtn = mk('button', 'btn-subtle', slot.authReady ? 'Đổi đăng nhập' : 'Đăng nhập OAuth');
      oauthBtn.type = 'button';
      oauthBtn.addEventListener('click', async () => {
        try {
          const r = await window.VPUi.apiJson('/agy/slots/oauth-start', { id: slot.id, confirm: true });
          document.getElementById('vault-status-note').textContent = r.message;
        } catch (err) {
          document.getElementById('vault-status-note').textContent = err.message;
        }
      });

      const delBtn = mk('button', 'btn-subtle', 'Xóa');
      delBtn.type = 'button';
      delBtn.addEventListener('click', async () => {
        try {
          const r = await window.VPUi.apiJson('/agy/slots/delete', { id: slot.id });
          renderVault(r.vault);
          document.getElementById('vault-status-note').textContent = `Đã gỡ ${slot.name} khỏi kho.`;
        } catch (err) {
          document.getElementById('vault-status-note').textContent = err.message;
        }
      });

      const sw = mk('button', slot.enabled ? 'rb-switch on' : 'rb-switch');
      sw.type = 'button';
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', slot.enabled ? 'true' : 'false');
      sw.setAttribute('aria-label', 'Bật hoặc tắt ' + slot.name);
      sw.addEventListener('click', async () => {
        const res = await window.VPUi.apiJson('/agy/slots', { id: slot.id, enabled: !slot.enabled });
        renderVault(res.vault);
      });

      tools.append(oauthBtn, delBtn, sw);
      head.append(idWrap, tools);

      const pickers = mk('div', 'acc-pickers acc-pickers-3');
      const slotModels = modelsForFamily(data.models, slot.family);
      const modelList = slotModels.length ? slotModels : data.models;
      const modelSel = mk('select', 'acc-select');
      modelSel.setAttribute('aria-label', 'Chọn Model cho ' + slot.name);
      populateSelect(modelSel, modelList, slot.modelId, 'Model:');
      modelSel.addEventListener('change', async () => {
        const res = await window.VPUi.apiJson('/agy/slots', { id: slot.id, modelId: modelSel.value });
        renderVault(res.vault);
      });

      const curModelMeta = modelList.find((m) => m.id === slot.modelId);
      const allowedEffIds = Array.isArray(curModelMeta?.efforts) && curModelMeta.efforts.length ? curModelMeta.efforts : ['Low', 'Medium', 'High', 'XHigh'];
      const slotEfforts = EFFORT_OPTIONS.filter((e) => allowedEffIds.includes(e.id));
      const effSel = mk('select', 'acc-select');
      effSel.setAttribute('aria-label', 'Chọn Reasoning Effort cho ' + slot.name);
      const curEff = allowedEffIds.includes(slot.effort) ? slot.effort : (allowedEffIds.includes('High') ? 'High' : allowedEffIds[allowedEffIds.length - 1]);
      populateSelect(effSel, slotEfforts.length ? slotEfforts : EFFORT_OPTIONS, curEff, 'Effort:');
      effSel.addEventListener('change', async () => {
        const res = await window.VPUi.apiJson('/agy/slots', { id: slot.id, effort: effSel.value });
        renderVault(res.vault);
      });

      const roleSel = mk('select', 'acc-select');
      roleSel.setAttribute('aria-label', 'Chọn Vai trò cho ' + slot.name);
      populateSelect(roleSel, data.roles, slot.roleId, 'Vai trò:');
      roleSel.addEventListener('change', async () => {
        const res = await window.VPUi.apiJson('/agy/slots', { id: slot.id, roleId: roleSel.value });
        renderVault(res.vault);
      });
      pickers.append(modelSel, effSel, roleSel);
      window.VPUi?.enhanceSelect?.(modelSel, { variant: 'field', minWidth: 236, heading: 'Model · ' + slot.name });
      window.VPUi?.enhanceSelect?.(effSel, { variant: 'field', minWidth: 210, heading: 'Reasoning Effort' });
      window.VPUi?.enhanceSelect?.(roleSel, { variant: 'field', minWidth: 225, heading: 'Vai trò trong Hội đồng' });

      const quotas = mk('div', 'acc-quotas');
      const tok = slot.tokens || {};

      function buildQuotaBar({ label, remainingPct, usedPct, detailText, resetText, authReady, estimated }) {
        const pct = authReady ? Math.max(0, Math.min(100, Number(remainingPct) || 0)) : 0;
        const tone = !authReady || pct <= 15 ? 'terra' : (pct <= 55 ? 'amber' : '');
        const item = mk('div', 'q-item');
        const qh = mk('div', 'q-head');
        const qt = mk('span', 'q-title');
        qt.append(
          mk('i', tone ? ('dot ' + tone) : 'dot'),
          document.createTextNode(label)
        );
        const qs = mk('span', 'q-stats');
        if (authReady) {
          if (detailText) qs.append(mk('span', 'q-used', detailText));
          qs.append(mk('span', tone ? ('q-pct ' + tone) : 'q-pct', (estimated ? '~' : '') + `${pct}%`));
          if (resetText) qs.append(mk('span', 'q-reset', resetText));
        } else {
          qs.append(mk('span', 'q-pct terra', 'Chưa đăng nhập'), mk('span', 'q-reset', `(${usedPct}% đã dùng)`));
        }
        qh.append(qt, qs);
        const meter = mk('div', 'smooth-meter');
        const fill = mk('i', tone);
        fill.style.width = (authReady ? Math.max(pct, pct > 0 ? 2 : 0) : 0) + '%';
        meter.append(fill);
        item.append(qh, meter);
        return item;
      }

      // 1. Thanh Phiên 5 giờ (5h) — ghi rõ khi là ước tính từ nhật ký token
      const isEst = slot.quotaSource === 'estimated_logs';
      const hasExtra = Array.isArray(slot.extraQuotas) && slot.extraQuotas.length > 0;
      const primaryPrefix = hasExtra ? 'Gemini · ' : '';
      const detail5h = slot.win5hTokens > 0
        ? `${fmtTokens(slot.win5hTokens)} tok (${slot.win5hRequests || 0} lượt)`
        : (isEst ? '0 lượt trong 5g' : `${slot.used5hPct ?? 0} / 100`);
      const bar5h = buildQuotaBar({
        label: primaryPrefix + (slot.primaryWindowLabel || 'Phiên 5 giờ (5h)') + (isEst ? ' · Ước tính' : ''),
        remainingPct: slot.remaining5hPct,
        usedPct: slot.used5hPct ?? 0,
        detailText: detail5h,
        resetText: slot.reset5hText || 'còn 5g 0p',
        authReady: slot.authReady,
        estimated: isEst,
      });

      // 2. Thanh Hạn mức tuần (7 ngày)
      const detail7d = isEst && tok.weekTotal > 0
        ? `${fmtTokens(tok.weekTotal)} tok`
        : `${slot.used7dPct ?? 0} / 100`;
      const bar7d = buildQuotaBar({
        label: primaryPrefix + (slot.secondaryWindowLabel || 'Hạn mức tuần (7 ngày)') + (isEst ? ' · Ước tính' : ''),
        remainingPct: slot.remaining7dPct,
        usedPct: slot.used7dPct ?? 0,
        detailText: detail7d,
        resetText: slot.reset7dText || 'còn 7n 0g',
        authReady: slot.authReady,
        estimated: isEst,
      });

      const extraBars = [];
      if (hasExtra) {
        for (const eq of slot.extraQuotas) {
          if (eq.remaining5hPct !== null) {
            extraBars.push(buildQuotaBar({
              label: `${eq.group} · Phiên 5 giờ (5h)`,
              remainingPct: eq.remaining5hPct,
              usedPct: 100 - eq.remaining5hPct,
              detailText: `${100 - eq.remaining5hPct} / 100`,
              resetText: eq.reset5hText || 'còn 5g 0p',
              authReady: slot.authReady,
              estimated: false,
            }));
          }
          if (eq.remaining7dPct !== null) {
            extraBars.push(buildQuotaBar({
              label: `${eq.group} · Hạn mức tuần (7 ngày)`,
              remainingPct: eq.remaining7dPct,
              usedPct: 100 - eq.remaining7dPct,
              detailText: `${100 - eq.remaining7dPct} / 100`,
              resetText: eq.reset7dText || 'còn 7n 0g',
              authReady: slot.authReady,
              estimated: false,
            }));
          }
        }
      }

      // Lưới số liệu Token & Lượt gọi thực tế từ nhật ký phiên
      const tokGrid = mk('div', 'token-stat-grid');
      const boxToday = mk('div', 'tok-box');
      boxToday.append(
        mk('span', 'tok-lbl', 'Hoạt động hôm nay'),
        mk('span', 'tok-val', tok.todayTotal > 0
          ? `${fmtTokens(tok.todayTotal)} token · ${tok.todayRequests} lượt`
          : `${tok.todayRequests || 0} lượt phản hồi`)
      );
      const boxWeek = mk('div', 'tok-box');
      boxWeek.append(
        mk('span', 'tok-lbl', 'Thực tế 7 ngày qua'),
        mk('span', 'tok-val', tok.weekTotal > 0
          ? `${fmtTokens(tok.weekTotal)} token (${tok.weekCachePct}% Cache) · ${tok.weekRequests} lượt`
          : `${tok.weekRequests || 0} lượt phản hồi trên máy`)
      );
      tokGrid.append(boxToday, boxWeek);

      quotas.append(bar5h, bar7d, ...extraBars, tokGrid);

      card.append(head, pickers, quotas);
      if (window.VPUi?.bindPixelHost) window.VPUi.bindPixelHost(card);
      return card;
    });

    grid.replaceChildren(...cards);
  }

  let vaultSse = null;
  let reloadTimer = 0;

  function fmtSyncClock(isoStr) {
    const d = isoStr ? new Date(isoStr) : new Date();
    return Number.isFinite(d.getTime())
      ? d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      : '';
  }

  async function loadVault(fresh = false) {
    const data = await window.VPUi.apiJson(fresh ? '/agy/slots?fresh=1' : '/agy/slots');
    renderVault(data);
    const note = document.getElementById('vault-status-note');
    if (note) {
      note.textContent = `Đang theo dõi CLI trực tiếp · đồng bộ lúc ${fmtSyncClock(data.syncedAt)}.`;
    }
  }

  function scheduleVaultReload(fresh = false) {
    if (document.hidden) return;
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => {
      loadVault(fresh).catch(() => {});
    }, 300);
  }

  function connectVaultWatch() {
    if (vaultSse) { try { vaultSse.close(); } catch {} vaultSse = null; }
    if (typeof EventSource === 'undefined') return;
    try {
      vaultSse = new EventSource('/agy/watch');
      vaultSse.addEventListener('vault', () => scheduleVaultReload(true));
    } catch {}
  }

  window.addEventListener('DOMContentLoaded', () => {
    loadVault(false).catch(() => {});
    connectVaultWatch();
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) scheduleVaultReload(false);
    });
    window.addEventListener('beforeunload', () => {
      if (vaultSse) { try { vaultSse.close(); } catch {} vaultSse = null; }
    });

    const drawer = document.getElementById('add-slot-drawer');
    document.getElementById('btn-toggle-add-slot').addEventListener('click', () => {
      drawer.hidden = !drawer.hidden;
    });
    document.getElementById('btn-cancel-slot').addEventListener('click', () => {
      drawer.hidden = true;
    });

    document.getElementById('btn-discover-cli').addEventListener('click', async () => {
      const note = document.getElementById('vault-status-note');
      if (note) note.textContent = 'Đang quét trực tiếp các CLI cục bộ trên máy...';
      try {
        const res = await window.VPUi.apiJson('/agy/slots/discover', {});
        renderVault(res.vault);
        const parts = [`${res.vault.slots.length} tài khoản trên máy`];
        if (res.addedCount) parts.push(`+${res.addedCount} mới`);
        if (res.updatedCount) parts.push(`${res.updatedCount} cập nhật`);
        if (res.loggedOutCount) parts.push(`${res.loggedOutCount} đã đăng xuất`);
        if (note) note.textContent = `Quét xong (${fmtSyncClock(res.vault.syncedAt)}): ` + parts.join(' · ') + '.';
      } catch (err) {
        if (note) note.textContent = err.message;
      }
    });

    document.getElementById('btn-create-slot').addEventListener('click', async () => {
      const name = document.getElementById('new-slot-name').value.trim();
      const email = document.getElementById('new-slot-email').value.trim();
      const modelId = document.getElementById('new-slot-model').value;
      const roleId = document.getElementById('new-slot-role').value;
      try {
        const res = await window.VPUi.apiJson('/agy/slots', { name, email, modelId, roleId, enabled: true });
        renderVault(res.vault);
        drawer.hidden = true;
        document.getElementById('new-slot-name').value = '';
        document.getElementById('new-slot-email').value = '';
        document.getElementById('vault-status-note').textContent =
          `Đã tạo ${res.slot.name} (${res.slot.slotRef}). Bấm "Đăng nhập OAuth" trên thẻ để mở cửa sổ đăng nhập CLI cô lập.`;
      } catch (err) {
        document.getElementById('vault-status-note').textContent = err.message;
      }
    });

    document.getElementById('btn-refresh-vault').addEventListener('click', async () => {
      await loadVault(true);
    });
  });
})();
