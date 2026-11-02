'use strict';
// Trang Phiên: kiểm file giao diện và route chỉ đọc /attention/session mở rộng, bằng nhật ký giả. Không mở phiên thật, không gọi model.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), net = require('node:net');
const { fork } = require('node:child_process');
const vm = require('node:vm');
const { DatabaseSync } = require('node:sqlite');
const attention = require('../public/session-attention');
const ROOT = path.resolve(__dirname, '..'), read = f => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8');
fs.mkdirSync(path.join(ROOT, 'work'), { recursive: true });
const tmp = fs.mkdtempSync(path.join(ROOT, 'work/phien-proof-'));

function files() {
  const html = read('phien.html'), js = read('phien.js'), css = read('phien.css'), dock = read('workspace-ui.js');
  assert.match(html, /<body[^>]*\bdata-no-rail\b/, 'trang Phiên tắt thanh phiên trái');
  assert.match(html, /<h1[^>]*>Phiên<\/h1>/);
  for (const src of ['/session-attention.js', '/workspace-ui.js', '/phien.js', '/glass.css', '/phien.css']) assert.ok(html.includes(src), src);
  for (const [name, text] of [['phien.html', html], ['phien.js', js], ['phien.css', css]]) {
    assert.ok(!/https?:\/\/(?!127\.0\.0\.1|localhost)/.test(text), name + ' không dùng tài nguyên ngoài');
    assert.ok(!/@import|@font-face|fonts\.googleapis/.test(text), name + ' không tải font');
  }
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(js), 'dữ liệu lên trang chỉ qua textContent/createElement');
  assert.match(js, /VPAttention\.items|A\(\)\.items\(/, 'Cần bạn lấy từ nguồn chung');
  assert.match(html, /id="ph-auto"[^>]*aria-pressed="true"/, 'mặc định hiện phiên tự động');
  assert.ok(js.includes("s.auto ? 'Tự động'"));
  assert.ok(read('session-rail.js').includes("x.auto ? ' · Tự động'"));
  assert.match(js, /\/desktop\/open-session/); assert.match(js, /scope: 'machine'/);
  assert.match(js, /\/attention\/session\?limit=24/);
  for (const label of ['Tất cả', 'Cần bạn', 'Đang làm', 'Rảnh', 'Hội thoại', 'Phiên con', 'Hoạt động', 'Đã xem']) assert.ok(js.includes("'" + label), label);
  // Tự làm mới không đổi thứ tự hàng dưới chuột/focus (đã gặp bấm nhầm phiên với nhật ký thật).
  for (const ev of ['pointerenter', 'pointerleave', 'focusout']) assert.ok(js.includes("list.addEventListener('" + ev + "'"), 'danh sách nghe ' + ev);
  assert.match(js, /!user && frozen\(\) && list\.querySelector\('\.ph-row'\)\) \{ patch\(v\)/, 'khi chuột/focus trong danh sách chỉ cập nhật tại chỗ');
  assert.match(js, /search\.oninput = \(\) => render\(true\)/, 'tìm kiếm của người dùng vẽ lại ngay');
  assert.match(js, /b\.onclick = \(\) => open\(state\?\.sessions\?\.find\(x => x\.platform \+ ':' \+ x\.sessionId === b\.dataset\.id\)/, 'bấm hàng mở phiên theo ID');
  assert.match(js, /if \(scrollY !== y\) scrollTo/, 'làm mới không làm cuộn trang nhảy');
  assert.match(css, /@media \(max-width: 760px\)/, 'bố cục điện thoại');
  assert.ok(!/backdrop-filter|linear-gradient|radial-gradient/.test(css), 'không kính/gradient');
  assert.match(dock, /\['\/phien\.html','Phiên','list'\]/, 'mục Phiên trong menu chính');
  assert.match(dock, /hasAttribute\('data-no-rail'\)/, 'cờ tắt thanh phiên theo trang');
  assert.match(dock, /'\/phien\.html'\]\.includes\(location\.pathname\)/, 'trang Phiên dùng được khi chưa chọn dự án');
  console.log('PASS files: no rail, shared attention source, no external resources, text-only rendering, phone layout, menu entry.');
}

