/* Văn phòng AI — Trình duyệt tích hợp & xem bản dựng trực tiếp (artifact).
   API: window.VPBrowser = { mount(containerEl, { onClose }), normalizeUrl(raw) }.
   mount() trả controller { openUrl, openArtifact, refreshPorts, getCurrentUrl, destroy }.
   Thuần DOM API: createElement + textContent, không chèn chuỗi mã HTML. */
(function (root) {
  'use strict';

  const SANDBOX = 'allow-scripts allow-forms allow-modals allow-popups';
  const VIEWPORTS = [
    { id: 'desktop', key: 'browser.desktop', fallback: 'Desktop 100%' },
    { id: 'tablet', key: 'browser.tablet', fallback: 'Tablet 768px' },
    { id: 'mobile', key: 'browser.mobile', fallback: 'Mobile 390px' },
  ];
  const FALLBACK = {
    'browser.title': 'Trình duyệt tích hợp',
    'browser.back': 'Lùi',
    'browser.forward': 'Tiến',
    'browser.reload': 'Tải lại',
    'browser.urlPlaceholder': 'Nhập địa chỉ, ví dụ localhost:3000',
    'browser.viewport': 'Khung màn hình',
    'browser.openExternal': 'Mở ngoài ↗',
    'browser.close': 'Đóng trình duyệt',
    'browser.ports': 'Máy chủ cục bộ',
    'browser.scanPorts': 'Quét cổng',
    'browser.scanning': 'Đang quét…',
    'browser.noPorts': 'Chưa thấy máy chủ cục bộ nào đang chạy',
    'browser.portsError': 'Không quét được cổng',
    'browser.blank': 'Nhập địa chỉ hoặc chọn một máy chủ cục bộ để xem.',
    'browser.note': 'Nếu trang ngoài chặn nhúng (X-Frame-Options), hãy bấm “Mở ngoài ↗”.',
    'browser.artifact': 'Bản xem trực tiếp',
    'browser.artifactError': 'Không mở được bản xem trực tiếp',
    'browser.invalidUrl': 'Địa chỉ không hợp lệ',
  };

  function tr(key, fb) {
    const i18n = root.VPI18n;
    if (i18n && typeof i18n.t === 'function') {
      const v = i18n.t(key);
      if (v && v !== key) return v;
    }
    return FALLBACK[key] || fb || key;
  }

  function mk(tag, cls, text) {
    const n = root.document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  const HTTP = 'http:';
  const HTTPS = 'https:';
  const RE_LOCAL = /^(localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1\])(:\d{1,5})?(\/.*)?$/i;
  const RE_DOMAIN = /^([a-z0-9-]+\.)+[a-z]{2,}(:\d{1,5})?(\/.*)?$/i;
  const RE_PORT_ONLY = /^:?(\d{2,5})(\/.*)?$/;

  function normalizeUrl(raw) {
    const s = String(raw || '').trim();
    if (!s || /\s/.test(s)) return null;
    if (/^https?:\/\//i.test(s)) {
      try {
        const u = new URL(s);
        return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
      } catch {
        return null;
      }
    }
    if (s.startsWith('/') && !s.startsWith('//')) return s;
    if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s)) return null; // chặn javascript:, data:, file:...
    const port = RE_PORT_ONLY.exec(s);
    if (port) {
      const n = parseInt(port[1], 10);
      return n > 0 && n < 65536 ? HTTP + '//localhost:' + n + (port[2] || '/') : null;
    }
    if (RE_LOCAL.test(s)) return HTTP + '//' + s;
    if (RE_DOMAIN.test(s)) return HTTPS + '//' + s;
    return null;
  }

  async function fetchJson(route, body) {
    const opts = body === undefined
      ? { method: 'GET', headers: { Accept: 'application/json' }, cache: 'no-store' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(body),
        };
    const res = await root.fetch(route, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
    return data;
  }

  function iconBtn(cls, glyph, key) {
    const b = mk('button', 'bp-btn ' + cls, glyph);
    b.type = 'button';
    const label = tr(key);
    b.title = label;
    b.setAttribute('aria-label', label);
    b.setAttribute('data-i18n-title', key);
    return b;
  }

  function mount(container, options) {
    if (!container || !root.document) throw new Error('VPBrowser.mount: thiếu phần tử chứa');
    const opts = options || {};
    const onClose = typeof opts.onClose === 'function' ? opts.onClose : null;

    const history = [];
    let index = -1;
    let viewport = 'desktop';
    let destroyed = false;
    let portsSeq = 0;

    // ----- Khung -----
    const pane = mk('div', 'browser-pane');
    pane.setAttribute('role', 'region');
    pane.setAttribute('aria-label', tr('browser.title'));

    const toolbar = mk('div', 'bp-toolbar');
    const backBtn = iconBtn('bp-back', '←', 'browser.back');
    const fwdBtn = iconBtn('bp-forward', '→', 'browser.forward');
    const reloadBtn = iconBtn('bp-reload', '↻', 'browser.reload');

    const form = mk('form', 'bp-url-form');
    form.setAttribute('autocomplete', 'off');
    const urlInput = mk('input', 'bp-url-input');
    urlInput.type = 'text';
    urlInput.spellcheck = false;
    urlInput.setAttribute('inputmode', 'url');
    urlInput.setAttribute('aria-label', tr('browser.urlPlaceholder'));
    urlInput.placeholder = tr('browser.urlPlaceholder');
    urlInput.setAttribute('data-i18n-placeholder', 'browser.urlPlaceholder');
    const badge = mk('span', 'bp-badge');
    badge.hidden = true;
    form.append(badge, urlInput);

    const vpSelect = mk('select', 'bp-viewport');
    vpSelect.title = tr('browser.viewport');
    vpSelect.setAttribute('aria-label', tr('browser.viewport'));
    vpSelect.setAttribute('data-i18n-title', 'browser.viewport');
    for (const v of VIEWPORTS) {
      const o = mk('option', '', tr(v.key, v.fallback));
      o.value = v.id;
      o.setAttribute('data-i18n', v.key);
      o.setAttribute('data-dot', v.id === 'desktop' ? 'sage' : (v.id === 'tablet' ? 'amber' : 'plum'));
      vpSelect.append(o);
    }

    const extBtn = mk('button', 'bp-btn bp-external', tr('browser.openExternal'));
    extBtn.type = 'button';
    extBtn.setAttribute('data-i18n', 'browser.openExternal');
    const closeBtn = iconBtn('bp-close', '×', 'browser.close');

    toolbar.append(backBtn, fwdBtn, reloadBtn, form, vpSelect, extBtn);
    if (onClose) toolbar.append(closeBtn);
    if (root.VPUi && typeof root.VPUi.enhanceSelect === 'function') {
      root.VPUi.enhanceSelect(vpSelect, { variant: 'compact', minWidth: 168, heading: tr('browser.viewport') });
    }

    const strip = mk('div', 'bp-ports-strip');
    const stripLabel = mk('span', 'bp-ports-label', tr('browser.ports'));
    stripLabel.setAttribute('data-i18n', 'browser.ports');
    const chips = mk('div', 'bp-ports-chips');
    const scanBtn = mk('button', 'bp-btn bp-scan', tr('browser.scanPorts'));
    scanBtn.type = 'button';
    strip.append(stripLabel, chips, scanBtn);

    const stage = mk('div', 'bp-stage');
    const shell = mk('div', 'bp-frame-shell');
    const frame = mk('iframe', 'bp-frame');
    frame.setAttribute('sandbox', SANDBOX);
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.setAttribute('title', tr('browser.title'));
    frame.hidden = true;
    const blank = mk('div', 'bp-blank', tr('browser.blank'));
    blank.setAttribute('data-i18n', 'browser.blank');
    shell.append(frame, blank);
    stage.append(shell);

    const note = mk('div', 'bp-note', tr('browser.note'));
    note.setAttribute('data-i18n', 'browser.note');
    note.setAttribute('role', 'status');

    pane.append(toolbar, strip, stage, note);
    container.append(pane);

    // ----- Trạng thái -----
    function setNote(text, isError) {
      note.textContent = text || tr('browser.note');
      note.classList.toggle('error', !!isError);
      if (text) note.removeAttribute('data-i18n');
      else note.setAttribute('data-i18n', 'browser.note');
    }

    function syncNav() {
      backBtn.disabled = index <= 0;
      fwdBtn.disabled = index < 0 || index >= history.length - 1;
      reloadBtn.disabled = index < 0;
      extBtn.disabled = index < 0;
    }

    function load(entry) {
      if (destroyed || !entry) return;
      frame.hidden = false;
      blank.hidden = true;
      if (frame.getAttribute('src') === entry.url) {
        frame.setAttribute('src', 'about:blank');
        root.setTimeout(() => { if (!destroyed) frame.setAttribute('src', entry.url); }, 0);
      } else {
        frame.setAttribute('src', entry.url);
      }
      urlInput.value = entry.url;
      if (entry.kind === 'artifact') {
        badge.textContent = entry.title || tr('browser.artifact');
        badge.hidden = false;
        pane.classList.add('is-artifact');
      } else {
        badge.textContent = '';
        badge.hidden = true;
        pane.classList.remove('is-artifact');
      }
      frame.setAttribute('title', entry.title || entry.url);
      setNote('', false);
      syncNav();
    }

    function push(entry) {
      history.splice(index + 1);
      history.push(entry);
      if (history.length > 100) history.shift();
      index = history.length - 1;
      load(entry);
    }

    function openUrl(raw) {
      const url = normalizeUrl(raw);
      if (!url) {
        setNote(tr('browser.invalidUrl') + ': ' + String(raw || '').slice(0, 120), true);
        return false;
      }
      push({ url, kind: 'url', title: '' });
      return true;
    }

    async function openArtifact(input) {
      const a = input || {};
      const html = String(a.html == null ? '' : a.html);
      const title = String(a.title || tr('browser.artifact')).slice(0, 160);
      const kind = String(a.kind || 'html').slice(0, 24);
      try {
        const data = await fetchJson('/browser/artifact', { html, title, kind });
        if (!data || typeof data.url !== 'string' || !data.url.startsWith('/')) {
          throw new Error(tr('browser.artifactError'));
        }
        if (destroyed) return null;
        push({ url: data.url, kind: 'artifact', title, id: data.id });
        return { id: data.id, url: data.url };
      } catch (err) {
        if (!destroyed) setNote(tr('browser.artifactError') + ' — ' + (err && err.message ? err.message : ''), true);
        return null;
      }
    }

    function renderPorts(list) {
      if (!list.length) {
        const empty = mk('span', 'bp-ports-empty', tr('browser.noPorts'));
        empty.setAttribute('data-i18n', 'browser.noPorts');
        chips.replaceChildren(empty);
        return;
      }
      chips.replaceChildren(...list.map((p) => {
        const port = parseInt(p && p.port, 10);
        const url = normalizeUrl(p && p.url ? p.url : 'localhost:' + port);
        const chip = mk('button', 'bp-port-chip');
        chip.type = 'button';
        chip.append(mk('span', 'bp-port-dot'), mk('span', 'bp-port-text', (p && p.label) || ('localhost:' + port)));
        chip.title = url || '';
        if (!url) chip.disabled = true;
        chip.addEventListener('click', () => { if (url) push({ url, kind: 'url', title: '' }); });
        return chip;
      }));
    }

    async function refreshPorts() {
      const seq = ++portsSeq;
      scanBtn.disabled = true;
      scanBtn.textContent = tr('browser.scanning');
      try {
        const data = await fetchJson('/browser/ports');
        if (destroyed || seq !== portsSeq) return [];
        const list = Array.isArray(data && data.ports) ? data.ports.filter((p) => p && (p.port || p.url)) : [];
        renderPorts(list);
        return list;
      } catch {
        if (!destroyed && seq === portsSeq) {
          const err = mk('span', 'bp-ports-empty error', tr('browser.portsError'));
          err.setAttribute('data-i18n', 'browser.portsError');
          chips.replaceChildren(err);
        }
        return [];
      } finally {
        if (!destroyed && seq === portsSeq) {
          scanBtn.disabled = false;
          scanBtn.textContent = tr('browser.scanPorts');
        }
      }
    }

    function getCurrentUrl() {
      return index >= 0 && history[index] ? history[index].url : '';
    }

    function setViewport(id) {
      viewport = VIEWPORTS.some((v) => v.id === id) ? id : 'desktop';
      shell.classList.toggle('tablet', viewport === 'tablet');
      shell.classList.toggle('mobile', viewport === 'mobile');
      vpSelect.value = viewport;
    }

    // ----- Sự kiện -----
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      openUrl(urlInput.value);
    });
    urlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        urlInput.value = getCurrentUrl();
        urlInput.blur();
      }
    });
    urlInput.addEventListener('focus', () => urlInput.select());
    backBtn.addEventListener('click', () => { if (index > 0) { index--; load(history[index]); } });
    fwdBtn.addEventListener('click', () => { if (index < history.length - 1) { index++; load(history[index]); } });
    reloadBtn.addEventListener('click', () => { if (index >= 0) load(history[index]); });
    vpSelect.addEventListener('change', () => setViewport(vpSelect.value));
    extBtn.addEventListener('click', () => {
      const url = getCurrentUrl();
      if (!url) return;
      const w = root.open(url, '_blank', 'noopener,noreferrer');
      if (w) { try { w.opener = null; } catch {} }
    });
    scanBtn.addEventListener('click', () => { refreshPorts(); });
    closeBtn.addEventListener('click', () => { if (onClose) onClose(); });

    function onLang() {
      if (root.VPI18n && typeof root.VPI18n.applyDom === 'function') root.VPI18n.applyDom(pane);
      pane.setAttribute('aria-label', tr('browser.title'));
      urlInput.setAttribute('aria-label', tr('browser.urlPlaceholder'));
      if (!scanBtn.disabled) scanBtn.textContent = tr('browser.scanPorts');
      const cur = index >= 0 ? history[index] : null;
      if (cur && cur.kind === 'artifact') badge.textContent = cur.title || tr('browser.artifact');
    }
    root.addEventListener('vp-lang-change', onLang);

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      root.removeEventListener('vp-lang-change', onLang);
      frame.setAttribute('src', 'about:blank');
      pane.remove();
    }

    setViewport(viewport);
    syncNav();
    refreshPorts();

    return { openUrl, openArtifact, refreshPorts, getCurrentUrl, setViewport, destroy, element: pane };
  }

  const api = { mount, normalizeUrl };
  root.VPBrowser = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
