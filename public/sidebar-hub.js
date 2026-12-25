/* Văn phòng AI — Trung tâm thanh bên kiểu Claude Desktop.
   Gồm: Tìm kiếm toàn cục, Thư viện, Tiện ích, Lịch tự động, Khám phá, mục Thêm (popover) và Tùy chỉnh thanh bên.
   API: window.VPSidebarHub. Chỉ dựng giao diện bằng createElement / textContent / replaceChildren,
   0 phụ thuộc, 0 tài nguyên ngoài, chỉ gọi API cục bộ cùng gốc. */
(function (root) {
  'use strict';

  const doc = root.document;
  const STORE_KEY = 'vp-sidebar-config';
  const CONFIG_EVENT = 'vp-sidebar-config-change';
  const ITEM_KEYS = ['search', 'projects', 'library', 'plugins', 'scheduled', 'explore'];
  const PLACES = ['main', 'more', 'hidden'];
  const DEFAULT_CONFIG = Object.freeze({
    search: 'main',
    projects: 'main',
    library: 'main',
    plugins: 'main',
    scheduled: 'more',
    explore: 'more',
  });

  // Nhãn từng mục: khóa i18n + chữ dự phòng tiếng Việt + ký hiệu dự phòng khi không lấy được icon từ thanh bên.
  const ITEM_META = {
    search: { key: 'nav.search', fb: 'Tìm kiếm', glyph: '⌕', beta: false },
    projects: { key: 'nav.projects', fb: 'Dự án', glyph: '◫', beta: true },
    library: { key: 'nav.library', fb: 'Thư viện', glyph: '▥', beta: false },
    plugins: { key: 'nav.plugins', fb: 'Tiện ích', glyph: '⧉', beta: false },
    scheduled: { key: 'nav.scheduled', fb: 'Lịch tự động', glyph: '◷', beta: false },
    explore: { key: 'nav.explore', fb: 'Khám phá', glyph: '✦', beta: true },
  };

  const BADGE_TONE = {
    Code: 'sage',
    Artifact: 'plum',
    Debug: 'terra',
    Plan: 'amber',
    'Hội đồng': 'plum',
    Docs: 'sage',
  };

  // ---------------------------------------------------------------------------
  // Tiện ích chung
  // ---------------------------------------------------------------------------

  function lang() {
    try {
      return root.VPI18n && typeof root.VPI18n.getLang === 'function' ? root.VPI18n.getLang() : 'vi';
    } catch {
      return 'vi';
    }
  }

  function fillVars(str, vars) {
    if (!vars) return String(str);
    return String(str).replace(/\{(\w+)\}/g, (m, name) =>
      Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : m);
  }

  function t(key, fb, vars) {
    const I = root.VPI18n;
    try {
      if (I && typeof I.has === 'function' && I.has(key)) return I.t(key, vars);
    } catch {}
    return fillVars(fb, vars);
  }

  function el(tag, opts, kids) {
    const node = doc.createElement(tag);
    let deferredValue;
    if (opts) {
      for (const name of Object.keys(opts)) {
        const v = opts[name];
        if (v === undefined || v === null || v === false) continue;
        if (name === 'class') node.className = v;
        else if (name === 'text') node.textContent = String(v);
        else if (name === 'on') {
          for (const ev of Object.keys(v)) node.addEventListener(ev, v[ev]);
        } else if (name === 'dataset') Object.assign(node.dataset, v);
        else if (name === 'value') deferredValue = v;
        else if (name === 'checked' || name === 'disabled' || name === 'hidden' || name === 'selected') node[name] = !!v;
        else node.setAttribute(name, v === true ? '' : String(v));
      }
    }
    if (kids !== undefined && kids !== null) {
      const list = Array.isArray(kids) ? kids : [kids];
      for (const kid of list) {
        if (kid === undefined || kid === null || kid === false) continue;
        node.appendChild(typeof kid === 'string' ? doc.createTextNode(kid) : kid);
      }
    }
    if (deferredValue !== undefined) node.value = deferredValue;
    return node;
  }

  function normSearch(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .trim();
  }

  function ctxCall(ctx, name, ...args) {
    if (ctx && typeof ctx[name] === 'function') {
      try {
        return ctx[name](...args);
      } catch (err) {
        if (root.console) root.console.error('[VPSidebarHub]', name, err);
      }
    }
    return undefined;
  }

  function projectPath(ctx) {
    const v = ctxCall(ctx, 'getProjectPath');
    return typeof v === 'string' ? v : '';
  }

  function projectName(ctx) {
    const v = ctxCall(ctx, 'getProjectName');
    return typeof v === 'string' ? v : '';
  }

  async function api(method, url, body) {
    const init = { method, headers: { Accept: 'application/json' }, credentials: 'same-origin' };
    if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await root.fetch(url, init);
    } catch {
      throw new Error(t('sb.offline', 'Không kết nối được máy chủ cục bộ.'));
    }
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = null;
    }
    if (!res.ok) {
      const msg = data && data.error ? data.error : t('sb.httpError', 'Máy chủ trả lỗi {code}.', { code: res.status });
      throw new Error(msg);
    }
    return data || {};
  }

  function relTime(iso) {
    const ms = Date.parse(iso || '');
    if (!ms) return '';
    const diffSec = Math.round((ms - Date.now()) / 1000);
    const abs = Math.abs(diffSec);
    const units = [
      ['day', 86400],
      ['hour', 3600],
      ['minute', 60],
    ];
    try {
      const fmt = new Intl.RelativeTimeFormat(lang(), { numeric: 'auto' });
      for (const [unit, size] of units) {
        if (abs >= size) return fmt.format(Math.round(diffSec / size), unit);
      }
      return fmt.format(diffSec, 'second');
    } catch {
      return new Date(ms).toLocaleString();
    }
  }

  function intervalLabel(mins) {
    const m = Number(mins) || 0;
    if (m > 0 && m % 1440 === 0) return t('sb.sch.everyDays', 'Mỗi {n} ngày', { n: m / 1440 });
    if (m > 0 && m % 60 === 0) return t('sb.sch.everyHours', 'Mỗi {n} giờ', { n: m / 60 });
    return t('sb.sch.everyMinutes', 'Mỗi {n} phút', { n: m });
  }

  function iconFor(key) {
    // Tái dùng icon SVG có sẵn trên thanh bên (phien.html) để popover/bảng tùy chỉnh đồng bộ hình ảnh.
    try {
      const svg = doc.querySelector('.cl-nav-link[data-sb-key="' + key + '"] svg');
      if (svg) {
        const clone = svg.cloneNode(true);
        clone.removeAttribute('id');
        clone.setAttribute('aria-hidden', 'true');
        return el('span', { class: 'sb-ico', 'aria-hidden': 'true' }, clone);
      }
    } catch {}
    const meta = ITEM_META[key];
    return el('span', { class: 'sb-ico sb-ico-glyph', 'aria-hidden': 'true', text: meta ? meta.glyph : '•' });
  }

  function betaBadge() {
    return el('span', { class: 'cl-nav-beta', text: t('nav.beta', 'Beta') });
  }

  function itemLabel(key) {
    const meta = ITEM_META[key];
    return meta ? t(meta.key, meta.fb) : key;
  }

  function dispatch(name, detail) {
    try {
      if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
        root.dispatchEvent(new root.CustomEvent(name, { detail }));
      }
    } catch {}
  }

  // Nút xóa hai bước: bấm lần đầu đổi chữ thành "Bấm lần nữa để xóa", tự trở lại sau 3 giây.
  function confirmButton(label, onConfirm) {
    let armed = false;
    let timer = 0;
    const btn = el('button', { type: 'button', class: 'sb-btn sb-btn-ghost sb-btn-danger', text: label });
    btn.addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        btn.textContent = t('sb.confirmDelete', 'Bấm lần nữa để xóa');
        btn.classList.add('is-armed');
        timer = root.setTimeout(() => {
          armed = false;
          btn.textContent = label;
          btn.classList.remove('is-armed');
        }, 3000);
        return;
      }
      root.clearTimeout(timer);
      btn.disabled = true;
      try {
        await onConfirm();
      } finally {
        btn.disabled = false;
        armed = false;
        btn.textContent = label;
        btn.classList.remove('is-armed');
      }
    });
    return btn;
  }

  function switchButton(on, labelText, onChange) {
    const btn = el('button', {
      type: 'button',
      class: 'rb-switch' + (on ? ' on' : ''),
      role: 'switch',
      'aria-checked': on ? 'true' : 'false',
      'aria-label': labelText,
      title: on ? t('sb.on', 'Đang bật') : t('sb.off', 'Đang tắt'),
    });
    let state = !!on;
    let busy = false;
    const paint = () => {
      btn.classList.toggle('on', state);
      btn.setAttribute('aria-checked', state ? 'true' : 'false');
      btn.title = state ? t('sb.on', 'Đang bật') : t('sb.off', 'Đang tắt');
    };
    btn.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      const prev = state;
      state = !state;
      paint();
      try {
        const ok = await onChange(state);
        if (ok === false) {
          state = prev;
          paint();
        }
      } catch {
        state = prev;
        paint();
      } finally {
        busy = false;
      }
    });
    return btn;
  }

  function segmented(options, current, onPick, extraClass) {
    const wrap = el('div', { class: 'sb-seg-3' + (extraClass ? ' ' + extraClass : ''), role: 'radiogroup' });
    const buttons = options.map((opt) => {
      const b = el('button', {
        type: 'button',
        class: 'sb-seg-btn' + (opt.value === current ? ' active' : ''),
        role: 'radio',
        'aria-checked': opt.value === current ? 'true' : 'false',
        text: opt.label,
        dataset: { value: opt.value },
      });
      b.addEventListener('click', () => {
        for (const other of buttons) {
          const on = other === b;
          other.classList.toggle('active', on);
          other.setAttribute('aria-checked', on ? 'true' : 'false');
        }
        onPick(opt.value);
      });
      return b;
    });
    wrap.replaceChildren(...buttons);
    return wrap;
  }

  function emptyState(text) {
    return el('div', { class: 'sb-empty', text });
  }

  function loadingState() {
    return el('div', { class: 'sb-empty sb-loading', text: t('common.loading', 'Đang tải…') });
  }

  function errorState(err, onRetry) {
    const box = el('div', { class: 'sb-empty sb-error' }, [
      el('div', { text: (err && err.message) || t('common.error', 'Đã xảy ra lỗi. Vui lòng thử lại.') }),
    ]);
    if (onRetry) {
      box.appendChild(el('button', {
        type: 'button',
        class: 'sb-btn sb-btn-ghost',
        text: t('common.retry', 'Thử lại'),
        on: { click: onRetry },
      }));
    }
    return box;
  }

  // ---------------------------------------------------------------------------
  // Cấu hình thanh bên
  // ---------------------------------------------------------------------------

  function normConfig(raw) {
    const out = Object.assign({}, DEFAULT_CONFIG);
    if (raw && typeof raw === 'object') {
      for (const k of ITEM_KEYS) {
        if (PLACES.includes(raw[k])) out[k] = raw[k];
      }
    }
    return out;
  }

  function getConfig() {
    try {
      const v = root.localStorage ? root.localStorage.getItem(STORE_KEY) : null;
      return normConfig(v ? JSON.parse(v) : null);
    } catch {
      return normConfig(null);
    }
  }

  function setConfig(cfg) {
    const next = normConfig(Object.assign({}, getConfig(), cfg && typeof cfg === 'object' ? cfg : {}));
    try {
      if (root.localStorage) root.localStorage.setItem(STORE_KEY, JSON.stringify(next));
    } catch {}
    dispatch(CONFIG_EVENT, { config: next });
    return next;
  }

  // ---------------------------------------------------------------------------
  // Khung hộp thoại dùng chung (chỉ một hộp thoại mở tại một thời điểm)
  // ---------------------------------------------------------------------------

  let activeModal = null;
  let activePopover = null;

  function closeModal() {
    if (!activeModal) return;
    const m = activeModal;
    activeModal = null;
    doc.removeEventListener('keydown', m.onKey, true);
    if (m.backdrop.parentNode) m.backdrop.parentNode.removeChild(m.backdrop);
    if (typeof m.onClose === 'function') {
      try { m.onClose(); } catch {}
    }
    if (m.returnFocus && typeof m.returnFocus.focus === 'function' && doc.contains(m.returnFocus)) {
      try { m.returnFocus.focus(); } catch {}
    }
  }

  function openModal(opts) {
    closePopover();
    closeModal();
    const returnFocus = doc.activeElement;
    const titleId = 'sb-modal-title-' + Math.random().toString(36).slice(2, 8);
    const closeBtn = el('button', {
      type: 'button',
      class: 'sb-modal-close',
      'aria-label': t('common.close', 'Đóng'),
      title: t('common.close', 'Đóng') + ' (Esc)',
      text: '✕',
    });
    const titleNode = el('h2', { class: 'sb-modal-title', id: titleId }, [
      el('span', { text: opts.title }),
      opts.beta ? betaBadge() : null,
    ]);
    const subNode = opts.subtitle ? el('p', { class: 'sb-modal-sub', text: opts.subtitle }) : null;
    const head = el('div', { class: 'sb-modal-head' }, [
      el('div', { class: 'sb-modal-head-text' }, [titleNode, subNode]),
      opts.headExtra || null,
      closeBtn,
    ]);
    const body = el('div', { class: 'sb-modal-body' });
    const status = el('div', { class: 'sb-modal-status', role: 'status', 'aria-live': 'polite' });
    const foot = el('div', { class: 'sb-modal-foot' }, [status]);
    const modal = el('div', {
      class: 'sb-modal' + (opts.size ? ' sb-modal-' + opts.size : ''),
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
    }, [head, body, foot]);
    const backdrop = el('div', { class: 'sb-modal-backdrop' }, modal);

    let downOnBackdrop = false;
    backdrop.addEventListener('mousedown', (e) => { downOnBackdrop = e.target === backdrop; });
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop && downOnBackdrop) closeModal();
      downOnBackdrop = false;
    });
    closeBtn.addEventListener('click', closeModal);

    const onKey = (e) => {
      if (!activeModal || activeModal.backdrop !== backdrop) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
        return;
      }
      if (e.key === 'Tab') {
        const focusables = Array.from(modal.querySelectorAll(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )).filter((n) => n.offsetParent !== null || n === doc.activeElement);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && doc.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && doc.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    doc.addEventListener('keydown', onKey, true);

    const handle = {
      backdrop,
      modal,
      head,
      body,
      foot,
      onKey,
      returnFocus,
      reopen: opts.reopen || null,
      onClose: opts.onClose || null,
      close: closeModal,
      setStatus(text, tone) {
        status.textContent = text || '';
        status.className = 'sb-modal-status' + (tone ? ' is-' + tone : '');
      },
      setFoot(nodes) {
        foot.replaceChildren(status, ...(nodes || []));
      },
    };
    activeModal = handle;
    doc.body.appendChild(backdrop);
    root.requestAnimationFrame(() => {
      backdrop.classList.add('is-open');
      const target = opts.initialFocus || modal.querySelector('input, textarea, select') || closeBtn;
      try { target.focus(); } catch {}
    });
    return handle;
  }

  // ---------------------------------------------------------------------------
  // Popover "Thêm"
  // ---------------------------------------------------------------------------

  function closePopover() {
    if (!activePopover) return;
    const p = activePopover;
    activePopover = null;
    doc.removeEventListener('mousedown', p.onDown, true);
    doc.removeEventListener('keydown', p.onKey, true);
    root.removeEventListener('resize', p.onResize);
    root.removeEventListener('blur', p.onBlur);
    if (p.node.parentNode) p.node.parentNode.removeChild(p.node);
    if (p.anchor) {
      p.anchor.setAttribute('aria-expanded', 'false');
      p.anchor.classList.remove('is-open');
    }
  }

  function runItem(key, ctx) {
    const handlerName = 'on' + key.charAt(0).toUpperCase() + key.slice(1);
    if (ctx && typeof ctx[handlerName] === 'function') {
      ctxCall(ctx, handlerName);
      return;
    }
    switch (key) {
      case 'search': openSearchModal(ctx); break;
      case 'projects': ctxCall(ctx, 'onOpenProjects'); break;
      case 'library': openLibraryModal(ctx); break;
      case 'plugins': openPluginsModal(ctx); break;
      case 'scheduled': openScheduledModal(ctx); break;
      case 'explore': openExploreModal(ctx); break;
      default: break;
    }
  }

  function placePopover(node, anchor) {
    const rect = anchor.getBoundingClientRect();
    const vw = root.innerWidth || doc.documentElement.clientWidth;
    const vh = root.innerHeight || doc.documentElement.clientHeight;
    const w = node.offsetWidth;
    const h = node.offsetHeight;
    const gap = 8;
    let left = rect.right + gap;
    if (left + w > vw - gap) left = Math.max(gap, rect.left);
    let top = rect.top - 4;
    if (top + h > vh - gap) top = Math.max(gap, rect.bottom - h + 4);
    if (top + h > vh - gap) top = Math.max(gap, vh - gap - h);
    node.style.left = Math.round(left) + 'px';
    node.style.top = Math.round(top) + 'px';
  }

  function openMorePopover(anchorEl, handlers) {
    const ctx = handlers || {};
    if (activePopover && activePopover.anchor === anchorEl) {
      closePopover();
      return null;
    }
    closePopover();
    const cfg = getConfig();
    const node = el('div', { class: 'sb-more-popover', role: 'menu', 'aria-label': t('nav.more', 'Thêm') });
    const items = [];

    const makeItem = (iconNode, label, beta, onPick, extraClass) => {
      const b = el('button', {
        type: 'button',
        class: 'sb-more-item' + (extraClass ? ' ' + extraClass : ''),
        role: 'menuitem',
        tabindex: '-1',
      }, [iconNode, el('span', { class: 'sb-more-label', text: label }), beta ? betaBadge() : null]);
      b.addEventListener('click', () => {
        closePopover();
        onPick();
      });
      items.push(b);
      return b;
    };

    const moreKeys = ITEM_KEYS.filter((k) => cfg[k] === 'more');
    for (const key of moreKeys) {
      node.appendChild(makeItem(iconFor(key), itemLabel(key), ITEM_META[key].beta, () => runItem(key, ctx)));
    }
    if (!moreKeys.length) {
      node.appendChild(el('div', { class: 'sb-more-empty', text: t('sb.more.empty', 'Mọi mục đều đang ở thanh bên.') }));
    }
    node.appendChild(el('div', { class: 'sb-more-sep', role: 'separator' }));
    node.appendChild(makeItem(
      el('span', { class: 'sb-ico sb-ico-glyph', 'aria-hidden': 'true', text: '⚙' }),
      t('nav.editSidebar', 'Tùy chỉnh thanh bên…'),
      false,
      () => {
        if (typeof ctx.onEditSidebar === 'function') ctxCall(ctx, 'onEditSidebar');
        else openEditSidebarModal(ctx);
      },
      'sb-more-edit'
    ));

    doc.body.appendChild(node);
    placePopover(node, anchorEl);

    const onDown = (e) => {
      if (node.contains(e.target)) return;
      if (anchorEl && anchorEl.contains(e.target)) return; // nút Thêm tự bật/tắt bằng click
      closePopover();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closePopover();
        try { anchorEl.focus(); } catch {}
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        const idx = items.indexOf(doc.activeElement);
        let next;
        if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = items.length - 1;
        else if (e.key === 'ArrowDown') next = idx < 0 ? 0 : (idx + 1) % items.length;
        else next = idx < 0 ? items.length - 1 : (idx - 1 + items.length) % items.length;
        if (items[next]) items[next].focus();
      } else if (e.key === 'Tab') {
        closePopover();
      }
    };
    const onResize = () => closePopover();
    const onBlur = () => closePopover();
    doc.addEventListener('mousedown', onDown, true);
    doc.addEventListener('keydown', onKey, true);
    root.addEventListener('resize', onResize);
    root.addEventListener('blur', onBlur);

    if (anchorEl) {
      anchorEl.setAttribute('aria-expanded', 'true');
      anchorEl.classList.add('is-open');
    }
    activePopover = { node, anchor: anchorEl, onDown, onKey, onResize, onBlur };
    root.requestAnimationFrame(() => {
      node.classList.add('is-open');
      if (items[0]) items[0].focus();
    });
    return node;
  }

  // ---------------------------------------------------------------------------
  // Thư viện: đọc chi tiết một mục để mở artifact / chèn mẫu lệnh
  // ---------------------------------------------------------------------------

  function artifactKind(item) {
    const l = String((item && item.lang) || '').toLowerCase();
    return l === 'svg' ? 'svg' : 'html';
  }

  function useLibraryItem(item, ctx) {
    if (!item) return;
    if (item.kind === 'artifact') {
      ctxCall(ctx, 'onOpenArtifact', { html: String(item.content || ''), title: item.title || '', kind: artifactKind(item) });
    } else {
      ctxCall(ctx, 'onInsertPrompt', String(item.content || ''));
    }
  }

  async function fetchLibraryItem(id) {
    const data = await api('GET', '/library/list');
    const items = Array.isArray(data.items) ? data.items : [];
    return items.find((x) => x.id === id) || null;
  }

  // ---------------------------------------------------------------------------
  // Tìm kiếm toàn cục
  // ---------------------------------------------------------------------------

  function openSearchModal(ctx) {
    const input = el('input', {
      type: 'search',
      class: 'sb-search-input',
      placeholder: t('sb.search.placeholder', 'Tìm phiên chat, dự án, thư viện, tiện ích…'),
      'aria-label': t('nav.search', 'Tìm kiếm'),
      autocomplete: 'off',
      spellcheck: 'false',
    });
    const m = openModal({
      title: t('sb.search.title', 'Tìm kiếm'),
      size: 'search',
      headExtra: null,
      initialFocus: input,
      reopen: () => openSearchModal(ctx),
    });
    m.modal.classList.add('sb-modal-search');
    const bar = el('div', { class: 'sb-search-bar' }, [
      el('span', { class: 'sb-search-glyph', 'aria-hidden': 'true', text: '⌕' }),
      input,
      el('kbd', { class: 'sb-kbd', text: 'Esc' }),
    ]);
    const results = el('div', { class: 'sb-search-results', role: 'listbox', 'aria-label': t('sb.search.results', 'Kết quả') });
    m.body.replaceChildren(bar, results);
    m.setStatus(t('sb.search.hint', '↑↓ để chọn · Enter để mở · Ctrl+Shift+F mở nhanh'));

    let seq = 0;
    let timer = 0;
    let rows = [];
    let cursor = -1;

    const setCursor = (i) => {
      if (!rows.length) { cursor = -1; return; }
      cursor = (i + rows.length) % rows.length;
      rows.forEach((r, idx) => {
        r.node.classList.toggle('is-active', idx === cursor);
        r.node.setAttribute('aria-selected', idx === cursor ? 'true' : 'false');
      });
      const node = rows[cursor].node;
      if (typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest' });
    };

    const activate = async (row) => {
      if (!row) return;
      const it = row.item;
      if (row.type === 'session') {
        closeModal();
        ctxCall(ctx, 'onSelectSession', it.id);
      } else if (row.type === 'project') {
        closeModal();
        ctxCall(ctx, 'onOpenProjects', it);
      } else if (row.type === 'library') {
        m.setStatus(t('common.loading', 'Đang tải…'));
        try {
          const full = await fetchLibraryItem(it.id);
          if (!full) throw new Error(t('sb.lib.missing', 'Mục này không còn trong Thư viện.'));
          closeModal();
          useLibraryItem(full, ctx);
        } catch (err) {
          m.setStatus(err.message, 'error');
        }
      } else if (row.type === 'plugin') {
        openPluginsModal(ctx, { focusId: it.id });
      }
    };

    const section = (label, list, type, render) => {
      if (!list.length) return null;
      const box = el('div', { class: 'sb-search-section' }, [
        el('div', { class: 'sb-section-label', text: label + ' · ' + list.length }),
      ]);
      for (const it of list) {
        const info = render(it);
        const node = el('div', {
          class: 'sb-list-row sb-search-row',
          role: 'option',
          tabindex: '-1',
          'aria-selected': 'false',
        }, [
          el('span', { class: 'sb-row-ico', 'aria-hidden': 'true', text: info.glyph }),
          el('div', { class: 'sb-list-main' }, [
            el('div', { class: 'sb-list-title', text: info.title }),
            info.meta ? el('div', { class: 'sb-list-meta', text: info.meta }) : null,
          ]),
          info.chip ? el('span', { class: 'sb-chip' + (info.chipTone ? ' sb-chip-' + info.chipTone : ''), text: info.chip }) : null,
        ]);
        const row = { node, item: it, type };
        node.addEventListener('click', () => activate(row));
        node.addEventListener('mousemove', () => {
          const idx = rows.indexOf(row);
          if (idx !== cursor) setCursor(idx);
        });
        rows.push(row);
        box.appendChild(node);
      }
      return box;
    };

    const render = (data, q) => {
      rows = [];
      cursor = -1;
      const sessions = Array.isArray(data.sessions) ? data.sessions : [];
      const projects = Array.isArray(data.projects) ? data.projects : [];
      const library = Array.isArray(data.library) ? data.library : [];
      const plugins = Array.isArray(data.plugins) ? data.plugins : [];
      const blocks = [
        section(t('sb.search.sessions', 'Phiên chat'), sessions, 'session', (s) => ({
          glyph: '◌',
          title: s.title || s.shortId || s.id,
          meta: [s.projectName, relTime(s.updatedAt)].filter(Boolean).join(' · '),
        })),
        section(t('sb.search.projects', 'Dự án'), projects, 'project', (p) => ({
          glyph: '◫',
          title: p.name || p.id,
          meta: t('sb.search.openProject', 'Mở bộ chọn thư mục dự án'),
        })),
        section(t('sb.search.library', 'Thư viện'), library, 'library', (it) => ({
          glyph: it.kind === 'artifact' ? '‹›' : '¶',
          title: it.title || it.id,
          meta: it.summary || '',
          chip: it.kind === 'artifact' ? 'Artifact' : t('sb.lib.kindPrompt', 'Mẫu lệnh'),
          chipTone: it.kind === 'artifact' ? 'plum' : 'sage',
        })),
        section(t('sb.search.plugins', 'Tiện ích'), plugins, 'plugin', (pl) => ({
          glyph: '⧉',
          title: pl.name || pl.id,
          meta: pl.source || '',
          chip: pl.enabled ? t('sb.on', 'Đang bật') : t('sb.off', 'Đang tắt'),
          chipTone: pl.enabled ? 'sage' : '',
        })),
      ].filter(Boolean);
      if (!blocks.length) {
        results.replaceChildren(emptyState(q
          ? t('sb.search.empty', 'Không tìm thấy kết quả cho “{q}”.', { q })
          : t('sb.search.nothing', 'Chưa có dữ liệu để tìm.')));
        return;
      }
      results.replaceChildren(...blocks);
      setCursor(0);
    };

    const run = async () => {
      const q = input.value.trim();
      const my = ++seq;
      const params = new URLSearchParams({ q });
      const p = projectPath(ctx);
      if (p) params.set('path', p);
      try {
        const data = await api('GET', '/workbench/search?' + params.toString());
        if (my !== seq || activeModal !== m) return;
        render(data, q);
      } catch (err) {
        if (my !== seq || activeModal !== m) return;
        results.replaceChildren(errorState(err, run));
      }
    };

    input.addEventListener('input', () => {
      root.clearTimeout(timer);
      timer = root.setTimeout(run, 160);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setCursor(cursor + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor(cursor - 1); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        if (cursor >= 0) activate(rows[cursor]);
      }
    });

    results.replaceChildren(loadingState());
    run();
    return m;
  }

  // ---------------------------------------------------------------------------
  // Thư viện (Artifact + Mẫu lệnh)
  // ---------------------------------------------------------------------------

  function openLibraryModal(ctx) {
    const m = openModal({
      title: t('sb.lib.title', 'Thư viện của bạn'),
      subtitle: t('sb.lib.lead', 'Bản xem trước HTML/SVG và mẫu lệnh đã lưu trên máy, mở lại chỉ với một cú bấm.'),
      size: 'wide',
      reopen: () => openLibraryModal(ctx),
    });

    let filter = 'all';
    let query = '';
    let items = [];
    const listBox = el('div', { class: 'sb-list' });

    const seg = segmented([
      { value: 'all', label: t('sb.lib.all', 'Tất cả') },
      { value: 'artifact', label: t('sb.lib.artifact', 'Artifact') },
      { value: 'prompt', label: t('sb.lib.prompt', 'Mẫu lệnh') },
    ], filter, (v) => { filter = v; paint(); });

    const search = el('input', {
      type: 'search',
      class: 'sb-input sb-input-sm',
      placeholder: t('sb.lib.filter', 'Lọc theo tên…'),
      'aria-label': t('sb.lib.filter', 'Lọc theo tên…'),
    });
    search.addEventListener('input', () => { query = normSearch(search.value); paint(); });

    const newBtn = el('button', { type: 'button', class: 'sb-btn sb-btn-primary', text: t('sb.lib.new', '+ Lưu mẫu mới') });

    // Biểu mẫu lưu nhanh
    const fKind = el('select', { class: 'sb-input', 'aria-label': t('sb.lib.kind', 'Loại') }, [
      el('option', { value: 'prompt', text: t('sb.lib.kindPrompt', 'Mẫu lệnh') }),
      el('option', { value: 'artifact', text: t('sb.lib.kindArtifact', 'Artifact HTML/SVG') }),
    ]);
    const fLang = el('select', { class: 'sb-input', 'aria-label': t('sb.lib.lang', 'Định dạng') }, [
      el('option', { value: 'html', text: 'HTML' }),
      el('option', { value: 'svg', text: 'SVG' }),
    ]);
    const fTitle = el('input', {
      type: 'text',
      class: 'sb-input',
      maxlength: '90',
      placeholder: t('sb.lib.titlePh', 'Tên gợi nhớ, ví dụ: Rà soát bảo mật nhanh'),
      'aria-label': t('sb.lib.titleLabel', 'Tên'),
    });
    const fContent = el('textarea', {
      class: 'sb-input sb-textarea',
      rows: '6',
      placeholder: t('sb.lib.contentPh', 'Nội dung mẫu lệnh hoặc mã HTML/SVG…'),
      'aria-label': t('sb.lib.content', 'Nội dung'),
    });
    const langField = el('label', { class: 'sb-field', hidden: true }, [
      el('span', { class: 'sb-field-label', text: t('sb.lib.lang', 'Định dạng') }), fLang,
    ]);
    fKind.addEventListener('change', () => { langField.hidden = fKind.value !== 'artifact'; });
    const fSave = el('button', { type: 'submit', class: 'sb-btn sb-btn-primary', text: t('common.save', 'Lưu') });
    const fCancel = el('button', { type: 'button', class: 'sb-btn sb-btn-ghost', text: t('common.cancel', 'Hủy') });
    const form = el('form', { class: 'sb-form', hidden: true }, [
      el('div', { class: 'sb-form-grid' }, [
        el('label', { class: 'sb-field' }, [el('span', { class: 'sb-field-label', text: t('sb.lib.kind', 'Loại') }), fKind]),
        langField,
        el('label', { class: 'sb-field sb-field-wide' }, [el('span', { class: 'sb-field-label', text: t('sb.lib.titleLabel', 'Tên') }), fTitle]),
      ]),
      el('label', { class: 'sb-field' }, [el('span', { class: 'sb-field-label', text: t('sb.lib.content', 'Nội dung') }), fContent]),
      el('div', { class: 'sb-form-actions' }, [fCancel, fSave]),
    ]);

    const toggleForm = (show) => {
      form.hidden = !show;
      newBtn.hidden = show;
      if (show) fContent.focus();
    };
    newBtn.addEventListener('click', () => toggleForm(true));
    fCancel.addEventListener('click', () => toggleForm(false));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const content = fContent.value;
      if (!content.trim()) {
        m.setStatus(t('sb.lib.needContent', 'Hãy nhập nội dung trước khi lưu.'), 'error');
        fContent.focus();
        return;
      }
      fSave.disabled = true;
      try {
        const kind = fKind.value === 'artifact' ? 'artifact' : 'prompt';
        await api('POST', '/library/save', {
          kind,
          title: fTitle.value.trim(),
          lang: kind === 'artifact' ? fLang.value : 'markdown',
          content,
        });
        fTitle.value = '';
        fContent.value = '';
        toggleForm(false);
        m.setStatus(t('sb.lib.saved', 'Đã lưu vào Thư viện.'), 'ok');
        await load();
      } catch (err) {
        m.setStatus(err.message, 'error');
      } finally {
        fSave.disabled = false;
      }
    });

    const toolbar = el('div', { class: 'sb-toolbar' }, [seg, search, el('span', { class: 'sb-spacer' }), newBtn]);
    m.body.replaceChildren(toolbar, form, listBox);

    function paint() {
      const shown = items.filter((it) => {
        if (filter === 'artifact' && it.kind !== 'artifact') return false;
        if (filter === 'prompt' && it.kind === 'artifact') return false;
        if (query && !normSearch((it.title || '') + ' ' + (it.summary || '')).includes(query)) return false;
        return true;
      });
      if (!shown.length) {
        listBox.replaceChildren(emptyState(items.length
          ? t('sb.lib.noMatch', 'Không có mục nào khớp bộ lọc.')
          : t('sb.lib.empty', 'Thư viện còn trống. Bấm “+ Lưu mẫu mới” để thêm mẫu lệnh hoặc bản xem trước.')));
        return;
      }
      listBox.replaceChildren(...shown.map((it) => {
        const isArt = it.kind === 'artifact';
        const actions = el('div', { class: 'sb-list-actions' });
        if (isArt) {
          actions.appendChild(el('button', {
            type: 'button',
            class: 'sb-btn sb-btn-soft',
            text: t('sb.lib.preview', 'Xem trực tiếp'),
            on: { click: () => { closeModal(); useLibraryItem(it, ctx); } },
          }));
        } else {
          actions.appendChild(el('button', {
            type: 'button',
            class: 'sb-btn sb-btn-soft',
            text: t('sb.lib.insert', 'Chèn vào chat'),
            on: { click: () => { closeModal(); useLibraryItem(it, ctx); } },
          }));
        }
        actions.appendChild(confirmButton(t('common.delete', 'Xóa'), async () => {
          try {
            await api('POST', '/library/delete', { id: it.id });
            items = items.filter((x) => x.id !== it.id);
            m.setStatus(t('sb.lib.deleted', 'Đã xóa khỏi Thư viện.'), 'ok');
            paint();
          } catch (err) {
            m.setStatus(err.message, 'error');
          }
        }));
        return el('div', { class: 'sb-list-row' }, [
          el('span', { class: 'sb-row-ico' + (isArt ? ' is-plum' : ' is-sage'), 'aria-hidden': 'true', text: isArt ? '‹›' : '¶' }),
          el('div', { class: 'sb-list-main' }, [
            el('div', { class: 'sb-list-title' }, [
              el('span', { text: it.title || it.id }),
              el('span', { class: 'sb-chip' + (isArt ? ' sb-chip-plum' : ' sb-chip-sage'), text: isArt ? String(it.lang || 'html').toUpperCase() : t('sb.lib.kindPrompt', 'Mẫu lệnh') }),
            ]),
            it.summary ? el('div', { class: 'sb-list-desc', text: it.summary }) : null,
            el('div', { class: 'sb-list-meta', text: relTime(it.updatedAt || it.createdAt) }),
          ]),
          actions,
        ]);
      }));
    }

    async function load() {
      listBox.replaceChildren(loadingState());
      try {
        const data = await api('GET', '/library/list');
        if (activeModal !== m) return;
        items = Array.isArray(data.items) ? data.items : [];
        paint();
      } catch (err) {
        if (activeModal !== m) return;
        listBox.replaceChildren(errorState(err, load));
      }
    }

    load();
    return m;
  }

  // ---------------------------------------------------------------------------
  // Tiện ích (builtin, skills, plugin, MCP)
  // ---------------------------------------------------------------------------

  function openPluginsModal(ctx, opts) {
    const focusId = opts && opts.focusId ? String(opts.focusId) : '';
    const m = openModal({
      title: t('sb.plug.title', 'Tiện ích'),
      subtitle: t('sb.plug.lead', 'Tính năng tích hợp, kỹ năng cục bộ và máy chủ MCP đã cài trên máy. Tắt mục nào thì trợ lý thôi dùng mục đó.'),
      size: 'wide',
      reopen: () => openPluginsModal(ctx, opts),
    });
    let plugins = [];
    let query = '';
    const listBox = el('div', { class: 'sb-list' });
    const search = el('input', {
      type: 'search',
      class: 'sb-input sb-input-sm',
      placeholder: t('sb.plug.filter', 'Lọc tiện ích…'),
      'aria-label': t('sb.plug.filter', 'Lọc tiện ích…'),
    });
    search.addEventListener('input', () => { query = normSearch(search.value); paint(); });
    const counter = el('span', { class: 'sb-counter' });
    const refresh = el('button', { type: 'button', class: 'sb-btn sb-btn-ghost', text: t('common.refresh', 'Làm mới'), on: { click: () => load() } });
    m.body.replaceChildren(el('div', { class: 'sb-toolbar' }, [search, counter, el('span', { class: 'sb-spacer' }), refresh]), listBox);

    const groups = [
      { id: 'builtin', label: t('sb.plug.builtin', 'Tích hợp sẵn'), match: (p) => p.category === 'builtin' },
      { id: 'skill', label: t('sb.plug.skill', 'Kỹ năng cục bộ'), match: (p) => p.category === 'skill' },
      { id: 'plugin', label: t('sb.plug.plugin', 'Plugin & MCP'), match: (p) => p.category !== 'builtin' && p.category !== 'skill' },
    ];

    const paintCounter = () => {
      const on = plugins.filter((p) => p.enabled).length;
      counter.textContent = t('sb.plug.count', '{on}/{total} đang bật', { on, total: plugins.length });
    };

    function paint() {
      paintCounter();
      const shown = plugins.filter((p) => !query || normSearch([p.name, p.description, p.source].join(' ')).includes(query));
      const blocks = [];
      let focusNode = null;
      for (const g of groups) {
        const list = shown.filter(g.match);
        if (!list.length) continue;
        const box = el('div', { class: 'sb-group' }, [el('div', { class: 'sb-section-label', text: g.label + ' · ' + list.length })]);
        for (const p of list) {
          const sw = switchButton(!!p.enabled, p.name || p.id, async (next) => {
            try {
              const res = await api('POST', '/plugins/toggle', { id: p.id, enabled: next });
              p.enabled = res && typeof res.enabled === 'boolean' ? res.enabled : next;
              paintCounter();
              m.setStatus(p.enabled
                ? t('sb.plug.enabled', 'Đã bật “{name}”.', { name: p.name || p.id })
                : t('sb.plug.disabled', 'Đã tắt “{name}”.', { name: p.name || p.id }), 'ok');
              return true;
            } catch (err) {
              m.setStatus(err.message, 'error');
              return false;
            }
          });
          const tag = p.category === 'mcp' ? 'MCP' : p.category === 'plugin' ? 'Plugin' : p.category === 'skill' ? 'Skill' : t('sb.plug.builtinTag', 'Sẵn có');
          const row = el('div', { class: 'sb-list-row' + (p.id === focusId ? ' is-focus' : '') }, [
            el('span', { class: 'sb-row-ico', 'aria-hidden': 'true', text: p.category === 'mcp' ? '⇄' : p.category === 'skill' ? '✎' : '⧉' }),
            el('div', { class: 'sb-list-main' }, [
              el('div', { class: 'sb-list-title' }, [el('span', { text: p.name || p.id }), el('span', { class: 'sb-chip', text: tag })]),
              p.description ? el('div', { class: 'sb-list-desc', text: p.description }) : null,
              p.source ? el('div', { class: 'sb-list-meta', text: p.source }) : null,
            ]),
            el('div', { class: 'sb-list-actions' }, [sw]),
          ]);
          if (p.id === focusId) focusNode = row;
          box.appendChild(row);
        }
        blocks.push(box);
      }
      if (!blocks.length) {
        listBox.replaceChildren(emptyState(plugins.length
          ? t('sb.plug.noMatch', 'Không có tiện ích nào khớp bộ lọc.')
          : t('sb.plug.empty', 'Chưa phát hiện tiện ích nào trên máy.')));
        return;
      }
      listBox.replaceChildren(...blocks);
      if (focusNode && typeof focusNode.scrollIntoView === 'function') {
        root.requestAnimationFrame(() => focusNode.scrollIntoView({ block: 'center' }));
      }
    }

    async function load() {
      listBox.replaceChildren(loadingState());
      const params = new URLSearchParams();
      const p = projectPath(ctx);
      if (p) params.set('path', p);
      try {
        const qs = params.toString();
        const data = await api('GET', '/plugins/list' + (qs ? '?' + qs : ''));
        if (activeModal !== m) return;
        plugins = Array.isArray(data.plugins) ? data.plugins : [];
        paint();
      } catch (err) {
        if (activeModal !== m) return;
        listBox.replaceChildren(errorState(err, load));
      }
    }

    load();
    return m;
  }

  // ---------------------------------------------------------------------------
  // Lịch tự động
  // ---------------------------------------------------------------------------

  const INTERVAL_PRESETS = [5, 15, 30, 60, 180, 360, 720, 1440];

  function openScheduledModal(ctx) {
    const m = openModal({
      title: t('sb.sch.title', 'Lịch tự động'),
      subtitle: t('sb.sch.lead', 'Tự chạy lệnh kiểm thử hoặc nhắc trợ lý định kỳ ngay trên máy này khi văn phòng đang mở.'),
      size: 'wide',
      reopen: () => openScheduledModal(ctx),
    });
    let schedules = [];
    const running = new Set();
    const listBox = el('div', { class: 'sb-list' });

    // Biểu mẫu tạo lịch
    let kind = 'command';
    const fName = el('input', {
      type: 'text',
      class: 'sb-input',
      maxlength: '80',
      placeholder: t('sb.sch.namePh', 'Ví dụ: Chạy kiểm thử mỗi giờ'),
      'aria-label': t('sb.sch.name', 'Tên lịch'),
    });
    const fTarget = el('textarea', {
      class: 'sb-input sb-textarea sb-textarea-sm',
      rows: '2',
      maxlength: '600',
      placeholder: t('sb.sch.targetCommandPh', 'Lệnh cần chạy, ví dụ: node tools/verify-phien.cjs'),
      'aria-label': t('sb.sch.target', 'Nội dung'),
    });
    const fInterval = el('select', { class: 'sb-input', 'aria-label': t('sb.sch.interval', 'Tần suất') },
      INTERVAL_PRESETS.map((n) => el('option', { value: String(n), text: intervalLabel(n), selected: n === 60 })));
    fInterval.value = '60';
    const kindSeg = segmented([
      { value: 'command', label: t('sb.sch.kindCommand', 'Lệnh Terminal') },
      { value: 'prompt', label: t('sb.sch.kindPrompt', 'Nhắc trợ lý') },
    ], kind, (v) => {
      kind = v;
      fTarget.placeholder = v === 'prompt'
        ? t('sb.sch.targetPromptPh', 'Nội dung nhắc trợ lý, ví dụ: Tóm tắt thay đổi Git hôm nay')
        : t('sb.sch.targetCommandPh', 'Lệnh cần chạy, ví dụ: node tools/verify-phien.cjs');
    }, 'sb-seg-2');
    const pName = projectName(ctx);
    const projectNote = el('div', {
      class: 'sb-list-meta',
      text: pName
        ? t('sb.sch.inProject', 'Chạy trong dự án: {name}', { name: pName })
        : t('sb.sch.noProject', 'Chưa chọn dự án — lịch sẽ chạy trong thư mục văn phòng.'),
    });
    const fSave = el('button', { type: 'submit', class: 'sb-btn sb-btn-primary', text: t('sb.sch.create', 'Tạo lịch') });
    const fCancel = el('button', { type: 'button', class: 'sb-btn sb-btn-ghost', text: t('common.cancel', 'Hủy') });
    const newBtn = el('button', { type: 'button', class: 'sb-btn sb-btn-primary', text: t('sb.sch.new', '+ Tạo lịch mới') });
    const form = el('form', { class: 'sb-form', hidden: true }, [
      el('div', { class: 'sb-form-grid' }, [
        el('label', { class: 'sb-field sb-field-wide' }, [el('span', { class: 'sb-field-label', text: t('sb.sch.name', 'Tên lịch') }), fName]),
        el('div', { class: 'sb-field' }, [el('span', { class: 'sb-field-label', text: t('sb.sch.kind', 'Loại') }), kindSeg]),
        el('label', { class: 'sb-field' }, [el('span', { class: 'sb-field-label', text: t('sb.sch.interval', 'Tần suất') }), fInterval]),
      ]),
      el('label', { class: 'sb-field' }, [el('span', { class: 'sb-field-label', text: t('sb.sch.target', 'Nội dung') }), fTarget]),
      el('div', { class: 'sb-form-actions' }, [projectNote, el('span', { class: 'sb-spacer' }), fCancel, fSave]),
    ]);
    const toggleForm = (show) => {
      form.hidden = !show;
      newBtn.hidden = show;
      if (show) fName.focus();
    };
    newBtn.addEventListener('click', () => toggleForm(true));
    fCancel.addEventListener('click', () => toggleForm(false));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = fName.value.trim();
      const target = fTarget.value.trim();
      if (!name) { m.setStatus(t('sb.sch.needName', 'Hãy đặt tên cho lịch.'), 'error'); fName.focus(); return; }
      if (!target) { m.setStatus(t('sb.sch.needTarget', 'Hãy nhập lệnh hoặc nội dung nhắc.'), 'error'); fTarget.focus(); return; }
      fSave.disabled = true;
      try {
        await api('POST', '/schedules/save', {
          name,
          kind,
          target,
          intervalMinutes: Number(fInterval.value) || 60,
          projectPath: projectPath(ctx),
          projectName: projectName(ctx),
          enabled: true,
        });
        fName.value = '';
        fTarget.value = '';
        toggleForm(false);
        m.setStatus(t('sb.sch.created', 'Đã tạo lịch tự động.'), 'ok');
        await load();
      } catch (err) {
        m.setStatus(err.message, 'error');
      } finally {
        fSave.disabled = false;
      }
    });

    const refresh = el('button', { type: 'button', class: 'sb-btn sb-btn-ghost', text: t('common.refresh', 'Làm mới'), on: { click: () => load() } });
    m.body.replaceChildren(el('div', { class: 'sb-toolbar' }, [el('span', { class: 'sb-spacer' }), refresh, newBtn]), form, listBox);

    const statusInfo = (s) => {
      if (running.has(s.id)) return { tone: 'running', text: t('sb.sch.running', 'Đang chạy…') };
      if (s.lastStatus === 'ok') return { tone: 'ok', text: t('sb.sch.statusOk', 'Thành công') };
      if (s.lastStatus === 'error') return { tone: 'error', text: t('sb.sch.statusError', 'Lỗi') };
      return { tone: 'idle', text: t('sb.sch.statusIdle', 'Chưa chạy') };
    };

    function rowFor(s) {
      const st = statusInfo(s);
      const runBtn = el('button', {
        type: 'button',
        class: 'sb-btn sb-btn-soft',
        text: running.has(s.id) ? t('sb.sch.running', 'Đang chạy…') : t('sb.sch.runNow', 'Chạy ngay'),
        disabled: running.has(s.id),
      });
      runBtn.addEventListener('click', async () => {
        running.add(s.id);
        paint();
        m.setStatus(t('sb.sch.runningName', 'Đang chạy “{name}”…', { name: s.name }));
        try {
          const res = await api('POST', '/schedules/run', { id: s.id });
          if (res && res.schedule) replace(res.schedule);
          const ok = res && res.schedule ? res.schedule.lastStatus !== 'error' : true;
          m.setStatus(ok
            ? t('sb.sch.ranOk', 'Đã chạy xong “{name}”.', { name: s.name })
            : t('sb.sch.ranError', '“{name}” chạy có lỗi.', { name: s.name }), ok ? 'ok' : 'error');
        } catch (err) {
          m.setStatus(err.message, 'error');
        } finally {
          running.delete(s.id);
          if (activeModal === m) paint();
        }
      });
      const sw = switchButton(!!s.enabled, s.name, async (next) => {
        try {
          const res = await api('POST', '/schedules/toggle', { id: s.id, enabled: next });
          if (res && res.schedule) replace(res.schedule, true);
          else s.enabled = next;
          return true;
        } catch (err) {
          m.setStatus(err.message, 'error');
          return false;
        }
      });
      const metaParts = [
        intervalLabel(s.intervalMinutes),
        s.projectName || '',
        s.lastRunAt ? t('sb.sch.lastRun', 'Lần chạy gần nhất {when}', { when: relTime(s.lastRunAt) }) : t('sb.sch.never', 'Chưa chạy lần nào'),
        s.enabled && s.nextRunAt ? t('sb.sch.nextRun', 'Lần tới {when}', { when: relTime(s.nextRunAt) }) : (!s.enabled ? t('sb.sch.paused', 'Đang tạm dừng') : ''),
      ].filter(Boolean);
      return el('div', { class: 'sb-list-row' + (s.enabled ? '' : ' is-muted') }, [
        el('span', { class: 'sb-status-dot is-' + st.tone, title: st.text, 'aria-label': st.text, role: 'img' }),
        el('div', { class: 'sb-list-main' }, [
          el('div', { class: 'sb-list-title' }, [
            el('span', { text: s.name }),
            el('span', { class: 'sb-chip' + (s.kind === 'prompt' ? ' sb-chip-plum' : ' sb-chip-sage'), text: s.kind === 'prompt' ? t('sb.sch.kindPrompt', 'Nhắc trợ lý') : t('sb.sch.kindCommand', 'Lệnh Terminal') }),
          ]),
          el('div', { class: 'sb-list-code', text: s.target || '' }),
          el('div', { class: 'sb-list-desc' + (s.lastStatus === 'error' ? ' is-error' : '') }, [
            el('strong', { text: st.text }),
            s.lastSummary ? ' · ' + s.lastSummary : '',
          ]),
          el('div', { class: 'sb-list-meta', text: metaParts.join(' · ') }),
        ]),
        el('div', { class: 'sb-list-actions' }, [
          runBtn,
          confirmButton(t('common.delete', 'Xóa'), async () => {
            try {
              await api('POST', '/schedules/delete', { id: s.id });
              schedules = schedules.filter((x) => x.id !== s.id);
              m.setStatus(t('sb.sch.deleted', 'Đã xóa lịch.'), 'ok');
              paint();
            } catch (err) {
              m.setStatus(err.message, 'error');
            }
          }),
          sw,
        ]),
      ]);
    }

    function replace(next, skipPaint) {
      const idx = schedules.findIndex((x) => x.id === next.id);
      if (idx >= 0) schedules[idx] = next;
      else schedules.unshift(next);
      if (!skipPaint && activeModal === m) paint();
      else if (skipPaint && activeModal === m) {
        // Cập nhật dòng meta mà không dựng lại nút gạt đang hoạt ảnh.
        root.setTimeout(() => { if (activeModal === m) paint(); }, 200);
      }
    }

    function paint() {
      if (!schedules.length) {
        listBox.replaceChildren(emptyState(t('sb.sch.empty', 'Chưa có lịch tự động nào. Bấm “+ Tạo lịch mới” để bắt đầu.')));
        return;
      }
      listBox.replaceChildren(...schedules.map(rowFor));
    }

    async function load() {
      if (!schedules.length) listBox.replaceChildren(loadingState());
      try {
        const data = await api('GET', '/schedules/list');
        if (activeModal !== m) return;
        schedules = Array.isArray(data.schedules) ? data.schedules : [];
        paint();
        if (!schedules.length) toggleForm(true);
      } catch (err) {
        if (activeModal !== m) return;
        listBox.replaceChildren(errorState(err, load));
      }
    }

    load();
    return m;
  }

  // ---------------------------------------------------------------------------
  // Khám phá (mẫu công việc)
  // ---------------------------------------------------------------------------

  function openExploreModal(ctx) {
    const m = openModal({
      title: t('sb.exp.title', 'Khám phá'),
      beta: true,
      subtitle: t('sb.exp.lead', 'Mẫu công việc dựng sẵn. Bấm một thẻ để chạy ngay trong dự án đang mở.'),
      size: 'wide',
      reopen: () => openExploreModal(ctx),
    });
    const grid = el('div', { class: 'sb-explore-grid' });
    m.body.replaceChildren(grid);
    const isEn = lang() === 'en';

    const modeLabel = (mode) => {
      if (mode === 'plan') return t('perm.plan', 'Lập kế hoạch');
      if (mode === 'auto' || mode === 'edit') return t('perm.edit', 'Tự sửa');
      return t('perm.ask', 'Hỏi trước');
    };

    const launch = (tpl) => {
      closeModal();
      if (tpl.action === 'artifact') {
        ctxCall(ctx, 'onOpenArtifact', {
          html: String(tpl.artifactHtml || ''),
          title: tpl.artifactTitle || tpl.title || '',
          kind: 'html',
        });
      } else {
        ctxCall(ctx, 'onRunTemplate', { prompt: String(tpl.prompt || ''), mode: tpl.mode || 'ask' });
      }
    };

    function paint(templates) {
      if (!templates.length) {
        grid.replaceChildren(emptyState(t('sb.exp.empty', 'Chưa có mẫu nào.')));
        return;
      }
      grid.replaceChildren(...templates.map((tpl) => {
        const title = (isEn && tpl.titleEn) || tpl.title || tpl.id;
        const desc = (isEn && tpl.descEn) || tpl.desc || '';
        const tone = BADGE_TONE[tpl.badge] || 'sage';
        const isArt = tpl.action === 'artifact';
        const card = el('button', { type: 'button', class: 'sb-explore-card', 'aria-label': title }, [
          el('div', { class: 'sb-explore-top' }, [
            el('span', { class: 'sb-explore-badge sb-chip sb-chip-' + tone, text: tpl.badge || 'Mẫu' }),
            el('span', { class: 'sb-explore-mode', text: isArt ? t('sb.exp.preview', 'Xem trực tiếp') : modeLabel(tpl.mode) }),
          ]),
          el('div', { class: 'sb-explore-title', text: title }),
          desc ? el('div', { class: 'sb-explore-desc', text: desc }) : null,
          el('div', { class: 'sb-explore-cta' }, [
            el('span', { text: isArt ? t('sb.exp.openArtifact', 'Mở bản mẫu') : t('sb.exp.run', 'Chạy mẫu này') }),
            el('span', { class: 'sb-explore-arrow', 'aria-hidden': 'true', text: '→' }),
          ]),
        ]);
        card.addEventListener('click', () => launch(tpl));
        return card;
      }));
      const first = grid.querySelector('.sb-explore-card');
      if (first) { try { first.focus(); } catch {} }
    }

    async function load() {
      grid.replaceChildren(loadingState());
      try {
        const data = await api('GET', '/explore/templates');
        if (activeModal !== m) return;
        paint(Array.isArray(data.templates) ? data.templates : []);
      } catch (err) {
        if (activeModal !== m) return;
        grid.replaceChildren(errorState(err, load));
      }
    }

    load();
    return m;
  }

  // ---------------------------------------------------------------------------
  // Tùy chỉnh thanh bên
  // ---------------------------------------------------------------------------

  function openEditSidebarModal(ctx) {
    const m = openModal({
      title: t('sb.edit.title', 'Tùy chỉnh thanh bên'),
      subtitle: t('sb.edit.lead', 'Chọn mục nào ghim ở thanh bên, mục nào gom vào “Thêm”, mục nào ẩn đi. Áp dụng ngay.'),
      reopen: () => openEditSidebarModal(ctx),
    });
    const list = el('div', { class: 'sb-list sb-edit-list' });

    function paint() {
      const cfg = getConfig();
      list.replaceChildren(...ITEM_KEYS.map((key) => {
        const meta = ITEM_META[key];
        return el('div', { class: 'sb-list-row sb-edit-row' }, [
          iconFor(key),
          el('div', { class: 'sb-list-main' }, [
            el('div', { class: 'sb-list-title' }, [el('span', { text: itemLabel(key) }), meta.beta ? betaBadge() : null]),
          ]),
          segmented([
            { value: 'main', label: t('sb.edit.main', 'Thanh bên') },
            { value: 'more', label: t('sb.edit.more', 'Trong mục Thêm') },
            { value: 'hidden', label: t('sb.edit.hidden', 'Ẩn') },
          ], cfg[key], (v) => {
            setConfig({ [key]: v });
            m.setStatus(t('sb.edit.applied', 'Đã áp dụng.'), 'ok');
          }),
        ]);
      }));
    }

    const note = el('p', { class: 'sb-edit-note', text: t('sb.edit.note', '“Tạo mới” và “Thêm” luôn hiển thị.') });
    const reset = el('button', {
      type: 'button',
      class: 'sb-btn sb-btn-ghost',
      text: t('sb.edit.reset', 'Đặt lại mặc định'),
      on: {
        click: () => {
          setConfig(DEFAULT_CONFIG);
          paint();
          m.setStatus(t('sb.edit.resetDone', 'Đã đặt lại như mặc định.'), 'ok');
        },
      },
    });
    const done = el('button', { type: 'button', class: 'sb-btn sb-btn-primary', text: t('sb.edit.done', 'Xong'), on: { click: closeModal } });
    m.body.replaceChildren(list, note);
    m.setFoot([el('span', { class: 'sb-spacer' }), reset, done]);
    paint();
    return m;
  }

  // ---------------------------------------------------------------------------
  // Đồng bộ ngôn ngữ & nhiều tab
  // ---------------------------------------------------------------------------

  if (typeof root.addEventListener === 'function') {
    root.addEventListener('vp-lang-change', () => {
      closePopover();
      if (activeModal && typeof activeModal.reopen === 'function') {
        const reopen = activeModal.reopen;
        activeModal.returnFocus = null;
        reopen();
      }
    });
    root.addEventListener('storage', (e) => {
      if (e.key === STORE_KEY) dispatch(CONFIG_EVENT, { config: getConfig() });
    });
  }

  const api_ = {
    DEFAULT_CONFIG,
    ITEM_KEYS: ITEM_KEYS.slice(),
    getConfig,
    setConfig,
    openMorePopover,
    closeMorePopover: closePopover,
    openSearchModal,
    openLibraryModal,
    openPluginsModal,
    openScheduledModal,
    openExploreModal,
    openEditSidebarModal,
    closeModal,
    isOpen: () => !!activeModal || !!activePopover,
  };

  root.VPSidebarHub = api_;
  if (typeof module === 'object' && module.exports) module.exports = api_;
})(typeof window !== 'undefined' ? window : globalThis);