function filters() {
  // Chạy nguyên phần khởi tạo và view của trang, kể cả khi getter localStorage bị chặn.
  const js = read('phien.js'), start = js.indexOf('  const $ ='), end = js.indexOf('  // ---- Thanh lọc');
  for (const blocked of [false, true]) {
    const nodes = new Map(), mem = new Map(), ctx = {
      window: { VPAttention: attention }, render: () => {},
      document: { getElementById: id => { if (!nodes.has(id)) nodes.set(id, { value: '', setAttribute(k, v) { this[k] = v; } }); return nodes.get(id); } }
    };
    Object.defineProperty(ctx, 'localStorage', { get() { if (blocked) throw Error('blocked'); return { getItem: k => mem.get(k) || null, setItem: (k, v) => mem.set(k, v) }; } });
    vm.createContext(ctx); vm.runInContext(js.slice(start, end), ctx);
    const t = Date.now(), make = (key, auto, extra = {}) => ({ key, sessionId: key, auto, name: key, platform: 'codex', status: 'idle', lastUserAt: t - 2000, lastTextAt: t - 1000, completedAt: t - 1000, ...extra });
    ctx.fixture = { sessions: [make('interactive', false), make('automatic', true), make('busy-auto', true, { status: 'active' }), make('permission-auto', true, { signal: { t, event: 'permission' } })] };
    vm.runInContext('state = fixture', ctx);
    let result = vm.runInContext('view()', ctx);
    assert.equal(result.counts.all, 4); assert.equal(result.counts.wait, 2, 'only interactive reply and automatic permission need a person');
    assert.equal(result.kind(ctx.fixture.sessions[1]), 'idle'); assert.equal(result.kind(ctx.fixture.sessions[2]), 'work');
    nodes.get('ph-auto').onclick();
    result = vm.runInContext('view()', ctx); assert.equal(result.counts.all, 1); assert.equal(result.counts.wait, 1); assert.equal(nodes.get('ph-auto')['aria-pressed'], 'false');
    assert.equal(blocked ? mem.size : mem.get('vp-phien:auto'), blocked ? 0 : '0');
    nodes.get('ph-auto').onclick(); assert.equal(vm.runInContext('view().counts.all', ctx), 4);
  }
  console.log('PASS filters: automatic idle/working sessions stay out of attention, real permission stays, show/hide works with blocked storage.');
}

