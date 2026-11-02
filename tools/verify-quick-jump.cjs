// Kiểm tìm nhanh (Ctrl+K) và thông báo trên máy: chỉ dữ liệu giả, DOM giả, không mạng thật, không hỏi quyền thật.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8');
const QJ = require('../public/quick-jump.js');

function statics() {
  const src = read('quick-jump.js'), dock = read('workspace-ui.js');
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|eval\(|new Function/.test(src), 'không chèn HTML hay chạy chuỗi');
  assert.ok(!/https?:\/\//.test(src), 'không địa chỉ ngoài');
  assert.match(dock, /quick-jump\.js/, 'thanh điều hướng nạp quick-jump.js');
  for (const id of ['ws-quick-jump', 'ws-notify-toggle']) assert.ok(dock.includes("'" + id + "'"), 'thiếu nút ' + id);
  assert.match(dock, /Mở tìm nhanh/); assert.match(dock, /VPWorkspacePages/);
  assert.ok(!/requestPermission/.test(src.split("addEventListener('click', async")[0]), 'chỉ hỏi quyền thông báo trong lúc bấm nút');
  console.log('PASS static: không innerHTML/eval/địa chỉ ngoài, menu nạp module và có hai nút có nhãn, chỉ hỏi quyền khi bấm.');
}

const now = Date.now();
const sessions = [
  { key: 'x-a', sessionId: 'aaaa1111', platform: 'codex', name: 'Rảnh cũ', project: 'P1', status: 'idle', lastActive: now - 900000 },
  { key: 'c-b', sessionId: 'bbbb2222', platform: 'claude', name: 'Lõi game cờ vua mèo', project: 'CoVuaConMeo', status: 'active', lastActive: now - 1000 },
  { key: 'x-c', sessionId: 'cccc3333', platform: 'codex', name: 'Cần duyệt', project: 'P2', status: 'idle', lastActive: now - 600000 },
];
const pages = [['/index.html', 'Văn phòng'], ['/phien.html', 'Phiên'], ['/taikhoan.html', 'Tài khoản AI']];

function unit() {
  assert.equal(QJ.norm('Tài Khoản Đỏ'), 'tai khoan do');
  const waiting = new Map([['x-c', { label: 'Cần duyệt quyền' }]]);
  const rows = QJ.buildRows({ sessions }, pages, waiting, '');
  assert.deepEqual(rows.map(r => r.title).slice(0, 3), ['Cần duyệt', 'Lõi game cờ vua mèo', 'Rảnh cũ'], 'chờ bạn trước, rồi đang làm, rồi phiên khác');
  assert.equal(rows[0].sub, 'P2 · Codex · Cần duyệt quyền'); assert.equal(rows[0].tone, 'warn'); assert.equal(rows[1].tone, 'live');
  assert.equal(rows[0].href, '/phien.html#codex:cccc3333'); assert.equal(rows[1].href, '/phien.html#claude:bbbb2222');
  assert.equal(rows.at(-1).kind, 'page', 'chưa gõ thì trang ở cuối');
  assert.deepEqual(QJ.buildRows({ sessions }, pages, waiting, 'co vua').map(r => r.title), ['Lõi game cờ vua mèo'], 'tìm không dấu');
  assert.equal(QJ.buildRows({ sessions }, pages, waiting, 'tai khoan')[0].href, '/taikhoan.html', 'trang khớp lên trước');
  assert.equal(QJ.buildRows(null, pages, null, '').length, 3, 'không đọc được phiên vẫn tìm được trang');
  assert.equal(QJ.buildRows({ sessions }, pages, null, '', 2).length, 2, 'giới hạn số dòng');

  const alerted = new Set(), s = sessions[2];
  const item = (id, kind = 'reply') => ({ id, kind, session: s, label: 'Đã kết thúc lượt' });
  let r = QJ.newAlerts([item('a')], null, alerted); assert.equal(r.fresh.length, 0, 'lần đầu chỉ ghi nhớ');
  r = QJ.newAlerts([item('a'), item('b', 'permission'), { id: 'h', kind: 'harness' }], r.baseline, alerted);
  assert.deepEqual(r.fresh.map(i => i.id), ['b'], 'chỉ mục mới, có phiên');
  r = QJ.newAlerts([item('a'), item('b', 'permission')], r.baseline, alerted); assert.equal(r.fresh.length, 0, 'không báo lặp');
  r = QJ.newAlerts([item('a')], r.baseline, alerted); r = QJ.newAlerts([item('a'), item('b', 'permission')], r.baseline, alerted);
  assert.equal(r.fresh.length, 0, 'mục đã báo một lần thì không báo lại dù biến mất rồi quay lại');
  console.log('PASS unit: bỏ dấu, thứ tự chờ bạn/đang làm/khác/trang, đường dẫn mở phiên, tìm không dấu, giới hạn, thông báo một lần và bỏ lần đầu.');
}

async function dom() {
  class Node {
    constructor(tag) { this.tagName = String(tag).toUpperCase(); this.nodes = []; this.attributes = {}; this.dataset = {}; this.handlers = {}; this.className = ''; this.hidden = false; this.value = ''; this.id = ''; }
    get children() { return this.nodes.filter(n => n.tagName !== '#TEXT'); }
    get textContent() { return this.text ?? this.nodes.map(n => n.textContent).join(''); }
    set textContent(v) { this.nodes = []; this.text = String(v); }
    append(...n) { this.text = undefined; this.nodes.push(...n); }
    replaceChildren(...n) { this.text = undefined; this.nodes = n; }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    removeAttribute(k) { delete this.attributes[k]; }
    addEventListener(t, f) { (this.handlers[t] = this.handlers[t] || []).push(f); }
    fire(t, e = {}) { for (const f of this.handlers[t] || []) f({ preventDefault() {}, target: this, ...e }); if (t === 'click' && this.onclick) this.onclick(); }
    focus() { doc.activeElement = this; }
  }
  const all = n => [n, ...n.nodes.flatMap(all)];
  let doc;
  async function load({ storage, permission = 'default', items = [], hidden = false } = {}) {
    const body = new Node('body'), head = new Node('head'), bar = new Node('nav'); bar.id = 'workspace-shell';
    const qb = new Node('button'); qb.id = 'ws-quick-jump'; const nb = new Node('button'); nb.id = 'ws-notify-toggle'; bar.append(qb, nb); body.append(bar);
    doc = { body, head, activeElement: body, hidden, handlers: {}, createElement: t => new Node(t), getElementById: id => all(body).find(n => n.id === id),
      addEventListener(t, f) { (this.handlers[t] = this.handlers[t] || []).push(f); }, hasFocus: () => !hidden };
    const calls = { fetch: 0, ask: 0, notes: [] }, location = { href: '/home.html' };
    class Notification { constructor(title, opts) { calls.notes.push({ title, ...opts }); } close() {} static requestPermission() { calls.ask++; Notification.permission = 'granted'; return Promise.resolve('granted'); } }
    Notification.permission = permission;
    const box = { items };
    const win = { VPWorkspacePages: pages, VPAttention: { items: () => box.items, readSeen: () => ({}), SEEN_SCOPE: 'machine' }, focus() {} };
    const ctx = { window: win, document: doc, location, Notification, localStorage: storage, setInterval() {}, console,
      fetch: async () => { calls.fetch++; return { ok: true, json: async () => ({ sessions }) }; } };
    vm.runInNewContext(read('quick-jump.js'), ctx);
    await new Promise(r => setImmediate(r));
    const overlay = body.nodes.find(n => n.className === 'vp-qj-overlay');
    const input = all(overlay).find(n => n.tagName === 'INPUT'), list = all(overlay).find(n => n.id === 'vp-qj-results');
    const key = (k, extra = {}) => { for (const f of doc.handlers.keydown || []) f({ key: k, preventDefault() {}, ...extra }); };
    return { win, calls, location, overlay, input, list, key, qb, nb, box, Notification };
  }
  const mem = () => { const m = new Map(); return { m, getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

  const t = await load({ storage: mem(), items: [{ id: 'w', kind: 'permission', session: sessions[2], label: 'Cần duyệt quyền' }] });
  assert.equal(t.calls.ask, 0, 'không hỏi quyền khi tải trang'); assert.equal(t.calls.fetch, 0, 'chưa bật thì không đọc');
  assert.equal(t.overlay.hidden, true);
  t.key('k', { ctrlKey: true }); await new Promise(r => setImmediate(r));
  assert.equal(t.overlay.hidden, false, 'Ctrl+K mở'); assert.equal(doc.activeElement, t.input, 'focus vào ô tìm'); assert.equal(t.calls.fetch, 1);
  assert.equal(t.list.children[0].textContent, 'Cần duyệtP2 · Codex · Cần duyệt quyền', 'phiên chờ bạn đứng đầu');
  t.input.fire('keydown', { key: 'ArrowDown' }); t.input.fire('keydown', { key: 'ArrowDown' });
  assert.equal(t.list.children[2].attributes['aria-selected'], 'true'); assert.equal(t.input.attributes['aria-activedescendant'], 'vp-qj-2');
  assert.equal(t.calls.fetch, 1, 'mũi tên không tải lại');
  t.input.fire('keydown', { key: 'ArrowUp' }); t.input.fire('keydown', { key: 'Enter' });
  assert.equal(t.location.href, '/phien.html#claude:bbbb2222', 'Enter mở đúng phiên'); assert.equal(t.overlay.hidden, true, 'đóng sau khi mở');
  t.qb.fire('click'); await new Promise(r => setImmediate(r)); assert.equal(t.overlay.hidden, false, 'nút kính lúp mở');
  t.input.value = 'tai khoan'; t.input.fire('input'); assert.equal(t.list.children[0].textContent, 'Tài khoản AITrang');
  t.key('Escape'); assert.equal(t.overlay.hidden, true, 'Esc đóng');

  // Bật thông báo bằng nút: hỏi quyền đúng một lần, lần đọc đầu không báo, mục mới báo đúng một lần khi không nhìn trang.
  const store = mem(), n = await load({ storage: store, hidden: true, items: [{ id: 'old', kind: 'reply', session: sessions[0], label: 'Đã kết thúc lượt' }] });
  n.nb.fire('click'); await new Promise(r => setTimeout(r, 0)); await new Promise(r => setImmediate(r));
  assert.equal(n.calls.ask, 1); assert.equal(store.m.get('vp-notify'), '1'); assert.equal(n.win.VPQuickJump.enabled, true);
  assert.equal(n.calls.notes.length, 0, 'lần đọc đầu chỉ ghi nhớ');
  n.box.items = [...n.box.items, { id: 'new', kind: 'permission', session: sessions[2], label: 'Cần duyệt quyền' }];
  await n.win.VPQuickJump.poll(); await n.win.VPQuickJump.poll();
  assert.equal(n.calls.notes.length, 1, 'báo đúng một lần'); assert.equal(n.calls.notes[0].title, 'Cần duyệt'); assert.equal(n.calls.notes[0].body, 'Cần duyệt quyền · P2');
  assert.equal(n.nb.attributes['aria-pressed'], 'true');
  n.nb.fire('click'); assert.equal(store.m.get('vp-notify'), '0', 'bấm lần nữa để tắt');

  // Đã cho phép từ trước: tự bật lại khi tải trang mà không hỏi lại.
  const again = mem(); again.m.set('vp-notify', '1');
  const g = await load({ storage: again, permission: 'granted' }); assert.equal(g.win.VPQuickJump.enabled, true); assert.equal(g.calls.ask, 0);
  // Trình duyệt chặn lưu trữ: trang vẫn chạy, mở được tìm nhanh.
  const broken = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } };
  const b = await load({ storage: broken, permission: 'granted' }); assert.equal(b.win.VPQuickJump.enabled, false);
  b.key('K', { metaKey: true }); await new Promise(r => setImmediate(r)); assert.equal(b.overlay.hidden, false, '⌘K mở, chạy được khi lưu trữ bị chặn');
  console.log('PASS dom: Ctrl+K/⌘K/nút mở, Esc đóng, focus vào ô tìm, mũi tên không tải lại, Enter mở phiên, tìm trang không dấu; thông báo hỏi quyền khi bấm, bỏ lần đầu, báo một lần, tắt được, nhớ lựa chọn, lưu trữ bị chặn vẫn chạy.');
}

(async () => { statics(); unit(); await dom(); console.log('PASS verify-quick-jump'); })().catch(e => { console.error(e); process.exitCode = 1; });
