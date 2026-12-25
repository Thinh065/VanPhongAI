/* Văn phòng AI — bộ hiển thị Markdown & khối mã thuần DOM API.
   API: window.VPMarkdown = { render(text, opts), renderInto(el, text, opts), safeHref(url), PREVIEW_LANGS }.
   Mọi nút được dựng bằng createElement + textContent; không chèn chuỗi mã HTML. */
(function (root) {
  'use strict';

  const PREVIEW_LANGS = ['html', 'htm', 'svg', 'xml'];
  const FALLBACK = {
    'common.copy': 'Sao chép',
    'common.copied': 'Đã chép ✓',
    'common.copyFailed': 'Không chép được',
    'chat.previewLive': 'Xem trực tiếp',
  };

  function tr(key) {
    const i18n = root.VPI18n;
    if (i18n && typeof i18n.t === 'function') {
      const v = i18n.t(key);
      if (v && v !== key) return v;
    }
    return FALLBACK[key] || key;
  }

  function safeHref(url) {
    const u = String(url || '').trim();
    if (!u) return null;
    if (/^https?:\/\//i.test(u)) return u;
    if (u.startsWith('/') && !u.startsWith('//')) return u;
    if (u.startsWith('#')) return u;
    return null;
  }

  function mk(doc, tag, cls, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  // ---------- INLINE ----------
  function findClose(src, token, from) {
    let i = from;
    while (i < src.length) {
      const j = src.indexOf(token, i);
      if (j < 0) return -1;
      if (src[j - 1] !== '\\') return j;
      i = j + token.length;
    }
    return -1;
  }

  function renderInline(doc, src, parent, depth) {
    const text = String(src || '');
    let buf = '';
    const flush = () => {
      if (buf) { parent.append(doc.createTextNode(buf)); buf = ''; }
    };
    let i = 0;
    while (i < text.length) {
      const ch = text[i];

      if (ch === '\\' && i + 1 < text.length && /[\\`*_\[\]()#>|~-]/.test(text[i + 1])) {
        buf += text[i + 1];
        i += 2;
        continue;
      }

      if (ch === '`') {
        let ticks = 1;
        while (text[i + ticks] === '`') ticks++;
        const fence = '`'.repeat(ticks);
        const end = text.indexOf(fence, i + ticks);
        if (end > i) {
          flush();
          let inner = text.slice(i + ticks, end);
          if (inner.length > 1 && inner.startsWith(' ') && inner.endsWith(' ')) inner = inner.slice(1, -1);
          parent.append(mk(doc, 'code', 'md-inline-code', inner));
          i = end + ticks;
          continue;
        }
      }

      if (depth < 6 && (text.startsWith('**', i) || text.startsWith('__', i))) {
        const tok = text.slice(i, i + 2);
        let end = findClose(text, tok, i + 2);
        while (end > 0 && text[end + 2] === tok[0]) end++;
        if (end > i + 2 && text[i + 2] !== ' ') {
          flush();
          const strong = mk(doc, 'strong', 'md-strong');
          renderInline(doc, text.slice(i + 2, end), strong, depth + 1);
          parent.append(strong);
          i = end + 2;
          continue;
        }
      }

      if (depth < 6 && text.startsWith('~~', i)) {
        const end = findClose(text, '~~', i + 2);
        if (end > i + 2) {
          flush();
          const del = mk(doc, 'del', 'md-del');
          renderInline(doc, text.slice(i + 2, end), del, depth + 1);
          parent.append(del);
          i = end + 2;
          continue;
        }
      }

      if (depth < 6 && (ch === '*' || ch === '_') && text[i + 1] && text[i + 1] !== ' ' && text[i + 1] !== ch) {
        const prev = i > 0 ? text[i - 1] : ' ';
        const wordInside = ch === '_' && /\w/.test(prev);
        if (!wordInside) {
          const end = findClose(text, ch, i + 1);
          if (end > i + 1 && text[end - 1] !== ' ' && !(ch === '_' && /\w/.test(text[end + 1] || ''))) {
            flush();
            const em = mk(doc, 'em', 'md-em');
            renderInline(doc, text.slice(i + 1, end), em, depth + 1);
            parent.append(em);
            i = end + 1;
            continue;
          }
        }
      }

      if (ch === '[') {
        const closeBr = text.indexOf('](', i + 1);
        if (closeBr > i) {
          let closeParen = -1;
          let parens = 0;
          for (let k = closeBr + 2; k < text.length; k++) {
            const c = text[k];
            if (c === '\n') break;
            if (c === '(') parens++;
            else if (c === ')') {
              if (parens === 0) { closeParen = k; break; }
              parens--;
            }
          }
          if (closeParen > closeBr) {
            const label = text.slice(i + 1, closeBr);
            const rawUrl = text.slice(closeBr + 2, closeParen).trim().split(/\s+/)[0];
            const href = safeHref(rawUrl);
            flush();
            if (href) {
              const a = mk(doc, 'a', 'md-link');
              a.setAttribute('href', href);
              if (/^https?:/i.test(href)) {
                a.setAttribute('target', '_blank');
                a.setAttribute('rel', 'noopener noreferrer');
              }
              renderInline(doc, label, a, depth + 1);
              parent.append(a);
            } else {
              renderInline(doc, label, parent, depth + 1);
            }
            i = closeParen + 1;
            continue;
          }
        }
      }

      if ((ch === 'h' || ch === 'H') && /^https?:\/\//i.test(text.slice(i, i + 8))) {
        const prev = i > 0 ? text[i - 1] : ' ';
        if (!/[\w/]/.test(prev)) {
          const m = /^https?:\/\/[^\s<>"'`)\]]+/i.exec(text.slice(i));
          if (m) {
            let url = m[0];
            while (/[.,;:!?]$/.test(url)) url = url.slice(0, -1);
            flush();
            const a = mk(doc, 'a', 'md-link', url);
            a.setAttribute('href', url);
            a.setAttribute('target', '_blank');
            a.setAttribute('rel', 'noopener noreferrer');
            parent.append(a);
            i += url.length;
            continue;
          }
        }
      }

      buf += ch;
      i++;
    }
    flush();
  }

  // ---------- CODE CARD ----------
  function copyText(doc, text) {
    const nav = root.navigator;
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      return nav.clipboard.writeText(text).then(() => true, () => legacyCopy(doc, text));
    }
    return Promise.resolve(legacyCopy(doc, text));
  }

  function legacyCopy(doc, text) {
    try {
      const ta = doc.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      ta.style.left = '-9999px';
      doc.body.append(ta);
      ta.select();
      const ok = doc.execCommand && doc.execCommand('copy');
      ta.remove();
      return !!ok;
    } catch {
      return false;
    }
  }

  function codeCard(doc, code, lang, opts) {
    const langNorm = String(lang || '').trim().toLowerCase().split(/[\s{]/)[0];
    const card = mk(doc, 'div', 'md-code-card');
    if (langNorm) card.setAttribute('data-lang', langNorm);

    const head = mk(doc, 'div', 'md-code-head');
    head.append(mk(doc, 'span', 'md-code-lang', langNorm || 'text'));
    const acts = mk(doc, 'div', 'md-code-acts');

    if (PREVIEW_LANGS.includes(langNorm) && typeof opts.onPreviewHtml === 'function') {
      const pv = mk(doc, 'button', 'md-code-btn md-code-preview', tr('chat.previewLive'));
      pv.type = 'button';
      pv.addEventListener('click', () => {
        try { opts.onPreviewHtml({ code, lang: langNorm }); } catch {}
      });
      acts.append(pv);
    }

    const cp = mk(doc, 'button', 'md-code-btn md-code-copy', tr('common.copy'));
    cp.type = 'button';
    let timer = null;
    cp.addEventListener('click', () => {
      copyText(doc, code).then((ok) => {
        cp.textContent = ok ? tr('common.copied') : tr('common.copyFailed');
        cp.classList.toggle('done', !!ok);
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          cp.textContent = tr('common.copy');
          cp.classList.remove('done');
        }, 1600);
      });
    });
    acts.append(cp);
    head.append(acts);

    const pre = mk(doc, 'pre', 'md-pre');
    const codeEl = mk(doc, 'code', langNorm ? 'lang-' + langNorm.replace(/[^\w-]/g, '') : '', code);
    pre.append(codeEl);
    card.append(head, pre);
    return card;
  }

  // ---------- BLOCKS ----------
  const RE_FENCE = /^(\s{0,3})(`{3,}|~{3,})\s*([^`\s]*)?.*$/;
  const RE_HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
  const RE_HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
  const RE_UL = /^(\s*)[-*+]\s+(.*)$/;
  const RE_OL = /^(\s*)(\d{1,9})[.)]\s+(.*)$/;
  const RE_QUOTE = /^\s{0,3}>\s?(.*)$/;
  const RE_TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

  function splitRow(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
    const cells = [];
    let cur = '';
    let inCode = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue; }
      if (c === '`') inCode = !inCode;
      if (c === '|' && !inCode) { cells.push(cur.trim()); cur = ''; continue; }
      cur += c;
    }
    cells.push(cur.trim());
    return cells;
  }

  function isBlockStart(line, next) {
    return RE_FENCE.test(line) || RE_HEADING.test(line) || RE_HR.test(line) ||
      RE_UL.test(line) || RE_OL.test(line) || RE_QUOTE.test(line) ||
      (line.includes('|') && next !== undefined && RE_TABLE_SEP.test(next) && line.trim().length > 0);
  }

  function indentOf(s) {
    let n = 0;
    for (const c of s) {
      if (c === ' ') n++;
      else if (c === '\t') n += 4;
      else break;
    }
    return n;
  }

  function renderList(doc, lines, start, opts, depth) {
    // Trả về { node, next }
    const first = lines[start];
    const firstOl = RE_OL.exec(first);
    const ordered = !!firstOl && !RE_UL.test(first);
    const baseIndent = indentOf(first);
    const list = mk(doc, ordered ? 'ol' : 'ul', 'md-list' + (ordered ? ' md-ol' : ' md-ul'));
    if (ordered && firstOl && firstOl[2] !== '1') list.setAttribute('start', String(parseInt(firstOl[2], 10)));

    let i = start;
    let li = null;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) {
        const nxt = lines[i + 1];
        if (nxt !== undefined && (RE_UL.test(nxt) || RE_OL.test(nxt)) && indentOf(nxt) >= baseIndent) { i++; continue; }
        break;
      }
      const ind = indentOf(line);
      const ul = RE_UL.exec(line);
      const ol = RE_OL.exec(line);
      const isItem = (ul || ol) && !RE_HR.test(line);

      if (isItem && ind < baseIndent) break;
      if (isItem && ind === baseIndent || (isItem && ind < baseIndent + 2)) {
        const itemOrdered = !!ol && !ul;
        if (itemOrdered !== ordered) break;
        li = mk(doc, 'li', 'md-li');
        let body = itemOrdered ? ol[3] : ul[2];
        const task = /^\[([ xX])\]\s+(.*)$/.exec(body);
        if (task) {
          const box = doc.createElement('input');
          box.type = 'checkbox';
          box.disabled = true;
          box.checked = task[1] !== ' ';
          box.className = 'md-task';
          li.append(box, doc.createTextNode(' '));
          body = task[2];
        }
        renderInline(doc, body, li, 0);
        list.append(li);
        i++;
        continue;
      }
      if (isItem && ind >= baseIndent + 2 && li && depth < 8) {
        const sub = renderList(doc, lines, i, opts, depth + 1);
        li.append(sub.node);
        i = sub.next;
        continue;
      }
      if (li && ind > baseIndent && !isBlockStart(line.trim(), lines[i + 1])) {
        li.append(doc.createTextNode(' '));
        renderInline(doc, line.trim(), li, 0);
        i++;
        continue;
      }
      if (li && !isBlockStart(line, lines[i + 1]) && ind === 0 && depth === 0 && lines[i - 1] && lines[i - 1].trim()) {
        // dòng nối (lazy continuation)
        li.append(doc.createTextNode(' '));
        renderInline(doc, line.trim(), li, 0);
        i++;
        continue;
      }
      break;
    }
    return { node: list, next: i };
  }

  function renderBlocks(doc, lines, parent, opts, depth) {
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];

      if (!line.trim()) { i++; continue; }

      const fence = RE_FENCE.exec(line);
      if (fence) {
        const marker = fence[2];
        const lang = fence[3] || '';
        const body = [];
        i++;
        while (i < lines.length) {
          const l = lines[i];
          const t = l.trim();
          if (t.startsWith(marker[0].repeat(marker.length)) && /^[`~]+$/.test(t) && t.length >= marker.length) { i++; break; }
          body.push(l);
          i++;
        }
        parent.append(codeCard(doc, body.join('\n'), lang, opts));
        continue;
      }

      const h = RE_HEADING.exec(line);
      if (h) {
        const level = Math.min(h[1].length, 6);
        const tag = 'h' + level;
        const cls = 'md-h' + Math.min(level, 3) + (level > 3 ? ' md-h' + level : '');
        const node = mk(doc, tag, cls);
        renderInline(doc, h[2], node, 0);
        parent.append(node);
        i++;
        continue;
      }

      if (RE_HR.test(line)) {
        parent.append(mk(doc, 'hr', 'md-hr'));
        i++;
        continue;
      }

      if (RE_QUOTE.test(line)) {
        const inner = [];
        while (i < lines.length) {
          const m = RE_QUOTE.exec(lines[i]);
          if (m) { inner.push(m[1]); i++; continue; }
          if (lines[i].trim() && inner.length && inner[inner.length - 1].trim() && !isBlockStart(lines[i], lines[i + 1])) {
            inner.push(lines[i]);
            i++;
            continue;
          }
          break;
        }
        const bq = mk(doc, 'blockquote', 'md-quote');
        if (depth < 8) renderBlocks(doc, inner, bq, opts, depth + 1);
        else renderInline(doc, inner.join(' '), bq, 0);
        parent.append(bq);
        continue;
      }

      if (line.includes('|') && i + 1 < lines.length && RE_TABLE_SEP.test(lines[i + 1])) {
        const headCells = splitRow(line);
        const aligns = splitRow(lines[i + 1]).map((c) => {
          const l = c.startsWith(':');
          const r = c.endsWith(':');
          return l && r ? 'center' : r ? 'right' : l ? 'left' : '';
        });
        i += 2;
        const wrap = mk(doc, 'div', 'md-table-wrap');
        const table = mk(doc, 'table', 'md-table');
        const thead = doc.createElement('thead');
        const trh = doc.createElement('tr');
        headCells.forEach((c, idx) => {
          const th = doc.createElement('th');
          if (aligns[idx]) th.style.textAlign = aligns[idx];
          renderInline(doc, c, th, 0);
          trh.append(th);
        });
        thead.append(trh);
        const tbody = doc.createElement('tbody');
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          const cells = splitRow(lines[i]);
          const tr = doc.createElement('tr');
          for (let c = 0; c < headCells.length; c++) {
            const td = doc.createElement('td');
            if (aligns[c]) td.style.textAlign = aligns[c];
            renderInline(doc, cells[c] || '', td, 0);
            tr.append(td);
          }
          tbody.append(tr);
          i++;
        }
        table.append(thead, tbody);
        wrap.append(table);
        parent.append(wrap);
        continue;
      }

      if ((RE_UL.test(line) || RE_OL.test(line)) && !RE_HR.test(line)) {
        const res = renderList(doc, lines, i, opts, 0);
        parent.append(res.node);
        i = Math.max(res.next, i + 1);
        continue;
      }

      // Đoạn văn
      const para = [];
      while (i < lines.length && lines[i].trim()) {
        if (para.length && isBlockStart(lines[i], lines[i + 1])) break;
        para.push(lines[i]);
        i++;
      }
      const p = mk(doc, 'p', 'md-p');
      para.forEach((l, idx) => {
        const hardBreak = / {2,}$/.test(l) || l.endsWith('\\');
        const content = l.endsWith('\\') ? l.slice(0, -1) : l.replace(/\s+$/, '');
        renderInline(doc, idx === 0 ? content.replace(/^\s+/, '') : content.trim(), p, 0);
        if (idx < para.length - 1) p.append(hardBreak ? doc.createElement('br') : doc.createTextNode('\n'));
      });
      parent.append(p);
    }
  }

  function render(text, opts) {
    const o = opts || {};
    const doc = o.document || root.document;
    const rootEl = mk(doc, 'div', 'md-root');
    const src = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    renderBlocks(doc, src.split('\n'), rootEl, o, 0);
    return rootEl;
  }

  function renderInto(target, text, opts) {
    const node = render(text, Object.assign({ document: target.ownerDocument }, opts || {}));
    target.replaceChildren(node);
    return node;
  }

  const api = { render, renderInto, safeHref, PREVIEW_LANGS: PREVIEW_LANGS.slice() };
  root.VPMarkdown = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