async function http() {
  const home = path.join(tmp, 'home'), folder = path.join(tmp, 'du-an'), day = path.join(home, '.codex', 'sessions', '2026', '11', '03');
  fs.mkdirSync(folder, { recursive: true }); fs.mkdirSync(day, { recursive: true });
  const id = '33333333-1111-4111-8111-000000000001', other = '33333333-1111-4111-8111-000000000002', now = Date.now(), at = ms => new Date(now - ms).toISOString();
  const lines = [{ timestamp: at(3600000), type: 'session_meta', payload: { id, cwd: folder, originator: 'codex_cli_rs', timestamp: at(3600000) } }];
  const msg = (ago, role, text) => ({ timestamp: at(ago), type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } });
  lines.push(msg(3000000, 'user', 'Câu hỏi đầu tiên'), msg(2900000, 'assistant', 'Trả lời có khóa token=SECRET_TOKEN_MUST_NOT_LEAK'));
  for (let i = 0; i < 30; i++) lines.push(msg(2800000 - i * 10000, i % 2 ? 'user' : 'assistant', 'Dòng ' + i + ' ' + 'x'.repeat(2000)));
  lines.push({ timestamp: at(60000), type: 'response_item', payload: { type: 'function_call_output', output: 'exit code: 1' } }, { timestamp: at(50000), type: 'response_item', payload: { type: 'function_call_output', output: 'exit code: 0' } });
  lines.push({ timestamp: at(40000), type: 'event_msg', payload: { type: 'task_complete' } });
  fs.writeFileSync(path.join(day, 'rollout-' + id + '.jsonl'), lines.map(x => JSON.stringify(x)).join('\n') + '\n');
  fs.writeFileSync(path.join(day, 'rollout-' + other + '.jsonl'), [{ timestamp: at(100000), type: 'session_meta', payload: { id: other, cwd: folder, source: 'exec', timestamp: at(100000) } }, msg(90000, 'user', 'Phiên ngắn')].map(x => JSON.stringify(x)).join('\n') + '\n');
  const extraIds = [];
  const db = new DatabaseSync(path.join(home, '.codex', 'state_5.sqlite'));
  db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY,cwd TEXT,rollout_path TEXT,title TEXT)');
  const insert = db.prepare('INSERT INTO threads VALUES(?,?,?,?)');
  for (const sid of [id, other]) insert.run(sid, folder, path.join(day, 'rollout-' + sid + '.jsonl'), null);
  for (const [i, prompt, title] of [
    [3, 'Kiểm tra token=TITLE_SECRET_MUST_NOT_LEAK\ntrước khi sửa phần đọc nhật ký phiên và các bước tiếp theo', null],
    [4, 'Tên từ yêu cầu', 'Tên đã đặt'],
    [5, '# AGENTS.md instructions\n<INSTRUCTIONS>Tên giả</INSTRUCTIONS>', null],
    [6, 'Bỏ qua vì ở ngoài phần đầu', null]
  ]) {
    const sid = '33333333-1111-4111-8111-' + String(i).padStart(12, '0'), file = path.join(day, 'rollout-' + sid + '.jsonl'); extraIds.push(sid);
    const rows = [{ type: 'session_meta', payload: { id: sid, cwd: folder, originator: 'vscode', timestamp: at(100000) } }];
    if (i === 6) rows.push({ type: 'padding', text: 'x'.repeat(1048576) });
    rows.push(msg(90000, 'user', prompt)); fs.writeFileSync(file, rows.map(JSON.stringify).join('\n') + '\n'); insert.run(sid, folder, file, title);
  }
  db.close();
  const probe = net.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r)); const port = probe.address().port; await new Promise(r => probe.close(r));
  const cfg = path.join(tmp, 'config.json'); fs.writeFileSync(cfg, JSON.stringify({ port, dataDir: path.join(tmp, 'data') }));
  const child = fork(path.join(ROOT, 'server.js'), [], { env: { ...process.env, VP_CONFIG_FILE: cfg, PORT: String(port), VP_LIVE_QUOTA: '0', USERPROFILE: home, HOME: home, APPDATA: home, LOCALAPPDATA: home }, execArgv: [], windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  let out = ''; child.stdout.on('data', c => out += c); child.stderr.on('data', c => out += c);
  const base = 'http://127.0.0.1:' + port, get = (route, headers = {}) => fetch(base + route, { headers, signal: AbortSignal.timeout(8000) });
  try {
    let ready = false; for (let i = 0; i < 60 && !ready; i++) { try { ready = (await get('/workspace/status')).ok; } catch {} if (!ready) await new Promise(r => setTimeout(r, 100)); } assert.ok(ready, out);
    for (const [route, type] of [['/phien.html', /text\/html/], ['/phien.js', /javascript/], ['/phien.css', /text\/css/]]) {
      const r = await get(route); assert.equal(r.status, 200, route + ' cần chạy được khi chưa chọn dự án'); assert.match(r.headers.get('content-type'), type); assert.match(r.headers.get('cache-control') || '', /no-store/);
    }
    assert.equal((await get('/attention/session?platform=codex&sessionId=' + id, { Origin: 'https://outside.invalid' })).status, 403, 'trang ngoài không đọc được hội thoại');
    let state = { sessions: [] }; for (let i = 0; i < 60 && state.sessions.length < 2; i++) { state = await (await get('/attention/state')).json(); if (state.sessions.length < 2) await new Promise(r => setTimeout(r, 200)); }
    const s = state.sessions.find(x => x.sessionId === id); assert.ok(s, 'phiên giả có trong danh sách'); assert.equal(s.folder, folder);
    const checkNames = (sessions, checkAuto = false) => {
      const names = new Map(sessions.map(s => [s.sessionId, s]));
      assert.equal(names.get(id)?.name, 'Câu hỏi đầu tiên');
      assert.equal(names.get(other)?.name, 'Phiên ngắn');
      if (checkAuto) { assert.equal(names.get(id)?.auto, false); assert.equal(names.get(other)?.auto, true); }
      const secret = names.get(extraIds[0]); assert.ok(secret.name.length <= 60 && secret.name.endsWith('…')); assert.ok(!secret.name.includes('TITLE_SECRET_MUST_NOT_LEAK')); assert.ok(secret.name.includes('‹ẩn›')); assert.ok(!/[\r\n]/.test(secret.name));
      assert.equal(names.get(extraIds[1])?.name, 'Tên đã đặt', 'tên trong SQLite được ưu tiên');
      for (const sid of extraIds.slice(2)) assert.equal(names.get(sid)?.name, 'Codex ' + sid.slice(0, 13), 'giữ tên cũ khi không có yêu cầu thật trong phần đầu');
    };
    checkNames(state.sessions);
    const activated = await fetch(base + '/workspace/activate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: folder }), signal: AbortSignal.timeout(8000) }); assert.equal(activated.status, 200);
    const projectState = await (await get('/state')).json(); checkNames(projectState.sessions, true);
    const q = (extra = '') => get('/attention/session?platform=codex&sessionId=' + id + extra);
    const full = await (await q('&limit=24')).json(), raw = JSON.stringify(full);
    assert.ok(full.events.length > 2 && full.events.length <= 24, 'tối đa 24 dòng');
    assert.ok(full.events.some(e => e.mine) && full.events.some(e => !e.mine), 'có cả tin bạn gửi và tin phiên trả');
    assert.ok(full.events.every(e => typeof e.t === 'number' && typeof e.mine === 'boolean' && e.text.length <= 700), 'mỗi dòng tối đa 700 ký tự');
    assert.ok(full.events.reduce((n, e) => n + e.text.length, 0) <= 16000, 'giới hạn tổng chữ');
    assert.deepEqual(full.events.map(e => e.t), [...full.events.map(e => e.t)].sort((a, b) => a - b), 'cũ trước, mới sau');
    assert.match(full.events.at(-1).text, /^Dòng 29 /, 'giữ tin mới nhất');
    assert.equal(full.tools.hour, 2); assert.equal(full.tools.errors, 1); assert.ok(full.tools.lastAt > 0);
    assert.equal(full.done.length, 1); assert.ok(Array.isArray(full.messages));
    const leak = await (await q('&limit=24')).text();
    assert.ok(!leak.includes('SECRET_TOKEN_MUST_NOT_LEAK') && !raw.includes(home) && !raw.includes('cwd'), 'không lộ khóa, đường dẫn home hay cwd');
    const short = await (await q()).json(); assert.ok(short.events.length <= 12, 'mặc định 12 dòng như thanh phiên cũ');
    const all = await (await get('/attention/session?limit=24&platform=codex&sessionId=33333333-1111-4111-8111-000000000000')); assert.equal(all.status, 404, 'phiên lạ');
    const two = await (await get('/attention/session?limit=999&platform=codex&sessionId=' + other)).json(); assert.equal(two.events.length, 1); assert.equal(two.events[0].mine, true);
    checkNames(state.sessions, true);
    console.log('PASS HTTP: page served without a project, Origin check, conversation both sides capped at 24 rows/700 chars/16 000 chars, secrets masked, tool and turn counts, unknown session 404.');
  } finally { if (child.exitCode === null) child.kill(); }
}
(async () => { files(); filters(); await http(); console.log('PASS phien (fixture logs only; no real session opened).'); })().catch(e => { console.error(e); process.exitCode = 1; });
