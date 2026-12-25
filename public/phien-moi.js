// ==========================================================================
// TRANG 04 — KHỞI TẠO PHIÊN CHAT CÓ ID THẬT & CHỌN TÀI KHOẢN OAUTH CỤC BỘ
// Chỉ hiển thị đúng các thư mục dự án mà chủ văn phòng đã ghim, cho phép thu gọn cây phiên,
// và chọn/ghim/gỡ bất kỳ thư mục nào trên máy ngay tại trang (VPUi.openFolderPicker).
// Thuần DOM API (createElement / textContent / replaceChildren).
// ==========================================================================
(() => {
  'use strict';

  const COLLAPSE_KEY = 'vp-collapsed-projs';
  const PERM_KEY = 'vp-perm-mode';
  const PERM_OPTIONS = [
    { id: 'ask', title: 'Hỏi trước · HITL', sub: 'Dừng chờ chủ duyệt trước khi sửa mã' },
    { id: 'auto', title: 'Tự sửa mã', sub: 'Tự áp dụng thay đổi, không hỏi từng bước' },
    { id: 'plan', title: 'Chỉ lập kế hoạch', sub: 'Chỉ đọc và đề xuất, không ghi tệp' },
  ];
  const params = new URLSearchParams(window.location.search);
  let selectedSlotId = params.get('slot') || '';
  let selectedDirName = '';
  let selectedDirPath = '';
  let useWorktree = true;
  let permMode = readPermMode();
  let wsState = { active: null, addedProjects: [] };
  let nativeSessions = [];
  let machineSessions = [];

  function mk(tag, cls, txt) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined) n.textContent = String(txt);
    return n;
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
      if (v === 'ask' || v === 'auto' || v === 'plan') return v;
      const prefs = window.VPUi?.getPrefs ? window.VPUi.getPrefs() : null;
      return prefs && prefs.hitl === false ? 'auto' : 'ask';
    } catch {
      return 'ask';
    }
  }

  function renderModePicker() {
    const wrap = document.getElementById('mode-picker-list');
    if (!wrap) return;
    const rows = PERM_OPTIONS.map((opt) => {
      const btn = mk('button', opt.id === permMode ? 'pick-row selected' : 'pick-row');
      btn.type = 'button';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', opt.id === permMode ? 'true' : 'false');
      const left = mk('span', 'pick-left');
      left.append(mk('i', opt.id === 'auto' ? 'dot terra' : 'dot'), mk('span', '', opt.title), mk('span', 'pick-sub', opt.sub));
      btn.append(left, mk('span', 'pick-mark', '✓'));
      btn.addEventListener('click', () => {
        permMode = opt.id;
        try { localStorage.setItem(PERM_KEY, permMode); } catch {}
        renderModePicker();
      });
      return btn;
    });
    wrap.replaceChildren(...rows);
  }

  function normPath(p) {
    return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  }

  function matchesAdded(folderPath, projName, addedProjects) {
    if (!addedProjects || !addedProjects.length) return false;
    const fp = normPath(folderPath);
    const pn = String(projName || '').toLowerCase();
    return addedProjects.some((ap) => {
      const apPath = normPath(ap.path);
      return (fp && apPath && (fp === apPath || fp.startsWith(apPath + '/'))) ||
        (pn && pn === String(ap.name || '').toLowerCase());
    });
  }

  const EFFORT_ITEMS = [
    { id: 'Low', label: 'Low', desc: 'Fast & concise', dot: 'sage' },
    { id: 'Medium', label: 'Medium', desc: 'Balanced speed & depth', dot: 'neutral' },
    { id: 'High', label: 'High', desc: 'Deep multi-step reasoning', dot: 'amber' },
    { id: 'XHigh', label: 'XHigh', desc: 'Maximum reasoning depth', dot: 'plum' },
  ];
  let latestSlotsData = null;

  function modelsForSlotFamily(allModels, family) {
    const list = Array.isArray(allModels) ? allModels : [];
    const fam = String(family || '').toLowerCase();
    const prov = fam === 'codex' ? 'codex' : (fam === 'claude' ? 'claude' : 'antigravity');
    return list.filter((m) => Array.isArray(m.providers) && m.providers.length
      ? m.providers.includes(prov)
      : (prov === 'codex' ? m.family === 'codex' : (prov === 'claude' ? m.family === 'claude' : m.family !== 'codex')));
  }

  function renderNewModelEffort(slotsData) {
    const bar = document.getElementById('setup-model-bar');
    const modelSel = document.getElementById('new-sess-model');
    const effSel = document.getElementById('new-sess-effort');
    if (!bar || !modelSel || !effSel) return;
    const slot = (slotsData?.slots || []).find((x) => x.id === selectedSlotId) || null;
    if (!slot || selectedSlotId === 'council') {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    const mList = modelsForSlotFamily(slotsData.models, slot.family);
    const models = mList.length ? mList : (slotsData.models || []);
    modelSel.replaceChildren(...models.map((m) => {
      const o = mk('option', '', m.label || m.id);
      o.value = m.id;
      o.setAttribute('data-title', m.label || m.id);
      o.setAttribute('data-trigger', m.label || m.id);
      o.setAttribute('data-prefix', 'Model:');
      if (m.group) o.setAttribute('data-group', m.group);
      return o;
    }));
    modelSel.value = models.some((m) => m.id === slot.modelId) ? slot.modelId : (models[0]?.id || '');
    window.VPUi?.enhanceSelect?.(modelSel, { variant: 'field', minWidth: 232, heading: 'Model · ' + slot.name });
    window.VPUi?.syncSelect?.(modelSel);

    const curMeta = models.find((m) => m.id === modelSel.value);
    const allowed = Array.isArray(curMeta?.efforts) && curMeta.efforts.length ? curMeta.efforts : ['Low', 'Medium', 'High', 'XHigh'];
    const eList = EFFORT_ITEMS.filter((e) => allowed.includes(e.id));
    effSel.replaceChildren(...(eList.length ? eList : EFFORT_ITEMS).map((e) => {
      const o = mk('option', '', e.label);
      o.value = e.id;
      o.setAttribute('data-title', e.label);
      o.setAttribute('data-trigger', e.label);
      o.setAttribute('data-prefix', 'Effort:');
      o.setAttribute('data-sub', e.desc);
      o.setAttribute('data-dot', e.dot);
      return o;
    }));
    effSel.value = allowed.includes(slot.effort) ? slot.effort : (allowed.includes('High') ? 'High' : allowed[allowed.length - 1]);
    window.VPUi?.enhanceSelect?.(effSel, { variant: 'field', minWidth: 210, heading: 'Reasoning Effort' });
    window.VPUi?.syncSelect?.(effSel);
  }

  function renderAccountPicker(slotsData) {
    latestSlotsData = slotsData;
    const wrap = document.getElementById('account-picker-list');
    if (!slotsData.slots || !slotsData.slots.length) {
      selectedSlotId = '';
      const emptyBtn = mk('button', 'pick-row selected');
      emptyBtn.type = 'button';
      const left = mk('span', 'pick-left');
      left.append(
        mk('i', 'dot amber'),
        mk('span', '', 'Kho chưa có tài khoản OAuth'),
        mk('span', 'pick-sub', 'Bấm để thêm hoặc quét CLI →')
      );
      emptyBtn.append(left, mk('span', 'pick-mark', '→'));
      emptyBtn.addEventListener('click', () => {
        window.location.href = '/taikhoan.html';
      });
      document.getElementById('meta-acc').textContent = 'Chưa gắn tài khoản';
      document.getElementById('meta-model').textContent = 'Mở Kho Antigravity trước';
      wrap.replaceChildren(emptyBtn);
      return;
    }

    const options = slotsData.slots.map((s) => ({
      id: s.id,
      title: s.name + (s.planLabel ? ` (${s.planLabel})` : ''),
      sub: s.maskedEmail,
      modelLabel: `${s.modelLabel} · ${s.effort}`,
      dotClass: !s.authReady || s.limitReached ? 'dot amber' : 'dot',
    }));

    if (slotsData.summary.activeSlots > 1) {
      options.push({
        id: 'council',
        title: `Cả ${slotsData.summary.activeSlots} tài khoản cùng làm (Hội đồng + HITL)`,
        sub: 'Đấu thầu',
        modelLabel: 'Hội đồng Đa Model · HITL',
        dotClass: 'dot terra',
      });
    }

    if (!options.some((o) => o.id === selectedSlotId)) selectedSlotId = options[0].id;

    const rows = options.map((opt) => {
      const btn = mk('button', opt.id === selectedSlotId ? 'pick-row selected' : 'pick-row');
      btn.type = 'button';
      const left = mk('span', 'pick-left');
      left.append(mk('i', opt.dotClass), mk('span', '', opt.title), mk('span', 'pick-sub', opt.sub));
      const mark = mk('span', 'pick-mark', '✓');
      btn.append(left, mark);
      btn.addEventListener('click', () => {
        selectedSlotId = opt.id;
        renderAccountPicker(slotsData);
      });
      if (opt.id === selectedSlotId) {
        document.getElementById('meta-acc').textContent = opt.title;
        document.getElementById('meta-model').textContent = opt.modelLabel;
        const qBtn = document.getElementById('btn-new-quota');
        if (qBtn && window.VPUi?.bindQuotaRing) {
          const activeObj = (slotsData.slots || []).find((x) => x.id === selectedSlotId) || (slotsData.slots || [])[0] || null;
          const ring = window.VPUi.bindQuotaRing(qBtn, () => (slotsData.slots || []).find((x) => x.id === selectedSlotId) || (slotsData.slots || [])[0] || null);
          if (ring) ring.update(activeObj);
        }
      }
      return btn;
    });
    wrap.replaceChildren(...rows);
    renderNewModelEffort(slotsData);
  }

  function samePath(a, b) {
    return !!a && !!b && normPath(a) === normPath(b);
  }

  function folderItems() {
    const items = [...(wsState.addedProjects || [])];
    const act = wsState.active;
    if (act?.mode === 'project' && !items.some((x) => samePath(x.path, act.path))) {
      items.unshift({ id: act.id, name: act.name, path: act.path });
    }
    if (selectedDirName && !items.some((x) => (selectedDirPath && samePath(x.path, selectedDirPath)) || x.name === selectedDirName)) {
      items.unshift({ name: selectedDirName, path: selectedDirPath });
    }
    return items;
  }

  function selectDir(item) {
    selectedDirName = item ? item.name : '';
    selectedDirPath = item ? item.path || '' : '';
    document.getElementById('meta-dir').textContent = selectedDirName || 'Chọn thư mục';
  }

  function openPicker() {
    window.VPUi.openFolderPicker({
      currentPath: selectedDirPath || wsState.active?.path || '',
      addedProjects: wsState.addedProjects || [],
      activeProject: wsState.active,
      onSelect: (project, res) => {
        if (res?.active) wsState.active = res.active;
        if (Array.isArray(res?.addedProjects)) wsState.addedProjects = res.addedProjects;
        selectDir(project);
        rerenderFolders();
        refreshTree();
        document.getElementById('new-session-input').focus();
      },
      onListChange: (list, removed) => applyListChange(list, removed),
    });
  }

  function applyListChange(list, removed) {
    wsState.addedProjects = Array.isArray(list) ? list : (wsState.addedProjects || []);
    if (removed) {
      if (wsState.active && samePath(wsState.active.path, removed.path)) wsState.active = null;
      if ((removed.path && samePath(selectedDirPath, removed.path)) || removed.name === selectedDirName) {
        selectDir(null);
      }
    }
    rerenderFolders();
  }

  async function removeProject(proj) {
    try {
      const res = await window.VPUi.apiJson('/workspace/projects/remove', { id: proj.id || proj.path });
      applyListChange(res.addedProjects || [], proj);
    } catch (err) {
      document.getElementById('live-sess-id').textContent = err.message;
    }
  }

  function rerenderFolders() {
    renderFolderPicker();
    renderSidebarTree();
  }

  async function refreshTree() {
    const [chatList, att] = await Promise.all([
      window.VPUi.apiJson('/chat-sessions/list?summary=1').catch(() => null),
      window.VPUi.apiJson('/attention/state').catch(() => null),
    ]);
    if (chatList) nativeSessions = chatList.sessions || [];
    if (att) machineSessions = att.sessions || [];
    renderSidebarTree();
  }

  function buildPickOtherRow() {
    const btn = mk('button', 'pick-row');
    btn.type = 'button';
    const left = mk('span', 'pick-left');
    left.append(mk('span', 'mono', '+'), mk('span', '', 'Chọn thư mục khác trên máy...'));
    btn.append(left, mk('span', 'pick-mark', '⌄'));
    btn.querySelector('.pick-mark').style.opacity = '0.6';
    btn.addEventListener('click', openPicker);
    return btn;
  }

  function renderFolderPicker() {
    const wrap = document.getElementById('folder-picker-list');
    const items = folderItems();

    if (!items.length) {
      selectDir(null);
      const emptyBtn = mk('button', 'pick-row selected');
      emptyBtn.type = 'button';
      const left = mk('span', 'pick-left');
      left.append(mk('i', 'dot amber'), mk('span', '', 'Chưa ghim thư mục dự án nào'), mk('span', 'pick-sub', 'Bấm để chọn trên máy'));
      emptyBtn.append(left, mk('span', 'pick-mark', '⌄'));
      emptyBtn.addEventListener('click', openPicker);
      document.getElementById('meta-dir').textContent = 'Chưa chọn thư mục';
      wrap.replaceChildren(emptyBtn, buildPickOtherRow());
      return;
    }

    if (!items.some((x) => x.name === selectedDirName)) {
      const act = wsState.active;
      const activeMatch = act?.mode === 'project' ? items.find((x) => samePath(x.path, act.path)) : null;
      selectDir(activeMatch || items[0]);
    }

    const rows = items.map((item) => {
      const btn = mk('button', item.name === selectedDirName ? 'pick-row selected' : 'pick-row');
      btn.type = 'button';
      if (item.path) btn.title = item.path;
      const left = mk('span', 'pick-left');
      left.append(mk('span', 'mono', '▸'), mk('span', '', item.name));
      const mark = mk('span', 'pick-mark', '✓');
      btn.append(left, mark);
      btn.addEventListener('click', () => {
        selectDir(item);
        renderFolderPicker();
        renderSidebarTree();
      });
      return btn;
    });
    document.getElementById('meta-dir').textContent = selectedDirName;
    wrap.replaceChildren(...rows, buildPickOtherRow());
  }

  function renderSidebarTree() {
    const tree = document.getElementById('sidebar-session-tree');
    const addedProjects = wsState.addedProjects || [];
    const scope = folderItems();
    const collapsed = readCollapsed();
    const grouped = new Map();
    const groupProj = new Map();

    for (const ap of scope) {
      grouped.set(ap.name, []);
      groupProj.set(ap.name, ap);
    }

    for (const s of nativeSessions) {
      if (scope.length && !matchesAdded('', s.projectName, scope)) continue;
      const key = s.projectName || 'van-phong-ai';
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push({
        title: s.title,
        shortId: s.shortId,
        href: '/phien.html?session=' + encodeURIComponent(s.id),
      });
    }

    for (const m of machineSessions) {
      if (!matchesAdded(m.folder, m.project, scope)) continue;
      const key = m.project || 'Dự án';
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push({
        title: m.name,
        shortId: '#' + String(m.sessionId).slice(0, 6),
        href: '/phien.html#' + encodeURIComponent(m.platform + ':' + m.sessionId),
      });
    }

    const blocks = [];
    for (const [proj, list] of grouped.entries()) {
      const projInfo = groupProj.get(proj) || { name: proj };
      const isPinned = addedProjects.some((ap) => (projInfo.path && samePath(ap.path, projInfo.path)) || ap.name === proj);
      const isSelected = proj === selectedDirName;
      const isCollapsed = collapsed.has(proj);
      const wrap = mk('div', '');

      const rowEl = mk('div', isSelected ? 'cl-proj-row is-selected' : 'cl-proj-row');
      const head = mk('button', 'cl-proj-head');
      head.type = 'button';
      head.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
      if (projInfo.path) head.title = projInfo.path;
      const titleWrap = mk('span', 'cl-proj-title');
      const caret = mk('span', 'cl-caret', isCollapsed ? '▸' : '▾');
      titleWrap.append(caret, mk('span', '', proj));
      head.append(titleWrap, mk('span', 'mono', list.length + ' phiên'));

      const acts = mk('span', 'cl-proj-acts');
      const useBtn = mk('button', 'cl-proj-act-btn', '+');
      useBtn.type = 'button';
      useBtn.title = 'Tạo phiên mới trong ' + proj;
      useBtn.setAttribute('aria-label', 'Chọn thư mục ' + proj + ' cho phiên mới');
      useBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        selectDir(projInfo);
        renderFolderPicker();
        renderSidebarTree();
        document.getElementById('new-session-input').focus();
      });
      acts.append(useBtn);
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

      const ul = mk('div', 'cl-sess-list');
      ul.hidden = isCollapsed;
      if (!list.length) {
        ul.append(mk('div', 'cl-tree-empty', 'Chưa có phiên trong thư mục này.'));
      } else {
        for (const item of list.slice(0, 12)) {
          const a = mk('a', 'cl-sess-item');
          a.href = item.href;
          a.append(mk('span', 'cl-sess-name', item.title), mk('span', 'cl-sess-id', item.shortId));
          ul.append(a);
        }
      }

      head.addEventListener('click', () => {
        const next = readCollapsed();
        if (next.has(proj)) next.delete(proj);
        else next.add(proj);
        writeCollapsed(next);
        const nowCollapsed = next.has(proj);
        ul.hidden = nowCollapsed;
        caret.textContent = nowCollapsed ? '▸' : '▾';
        head.setAttribute('aria-expanded', nowCollapsed ? 'false' : 'true');
      });

      wrap.append(rowEl, ul);
      blocks.push(wrap);
    }

    if (!blocks.length) {
      blocks.push(mk('div', 'cl-tree-empty', 'Chưa ghim thư mục dự án nào. Bấm "+ Chọn thư mục dự án trên máy" bên dưới.'));
    }
    tree.replaceChildren(...blocks);

    const totalRunning = nativeSessions.length;
    document.getElementById('worktree-count-note').textContent =
      totalRunning > 0 ? `Đã lưu ${totalRunning} phiên có ID thật trên máy` : 'Cô lập nhánh Git cho phiên mới';
  }

  async function createRealSession(initialPrompt) {
    if (!selectedSlotId) {
      window.location.href = '/taikhoan.html';
      return;
    }
    if (!selectedDirName) {
      openPicker();
      return;
    }
    const btn = document.getElementById('btn-start-session');
    btn.disabled = true;
    try {
      const trimmedPrompt = String(initialPrompt || '').trim();
      const payload = {
        slotId: selectedSlotId,
        projectName: selectedDirName,
        useWorktree,
        hitlEnabled: permMode !== 'auto',
        mode: permMode,
        initialPrompt: '',
      };
      if (selectedDirPath) payload.projectPath = selectedDirPath;
      const res = await window.VPUi.apiJson('/chat-sessions/create', payload);
      if (trimmedPrompt && res?.session?.id) {
        try { sessionStorage.setItem('vp-pending-prompt:' + res.session.id, trimmedPrompt); } catch {}
      }
      window.location.href = '/phien.html?session=' + encodeURIComponent(res.session.id);
    } catch (err) {
      document.getElementById('live-sess-id').textContent = err.message;
      btn.disabled = false;
    }
  }

  window.addEventListener('DOMContentLoaded', async () => {
    const wtSwitch = document.getElementById('worktree-switch');
    if (window.VPUi?.getPrefs) {
      useWorktree = window.VPUi.getPrefs().worktree !== false;
      wtSwitch.classList.toggle('on', useWorktree);
      wtSwitch.setAttribute('aria-checked', useWorktree ? 'true' : 'false');
    }
    wtSwitch.addEventListener('click', () => {
      useWorktree = wtSwitch.classList.toggle('on');
      wtSwitch.setAttribute('aria-checked', useWorktree ? 'true' : 'false');
      if (window.VPUi?.setPref) window.VPUi.setPref('worktree', useWorktree);
    });

    function openHub(tabId) {
      if (!window.VPUi || !window.VPUi.openStudioHub) return;
      window.VPUi.openStudioHub({
        tab: tabId,
        addedProjects: wsState.addedProjects,
        activeProject: wsState.active,
        onOpenFolderPicker: openPicker,
        onSelectProject: (proj, res) => {
          if (res && Array.isArray(res.addedProjects)) wsState.addedProjects = res.addedProjects;
          if (res && res.active) wsState.active = res.active;
          if (proj) {
            selectedDirName = proj.name || '';
            selectedDirPath = proj.path || '';
          }
          rerenderFolders();
        },
        onClose: async () => {
          try {
            const slots = await window.VPUi.apiJson('/agy/slots');
            renderAccountPicker(slots);
          } catch {}
        },
      });
    }

    const bindHubTrigger = (sel, tabId) => {
      for (const el of document.querySelectorAll(sel)) {
        el.addEventListener('click', (e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
          e.preventDefault();
          openHub(tabId);
        });
      }
    };
    bindHubTrigger('.cl-nav a[href="/index.html"], .cl-winbar a[href="/index.html"]', '3d');
    bindHubTrigger('.cl-nav a[href="/hoi-dong.html"]', 'council');
    bindHubTrigger('.cl-nav a[href="/taikhoan.html"]', 'vault');
    const ownerBtn = document.getElementById('btn-owner-hub');
    if (ownerBtn) ownerBtn.addEventListener('click', () => openHub('general'));

    const input = document.getElementById('new-session-input');
    document.getElementById('btn-start-session').addEventListener('click', () => createRealSession(input.value.trim()));
    document.getElementById('btn-quick-create').addEventListener('click', () => createRealSession(''));
    input.addEventListener('keydown', (e) => {
      const mode = window.VPUi?.getPrefs ? window.VPUi.getPrefs().sendKey : 'enter';
      if (mode === 'ctrl-enter') {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          createRealSession(input.value.trim());
        }
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        createRealSession(input.value.trim());
      }
    });

    // Đổi Model & Reasoning Effort trực tiếp ngay tại màn Tạo phiên mới
    const newModelSel = document.getElementById('new-sess-model');
    const newEffSel = document.getElementById('new-sess-effort');
    const saveSlotPatch = async (patch) => {
      if (!selectedSlotId || selectedSlotId === 'council') return;
      const cur = (latestSlotsData?.slots || []).find((x) => x.id === selectedSlotId);
      if (cur && patch.modelId) {
        const picked = (latestSlotsData?.models || []).find((m) => m.id === patch.modelId);
        cur.modelId = patch.modelId;
        if (picked) {
          cur.modelLabel = picked.label || patch.modelId;
          if (Array.isArray(picked.efforts) && picked.efforts.length && !picked.efforts.includes(cur.effort)) {
            cur.effort = picked.efforts.includes('High') ? 'High' : picked.efforts[picked.efforts.length - 1];
          }
        }
        renderAccountPicker(latestSlotsData);
      } else if (cur && patch.effort) {
        cur.effort = patch.effort;
        renderAccountPicker(latestSlotsData);
      }
      try {
        const res = await window.VPUi.apiJson('/agy/slots', { id: selectedSlotId, ...patch });
        if (res?.vault) renderAccountPicker(res.vault);
      } catch {}
    };
    if (newModelSel) newModelSel.addEventListener('change', (e) => { if (e.target.value) saveSlotPatch({ modelId: e.target.value }); });
    if (newEffSel) newEffSel.addEventListener('change', (e) => { if (e.target.value) saveSlotPatch({ effort: e.target.value }); });

    // Các lối mở hộp chọn thư mục ngay tại trang
    document.getElementById('btn-open-folder-picker').addEventListener('click', openPicker);
    const moreFolderBtn = document.getElementById('btn-setup-more-folder');
    if (moreFolderBtn) moreFolderBtn.addEventListener('click', openPicker);
    const metaDir = document.getElementById('meta-dir');
    metaDir.addEventListener('click', openPicker);
    metaDir.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openPicker();
      }
    });

    const [slotsData, ws, chatList, att, council] = await Promise.all([
      window.VPUi.apiJson('/agy/slots').catch(() => ({ slots: [], summary: { activeSlots: 0 } })),
      window.VPUi.apiJson('/workspace/status').catch(() => ({ active: null, addedProjects: [] })),
      window.VPUi.apiJson('/chat-sessions/list?summary=1').catch(() => ({ sessions: [] })),
      window.VPUi.apiJson('/attention/state').catch(() => ({ sessions: [] })),
      window.VPUi.apiJson('/council/state').catch(() => ({ runs: [] })),
    ]);

    const pendingCouncil = (council.runs || []).filter((r) => r.status === 'awaiting_hitl').length;
    const cBadge = document.getElementById('new-council-badge');
    if (cBadge) {
      cBadge.hidden = pendingCouncil === 0;
      cBadge.textContent = pendingCouncil > 0 ? String(pendingCouncil) : '';
    }

    wsState = { active: ws.active || null, addedProjects: ws.addedProjects || [] };
    nativeSessions = chatList.sessions || [];
    machineSessions = att.sessions || [];
    renderAccountPicker(slotsData);
    rerenderFolders();
    renderModePicker();
    if (params.get('pickFolder') === '1') openPicker();
    try {
      if (window.VPI18n && typeof window.VPI18n.applyDom === 'function') window.VPI18n.applyDom(document);
    } catch {}
  });
})();
