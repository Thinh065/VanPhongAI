// ==========================================================================
// TRANG 05 — KHUNG CHAT 3 CỘT ĐẦY ĐỦ (chuẩn Claude Desktop)
// 1. Chỉ hiện các thư mục dự án mà chủ văn phòng đã ghim; chọn/nhảy sang bất kỳ thư mục nào ngay trong khung chat.
// 2. Gom lượt phản hồi AI gọn (1 đầu mục/lượt, ngăn thu gọn các bước xử lý).
// 3. Trả lời trực tiếp qua SSE (/chat-sessions/stream) + nút ■ Dừng, tự lùi về /chat-sessions/message.
// 4. Markdown + khối mã (VPMarkdown), Trình duyệt tích hợp chia đôi khung (VPBrowser).
// 5. Thanh soạn tin: chip @tệp, menu lệnh /, đổi tài khoản/model & chế độ quyền tại chỗ.
// 6. Cột phải 3 tab (Môi trường | Tệp | Git Diff) và Terminal dự án ở đáy khung chat.
// Thuần DOM API (createElement / textContent / replaceChildren). Mọi thư viện phụ đều kiểm tra an toàn.
// ==========================================================================
(() => {
  'use strict';

  const COLLAPSE_KEY = 'vp-collapsed-projs';
  const SELECTED_KEY = 'vp-selected-proj';
  const PERM_KEY = 'vp-perm-mode';
  const LIMIT_LINE_RE = /5-hour limit|rate.?limit|usage.?limit|too many requests|\b429\b/i;
  const PERM_MODES = ['ask', 'auto', 'plan'];
  const LOCAL_URL_RE = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d{2,5}[^\s'"<>)\]]*/i;
  const ANSI_RE = /\u001b\[[0-9;?]*[A-Za-z]/g;
  const SCHEME_HTTP = 'http:' + '//';
  const SCHEME_HTTPS = 'https:' + '//';
  const TERM_MAX_CHARS = 120000;
  const FILE_VIEW_MAX_CHARS = 300000;
  const DIFF_MAX_LINES = 4000;
  const ABORT_GRACE_MS = 4000;

  const SLASH_COMMANDS = [
    { name: 'council', hint: '<nhiệm vụ>', desc: 'Gọi Hội đồng Đàn Ong cùng xử lý', needsArg: true },
    { name: 'browser', hint: '<url>', desc: 'Mở Trình duyệt tích hợp (bỏ trống = tự dò cổng local)', needsArg: true },
    { name: 'diff', hint: '', desc: 'Xem thay đổi Git ở cột phải', needsArg: false },
    { name: 'files', hint: '', desc: 'Chọn tệp dự án để đính kèm', needsArg: false },
    { name: 'terminal', hint: '', desc: 'Bật/tắt Terminal dự án', needsArg: false },
    { name: 'clear', hint: '', desc: 'Soạn phiên trống mới trong thư mục đang chọn', needsArg: false },
  ];

  let nativeSessions = [];
  let machineState = { sessions: [] };
  let addedProjects = [];
  let wsActive = null;
  let selectedProject = null; // { id?, name, path? } — thư mục nhận phiên mới khi gõ vào ô chat
  let slotsVault = null;
  let activeKind = 'none'; // 'native' | 'machine' | 'none'
  let activeSessionId = null;
  let activeSession = null; // đối tượng phiên native đang xem
  let activeMachineRef = null;
  let showAuto = true;
  let hoverFrozen = false;

  let permMode = readPermMode();
  let draftSlotId = '';
  let attachments = [];
  let streaming = false;
  let streamCtx = null;

  let browserCtrl = null;
  let browserOpen = false;
  let terminalOpen = false;
  let termBusy = false;
  let termRunId = null;
  let termCtl = null;
  let termBuf = '';
  let termUrl = '';
  let termPaintQueued = false;

  let rightTab = 'env';
  let filesDir = '';
  let filesUi = null;
  let diffUi = null;
  let pickState = null; // { dir, entries, ui }
  let slashIndex = 0;
  let slashMatches = [];

  function mk(tag, cls, txt) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined) n.textContent = String(txt);
    return n;
  }

  function el(id) {
    return document.getElementById(id);
  }

  function readCollapsed() {
    try {
      const arr = JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '[]');
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  }

  function writeCollapsed(set) {
    try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...set])); } catch {}
  }

  function readPermMode() {
    try {
      const v = localStorage.getItem(PERM_KEY);
      if (PERM_MODES.includes(v)) return v;
      const prefs = window.VPUi?.getPrefs ? window.VPUi.getPrefs() : null;
      return prefs && prefs.hitl === false ? 'auto' : 'ask';
    } catch {
      return 'ask';
    }
  }

  function setPermMode(m, persist = true) {
    if (!PERM_MODES.includes(m)) return;
    permMode = m;
    if (persist) {
      try { localStorage.setItem(PERM_KEY, m); } catch {}
    }
    syncModeUi();
  }

  function normPath(p) {
    return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  }

  function samePath(a, b) {
    return !!a && !!b && normPath(a) === normPath(b);
  }

  function notice(msg) {
    const foot = el('chat-foot-acc');
    if (foot) foot.textContent = String(msg || '');
  }

  function fmtBytes(n) {
    const v = Number(n) || 0;
    if (v < 1024) return v + ' B';
    if (v < 1048576) return (v / 1024).toFixed(1) + ' KB';
    return (v / 1048576).toFixed(1) + ' MB';
  }

  // Thư mục đã ghim + thư mục đang chọn (kể cả khi danh sách ghim đang rỗng)
  function scopeProjects() {
    const list = addedProjects.slice();
    if (selectedProject && selectedProject.name &&
      !list.some((p) => (selectedProject.path && samePath(p.path, selectedProject.path)) || p.name === selectedProject.name)) {
      list.unshift(selectedProject);
    }
    return list;
  }

  function belongsToAdded(folderPath, projName) {
    const scope = scopeProjects();
    if (!scope.length) return false;
    const fp = normPath(folderPath);
    const pn = String(projName || '').toLowerCase();
    return scope.some((ap) => {
      const apPath = normPath(ap.path);
      return (fp && apPath && (fp === apPath || fp.startsWith(apPath + '/'))) ||
        (pn && pn === String(ap.name || '').toLowerCase());
    });
  }

  function findProject(name, folderPath) {
    const scope = scopeProjects();
    const fp = normPath(folderPath);
    if (fp) {
      const byPath = scope.find((ap) => {
        const apPath = normPath(ap.path);
        return apPath && (fp === apPath || fp.startsWith(apPath + '/'));
      });
      if (byPath) return byPath;
    }
    const pn = String(name || '').toLowerCase();
    return pn ? scope.find((ap) => String(ap.name || '').toLowerCase() === pn) || null : null;
  }

  let workbenchSse = null;
  let watchedProjectKey = '';
  let vaultSse = null;
  let sseRefreshTimer = 0;
  let sseVaultTimer = 0;

  function applyLiveRepoStatus(st) {
    if (!st || typeof st !== 'object') return;
    const brEl = el('ins-branch-name');
    if (brEl && activeKind !== 'machine') {
      if (st.isGit) {
        const remote = st.remoteRepo ? ' · ' + st.remoteRepo : '';
        const ab = (st.ahead || st.behind) ? ` (↑${st.ahead || 0} ↓${st.behind || 0})` : '';
        brEl.textContent = `${st.branch || 'main'}${ab}${remote} · Trực tiếp`;
      } else {
        brEl.textContent = 'Thư mục cục bộ · Trực tiếp';
      }
    }
    if (st.isGit && activeKind !== 'machine') {
      setDiffTotals(st.added || 0, st.removed || 0);
    }
  }

  function closeRealtimeStreams() {
    if (workbenchSse) { try { workbenchSse.close(); } catch {} workbenchSse = null; }
    if (vaultSse) { try { vaultSse.close(); } catch {} vaultSse = null; }
    clearTimeout(sseRefreshTimer);
    clearTimeout(sseVaultTimer);
    watchedProjectKey = '';
  }

  function connectWorkbenchWatch(force = false) {
    if (typeof EventSource === 'undefined') return;
    const p = currentProjectPath();
    const key = normPath(p);
    if (!force && workbenchSse && key === watchedProjectKey) return;
    if (workbenchSse) { try { workbenchSse.close(); } catch {} workbenchSse = null; }
    watchedProjectKey = key;
    const q = new URLSearchParams();
    if (p) q.set('path', p);
    try {
      const es = new EventSource('/workbench/watch' + (q.toString() ? '?' + q.toString() : ''));
      workbenchSse = es;
      es.addEventListener('ready', (ev) => {
        try {
          const d = JSON.parse(ev.data || '{}');
          if (d.status) applyLiveRepoStatus(d.status);
        } catch {}
      });
      es.addEventListener('repo', (ev) => {
        if (document.hidden) return;
        try {
          const d = JSON.parse(ev.data || '{}');
          if (d.status) applyLiveRepoStatus(d.status);
        } catch {}
        if (rightTab === 'diff') loadDiff();
        else if (rightTab === 'files') loadFilesTab(filesDir);
      });
      es.addEventListener('sessions', () => {
        if (document.hidden || streaming) return;
        clearTimeout(sseRefreshTimer);
        sseRefreshTimer = setTimeout(() => {
          refreshLists().catch(() => {});
        }, 700);
      });
    } catch {}
  }

  function connectVaultWatch() {
    if (vaultSse || typeof EventSource === 'undefined') return;
    try {
      const es = new EventSource('/agy/watch');
      vaultSse = es;
      es.addEventListener('vault', () => {
        if (document.hidden) return;
        clearTimeout(sseVaultTimer);
        sseVaultTimer = setTimeout(async () => {
          try {
            const v = await window.VPUi.apiJson('/agy/slots');
            slotsVault = v;
            if (slotsVault?.summary) {
              el('ins-online-slots').textContent = `${slotsVault.summary.activeSlots} Acc trực tuyến`;
            }
            refreshComposerControls();
          } catch {}
        }, 450);
      });
    } catch {}
  }

  function setSelectedProject(p) {
    selectedProject = p && p.name ? { id: p.id, name: p.name, path: p.path } : null;
    try {
      if (selectedProject) localStorage.setItem(SELECTED_KEY, JSON.stringify(selectedProject));
      else localStorage.removeItem(SELECTED_KEY);
    } catch {}
    updateFolderLabels();
    connectWorkbenchWatch(false);
  }

  function readSavedSelected() {
    try {
      const v = JSON.parse(localStorage.getItem(SELECTED_KEY) || 'null');
      return v && v.name ? v : null;
    } catch {
      return null;
    }
  }

  // Đường dẫn dự án dùng cho các API /workbench/*
  function currentProjectPath() {
    if (activeKind === 'native' && activeSession && activeSession.projectPath) return activeSession.projectPath;
    return (selectedProject && selectedProject.path) || (wsActive && wsActive.path) || '';
  }

  function currentProjectName() {
    if (activeKind === 'native' && activeSession && activeSession.projectName) return activeSession.projectName;
    return (selectedProject && selectedProject.name) || (wsActive && wsActive.name) || '';
  }

  function updateFolderLabels() {
    const nameEl = el('composer-folder-name');
    const btn = el('btn-composer-folder');
    if (nameEl) nameEl.textContent = selectedProject ? selectedProject.name : 'Chọn thư mục';
    if (btn) {
      btn.title = selectedProject
        ? 'Thư mục cho phiên mới: ' + (selectedProject.path || selectedProject.name) + ' · bấm để đổi'
        : 'Chọn thư mục dự án cho phiên mới';
    }
    const termTitle = el('term-title');
    if (termTitle) termTitle.textContent = 'Terminal · ' + (currentProjectName() || 'chưa chọn thư mục');
  }

  function openPicker() {
    window.VPUi.openFolderPicker({
      currentPath: selectedProject?.path || wsActive?.path || '',
      addedProjects,
      activeProject: wsActive,
      onSelect: (project, res) => {
        if (res?.active) wsActive = res.active;
        if (Array.isArray(res?.addedProjects)) addedProjects = res.addedProjects;
        startDraftInProject(project);
        refreshLists();
      },
      onListChange: (list, removed) => applyListChange(list, removed),
    });
  }

  function openHub(tabId) {
    if (!window.VPUi || !window.VPUi.openStudioHub) return;
    window.VPUi.openStudioHub({
      tab: tabId,
      addedProjects,
      activeProject: selectedProject || wsActive,
      onOpenFolderPicker: openPicker,
      onSelectProject: (proj, res) => {
        if (res && Array.isArray(res.addedProjects)) addedProjects = res.addedProjects;
        if (res && res.active) wsActive = res.active;
        setSelectedProject(proj);
        hoverFrozen = false;
        loadAll();
      },
      onClose: async () => {
        try {
          const v = await window.VPUi.apiJson('/agy/slots');
          slotsVault = v;
          if (slotsVault?.summary) {
            el('ins-online-slots').textContent = `${slotsVault.summary.activeSlots} Acc trực tuyến`;
          }
          refreshComposerControls();
        } catch {}
      },
    });
  }

  function applyListChange(list, removed) {
    addedProjects = Array.isArray(list) ? list : addedProjects;
    if (removed) {
      if (wsActive && samePath(wsActive.path, removed.path)) wsActive = null;
      if (selectedProject && ((removed.path && samePath(selectedProject.path, removed.path)) || selectedProject.name === removed.name)) {
        setSelectedProject(addedProjects[0] || null);
        if (activeKind === 'none') renderEmptyWelcome();
      }
    } else if (!selectedProject && addedProjects.length > 0) {
      setSelectedProject(addedProjects[0]);
      if (activeKind === 'none') renderEmptyWelcome();
    }
    hoverFrozen = false;
    renderSidebar();
  }

  async function removeProject(proj) {
    try {
      const res = await window.VPUi.apiJson('/workspace/projects/remove', { id: proj.id || proj.path });
      applyListChange(res.addedProjects || [], proj);
    } catch (err) {
      notice(err.message);
    }
  }

  // Chuyển sang soạn phiên mới ngay trong thư mục đã chọn (tin nhắn đầu tiên sẽ tạo phiên thật ở đó)
  function startDraftInProject(project) {
    if (project) setSelectedProject(project);
    history.replaceState(null, '', '/phien.html');
    renderEmptyWelcome();
    hoverFrozen = false;
    renderSidebar();
    const input = el('chat-message-input');
    if (input) input.focus();
  }

  async function refreshLists() {
    const [chatRes, attRes] = await Promise.all([
      window.VPUi.apiJson('/chat-sessions/list?summary=1').catch(() => null),
      window.VPUi.apiJson('/attention/state').catch(() => null),
    ]);
    if (chatRes) nativeSessions = chatRes.sessions || [];
    if (attRes) machineState = attRes;
    hoverFrozen = false;
    renderSidebar();
  }

  async function ensureFullNativeSession(stub) {
    if (!stub || !stub.id) return null;
    if (Array.isArray(stub.messages)) return stub;
    try {
      const d = await window.VPUi.apiJson('/chat-sessions/detail?id=' + encodeURIComponent(stub.id));
      if (d && d.session) {
        upsertNative(d.session);
        return d.session;
      }
    } catch {}
    return stub;
  }

  function upsertNative(s) {
    if (!s || !s.id) return;
    const idx = nativeSessions.findIndex((x) => x.id === s.id);
    if (idx >= 0) nativeSessions[idx] = s;
    else nativeSessions.unshift(s);
  }

  function makeCatCanvas() {
    const c = document.createElement('canvas');
    c.className = 'msg-cat-badge';
    c.setAttribute('aria-hidden', 'true');
    if (window.VPUi?.mountMiniCatBadge) window.VPUi.mountMiniCatBadge(c);
    return c;
  }

  function fmtTime(t) {
    if (!t) return '';
    const d = new Date(typeof t === 'number' ? t : Date.parse(t));
    if (!Number.isFinite(d.getTime())) return '';
    return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  }

  // ---------- Markdown & xem trước HTML ----------
  function previewHtml(info) {
    const code = info && info.code != null ? String(info.code) : '';
    const lang = info && info.lang ? String(info.lang) : 'html';
    openArtifactPreview(code, lang);
  }

  // Tách văn bản dài có gạch đầu dòng " - " thành đoạn văn + danh sách (dùng khi chưa nạp VPMarkdown)
  function buildCleanProse(rawText) {
    const wrap = mk('div', 'ai-prose-block');
    const txt = String(rawText || '').trim();
    if (!txt) return wrap;

    const parts = txt.split(/\s+-\s+/);
    if (parts.length >= 3) {
      if (parts[0].trim()) {
        wrap.append(mk('p', 'ai-prose', parts[0].trim()));
      }
      const ul = mk('ul', 'ai-bullet-list');
      for (let i = 1; i < parts.length; i++) {
        if (parts[i].trim()) ul.append(mk('li', '', parts[i].trim()));
      }
      wrap.append(ul);
      return wrap;
    }

    for (const para of txt.split(/\n{2,}/)) {
      if (para.trim()) wrap.append(mk('p', 'ai-prose', para.trim()));
    }
    return wrap;
  }

  function renderProse(rawText) {
    const t = String(rawText || '');
    if (window.VPMarkdown && typeof window.VPMarkdown.render === 'function') {
      try {
        const node = window.VPMarkdown.render(t, { onPreviewHtml: previewHtml });
        if (node && typeof node === 'object' && node.nodeType) return node;
      } catch {}
    }
    return buildCleanProse(t);
  }

  // ---------- Dựng lượt hội thoại ----------
  function buildUserRow(text, files) {
    const row = mk('div', 'user-msg-row');
    const bubble = mk('div', 'user-bubble', text);
    if (Array.isArray(files) && files.length) {
      bubble.append(mk('div', 'user-attach-line', 'Đính kèm: ' + files.map((f) => '@' + f).join(', ')));
    }
    row.append(bubble);
    return row;
  }

  // Dựng 1 lượt phản hồi AI duy nhất (1 tiêu đề + ngăn thu gọn các bước trung gian + kết luận cuối)
  function buildAssistantTurn({ speaker, timeLabel, stepTexts = [], limitTexts = [], finalText = '', extraNodes = [] }) {
    const turn = mk('article', 'ai-turn');

    const header = mk('div', 'ai-turn-header');
    const who = mk('span', 'ai-turn-who');
    who.append(makeCatCanvas(), mk('span', '', speaker || 'Mèo Cà Vạt · Trợ lý'));
    header.append(who);
    if (timeLabel) header.append(mk('span', 'ai-turn-time', timeLabel));
    turn.append(header);

    const body = mk('div', 'ai-turn-body');

    if (stepTexts.length > 0) {
      const drawer = mk('div', 'turn-steps-drawer');
      const toggle = mk('button', 'turn-steps-toggle');
      toggle.type = 'button';
      toggle.setAttribute('aria-expanded', 'false');
      const lbl = mk('span', '', `▸ Đã thực hiện ${stepTexts.length} bước xử lý trung gian`);
      const hint = mk('span', 'mono', 'Xem chi tiết');
      hint.style.fontSize = '11.5px';
      hint.style.color = 'var(--ink-3)';
      toggle.append(lbl, hint);

      const ul = mk('ul', 'turn-steps-list');
      ul.hidden = true;
      for (const st of stepTexts) {
        ul.append(mk('li', 'turn-step-item', st));
      }

      toggle.addEventListener('click', () => {
        const open = ul.hidden;
        ul.hidden = !open;
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        lbl.textContent = `${open ? '▾' : '▸'} Đã thực hiện ${stepTexts.length} bước xử lý trung gian`;
        hint.textContent = open ? 'Thu gọn' : 'Xem chi tiết';
      });

      drawer.append(toggle, ul);
      body.append(drawer);
    }

    for (const lim of limitTexts) {
      body.append(mk('div', 'turn-limit-banner', `Giới hạn phiên: ${lim}`));
    }

    if (finalText) {
      body.append(renderProse(finalText));
    }

    for (const n of extraNodes) {
      body.append(n);
    }

    turn.append(body);
    return turn;
  }

  // Lượt AI đang chạy trực tiếp: ngăn bước xử lý + vùng văn bản cập nhật liên tục kèm con trỏ
  function buildLiveTurn(speaker) {
    const root = mk('article', 'ai-turn');
    const header = mk('div', 'ai-turn-header');
    const who = mk('span', 'ai-turn-who');
    who.append(makeCatCanvas(), mk('span', '', speaker || 'Mèo Cà Vạt · Trợ lý'));
    header.append(who, mk('span', 'ai-turn-time', fmtTime(Date.now())));
    root.append(header);

    const body = mk('div', 'ai-turn-body');
    const drawer = mk('div', 'turn-steps-drawer');
    drawer.hidden = true;
    const toggle = mk('button', 'turn-steps-toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'true');
    const lbl = mk('span', '', '▾ Đang xử lý...');
    const hint = mk('span', 'mono', 'Thu gọn');
    hint.style.fontSize = '11.5px';
    hint.style.color = 'var(--ink-3)';
    toggle.append(lbl, hint);
    const list = mk('ul', 'turn-steps-list');
    toggle.addEventListener('click', () => {
      const open = list.hidden;
      list.hidden = !open;
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      hint.textContent = open ? 'Thu gọn' : 'Xem chi tiết';
      lbl.textContent = (open ? '▾ ' : '▸ ') + lbl.textContent.slice(2);
    });
    drawer.append(toggle, list);

    const prose = mk('div', 'ai-prose-block');
    const cursor = mk('span', 'stream-cursor', '▍');
    prose.append(cursor);
    body.append(drawer, prose);
    root.append(body);

    return { root, body, drawer, lbl, list, prose, cursor, text: '', steps: 0, raf: 0 };
  }

  function isNearBottom(stream) {
    return stream.scrollHeight - stream.scrollTop - stream.clientHeight < 90;
  }

  function paintLive(live) {
    live.raf = 0;
    const stream = el('chat-stream');
    const stick = stream ? isNearBottom(stream) : false;
    const nodes = [];
    if (live.text) nodes.push(renderProse(live.text));
    nodes.push(live.cursor);
    live.prose.replaceChildren(...nodes);
    if (stream && stick) stream.scrollTop = stream.scrollHeight;
  }

  function scheduleLivePaint(live) {
    if (live.raf) return;
    live.raf = requestAnimationFrame(() => paintLive(live));
  }

  function addLiveStep(live, text) {
    const t = String(text || '').trim();
    if (!t) return;
    live.steps += 1;
    live.drawer.hidden = false;
    live.list.append(mk('li', 'turn-step-item', t));
    live.lbl.textContent = (live.list.hidden ? '▸ ' : '▾ ') + `Đang xử lý... (${live.steps} bước)`;
    const stream = el('chat-stream');
    if (stream && isNearBottom(stream)) stream.scrollTop = stream.scrollHeight;
  }

  function stepTextOf(d) {
    if (d == null) return '';
    if (typeof d === 'string') return d;
    const v = d.text ?? d.label ?? d.summary ?? d.title ?? d.message ?? d.name;
    if (v != null && v !== '') return String(v);
    if (d.tool) return String(d.tool) + (d.args ? ' ' + String(typeof d.args === 'string' ? d.args : JSON.stringify(d.args)) : '');
    return '';
  }

  function deltaTextOf(d) {
    if (d == null) return '';
    if (typeof d === 'string') return d;
    const v = d.text ?? d.delta ?? d.content ?? d.chunk ?? '';
    return typeof v === 'string' ? v : '';
  }

  function setDiffTotals(added, removed) {
    const diffEl = el('ins-diff-totals');
    if (!diffEl) return;
    diffEl.replaceChildren(
      mk('span', 'fc-plus', '+' + (Number(added) || 0)),
      document.createTextNode(' '),
      mk('span', 'fc-minus', '-' + (Number(removed) || 0))
    );
  }

  // ---------- Điều khiển soạn tin ----------
  const SLOT_GLYPHS = { antigravity: 'A', gemini: 'G', claude: '✻', codex: '◈' };

  function syncModeUi() {
    const sel = el('composer-mode-select');
    if (sel) {
      if (sel.value !== permMode) sel.value = permMode;
      window.VPUi?.enhanceSelect?.(sel, {
        variant: 'composer',
        preferUp: true,
        minWidth: 256,
        heading: 'Chế độ quyền của trợ lý',
        showTriggerTag: false,
      });
      window.VPUi?.syncSelect?.(sel);
    }
    const sw = el('ins-hitl-switch');
    if (sw) {
      const on = permMode !== 'auto';
      sw.classList.toggle('on', on);
      sw.setAttribute('aria-checked', on ? 'true' : 'false');
    }
  }

  function slotById(id) {
    return (slotsVault?.slots || []).find((s) => s.id === id) || null;
  }

  function sessionSlotId(session) {
    if (!session) return '';
    if (session.slotId && slotById(session.slotId)) return session.slotId;
    const byLabel = (slotsVault?.slots || []).find((s) => s.name === session.slotLabel);
    return byLabel ? byLabel.id : (session.slotId || '');
  }

  function composerSlotId() {
    const sel = el('composer-slot-select');
    if (sel && sel.value && slotById(sel.value)) return sel.value;
    if (activeKind === 'native' && activeSession) return sessionSlotId(activeSession);
    return draftSlotId || (slotsVault?.slots || [])[0]?.id || '';
  }

  const EFFORT_META = {
    Low: { sub: 'Fast & concise answers', dot: 'sage', tag: 'Low', tone: 'sage' },
    Medium: { sub: 'Balanced speed & depth', dot: 'neutral', tag: 'Med', tone: 'neutral' },
    High: { sub: 'Deep multi-step reasoning', dot: 'amber', tag: 'High', tone: 'amber' },
    XHigh: { sub: 'Maximum reasoning depth', dot: 'plum', tag: 'Max', tone: 'plum' },
  };

  function modelsForSlot(slot) {
    const all = Array.isArray(slotsVault?.models) ? slotsVault.models : [];
    if (!slot) return all;
    const fam = String(slot.family || '').toLowerCase();
    const provKey = fam === 'codex' ? 'codex' : (fam === 'claude' ? 'claude' : 'antigravity');
    let list = all.filter((m) => Array.isArray(m.providers) && m.providers.length
      ? m.providers.includes(provKey)
      : (provKey === 'codex' ? m.family === 'codex' : (provKey === 'claude' ? m.family === 'claude' : m.family !== 'codex')));
    if (!list.length) list = all.slice();
    if (slot.modelId && !list.some((m) => m.id === slot.modelId)) {
      list = [{ id: slot.modelId, label: slot.modelLabel || slot.modelId, effort: slot.effort || 'High', efforts: ['Low', 'Medium', 'High'], family: slot.family }, ...list];
    }
    return list;
  }

  function normalizeComposerEffort(val) {
    const s = String(val || '').trim().toLowerCase();
    if (s === 'xhigh' || s === 'max') return 'XHigh';
    if (s === 'medium' || s === 'med') return 'Medium';
    if (s === 'low' || s === 'minimal') return 'Low';
    return 'High';
  }

  function refreshComposerControls() {
    const sel = el('composer-slot-select');
    const slots = slotsVault?.slots || [];
    let activeSlot = null;

    if (sel) {
      const opts = slots.map((s) => {
        const o = mk('option', '', `${s.name}${s.authReady === false ? ' (chờ OAuth)' : ''}`);
        o.value = s.id;
        o.setAttribute('data-title', s.name || s.id);
        o.setAttribute('data-trigger', s.name || s.id);
        const subParts = [];
        if (s.modelLabel) subParts.push(s.modelLabel);
        if (s.effort) subParts.push(s.effort);
        if (s.maskedEmail) subParts.push(s.maskedEmail);
        else if (s.slotRef) subParts.push(s.slotRef);
        o.setAttribute('data-sub', subParts.join(' · '));
        o.setAttribute('data-glyph', SLOT_GLYPHS[s.family] || 'A');
        const ready = s.authReady !== false && !s.hostLoggedOut;
        const pct = Number.isFinite(Number(s.remaining5hPct)) ? Math.max(0, Math.min(100, Math.round(Number(s.remaining5hPct)))) : null;
        const tone = !ready ? 'terra' : (pct != null && pct <= 20 ? 'terra' : (pct != null && pct <= 55 ? 'amber' : 'sage'));
        o.setAttribute('data-dot', tone);
        if (!ready) {
          o.setAttribute('data-tag', 'Chờ OAuth');
          o.setAttribute('data-tag-tone', 'terra');
        } else if (s.quotaSource === 'live_cli' && pct != null) {
          o.setAttribute('data-tag', pct + '%');
          o.setAttribute('data-tag-tone', tone);
        } else if (s.planLabel) {
          o.setAttribute('data-tag', s.planLabel);
          o.setAttribute('data-tag-tone', 'sage');
        } else if (pct != null) {
          o.setAttribute('data-tag', '~' + pct + '%');
          o.setAttribute('data-tag-tone', tone);
        }
        return o;
      });
      if (!opts.length) {
        const o = mk('option', '', 'Chưa có tài khoản');
        o.value = '';
        o.setAttribute('data-dot', 'neutral');
        opts.push(o);
      }
      sel.replaceChildren(...opts);
      let want = activeKind === 'native' && activeSession ? sessionSlotId(activeSession) : (draftSlotId || '');
      if (!want || !slotById(want)) want = slots[0]?.id || '';
      sel.value = want;
      if (!(activeKind === 'native' && activeSession)) draftSlotId = want;
      sel.disabled = streaming || !slots.length;
      activeSlot = slotById(want) || slots[0] || null;
      window.VPUi?.enhanceSelect?.(sel, {
        variant: 'composer',
        preferUp: true,
        minWidth: 292,
        heading: 'Tài khoản Agent',
        showTriggerTag: false,
      });
      window.VPUi?.syncSelect?.(sel);
    } else {
      activeSlot = slotById(composerSlotId()) || slots[0] || null;
    }

    // Bộ chọn Model riêng cho tài khoản đang chọn (gọn 1 dòng, nhóm theo hãng, bỏ nhãn Effort thừa)
    const modelSel = el('composer-model-select');
    if (modelSel) {
      const list = modelsForSlot(activeSlot);
      const mOpts = list.map((m) => {
        const label = m.label || m.id;
        const o = mk('option', '', label);
        o.value = m.id;
        o.setAttribute('data-title', label);
        o.setAttribute('data-trigger', label);
        if (m.group) o.setAttribute('data-group', m.group);
        return o;
      });
      if (!mOpts.length) {
        const o = mk('option', '', 'Chưa có model');
        o.value = '';
        mOpts.push(o);
      }
      modelSel.replaceChildren(...mOpts);
      const wantModel = activeSlot?.modelId && list.some((m) => m.id === activeSlot.modelId)
        ? activeSlot.modelId
        : (list[0]?.id || '');
      modelSel.value = wantModel;
      modelSel.disabled = streaming || !activeSlot || !list.length;
      window.VPUi?.enhanceSelect?.(modelSel, {
        variant: 'composer',
        preferUp: true,
        minWidth: 232,
        heading: activeSlot ? ('Model · ' + activeSlot.name) : 'Chọn Model',
        showTriggerTag: false,
      });
      window.VPUi?.syncSelect?.(modelSel);
    }

    // Bộ chọn mức suy luận (Reasoning Effort — chỉ hiện đúng các mức model đang chọn hỗ trợ)
    const effSel = el('composer-effort-select');
    if (effSel) {
      const curModelObj = modelsForSlot(activeSlot).find((m) => m.id === (el('composer-model-select')?.value || activeSlot?.modelId));
      const allowedEffs = (Array.isArray(curModelObj?.efforts) && curModelObj.efforts.length)
        ? curModelObj.efforts.filter((x) => EFFORT_META[x])
        : ['Low', 'Medium', 'High', 'XHigh'];
      const eOpts = allowedEffs.map((lvl) => {
        const meta = EFFORT_META[lvl];
        const o = mk('option', '', lvl);
        o.value = lvl;
        o.setAttribute('data-title', lvl);
        o.setAttribute('data-sub', meta.sub);
        o.setAttribute('data-dot', meta.dot);
        o.setAttribute('data-tag', meta.tag);
        o.setAttribute('data-tag-tone', meta.tone);
        return o;
      });
      effSel.replaceChildren(...eOpts);
      const wantEff = normalizeComposerEffort(activeSlot?.effort);
      effSel.value = allowedEffs.includes(wantEff) ? wantEff : (allowedEffs.includes('High') ? 'High' : allowedEffs[allowedEffs.length - 1]);
      effSel.disabled = streaming || !activeSlot;
      window.VPUi?.enhanceSelect?.(effSel, {
        variant: 'composer',
        preferUp: true,
        minWidth: 224,
        heading: 'Reasoning Effort',
        showTriggerTag: false,
      });
      window.VPUi?.syncSelect?.(effSel);
    }

    // Vòng tròn hạn mức kiểu Claude (rê chuột hiện thanh 5h + Tuần)
    const qBtn = el('btn-composer-quota');
    if (qBtn && window.VPUi?.bindQuotaRing) {
      const ring = window.VPUi.bindQuotaRing(qBtn, () => slotById(composerSlotId()));
      if (ring) ring.update(activeSlot);
    }

    syncModeUi();
  }

  function updateHeaderActions() {
    const native = activeKind === 'native' && !!activeSession;
    for (const id of ['btn-rename-session', 'btn-export-session', 'btn-delete-session']) {
      const b = el(id);
      if (b) b.hidden = !native;
    }
    const del = el('btn-delete-session');
    if (del) {
      del.classList.remove('is-danger-armed');
      del.textContent = 'Xóa phiên';
    }
  }

  function setSendMode(isStop) {
    const btn = el('btn-send-chat');
    if (!btn) return;
    btn.classList.toggle('btn-stop-stream', isStop);
    btn.setAttribute('aria-label', isStop ? 'Dừng phiên đang chạy' : 'Gửi tin nhắn');
    const ico = btn.querySelector('.send-ico');
    const lbl = btn.querySelector('.stop-lbl');
    if (ico) ico.hidden = isStop;
    if (lbl) lbl.hidden = !isStop;
  }

  // ---------- Chip tệp đính kèm ----------
  function renderChips() {
    const wrap = el('composer-file-chips');
    if (!wrap) return;
    wrap.hidden = attachments.length === 0;
    wrap.replaceChildren(...attachments.map((rel) => {
      const chip = mk('span', 'file-chip');
      chip.title = rel;
      const x = mk('button', 'file-chip-x', '×');
      x.type = 'button';
      x.setAttribute('aria-label', 'Gỡ tệp đính kèm ' + rel);
      x.addEventListener('click', () => detachFile(rel));
      chip.append(mk('span', '', '@' + rel), x);
      return chip;
    }));
  }

  function attachFile(rel) {
    const r = String(rel || '').trim();
    if (!r) return false;
    if (attachments.includes(r)) return false;
    attachments.push(r);
    renderChips();
    return true;
  }

  function detachFile(rel) {
    attachments = attachments.filter((x) => x !== rel);
    renderChips();
  }

  // ---------- Cây tệp dự án (dùng cho hộp chọn @tệp và tab Tệp) ----------
  function normEntry(e, dir, projPath) {
    const t = String(e.type || '').toLowerCase();
    const isDir = e.isDir === true || t === 'dir' || t === 'directory' || t === 'folder';
    const name = String(e.name || '');
    let rel = String(e.path || '').replace(/\\/g, '/');
    if (!rel) rel = dir ? dir + '/' + name : name;
    const root = normPath(projPath);
    if (root && rel.toLowerCase().startsWith(root + '/')) rel = rel.slice(root.length + 1);
    return { name: name || rel.split('/').pop(), rel, isDir, bytes: Number(e.bytes) || 0 };
  }

  async function fetchTree(dir) {
    const p = currentProjectPath() || currentProjectName();
    const sid = activeKind === 'native' && activeSessionId ? activeSessionId : '';
    if (!p && !sid) throw new Error('Chưa chọn thư mục dự án.');
    const q = new URLSearchParams();
    if (p) q.set('path', p);
    if (sid) q.set('sessionId', sid);
    if (dir) q.set('dir', dir);
    const d = await window.VPUi.apiJson('/workbench/tree?' + q.toString());
    const entries = (d.entries || []).map((e) => normEntry(e, dir, p)).filter((e) => e.name);
    entries.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name, 'vi') : a.isDir ? -1 : 1));
    return entries;
  }

  function parentDir(dir) {
    const parts = String(dir || '').split('/').filter(Boolean);
    parts.pop();
    return parts.join('/');
  }

  async function openFileViewer(rel) {
    const p = currentProjectPath() || currentProjectName();
    const sid = activeKind === 'native' && activeSessionId ? activeSessionId : '';
    if (!p && !sid) return;
    const backdrop = mk('div', 'file-view-backdrop');
    const modal = mk('div', 'file-view-modal');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-label', 'Xem tệp ' + rel);
    const head = mk('div', 'file-view-head');
    const acts = mk('span', '');
    acts.style.display = 'inline-flex';
    acts.style.gap = '6px';
    const attachBtn = mk('button', 'btn-subtle', '@ Đính kèm');
    attachBtn.type = 'button';
    attachBtn.style.height = '24px';
    attachBtn.style.padding = '0 8px';
    const closeBtn = mk('button', 'btn-subtle', 'Đóng');
    closeBtn.type = 'button';
    closeBtn.style.height = '24px';
    closeBtn.style.padding = '0 8px';
    acts.append(attachBtn, closeBtn);
    head.append(mk('span', '', rel), acts);
    const pre = mk('pre', 'file-view-pre', 'Đang tải...');
    modal.append(head, pre);
    backdrop.append(modal);

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
    };
    document.addEventListener('keydown', onKey, true);
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
    closeBtn.addEventListener('click', close);
    attachBtn.addEventListener('click', () => {
      attachFile(rel);
      close();
      const input = el('chat-message-input');
      if (input) input.focus();
    });
    document.body.append(backdrop);

    try {
      const q = new URLSearchParams({ file: rel });
      if (p) q.set('path', p);
      if (sid) q.set('sessionId', sid);
      const d = await window.VPUi.apiJson('/workbench/file?' + q.toString());
      let text = String(d.content ?? d.text ?? '');
      if (text.length > FILE_VIEW_MAX_CHARS) text = text.slice(0, FILE_VIEW_MAX_CHARS) + '\n… (đã cắt bớt, tệp quá dài)';
      pre.textContent = text || '(Tệp trống)';
    } catch (err) {
      pre.textContent = err.message;
    }
  }

  // ----- Hộp chọn tệp đính kèm nổi trên ô nhập -----
  function closeFilePicker() {
    const box = el('file-picker');
    if (box) box.hidden = true;
    pickState = null;
  }

  function paintPickList() {
    if (!pickState || !pickState.ui) return;
    const { ui } = pickState;
    const q = window.VPUi.normSearch(ui.filter.value);
    const rows = pickState.entries
      .filter((e) => !q || window.VPUi.normSearch(e.name).includes(q))
      .map((e) => {
        const row = mk('button', 'slash-item');
        row.type = 'button';
        const mark = e.isDir ? '▸' : (attachments.includes(e.rel) ? '✓' : '·');
        row.append(mk('span', 'slash-name', mark), mk('span', 'slash-desc', e.name));
        if (!e.isDir) row.append(mk('span', 'slash-hint', fmtBytes(e.bytes)));
        row.addEventListener('mousedown', (ev) => ev.preventDefault());
        row.addEventListener('click', () => {
          if (e.isDir) {
            loadPick(e.rel);
            return;
          }
          if (!attachFile(e.rel)) detachFile(e.rel);
          paintPickList();
        });
        return row;
      });
    ui.list.replaceChildren(...(rows.length ? rows : [mk('div', 'cl-tree-empty', 'Không có tệp khớp.')]));
  }

  async function loadPick(dir) {
    if (!pickState) return;
    pickState.dir = dir || '';
    pickState.ui.path.textContent = '/' + pickState.dir;
    pickState.ui.up.disabled = !pickState.dir;
    pickState.ui.list.replaceChildren(mk('div', 'cl-tree-empty', 'Đang tải danh sách tệp...'));
    try {
      pickState.entries = await fetchTree(pickState.dir);
      paintPickList();
    } catch (err) {
      if (!pickState) return;
      pickState.entries = [];
      pickState.ui.list.replaceChildren(mk('div', 'cl-tree-empty', err.message));
    }
  }

  function openFilePicker() {
    const box = el('file-picker');
    if (!box) return;
    hideSlash();
    if (!currentProjectPath()) {
      box.hidden = false;
      box.replaceChildren(mk('div', 'cl-tree-empty', 'Hãy chọn thư mục dự án trước khi đính kèm tệp.'));
      pickState = null;
      return;
    }
    const bar = mk('div', 'fp-bar');
    const up = mk('button', 'btn-subtle', '← Lên');
    up.type = 'button';
    up.style.height = '26px';
    up.style.padding = '0 8px';
    const path = mk('span', 'fp-path', '/');
    const filter = mk('input', 'fp-filter');
    filter.type = 'search';
    filter.placeholder = 'Lọc tệp...';
    filter.setAttribute('aria-label', 'Lọc tệp');
    const close = mk('button', 'cl-icon-btn', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Đóng danh sách tệp');
    bar.append(up, path, filter, close);
    const list = mk('div', '');
    box.replaceChildren(bar, list);
    box.hidden = false;
    pickState = { dir: '', entries: [], ui: { up, path, filter, list } };
    up.addEventListener('click', () => loadPick(parentDir(pickState ? pickState.dir : '')));
    close.addEventListener('click', closeFilePicker);
    filter.addEventListener('input', paintPickList);
    filter.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeFilePicker();
        const input = el('chat-message-input');
        if (input) input.focus();
      }
    });
    loadPick('');
    filter.focus();
  }

  // ---------- Cột phải: 3 tab ----------
  function setRightTab(tab) {
    rightTab = tab;
    for (const t of ['env', 'files', 'diff']) {
      const btn = el('ins-tab-' + t);
      const pane = el('ins-pane-' + t);
      if (btn) {
        btn.classList.toggle('active', t === tab);
        btn.setAttribute('aria-selected', t === tab ? 'true' : 'false');
      }
      if (pane) pane.hidden = t !== tab;
    }
    if (tab === 'files') loadFilesTab(filesDir);
    if (tab === 'diff') loadDiff();
  }

  function buildRightPanes() {
    const filesPane = el('ins-pane-files');
    if (filesPane) {
      const bar = mk('div', 'ins-bar');
      const up = mk('button', 'btn-subtle', '← Lên');
      up.type = 'button';
      up.style.height = '26px';
      up.style.padding = '0 8px';
      const path = mk('span', 'fp-path', '/');
      const refresh = mk('button', 'btn-subtle', 'Làm mới');
      refresh.type = 'button';
      refresh.style.height = '26px';
      refresh.style.padding = '0 8px';
      bar.append(up, path, refresh);
      const body = mk('div', '');
      filesPane.replaceChildren(bar, body);
      filesUi = { up, path, body };
      up.addEventListener('click', () => loadFilesTab(parentDir(filesDir)));
      refresh.addEventListener('click', () => loadFilesTab(filesDir));
    }

    const diffPane = el('ins-pane-diff');
    if (diffPane) {
      const bar = mk('div', 'ins-bar');
      const branch = mk('span', 'tag neutral mono', 'main');
      const refresh = mk('button', 'btn-subtle', 'Làm mới');
      refresh.type = 'button';
      refresh.style.height = '26px';
      refresh.style.padding = '0 8px';
      bar.append(branch, refresh);
      const body = mk('div', '');
      body.style.display = 'flex';
      body.style.flexDirection = 'column';
      body.style.gap = '8px';
      diffPane.replaceChildren(bar, body);
      diffUi = { branch, body };
      refresh.addEventListener('click', () => loadDiff());
    }
  }

  async function loadFilesTab(dir) {
    if (!filesUi) return;
    filesDir = dir || '';
    filesUi.path.textContent = '/' + filesDir;
    filesUi.up.disabled = !filesDir;
    filesUi.body.replaceChildren(mk('div', 'cl-tree-empty', 'Đang tải danh sách tệp...'));
    try {
      const entries = await fetchTree(filesDir);
      const rows = entries.map((e) => {
        const row = mk('div', 'tree-row');
        const main = mk('button', 'tree-row-main');
        main.type = 'button';
        main.title = e.rel;
        main.append(mk('span', 'mono', e.isDir ? '▸' : '·'), mk('span', 'tr-name', e.name));
        if (!e.isDir) main.append(mk('span', 'tr-size', fmtBytes(e.bytes)));
        main.addEventListener('click', () => {
          if (e.isDir) loadFilesTab(e.rel);
          else openFileViewer(e.rel);
        });
        row.append(main);
        if (!e.isDir) {
          const at = mk('button', 'tree-row-act', '@');
          at.type = 'button';
          at.title = 'Đính kèm @' + e.rel + ' vào ô chat';
          at.setAttribute('aria-label', 'Đính kèm tệp ' + e.rel);
          at.addEventListener('click', () => {
            attachFile(e.rel);
            const input = el('chat-message-input');
            if (input) input.focus();
          });
          row.append(at);
        }
        return row;
      });
      filesUi.body.replaceChildren(...(rows.length ? rows : [mk('div', 'cl-tree-empty', 'Thư mục trống.')]));
    } catch (err) {
      filesUi.body.replaceChildren(mk('div', 'cl-tree-empty', err.message));
    }
  }

  function buildDiffPre(diffText) {
    const pre = mk('div', 'diff-pre');
    pre.setAttribute('role', 'region');
    pre.setAttribute('aria-label', 'Nội dung thay đổi');
    const lines = String(diffText || '').split('\n');
    const nodes = [];
    const max = Math.min(lines.length, DIFF_MAX_LINES);
    for (let i = 0; i < max; i++) {
      const ln = lines[i];
      let cls = '';
      if (ln.startsWith('@@')) cls = 'diff-line-hunk';
      else if (ln.startsWith('+') && !ln.startsWith('+++')) cls = 'diff-line-add';
      else if (ln.startsWith('-') && !ln.startsWith('---')) cls = 'diff-line-del';
      nodes.push(mk('div', cls, ln === '' ? ' ' : ln));
    }
    if (lines.length > max) nodes.push(mk('div', 'diff-line-hunk', `… còn ${lines.length - max} dòng chưa hiển thị`));
    pre.replaceChildren(...nodes);
    return pre;
  }

  async function loadDiff() {
    if (!diffUi) return;
    const p = currentProjectPath() || currentProjectName();
    const sid = activeKind === 'native' && activeSessionId ? activeSessionId : '';
    if (!p && !sid) {
      diffUi.body.replaceChildren(mk('div', 'cl-tree-empty', 'Chưa chọn thư mục dự án.'));
      return;
    }
    diffUi.body.replaceChildren(mk('div', 'cl-tree-empty', 'Đang đọc thay đổi Git...'));
    try {
      const q = new URLSearchParams();
      if (p) q.set('path', p);
      if (sid) q.set('sessionId', sid);
      const d = await window.VPUi.apiJson('/workbench/diff?' + q.toString());
      const files = Array.isArray(d.files) ? d.files : [];
      if (d.branch) diffUi.branch.textContent = d.branch;
      let added = 0;
      let removed = 0;
      const cards = files.map((f) => {
        added += Number(f.added) || 0;
        removed += Number(f.removed) || 0;
        const card = mk('div', 'diff-file-card');
        card.title = (f.status ? f.status + ' · ' : '') + f.path;
        const counts = mk('span', '');
        counts.append(mk('span', 'fc-plus', '+' + (Number(f.added) || 0)), mk('span', 'fc-minus', '-' + (Number(f.removed) || 0)));
        card.append(mk('span', 'df-path', (f.status ? f.status + ' ' : '') + f.path), counts);
        return card;
      });
      setDiffTotals(added, removed);
      const nodes = [];
      if (!cards.length) nodes.push(mk('div', 'cl-tree-empty', 'Không có thay đổi chưa commit.'));
      else nodes.push(...cards);
      if (d.diffText) nodes.push(buildDiffPre(d.diffText));
      diffUi.body.replaceChildren(...nodes);
    } catch (err) {
      diffUi.body.replaceChildren(mk('div', 'cl-tree-empty', err.message));
    }
  }

  // ---------- Trình duyệt tích hợp ----------
  function ensureBrowser() {
    if (browserCtrl) return browserCtrl;
    const host = el('browser-pane-host');
    if (!host) return null;
    if (window.VPBrowser && typeof window.VPBrowser.mount === 'function') {
      try {
        browserCtrl = window.VPBrowser.mount(host, { onClose: () => setBrowserOpen(false) }) || null;
      } catch (err) {
        browserCtrl = null;
        host.replaceChildren(mk('div', 'cl-tree-empty', 'Không dựng được Trình duyệt tích hợp: ' + err.message));
      }
    } else {
      host.replaceChildren(mk('div', 'cl-tree-empty', 'Trình duyệt tích hợp chưa sẵn sàng. Hãy tải lại trang.'));
    }
    return browserCtrl;
  }

  function setBrowserOpen(on) {
    browserOpen = !!on;
    const wb = document.querySelector('.chat-workbench');
    const host = el('browser-pane-host');
    if (wb) wb.classList.toggle('with-browser', browserOpen);
    if (host) host.hidden = !browserOpen;
    const btn = el('btn-toggle-browser');
    if (btn) btn.setAttribute('aria-pressed', browserOpen ? 'true' : 'false');
    const pill = el('pill-browser');
    if (pill) pill.classList.toggle('on', browserOpen);
    if (browserOpen) ensureBrowser();
  }

  // Bản xem trước hiện tại (để nút "Lưu vào Thư viện" biết lưu gì)
  let lastArtifact = null;

  function ensureArtifactSaveBar() {
    let bar = el('artifact-save-bar');
    if (bar) return bar;
    const host = el('browser-pane-host');
    if (!host) return null;
    bar = document.createElement('div');
    bar.id = 'artifact-save-bar';
    bar.className = 'artifact-save-bar';
    bar.hidden = true;
    const btn = document.createElement('button');
    btn.id = 'btn-save-artifact';
    btn.type = 'button';
    btn.className = 'btn-subtle';
    btn.textContent = 'Lưu vào Thư viện';
    btn.title = 'Lưu bản xem trước này vào Thư viện để mở lại sau';
    btn.addEventListener('click', saveArtifactToLibrary);
    bar.appendChild(btn);
    host.appendChild(bar);
    return bar;
  }

  async function saveArtifactToLibrary() {
    const art = lastArtifact;
    if (!art || !art.html) {
      notice('Chưa có bản xem trước nào để lưu.');
      return;
    }
    const hub = window.VPSidebarHub;
    try {
      if (hub && typeof hub.saveArtifact === 'function') {
        await hub.saveArtifact({ html: art.html, title: art.title, kind: art.kind }, sidebarHubCtx());
      } else {
        await window.VPUi.apiJson('/library/save', {
          type: 'artifact',
          kind: art.kind || 'html',
          title: art.title,
          html: art.html,
          projectPath: currentProjectPath(),
        });
      }
      notice('Đã lưu vào Thư viện: ' + art.title);
    } catch (err) {
      notice('Không lưu được vào Thư viện: ' + (err && err.message ? err.message : 'lỗi không rõ'));
    }
  }

  function openArtifactPreview(code, lang, customTitle) {
    setBrowserOpen(true);
    const kind = String(lang || 'html').toLowerCase();
    const title = customTitle ? String(customTitle) : 'Xem trước ' + kind.toUpperCase();
    lastArtifact = { html: code, title, kind };
    const ctrl = ensureBrowser();
    if (ctrl && typeof ctrl.openArtifact === 'function') {
      ctrl.openArtifact({ html: code, title, kind });
    }
    const bar = ensureArtifactSaveBar();
    if (bar) bar.hidden = false;
  }

  function openInBrowser(url) {
    const bar = el('artifact-save-bar');
    if (bar) bar.hidden = true;
    setBrowserOpen(true);
    const ctrl = ensureBrowser();
    if (ctrl && typeof ctrl.openUrl === 'function') ctrl.openUrl(url);
    else window.open(url, '_blank', 'noopener');
  }

  async function openBrowserAuto() {
    setBrowserOpen(true);
    const ctrl = ensureBrowser();
    if (ctrl && typeof ctrl.refreshPorts === 'function') {
      try { await ctrl.refreshPorts(); } catch {}
    }
    try {
      const d = await window.VPUi.apiJson('/browser/ports');
      const first = (d.ports || [])[0];
      if (first && first.url && ctrl && typeof ctrl.openUrl === 'function') ctrl.openUrl(first.url);
    } catch {}
  }

  // ---------- Terminal dự án ----------
  function paintTerm() {
    termPaintQueued = false;
    const out = el('term-out');
    if (!out) return;
    const stick = out.scrollHeight - out.scrollTop - out.clientHeight < 40;
    out.textContent = termBuf;
    if (stick) out.scrollTop = out.scrollHeight;
  }

  function appendTerm(text) {
    const t = String(text == null ? '' : text).replace(ANSI_RE, '').replace(/\r(?!\n)/g, '');
    if (!t) return;
    termBuf += t;
    if (termBuf.length > TERM_MAX_CHARS) termBuf = termBuf.slice(termBuf.length - TERM_MAX_CHARS);
    const m = LOCAL_URL_RE.exec(t) || LOCAL_URL_RE.exec(termBuf.slice(-400));
    if (m) {
      termUrl = m[0].replace(/\/\/(?:0\.0\.0\.0|\[::1?\])/, '//localhost').replace(/[.,;]+$/, '');
      const b = el('term-open-browser');
      if (b) {
        b.hidden = false;
        b.title = termUrl;
      }
    }
    if (!termPaintQueued) {
      termPaintQueued = true;
      requestAnimationFrame(paintTerm);
    }
  }

  function setTermBusy(on) {
    termBusy = on;
    const stop = el('term-stop');
    if (stop) stop.hidden = !on;
    const run = el('term-run');
    if (run) run.disabled = on;
    const input = el('term-input');
    if (input) input.disabled = on;
    for (const b of document.querySelectorAll('.term-quick')) b.disabled = on;
    if (!on && input && terminalOpen) input.focus();
  }

  function setTerminalOpen(on) {
    terminalOpen = !!on;
    const drawer = el('terminal-drawer');
    if (drawer) drawer.hidden = !terminalOpen;
    const btn = el('btn-toggle-terminal');
    if (btn) btn.setAttribute('aria-pressed', terminalOpen ? 'true' : 'false');
    updateFolderLabels();
    if (terminalOpen) {
      const input = el('term-input');
      if (input && !input.disabled) input.focus();
    }
  }

  function handleTermEvent(ev, d) {
    if (d && typeof d === 'object') {
      if (d.runId) termRunId = d.runId;
      if (d.exitCode !== undefined && d.exitCode !== null) {
        appendTerm(`\n[kết thúc, mã thoát ${d.exitCode}]\n`);
        return;
      }
      if (ev === 'exit' || ev === 'done' || ev === 'end') {
        appendTerm('\n[kết thúc]\n');
        return;
      }
      if (ev === 'error') {
        appendTerm('\nLỗi: ' + String(d.error || d.message || 'không rõ') + '\n');
        return;
      }
      const v = d.output ?? d.text ?? d.chunk ?? d.data ?? '';
      if (typeof v === 'string') appendTerm(v);
      return;
    }
    if (typeof d === 'string') appendTerm(d);
  }

  async function runTerminal(command) {
    const cmd = String(command || '').trim();
    if (!cmd || termBusy) return;
    const p = currentProjectPath() || currentProjectName();
    const sid = activeKind === 'native' && activeSessionId ? activeSessionId : '';
    if (!p && !sid) {
      appendTerm('Chưa chọn thư mục dự án. Hãy chọn thư mục trước khi chạy lệnh.\n');
      return;
    }
    appendTerm('$ ' + cmd + '\n');
    setTermBusy(true);
    termRunId = null;
    termCtl = new AbortController();
    try {
      const res = await fetch('/workbench/terminal/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json' },
        body: JSON.stringify({ path: p || undefined, sessionId: sid || undefined, command: cmd }),
        signal: termCtl.signal,
      });
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('text/event-stream') && res.body) {
        await readSse(res, handleTermEvent);
      } else {
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d.ok === false) {
          appendTerm('Lỗi: ' + String(d.error || ('HTTP ' + res.status)) + '\n');
        }
        if (d.runId) termRunId = d.runId;
        if (d.output) appendTerm(String(d.output).endsWith('\n') ? d.output : d.output + '\n');
        if (d.exitCode !== undefined && d.exitCode !== null) appendTerm(`[kết thúc, mã thoát ${d.exitCode}]\n`);
      }
    } catch (err) {
      if (err && err.name === 'AbortError') appendTerm('\n[đã dừng]\n');
      else appendTerm('Lỗi: ' + (err && err.message ? err.message : err) + '\n');
    } finally {
      termCtl = null;
      termRunId = null;
      setTermBusy(false);
    }
  }

  async function stopTerminal() {
    if (!termBusy) return;
    const ctl = termCtl;
    if (termRunId) {
      try {
        await window.VPUi.apiJson('/workbench/terminal/stop', { runId: termRunId });
      } catch (err) {
        appendTerm('Không dừng được qua máy chủ: ' + err.message + '\n');
      }
      setTimeout(() => { if (termBusy && ctl && termCtl === ctl) ctl.abort(); }, 1500);
    } else if (ctl) {
      ctl.abort();
    }
  }

  // ---------- Đọc luồng SSE ----------
  function parseSseBlock(block, onEvent) {
    let name = 'message';
    const dataLines = [];
    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      const idx = line.indexOf(':');
      const field = idx < 0 ? line : line.slice(0, idx);
      let value = idx < 0 ? '' : line.slice(idx + 1);
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'event') name = value || 'message';
      else if (field === 'data') dataLines.push(value);
    }
    if (!dataLines.length) return;
    const raw = dataLines.join('\n');
    let data;
    try { data = JSON.parse(raw); } catch { data = raw; }
    onEvent(name, data);
  }

  async function readSse(res, onEvent) {
    const reader = res.body.getReader();
    const dec = new TextDecoder('utf-8');
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      buf = buf.replace(/\r\n/g, '\n');
      let idx = buf.indexOf('\n\n');
      while (idx >= 0) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        parseSseBlock(block, onEvent);
        idx = buf.indexOf('\n\n');
      }
    }
    buf += dec.decode();
    if (buf.trim()) parseSseBlock(buf.replace(/\r\n/g, '\n'), onEvent);
  }

  // ---------- Hiển thị phiên ----------
  function renderEmptyWelcome() {
    activeKind = 'none';
    activeSessionId = null;
    activeSession = null;
    activeMachineRef = null;
    el('btn-open-native').hidden = true;
    el('chat-session-title').textContent = 'Chưa chọn phiên hội thoại';
    el('chat-session-id').textContent = 'Sẵn sàng';

    const firstSlot = (slotsVault?.slots || [])[0] || null;
    el('chat-foot-acc').textContent = firstSlot
      ? `${firstSlot.name} · Gõ tin nhắn bên dưới để tạo phiên UUID thật`
      : 'Chưa gắn tài khoản OAuth trong Kho Antigravity';
    el('chat-foot-model').textContent = firstSlot
      ? `${firstSlot.modelLabel} · ${firstSlot.effort}`
      : 'Chưa chọn Model';

    el('ins-slot-name').textContent = firstSlot ? firstSlot.name : 'Chưa gắn tài khoản';
    const pctTag = el('ins-slot-pct');
    pctTag.className = firstSlot?.authReady ? 'tag sage' : 'tag neutral';
    pctTag.textContent = firstSlot ? (firstSlot.planLabel || (firstSlot.authReady ? 'Hoạt động' : 'Chờ OAuth')) : '—';
    el('ins-project-name').textContent = selectedProject?.name || 'Chọn thư mục dự án...';
    el('ins-branch-name').textContent = 'main';
    el('ins-ctx-pct').textContent = '0%';
    el('ins-ctx-bar').style.width = '0%';
    el('ins-outputs-list').replaceChildren(mk('div', 'ins-row', 'Chưa có tệp sửa đổi'));
    el('ins-merge-btn').hidden = false;
    setDiffTotals(0, 0);
    if (selectedProject) {
      el('chat-session-title').textContent = 'Phiên mới trong ' + selectedProject.name;
    }
    updateFolderLabels();

    let welcome;
    if (!firstSlot) {
      welcome = 'Kho Antigravity hiện đang trống. Hãy mở mục "Kho Antigravity" và bấm "Quét CLI trên máy" để kết nối các tài khoản đang hoạt động.';
    } else if (selectedProject) {
      welcome = `Đang soạn phiên mới trong thư mục "${selectedProject.name}". Gõ yêu cầu bên dưới để tạo phiên thật ngay trong thư mục này, hoặc bấm nút thư mục dưới ô soạn tin để nhảy sang thư mục khác trên máy.`;
    } else {
      welcome = 'Chưa chọn thư mục dự án. Bấm nút "Chọn thư mục" dưới ô soạn tin (hoặc "+ Chọn thư mục dự án trên máy" ở cột trái) để chọn bất kỳ thư mục nào trên máy, rồi gõ yêu cầu để mở phiên mới.';
    }

    const stream = el('chat-stream');
    stream.replaceChildren(
      buildAssistantTurn({
        speaker: 'Mèo Cà Vạt · Điều phối viên',
        finalText: welcome,
      })
    );
    updateHeaderActions();
    refreshComposerControls();
    refreshRightPane();
  }

  // Cập nhật tiêu đề, chân trang và cột Môi trường theo phiên native (không đụng vào luồng chat)
  function applyNativeMeta(session) {
    activeKind = 'native';
    activeSessionId = session.id;
    activeSession = session;
    el('btn-open-native').hidden = true;
    el('ins-merge-btn').hidden = false;

    const titleEl = el('chat-session-title');
    if (!titleEl.querySelector('input')) titleEl.textContent = session.title;
    el('chat-session-id').textContent = 'ID: ' + String(session.id).slice(0, 13);
    el('chat-foot-acc').textContent =
      `${session.slotLabel} · ${session.useWorktree ? 'Worktree cô lập' : 'Nhánh trực tiếp'}`;
    el('chat-foot-model').textContent = `${session.modelLabel} · ${session.effort}`;

    el('ins-slot-name').textContent = session.slotLabel;
    const pctTag = el('ins-slot-pct');
    pctTag.className = 'tag sage';
    pctTag.textContent = session.quotaKnown ? `${session.remaining5hPct}%` : 'OAuth';
    el('ins-project-name').textContent = session.projectName;
    const sessProj = findProject(session.projectName, session.projectPath);
    if (sessProj) setSelectedProject(sessProj);
    else updateFolderLabels();
    el('ins-branch-name').textContent = session.branch;
    el('ins-ctx-pct').textContent = session.contextPct + '%';
    el('ins-ctx-bar').style.width = session.contextPct + '%';

    const outWrap = el('ins-outputs-list');
    const outs = (session.outputs || []).map((f) => mk('div', 'ins-row mono', f));
    outWrap.replaceChildren(...(outs.length ? outs : [mk('div', 'ins-row', 'Chưa có tệp sửa đổi')]));

    const ds = session.diffSummary || { added: 0, removed: 0, files: [] };
    setDiffTotals(ds.added, ds.removed);

    if (PERM_MODES.includes(session.mode)) setPermMode(session.mode);
    updateHeaderActions();
    refreshComposerControls();
  }

  function refreshRightPane() {
    if (rightTab === 'files') loadFilesTab(filesDir);
    else if (rightTab === 'diff') loadDiff();
  }

  function renderNativeSession(session) {
    applyNativeMeta(session);

    const stream = el('chat-stream');
    const nodes = [];

    if (!session.messages || !session.messages.length) {
      nodes.push(
        buildAssistantTurn({
          speaker: session.modelLabel,
          timeLabel: fmtTime(session.createdAt),
          finalText: `Phiên thật ${session.shortId} đã sẵn sàng trên ${session.slotLabel}. Gõ yêu cầu bên dưới, gõ / để xem lệnh nhanh hoặc /council để huy động Hội đồng Đàn Ong.`,
        })
      );
    }

    for (const msg of session.messages || []) {
      if (msg.role === 'user') {
        nodes.push(buildUserRow(msg.text, Array.isArray(msg.attachments) ? msg.attachments : []));
      } else {
        const extras = [];
        if (msg.disclosure) {
          extras.push(mk('div', 'ai-disclosure', msg.disclosure));
        }

        if (msg.quotaAlert) {
          const qa = msg.quotaAlert;
          const card = mk('article', 'limit-card rb-spotlight');
          card.append(
            mk('div', 'lim-title', `${qa.exhaustedName} đã đạt giới hạn 5 giờ`),
            mk('p', 'lim-desc', `Hạn mức của ${qa.maskedEmail} đặt lại sau ${qa.resetIn}. Phiên ${session.shortId} sẵn sàng chuyển tiếp tức thì sang ${qa.suggestedName} giữ nguyên ngữ cảnh.`)
          );
          const foot = mk('div', 'lim-foot');
          const switchBtn = mk('button', 'btn-primary', `Chuyển sang ${qa.suggestedName}`);
          switchBtn.type = 'button';
          switchBtn.addEventListener('click', async () => {
            const res = await window.VPUi.apiJson('/chat-sessions/switch-slot', {
              id: session.id,
              targetSlotId: qa.suggestedSlotId,
            });
            upsertNative(res.session);
            renderNativeSession(res.session);
            loadAll();
          });
          foot.append(mk('span', 'mono', 'Giữ nguyên nhánh ' + session.branch), switchBtn);
          card.append(foot);
          extras.push(card);
        }

        if (msg.diffCard && Array.isArray(msg.diffCard.files) && msg.diffCard.files.length) {
          const fc = mk('article', 'files-card rb-spotlight');
          const fhead = mk('div', 'fc-head');
          fhead.append(mk('span', '', `Đã thay đổi ${msg.diffCard.files.length} tệp`), mk('span', 'mono', session.branch));
          fc.append(fhead);
          for (const f of msg.diffCard.files) {
            const r = mk('div', 'fc-row');
            const counts = mk('span', '');
            counts.append(mk('span', 'fc-plus', '+' + f.added), mk('span', 'fc-minus', '-' + f.removed));
            r.append(mk('span', '', f.path), counts);
            fc.append(r);
          }
          const ffoot = mk('div', 'fc-foot');
          const totals = mk('span', 'mono');
          totals.append(mk('span', 'fc-plus', '+' + msg.diffCard.added), mk('span', 'fc-minus', '-' + msg.diffCard.removed));
          ffoot.append(mk('span', '', 'Tổng thay đổi trong phiên'), totals);
          fc.append(ffoot);
          extras.push(fc);
        }

        if (Array.isArray(msg.checklist) && msg.checklist.length) {
          const sc = mk('article', 'steps-card rb-spotlight');
          for (const st of msg.checklist) {
            const sr = mk('div', st.status === 'active' ? 'step-row active' : 'step-row');
            const ico = mk('span', 'step-ico ' + st.status, st.status === 'done' ? '✓' : st.status === 'active' ? '⋯' : '');
            sr.append(ico, mk('span', '', st.text));
            sc.append(sr);
          }
          extras.push(sc);
        }

        const stepTexts = Array.isArray(msg.steps)
          ? msg.steps.map((s) => stepTextOf(s)).filter(Boolean)
          : [];

        nodes.push(
          buildAssistantTurn({
            speaker: session.modelLabel,
            timeLabel: fmtTime(msg.at),
            stepTexts,
            finalText: msg.text,
            extraNodes: extras,
          })
        );
      }
    }

    stream.replaceChildren(...nodes);
    stream.scrollTop = stream.scrollHeight;
    refreshRightPane();
  }

  // Gom các dòng sự kiện liên tiếp từ nhật ký CLI thành từng lượt đối thoại gọn sạch (không lặp đầu mèo)
  function groupCliEventsToTurns(events, platformLabel) {
    const nodes = [];
    let aiBucket = [];

    const flushAi = () => {
      if (!aiBucket.length) return;
      const limitTexts = [];
      const normalTexts = [];
      for (const item of aiBucket) {
        const t = String(item.text || '').trim();
        if (!t) continue;
        if (LIMIT_LINE_RE.test(t)) limitTexts.push(t);
        else normalTexts.push(t);
      }
      const lastAt = aiBucket[aiBucket.length - 1]?.t;
      const finalText = normalTexts.length > 0 ? normalTexts[normalTexts.length - 1] : '';
      const stepTexts = normalTexts.length > 1 ? normalTexts.slice(0, -1) : [];

      if (finalText || limitTexts.length || stepTexts.length) {
        nodes.push(
          buildAssistantTurn({
            speaker: platformLabel,
            timeLabel: fmtTime(lastAt),
            stepTexts,
            limitTexts,
            finalText,
          })
        );
      }
      aiBucket = [];
    };

    for (const ev of events || []) {
      if (ev.mine) {
        flushAi();
        const r = mk('div', 'user-msg-row');
        r.append(mk('div', 'user-bubble', ev.text));
        nodes.push(r);
      } else {
        aiBucket.push(ev);
      }
    }
    flushAi();
    return nodes;
  }

  async function renderMachineSession(s) {
    activeKind = 'machine';
    activeSession = null;
    activeSessionId = null;
    activeMachineRef = s.platform + ':' + s.sessionId;
    const openBtn = el('btn-open-native');
    openBtn.hidden = false;
    openBtn.onclick = async () => {
      await window.VPUi.apiJson('/desktop/open-session', {
        scope: 'machine',
        platform: s.platform,
        sessionId: s.sessionId,
        requestId: 'open-' + Date.now(),
      }).catch(() => {});
    };

    const platformLabel = s.platform === 'claude' ? 'Claude Code' : 'OpenAI Codex';
    const matchedSlot = (slotsVault?.slots || []).find((sl) =>
      (s.platform === 'claude' && sl.family === 'claude') ||
      (s.platform === 'codex' && sl.family === 'codex')
    );

    el('chat-session-title').textContent = s.name;
    el('chat-session-id').textContent = `${platformLabel} · #${String(s.sessionId).slice(0, 8)}`;
    el('chat-foot-acc').textContent = `${s.project} · Nhật ký phiên CLI trên máy`;
    el('chat-foot-model').textContent = s.auto ? 'Phiên tự động' : 'Phiên tương tác';

    el('ins-slot-name').textContent = matchedSlot
      ? `${matchedSlot.name} (${matchedSlot.maskedEmail})`
      : platformLabel;
    const pctTag = el('ins-slot-pct');
    pctTag.className = 'tag sage';
    pctTag.textContent = matchedSlot?.planLabel ? matchedSlot.planLabel : (s.status === 'active' ? 'Đang chạy' : 'Đã lưu');
    el('ins-project-name').textContent = s.project;
    const machProj = findProject(s.project, s.folder);
    if (machProj) setSelectedProject(machProj);
    else updateFolderLabels();
    el('ins-branch-name').textContent = platformLabel + ' CLI';
    el('ins-merge-btn').hidden = true;
    el('ins-diff-totals').replaceChildren(mk('span', 'mono', 'Nhật ký chỉ đọc'));
    updateHeaderActions();
    refreshComposerControls();

    const stream = el('chat-stream');
    try {
      const talk = await window.VPUi.apiJson(
        `/attention/session?limit=24&platform=${encodeURIComponent(s.platform)}&sessionId=${encodeURIComponent(s.sessionId)}`
      );
      const evs = talk.events || [];
      const ctxRatio = Math.min(100, Math.round((evs.length / 24) * 100));
      el('ins-ctx-pct').textContent = `${evs.length} mục`;
      el('ins-ctx-bar').style.width = ctxRatio + '%';

      const outList = [];
      if (talk.tools && Number.isFinite(talk.tools.hour)) {
        outList.push(mk('div', 'ins-row', `Lệnh 1 giờ qua: ${talk.tools.hour} (${talk.tools.errors || 0} lỗi)`));
      }
      if (Array.isArray(talk.done) && talk.done.length) {
        outList.push(mk('div', 'ins-row', `Lượt hoàn tất: ${talk.done.length}`));
      }
      el('ins-outputs-list').replaceChildren(
        ...(outList.length ? outList : [mk('div', 'ins-row', 'Bấm "Mở cửa sổ CLI" để thao tác tiếp')])
      );

      const nodes = groupCliEventsToTurns(evs, platformLabel);
      if (!nodes.length) {
        nodes.push(
          buildAssistantTurn({
            speaker: platformLabel,
            finalText: s.lastText || 'Phiên chưa có nội dung trao đổi trong cửa sổ gần nhất.',
          })
        );
      }
      stream.replaceChildren(...nodes);
    } catch (err) {
      stream.replaceChildren(mk('p', 'ai-prose', err.message));
    }
    refreshRightPane();
  }

  function renderSidebar() {
    if (hoverFrozen) return;
    const q = window.VPUi.normSearch(el('session-search').value);
    const tree = el('session-tree');
    const collapsed = readCollapsed();
    const groups = new Map();
    const groupProj = new Map();
    const scope = scopeProjects();

    for (const ap of scope) {
      groups.set(ap.name, []);
      groupProj.set(ap.name, ap);
    }

    for (const s of nativeSessions) {
      if (scope.length && !belongsToAdded(s.projectPath || '', s.projectName)) continue;
      if (q && !window.VPUi.normSearch(s.title + ' ' + s.id + ' ' + s.projectName).includes(q)) continue;
      const g = s.projectName || 'van-phong-ai';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push({
        kind: 'native',
        key: s.id,
        title: s.title,
        shortId: s.shortId,
        current: activeKind === 'native' && activeSessionId === s.id,
        onClick: async () => {
          history.replaceState(null, '', '/phien.html?session=' + encodeURIComponent(s.id));
          const full = await ensureFullNativeSession(s);
          if (full) renderNativeSession(full);
          hoverFrozen = false;
          renderSidebar();
        },
      });
    }

    for (const m of machineState.sessions || []) {
      if (!belongsToAdded(m.folder, m.project)) continue;
      if (!showAuto && m.auto) continue;
      if (q && !window.VPUi.normSearch(m.name + ' ' + m.sessionId + ' ' + m.project).includes(q)) continue;
      const g = m.project || 'Dự án';
      if (!groups.has(g)) groups.set(g, []);
      const ref = m.platform + ':' + m.sessionId;
      groups.get(g).push({
        kind: 'machine',
        key: ref,
        title: m.name + (m.auto ? ' · Tự động' : ''),
        shortId: '#' + String(m.sessionId).slice(0, 6),
        current: activeKind === 'machine' && activeMachineRef === ref,
        onClick: () => {
          history.replaceState(null, '', '/phien.html#' + encodeURIComponent(ref));
          renderMachineSession(m);
          hoverFrozen = false;
          renderSidebar();
        },
      });
    }

    const sections = [];
    for (const [proj, rows] of groups.entries()) {
      if (q && !rows.length) continue;
      const projInfo = groupProj.get(proj) || findProject(proj, '') || { name: proj };
      const isPinned = addedProjects.some((ap) => (projInfo.path && samePath(ap.path, projInfo.path)) || ap.name === proj);
      const isSelected = !!selectedProject && (
        (selectedProject.path && projInfo.path && samePath(selectedProject.path, projInfo.path)) || selectedProject.name === proj
      );
      const isCollapsed = !q && collapsed.has(proj);
      const sec = mk('div', '');

      const rowEl = mk('div', isSelected ? 'cl-proj-row is-selected' : 'cl-proj-row');
      const head = mk('button', 'cl-proj-head');
      head.type = 'button';
      head.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
      if (projInfo.path) head.title = projInfo.path;
      const titleWrap = mk('span', 'cl-proj-title');
      const caret = mk('span', 'cl-caret', isCollapsed ? '▸' : '▾');
      titleWrap.append(caret, mk('span', 'cl-sess-name', proj));
      head.append(titleWrap, mk('span', 'mono', `${rows.length} phiên`));

      const acts = mk('span', 'cl-proj-acts');
      const newBtn = mk('button', 'cl-proj-act-btn', '+');
      newBtn.type = 'button';
      newBtn.title = 'Soạn phiên mới trong ' + proj;
      newBtn.setAttribute('aria-label', 'Soạn phiên mới trong thư mục ' + proj);
      newBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        startDraftInProject(projInfo);
      });
      acts.append(newBtn);
      if (isPinned) {
        const rmBtn = mk('button', 'cl-proj-act-btn danger', '×');
        rmBtn.type = 'button';
        rmBtn.title = 'Gỡ ' + proj + ' khỏi thanh bên (không xóa thư mục trên máy)';
        rmBtn.setAttribute('aria-label', 'Gỡ thư mục ' + proj + ' khỏi thanh bên');
        rmBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const target = addedProjects.find((ap) => (projInfo.path && samePath(ap.path, projInfo.path)) || ap.name === proj) || projInfo;
          removeProject(target);
        });
        acts.append(rmBtn);
      }
      rowEl.append(head, acts);

      const list = mk('div', 'cl-sess-list');
      list.hidden = isCollapsed;
      if (!rows.length) {
        list.append(mk('div', 'cl-tree-empty', 'Chưa có phiên nào. Bấm + để soạn phiên mới.'));
      } else {
        for (const item of rows) {
          const btn = mk('button', item.current ? 'cl-sess-item current' : 'cl-sess-item');
          btn.type = 'button';
          btn.append(mk('span', 'cl-sess-name', item.title), mk('span', 'cl-sess-id', item.shortId));
          btn.addEventListener('click', item.onClick);
          list.append(btn);
        }
      }

      head.addEventListener('click', () => {
        const next = readCollapsed();
        if (next.has(proj)) next.delete(proj);
        else next.add(proj);
        writeCollapsed(next);
        const nowCollapsed = next.has(proj);
        list.hidden = nowCollapsed;
        caret.textContent = nowCollapsed ? '▸' : '▾';
        head.setAttribute('aria-expanded', nowCollapsed ? 'false' : 'true');
      });

      sec.append(rowEl, list);
      sections.push(sec);
    }

    if (!sections.length) {
      const empty = mk('div', 'cl-tree-empty', q
        ? 'Không có phiên nào khớp từ khóa.'
        : 'Chưa ghim thư mục dự án nào. Bấm "+ Chọn thư mục dự án trên máy" bên dưới để bắt đầu.');
      sections.push(empty);
    }
    tree.replaceChildren(...sections);
  }

  // ---------- Thao tác phiên trên đầu khung chat ----------
  function startRename() {
    if (activeKind !== 'native' || !activeSession) return;
    const h1 = el('chat-session-title');
    if (h1.querySelector('input')) return;
    const sid = activeSessionId;
    const oldTitle = activeSession.title;
    const input = mk('input', 'chat-title-edit');
    input.type = 'text';
    input.maxLength = 120;
    input.value = oldTitle;
    input.setAttribute('aria-label', 'Tên phiên');
    let finished = false;
    const finish = async (save) => {
      if (finished) return;
      finished = true;
      const val = input.value.trim();
      if (!save || !val || val === oldTitle) {
        h1.textContent = activeSessionId === sid && activeSession ? activeSession.title : oldTitle;
        return;
      }
      h1.textContent = val;
      try {
        const res = await window.VPUi.apiJson('/chat-sessions/rename', { id: sid, title: val });
        const updated = res && res.session
          ? res.session
          : { ...(nativeSessions.find((x) => x.id === sid) || activeSession), title: val };
        upsertNative(updated);
        if (activeSessionId === sid) {
          activeSession = updated;
          h1.textContent = updated.title;
        }
        hoverFrozen = false;
        renderSidebar();
      } catch (err) {
        h1.textContent = oldTitle;
        notice(err.message);
      }
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));
    h1.replaceChildren(input);
    input.focus();
    input.select();
  }

  async function exportSession() {
    if (activeKind !== 'native' || !activeSessionId) return;
    const sid = activeSessionId;
    try {
      const res = await fetch('/chat-sessions/export?id=' + encodeURIComponent(sid), {
        headers: { Accept: 'text/markdown, application/json' },
      });
      const ct = res.headers.get('content-type') || '';
      let text = '';
      let fname = '';
      if (ct.includes('json')) {
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || ('Lỗi HTTP ' + res.status));
        text = String(d.markdown ?? d.text ?? d.content ?? d.md ?? '');
        fname = String(d.filename || '');
      } else {
        if (!res.ok) throw new Error('Lỗi HTTP ' + res.status);
        text = await res.text();
      }
      const base = (fname || (activeSession && activeSession.title) || 'phien-' + String(sid).slice(0, 8))
        .replace(/\.md$/i, '')
        .replace(/[\\/:*?"<>|]+/g, '-')
        .slice(0, 80) || 'phien';
      const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = mk('a', '');
      a.href = url;
      a.download = base + '.md';
      a.hidden = true;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      notice('Đã xuất ' + base + '.md');
    } catch (err) {
      notice('Không xuất được: ' + err.message);
    }
  }

  let deleteArmTimer = 0;
  async function deleteSession() {
    const btn = el('btn-delete-session');
    if (activeKind !== 'native' || !activeSessionId || !btn) return;
    if (!btn.classList.contains('is-danger-armed')) {
      btn.classList.add('is-danger-armed');
      btn.textContent = 'Bấm lại để xóa';
      clearTimeout(deleteArmTimer);
      deleteArmTimer = setTimeout(() => {
        btn.classList.remove('is-danger-armed');
        btn.textContent = 'Xóa phiên';
      }, 3500);
      return;
    }
    clearTimeout(deleteArmTimer);
    const sid = activeSessionId;
    try {
      await window.VPUi.apiJson('/chat-sessions/delete', { id: sid });
      nativeSessions = nativeSessions.filter((x) => x.id !== sid);
      history.replaceState(null, '', '/phien.html');
      renderEmptyWelcome();
      hoverFrozen = false;
      renderSidebar();
      notice('Đã xóa phiên.');
    } catch (err) {
      btn.classList.remove('is-danger-armed');
      btn.textContent = 'Xóa phiên';
      notice('Không xóa được: ' + err.message);
    }
  }

  // ---------- Lệnh Slash ----------
  function hideSlash() {
    const menu = el('slash-menu');
    if (menu) menu.hidden = true;
    slashMatches = [];
  }

  function paintSlash() {
    const menu = el('slash-menu');
    if (!menu) return;
    const items = slashMatches.map((c, i) => {
      const b = mk('button', i === slashIndex ? 'slash-item active' : 'slash-item');
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.append(mk('span', 'slash-name', '/' + c.name));
      if (c.hint) b.append(mk('span', 'slash-hint', c.hint));
      b.append(mk('span', 'slash-desc', c.desc));
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => pickSlash(c));
      return b;
    });
    menu.replaceChildren(...items);
    menu.hidden = items.length === 0;
  }

  function updateSlashMenu() {
    const input = el('chat-message-input');
    const v = input ? input.value : '';
    if (!/^\/[^\s]*$/.test(v)) {
      hideSlash();
      return;
    }
    closeFilePicker();
    const prefix = v.slice(1).toLowerCase();
    slashMatches = SLASH_COMMANDS.filter((c) => c.name.startsWith(prefix));
    slashIndex = Math.min(slashIndex, Math.max(0, slashMatches.length - 1));
    paintSlash();
  }

  function pickSlash(cmd) {
    const input = el('chat-message-input');
    hideSlash();
    if (!input) return;
    if (cmd.needsArg) {
      input.value = '/' + cmd.name + ' ';
      input.focus();
      return;
    }
    input.value = '';
    runSlash('/' + cmd.name);
  }

  function normalizeBrowserTarget(arg) {
    const a = String(arg || '').trim();
    if (/^https?:\/\//i.test(a) || a.startsWith('/')) return a;
    if (/^\d{2,5}$/.test(a)) return SCHEME_HTTP + 'localhost:' + a;
    if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(a)) return SCHEME_HTTP + a;
    return SCHEME_HTTPS + a;
  }

  // Trả true nếu lệnh đã được xử lý tại chỗ; false = gửi nguyên văn cho trợ lý
  async function runSlash(text) {
    const m = /^\/([a-zA-Z]+)(?:\s+([\s\S]*))?$/.exec(String(text || '').trim());
    if (!m) return false;
    const name = m[1].toLowerCase();
    const arg = (m[2] || '').trim();
    const input = el('chat-message-input');
    switch (name) {
      case 'council':
        if (arg && activeKind === 'native' && activeSessionId) return false;
        if (input) input.value = '';
        openHub('council');
        return true;
      case 'browser':
        if (input) input.value = '';
        if (arg) openInBrowser(normalizeBrowserTarget(arg));
        else await openBrowserAuto();
        return true;
      case 'diff':
        if (input) input.value = '';
        setRightTab('diff');
        return true;
      case 'files':
        if (input) input.value = '';
        openFilePicker();
        return true;
      case 'terminal':
        if (input) input.value = '';
        setTerminalOpen(!terminalOpen);
        return true;
      case 'clear':
        if (input) input.value = '';
        startDraftInProject(selectedProject || null);
        return true;
      default:
        return false;
    }
  }

  // ---------- Gửi tin nhắn: SSE trực tiếp, lùi về /chat-sessions/message ----------
  function showStreamError(ctx, message) {
    ctx.errored = true;
    const live = ctx.live;
    if (live.raf) {
      cancelAnimationFrame(live.raf);
      live.raf = 0;
    }
    live.cursor.remove();
    live.body.append(mk('div', 'turn-error-banner', String(message || 'Có lỗi khi chạy phiên.')));
    const stream = el('chat-stream');
    if (stream && isNearBottom(stream)) stream.scrollTop = stream.scrollHeight;
  }

  function onChatEvent(ctx, ev, d) {
    const live = ctx.live;
    switch (ev) {
      case 'session': {
        const s = d && typeof d === 'object' ? (d.session || d) : null;
        if (!s || !s.id) break;
        ctx.sessionId = s.id;
        upsertNative(s);
        if (live.root.isConnected) {
          applyNativeMeta(s);
          history.replaceState(null, '', '/phien.html?session=' + encodeURIComponent(s.id));
        }
        hoverFrozen = false;
        renderSidebar();
        break;
      }
      case 'step':
        addLiveStep(live, stepTextOf(d));
        break;
      case 'delta': {
        if (d && typeof d === 'object') {
          if (typeof d.delta === 'string' && d.delta.length) {
            live.text += d.delta;
            scheduleLivePaint(live);
          } else if (typeof d.text === 'string' && d.text.length) {
            live.text = d.text;
            scheduleLivePaint(live);
          } else {
            const t = deltaTextOf(d);
            if (t) {
              live.text += t;
              scheduleLivePaint(live);
            }
          }
        } else {
          const t = deltaTextOf(d);
          if (t) {
            live.text += t;
            scheduleLivePaint(live);
          }
        }
        break;
      }
      case 'diff': {
        if (d && typeof d === 'object') {
          const ds = d.diffSummary || d;
          if (Number.isFinite(Number(ds.added)) || Number.isFinite(Number(ds.removed))) {
            setDiffTotals(ds.added, ds.removed);
          }
        }
        break;
      }
      case 'done': {
        ctx.gotDone = true;
        const s = d && typeof d === 'object' ? (d.session || (d.id ? d : null)) : null;
        if (s) {
          upsertNative(s);
          if (live.root.isConnected) renderNativeSession(s);
        }
        break;
      }
      case 'error':
        showStreamError(ctx, d && typeof d === 'object' ? (d.error || d.message) : d);
        break;
      default: {
        const t = deltaTextOf(d);
        if (ev === 'message' && t) {
          live.text += t;
          scheduleLivePaint(live);
        }
      }
    }
  }

  async function recoverAfterStream(ctx) {
    if (ctx.gotDone || ctx.errored) return;
    if (ctx.live.raf) {
      cancelAnimationFrame(ctx.live.raf);
      ctx.live.raf = 0;
    }
    if (ctx.sessionId) {
      try {
        const d = await window.VPUi.apiJson('/chat-sessions/detail?id=' + encodeURIComponent(ctx.sessionId));
        if (d && d.session) {
          upsertNative(d.session);
          if (ctx.live.root.isConnected) renderNativeSession(d.session);
          return;
        }
      } catch {}
    }
    if (ctx.live.root.isConnected) {
      paintLive(ctx.live);
      showStreamError(ctx, ctx.aborted ? 'Đã dừng theo yêu cầu.' : 'Luồng trả lời bị ngắt giữa chừng.');
    }
  }

  async function fallbackSend(ctx, text, files, proj, isNew) {
    const prefs = window.VPUi?.getPrefs ? window.VPUi.getPrefs() : { worktree: true, hitl: true };
    try {
      if (isNew) {
        const payload = {
          slotId: composerSlotId(),
          projectName: proj.name,
          useWorktree: prefs.worktree !== false,
          hitlEnabled: permMode !== 'auto',
          mode: permMode,
          initialPrompt: text,
        };
        if (files.length) payload.attachments = files;
        if (proj.path) payload.projectPath = proj.path;
        const created = await window.VPUi.apiJson('/chat-sessions/create', payload);
        upsertNative(created.session);
        history.replaceState(null, '', '/phien.html?session=' + encodeURIComponent(created.session.id));
        renderNativeSession(created.session);
      } else {
        const body = { id: activeSessionId, text, autoFailover: false };
        if (permMode !== 'ask') body.mode = permMode;
        if (files.length) body.attachments = files;
        const res = await window.VPUi.apiJson('/chat-sessions/message', body);
        upsertNative(res.session);
        renderNativeSession(res.session);
      }
    } catch (err) {
      const input = el('chat-message-input');
      if (input && !input.value) input.value = text;
      for (const f of files) attachFile(f);
      notice(err.message);
      ctx.live.root.remove();
      ctx.userRow.remove();
      if (isNew) renderEmptyWelcome();
    }
  }

  async function streamTurn(text, files, proj) {
    const isNew = !(activeKind === 'native' && activeSessionId);
    const prefs = window.VPUi?.getPrefs ? window.VPUi.getPrefs() : { worktree: true, hitl: true };
    const stream = el('chat-stream');
    const slot = slotById(composerSlotId());
    const live = buildLiveTurn(slot ? (slot.modelLabel || slot.name) : (activeSession ? activeSession.modelLabel : ''));
    const userRow = buildUserRow(text, files);
    if (isNew) stream.replaceChildren(userRow, live.root);
    else stream.append(userRow, live.root);
    stream.scrollTop = stream.scrollHeight;

    const ctx = {
      live,
      userRow,
      sessionId: isNew ? null : activeSessionId,
      ctl: new AbortController(),
      gotDone: false,
      errored: false,
      aborted: false,
      abortTimer: 0,
    };
    streamCtx = ctx;
    streaming = true;
    setSendMode(true);
    refreshComposerControls();

    const body = {
      id: isNew ? null : activeSessionId,
      text,
      slotId: composerSlotId(),
      modelId: el('composer-model-select')?.value || null,
      effort: el('composer-effort-select')?.value || null,
      projectName: proj.name,
      projectPath: proj.path || '',
      mode: permMode,
      attachments: files,
      useWorktree: prefs.worktree !== false,
      hitlEnabled: permMode !== 'auto',
    };

    let needFallback = false;
    try {
      let res = null;
      try {
        res = await fetch('/chat-sessions/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
          body: JSON.stringify(body),
          signal: ctx.ctl.signal,
        });
      } catch (err) {
        if (err && err.name === 'AbortError') ctx.aborted = true;
        else needFallback = true;
      }

      if (res) {
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('text/event-stream') && res.body) {
          try {
            await readSse(res, (ev, d) => onChatEvent(ctx, ev, d));
          } catch (err) {
            if (err && err.name === 'AbortError') ctx.aborted = true;
            else if (!ctx.gotDone) showStreamError(ctx, 'Luồng trả lời bị ngắt: ' + (err && err.message ? err.message : err));
          }
          await recoverAfterStream(ctx);
        } else {
          const raw = await res.text().catch(() => '');
          let d = null;
          try { d = JSON.parse(raw); } catch {}
          if (!res.ok && [404, 405, 501].includes(res.status)) {
            needFallback = true;
          } else if (!res.ok) {
            showStreamError(ctx, (d && d.error) || ('Lỗi HTTP ' + res.status));
          } else if (d && d.session) {
            upsertNative(d.session);
            if (live.root.isConnected) renderNativeSession(d.session);
          } else if (d && d.error) {
            showStreamError(ctx, d.error);
          } else {
            needFallback = true;
          }
        }
      } else if (ctx.aborted) {
        await recoverAfterStream(ctx);
      }

      if (needFallback) await fallbackSend(ctx, text, files, proj, isNew);
    } finally {
      clearTimeout(ctx.abortTimer);
      if (live.raf) {
        cancelAnimationFrame(live.raf);
        live.raf = 0;
      }
      streaming = false;
      streamCtx = null;
      setSendMode(false);
      refreshComposerControls();
      hoverFrozen = false;
      refreshLists();
    }
  }

  async function stopStream() {
    const ctx = streamCtx;
    if (!ctx) return;
    ctx.aborted = true;
    if (ctx.sessionId) {
      let ok = true;
      try {
        await window.VPUi.apiJson('/chat-sessions/abort', { id: ctx.sessionId });
      } catch (err) {
        ok = false;
        notice('Không gửi được lệnh dừng: ' + err.message);
      }
      if (ok) {
        // chờ sự kiện done ngắn gọn rồi mới ngắt hẳn kết nối
        ctx.abortTimer = setTimeout(() => ctx.ctl.abort(), ABORT_GRACE_MS);
      } else {
        ctx.ctl.abort();
      }
    } else {
      ctx.ctl.abort();
    }
  }

  async function sendTurn() {
    if (streaming) return;
    const msgInput = el('chat-message-input');
    const text = msgInput.value.trim();
    if (!text) return;
    if (text.startsWith('/')) {
      hideSlash();
      if (await runSlash(text)) return;
    }
    if (!(slotsVault?.slots || []).length) {
      openHub('vault');
      return;
    }
    const native = activeKind === 'native' && activeSession;
    const proj = native
      ? { name: activeSession.projectName, path: activeSession.projectPath || '' }
      : (selectedProject || addedProjects[0] || null);
    if (!proj) {
      openPicker();
      return;
    }
    const files = attachments.slice();
    msgInput.value = '';
    attachments = [];
    renderChips();
    hideSlash();
    closeFilePicker();
    await streamTurn(text, files, proj);
  }

  // ---------- Thanh bên kiểu Claude Desktop (VPSidebarHub) ----------
  async function openSessionById(id) {
    const key = String(id || '');
    if (!key) return;
    if (key.includes(':')) {
      const m = (machineState.sessions || []).find((x) => (x.platform + ':' + x.sessionId) === key);
      if (m) {
        history.replaceState(null, '', '/phien.html#' + encodeURIComponent(key));
        await renderMachineSession(m);
        hoverFrozen = false;
        renderSidebar();
        return;
      }
    }
    let s = nativeSessions.find((x) => x.id === key);
    if (!s || !Array.isArray(s.messages)) {
      try {
        const d = await window.VPUi.apiJson('/chat-sessions/detail?id=' + encodeURIComponent(key));
        s = d && d.session;
        if (s) upsertNative(s);
      } catch {}
    }
    if (!s) {
      notice('Không mở được phiên này (có thể đã bị xóa).');
      return;
    }
    history.replaceState(null, '', '/phien.html?session=' + encodeURIComponent(s.id));
    renderNativeSession(s);
    hoverFrozen = false;
    renderSidebar();
  }

  function insertPromptText(text) {
    const input = el('chat-message-input');
    if (!input) return;
    input.value = String(text == null ? '' : text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
    try {
      input.setSelectionRange(input.value.length, input.value.length);
    } catch {}
  }

  function runTemplate(tpl) {
    const prompt = tpl && tpl.prompt != null ? String(tpl.prompt) : '';
    if (!prompt) return;
    if (tpl.mode && PERM_MODES.includes(tpl.mode)) {
      setPermMode(tpl.mode);
      syncModeUi();
    }
    insertPromptText(prompt);
    const hasProject = !!(currentProjectPath() || selectedProject || addedProjects[0]);
    if (!hasProject) {
      openPicker();
      return;
    }
    if (!streaming) sendTurn();
  }

  function sidebarHubCtx() {
    return {
      getProjectPath: () => currentProjectPath(),
      getProjectName: () => currentProjectName(),
      onSelectSession: (id) => { openSessionById(id); },
      onOpenProjects: () => openPicker(),
      onOpenArtifact: (a) => {
        const art = a || {};
        openArtifactPreview(art.html || '', art.kind || 'html', art.title);
      },
      onInsertPrompt: (text) => insertPromptText(text),
      onRunTemplate: (tpl) => runTemplate(tpl),
    };
  }

  const SB_DEFAULT_MAIN = ['search', 'projects', 'library', 'plugins'];

  function applySidebarConfig() {
    let cfg = null;
    try {
      const hub = window.VPSidebarHub;
      if (hub && typeof hub.getConfig === 'function') cfg = hub.getConfig();
    } catch {}
    for (const node of document.querySelectorAll('[data-sb-key]')) {
      const key = node.getAttribute('data-sb-key');
      node.hidden = cfg ? cfg[key] !== 'main' : !SB_DEFAULT_MAIN.includes(key);
    }
  }

  function bindSidebarNav() {
    const hubCall = (name, anchor) => {
      const hub = window.VPSidebarHub;
      if (hub && typeof hub[name] === 'function') {
        if (anchor) hub[name](anchor, sidebarHubCtx());
        else hub[name](sidebarHubCtx());
      } else {
        notice('Thanh bên chưa sẵn sàng, tải lại trang rồi thử lại.');
      }
    };
    const bind = (id, fn) => {
      const node = el(id);
      if (node) node.addEventListener('click', fn);
    };
    bind('nav-search', () => hubCall('openSearchModal'));
    bind('nav-projects', () => openPicker());
    bind('nav-library', () => hubCall('openLibraryModal'));
    bind('nav-plugins', () => hubCall('openPluginsModal'));
    bind('nav-scheduled', () => hubCall('openScheduledModal'));
    bind('nav-explore', () => hubCall('openExploreModal'));
    const more = el('nav-more');
    if (more) more.addEventListener('click', () => hubCall('openMorePopover', more));

    applySidebarConfig();
    window.addEventListener('vp-sidebar-config-change', applySidebarConfig);
    window.addEventListener('vp-lang-change', () => {
      try {
        if (window.VPI18n && typeof window.VPI18n.applyDom === 'function') window.VPI18n.applyDom(document);
      } catch {}
      updateFolderLabels();
      syncModeUi();
      window.VPUi?.syncSelect?.(el('composer-slot-select'));
    });
    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.shiftKey && !e.altKey && String(e.key).toLowerCase() === 'f') {
        const hub = window.VPSidebarHub;
        if (hub && typeof hub.openSearchModal === 'function') {
          e.preventDefault();
          hub.openSearchModal(sidebarHubCtx());
        }
      }
    });
  }

  // ---------- Tải dữ liệu ban đầu ----------
  async function loadAll() {
    const [wsRes, chatRes, attRes, vaultRes] = await Promise.all([
      window.VPUi.apiJson('/workspace/status').catch(() => ({ active: null, addedProjects: [] })),
      window.VPUi.apiJson('/chat-sessions/list?summary=1').catch(() => ({ sessions: [] })),
      window.VPUi.apiJson('/attention/state').catch(() => ({ sessions: [] })),
      window.VPUi.apiJson('/agy/slots').catch(() => null),
    ]);

    addedProjects = wsRes.addedProjects || [];
    wsActive = wsRes.active?.mode === 'project' ? wsRes.active : null;
    if (wsActive && !addedProjects.some((p) => p.id === wsActive.id || samePath(p.path, wsActive.path))) {
      addedProjects.unshift({ id: wsActive.id, name: wsActive.name, path: wsActive.path });
    }

    // Thư mục đang chọn: ưu tiên lựa chọn đã lưu (nếu còn ghim), rồi dự án đang mở, rồi thư mục ghim đầu tiên
    const saved = readSavedSelected();
    const savedStill = saved
      ? addedProjects.find((p) => (saved.path && samePath(p.path, saved.path)) || p.name === saved.name)
      : null;
    const activeMatch = wsActive ? addedProjects.find((p) => samePath(p.path, wsActive.path)) : null;
    setSelectedProject(savedStill || activeMatch || addedProjects[0] || null);

    nativeSessions = chatRes.sessions || [];
    machineState = attRes || { sessions: [] };
    slotsVault = vaultRes;
    refreshComposerControls();

    const scopedMachineSessions = (machineState.sessions || []).filter((m) => belongsToAdded(m.folder, m.project));

    if (slotsVault?.summary) {
      el('ins-online-slots').textContent = `${slotsVault.summary.activeSlots} Acc trực tuyến`;
    }
    if (window.VPAttention) {
      const seen = window.VPAttention.readSeen(window.VPAttention.SEEN_SCOPE, localStorage);
      const waiting = window.VPAttention.items({ ...machineState, sessions: scopedMachineSessions }, {}, seen);
      const badge = el('phien-wait-badge');
      badge.hidden = waiting.length === 0;
      badge.textContent = waiting.length > 0 ? String(waiting.length) : '';
    }

    const urlParams = new URLSearchParams(window.location.search);
    const wantedSession = urlParams.get('session');
    const wantPicker = urlParams.get('pickFolder') === '1';
    const wantedHash = decodeURIComponent((window.location.hash || '').replace(/^#/, ''));

    if (wantPicker) {
      urlParams.delete('pickFolder');
      const rest = urlParams.toString();
      history.replaceState(null, '', '/phien.html' + (rest ? '?' + rest : '') + (window.location.hash || ''));
    }

    if (!wantPicker && wantedHash && wantedHash.includes(':')) {
      const foundM = (machineState.sessions || []).find((x) => (x.platform + ':' + x.sessionId) === wantedHash);
      if (foundM) {
        await renderMachineSession(foundM);
        renderSidebar();
        return;
      }
    }

    let target = wantedSession ? nativeSessions.find((s) => s.id === wantedSession) : null;
    if (!target && wantedSession) {
      try {
        const d = await window.VPUi.apiJson('/chat-sessions/detail?id=' + encodeURIComponent(wantedSession));
        target = d.session;
      } catch {}
    }

    if (wantPicker && !target) {
      renderEmptyWelcome();
      renderSidebar();
      openPicker();
      return;
    }

    const scopedNative = nativeSessions.filter((s) => !addedProjects.length || belongsToAdded(s.projectPath || '', s.projectName));
    if (!target && scopedNative.length > 0) {
      target = scopedNative[0];
    }

    if (target) {
      const fullTarget = await ensureFullNativeSession(target);
      renderNativeSession(fullTarget || target);
      try {
        const pendKey = 'vp-pending-prompt:' + target.id;
        const pendingPrompt = sessionStorage.getItem(pendKey);
        if (pendingPrompt) {
          sessionStorage.removeItem(pendKey);
          const proj = { name: (fullTarget || target).projectName, path: currentProjectPath() || '' };
          setTimeout(() => {
            if (!streaming && activeSessionId === target.id) {
              streamTurn(pendingPrompt, [], proj);
            }
          }, 80);
        }
      } catch {}
    } else if (scopedMachineSessions.length > 0) {
      await renderMachineSession(scopedMachineSessions[0]);
    } else {
      renderEmptyWelcome();
    }
    renderSidebar();
    connectWorkbenchWatch(false);
    connectVaultWatch();
  }

  window.addEventListener('DOMContentLoaded', () => {
    const tree = el('session-tree');
    tree.addEventListener('pointerenter', () => { hoverFrozen = true; });
    tree.addEventListener('pointerleave', () => { hoverFrozen = false; });

    el('session-search').addEventListener('input', () => {
      hoverFrozen = false;
      renderSidebar();
    });

    const autoBtn = el('ph-auto');
    if (window.VPUi?.getPrefs) {
      showAuto = window.VPUi.getPrefs().showAuto;
      autoBtn.setAttribute('aria-pressed', showAuto ? 'true' : 'false');
    }
    autoBtn.addEventListener('click', () => {
      showAuto = !showAuto;
      autoBtn.setAttribute('aria-pressed', showAuto ? 'true' : 'false');
      if (window.VPUi?.setPref) window.VPUi.setPref('showAuto', showAuto);
      hoverFrozen = false;
      renderSidebar();
    });

    const bindHubTrigger = (sel, tabId) => {
      for (const node of document.querySelectorAll(sel)) {
        node.addEventListener('click', (e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
          e.preventDefault();
          openHub(tabId);
        });
      }
    };
    bindHubTrigger('.cl-nav a[href="/index.html"], .cl-winbar a[href="/index.html"]', '3d');
    bindHubTrigger('.cl-nav a[href="/hoi-dong.html"], #ins-merge-btn', 'council');
    bindHubTrigger('.cl-nav a[href="/taikhoan.html"]', 'vault');
    const ownerBtn = el('btn-owner-hub');
    if (ownerBtn) ownerBtn.addEventListener('click', () => openHub('general'));

    window.addEventListener('vp-pref-change', (e) => {
      const p = e?.detail?.prefs;
      if (!p) return;
      showAuto = p.showAuto;
      autoBtn.setAttribute('aria-pressed', showAuto ? 'true' : 'false');
      hoverFrozen = false;
      renderSidebar();
    });

    // Các lối mở hộp chọn thư mục ngay trong khung chat
    el('btn-open-folder-picker').addEventListener('click', openPicker);
    el('btn-composer-folder').addEventListener('click', openPicker);
    const insProj = el('ins-project-name');
    insProj.addEventListener('click', openPicker);
    insProj.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openPicker();
      }
    });

    // Thanh soạn tin
    const msgInput = el('chat-message-input');
    const sendBtn = el('btn-send-chat');

    sendBtn.addEventListener('click', () => {
      if (streaming) stopStream();
      else sendTurn();
    });

    msgInput.addEventListener('input', () => {
      slashIndex = 0;
      updateSlashMenu();
    });

    msgInput.addEventListener('keydown', (e) => {
      const menu = el('slash-menu');
      if (menu && !menu.hidden && slashMatches.length) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          slashIndex = (slashIndex + 1) % slashMatches.length;
          paintSlash();
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          slashIndex = (slashIndex - 1 + slashMatches.length) % slashMatches.length;
          paintSlash();
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          pickSlash(slashMatches[slashIndex]);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          hideSlash();
          return;
        }
      }
      if (e.key === 'Escape') {
        closeFilePicker();
      }
      const mode = window.VPUi?.getPrefs ? window.VPUi.getPrefs().sendKey : 'enter';
      if (mode === 'ctrl-enter') {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          if (!streaming) sendTurn();
        }
      } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (!streaming) sendTurn();
      }
    });

    msgInput.addEventListener('blur', () => {
      setTimeout(() => {
        if (document.activeElement !== msgInput) hideSlash();
      }, 120);
    });

    el('btn-attach-file').addEventListener('click', () => {
      const box = el('file-picker');
      if (box && !box.hidden) closeFilePicker();
      else openFilePicker();
    });

    document.addEventListener('mousedown', (e) => {
      const box = el('file-picker');
      if (!box || box.hidden) return;
      if (box.contains(e.target) || e.target.closest('#btn-attach-file')) return;
      closeFilePicker();
    });

    // Chọn tài khoản, model, mức suy luận (Reasoning Effort) và chế độ quyền ngay tại chỗ
    el('composer-slot-select').addEventListener('change', async (e) => {
      const target = e.target.value;
      if (!target) return;
      if (activeKind === 'native' && activeSessionId) {
        try {
          const res = await window.VPUi.apiJson('/chat-sessions/switch-slot', { id: activeSessionId, targetSlotId: target });
          upsertNative(res.session);
          renderNativeSession(res.session);
          hoverFrozen = false;
          renderSidebar();
        } catch (err) {
          notice('Không đổi được tài khoản: ' + err.message);
          refreshComposerControls();
        }
      } else {
        draftSlotId = target;
        const s = slotById(target);
        if (s) {
          el('chat-foot-acc').textContent = `${s.name} · Gõ tin nhắn bên dưới để tạo phiên UUID thật`;
          el('chat-foot-model').textContent = `${s.modelLabel} · ${s.effort}`;
        }
        refreshComposerControls();
      }
    });

    const updateActiveSlotConfig = async (patch) => {
      const sid = composerSlotId();
      if (!sid) return;
      // Cập nhật lạc quan ngay 0ms để Reasoning Effort & Footer đồng bộ tức thì theo Model mới chọn
      const localSlot = slotById(sid);
      if (localSlot && patch.modelId) {
        const picked = (slotsVault?.models || []).find((m) => m.id === patch.modelId);
        localSlot.modelId = patch.modelId;
        if (picked) {
          localSlot.modelLabel = picked.label || patch.modelId;
          if (Array.isArray(picked.efforts) && picked.efforts.length && !picked.efforts.includes(localSlot.effort)) {
            localSlot.effort = picked.efforts.includes('High') ? 'High' : picked.efforts[picked.efforts.length - 1];
          }
        }
        el('chat-foot-model').textContent = `${localSlot.modelLabel} · ${localSlot.effort}`;
        refreshComposerControls();
      } else if (localSlot && patch.effort) {
        localSlot.effort = patch.effort;
        el('chat-foot-model').textContent = `${localSlot.modelLabel} · ${localSlot.effort}`;
        refreshComposerControls();
      }
      try {
        const res = await window.VPUi.apiJson('/agy/slots', { id: sid, ...patch });
        if (res?.vault) slotsVault = res.vault;
        const s = slotById(sid);
        if (s) {
          el('chat-foot-model').textContent = `${s.modelLabel} · ${s.effort}`;
          if (activeKind === 'native' && activeSession && sessionSlotId(activeSession) === sid) {
            activeSession.modelId = s.modelId;
            activeSession.modelLabel = s.modelLabel;
            activeSession.effort = s.effort;
          }
        }
        refreshComposerControls();
      } catch (err) {
        notice('Không lưu được cấu hình model/suy luận: ' + err.message);
        refreshComposerControls();
      }
    };

    const modelSelEl = el('composer-model-select');
    if (modelSelEl) {
      modelSelEl.addEventListener('change', (e) => {
        if (e.target.value) updateActiveSlotConfig({ modelId: e.target.value });
      });
    }
    const effortSelEl = el('composer-effort-select');
    if (effortSelEl) {
      effortSelEl.addEventListener('change', (e) => {
        if (e.target.value) updateActiveSlotConfig({ effort: e.target.value });
      });
    }

    const persistSessionMode = (nextMode) => {
      setPermMode(nextMode);
      if (activeKind === 'native' && activeSessionId) {
        window.VPUi.apiJson('/chat-sessions/mode', { id: activeSessionId, mode: permMode }).then((res) => {
          if (res?.session) {
            upsertNative(res.session);
            activeSession = res.session;
          }
        }).catch(() => {});
      }
    };
    el('composer-mode-select').addEventListener('change', (e) => persistSessionMode(e.target.value));
    el('ins-hitl-switch').addEventListener('click', () => persistSessionMode(permMode === 'auto' ? 'ask' : 'auto'));
    syncModeUi();

    // Trình duyệt tích hợp
    el('btn-toggle-browser').addEventListener('click', () => setBrowserOpen(!browserOpen));
    const pill = el('pill-browser');
    pill.addEventListener('click', () => setBrowserOpen(!browserOpen));
    pill.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setBrowserOpen(!browserOpen);
      }
    });

    // Thao tác phiên
    el('btn-rename-session').addEventListener('click', startRename);
    el('chat-session-title').addEventListener('dblclick', startRename);
    el('btn-export-session').addEventListener('click', exportSession);
    el('btn-delete-session').addEventListener('click', deleteSession);

    // Cột phải 3 tab
    buildRightPanes();
    for (const t of ['env', 'files', 'diff']) {
      el('ins-tab-' + t).addEventListener('click', () => setRightTab(t));
    }

    // Terminal dự án
    el('btn-toggle-terminal').addEventListener('click', () => setTerminalOpen(!terminalOpen));
    el('term-close').addEventListener('click', () => setTerminalOpen(false));
    el('term-clear').addEventListener('click', () => {
      termBuf = '';
      termUrl = '';
      el('term-open-browser').hidden = true;
      paintTerm();
    });
    el('term-stop').addEventListener('click', stopTerminal);
    el('term-open-browser').addEventListener('click', () => {
      if (termUrl) openInBrowser(termUrl);
    });
    for (const b of document.querySelectorAll('.term-quick')) {
      b.addEventListener('click', () => runTerminal(b.getAttribute('data-cmd')));
    }
    el('term-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = el('term-input');
      const cmd = input.value.trim();
      if (!cmd) return;
      input.value = '';
      runTerminal(cmd);
    });

    updateFolderLabels();
    bindSidebarNav();
    setSendMode(false);
    renderChips();
    window.addEventListener('beforeunload', closeRealtimeStreams);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !streaming) {
        refreshLists().catch(() => {});
        connectWorkbenchWatch(false);
      }
    });
    loadAll().then(() => {
      try {
        if (window.VPI18n && typeof window.VPI18n.applyDom === 'function') window.VPI18n.applyDom(document);
      } catch {}
    });
  });
})();
