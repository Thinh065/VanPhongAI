'use strict';
// Kiểm thử trang Tổng quan (public/home.*) và vỏ glass: DOM/HTTP, hàm tính bằng dữ liệu giả, không dùng innerHTML với dữ liệu.
// Dựng dự án giả trong work/, mở cổng thử tự chọn, không đọc ~/.codex hay 9Router thật, rồi dừng tiến trình.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), net = require('node:net');
const { fork } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..'), PUB = path.join(ROOT, 'public');
const read = f => fs.readFileSync(path.join(PUB, f), 'utf8');
const home = require(path.join(PUB, 'home.js'));
fs.mkdirSync(path.join(ROOT, 'work'), { recursive: true });
const scratch = fs.mkdtempSync(path.join(ROOT, 'work/home-proof-'));

function staticChecks() {
  const html = read('home.html'), js = read('home.js'), css = read('home.css'), glass = read('glass.css'), dock = read('workspace-ui.js');
  for (const id of ['project-name', 'project-pill', 'finding', 'services', 'stamp', 'new-task', 'kpis', 'run-title', 'run-sub', 'run-legend', 'lanes', 'queue', 'review-all', 'quota', 'activity'])
    assert.ok(html.includes('id="' + id + '"'), 'thiếu id #' + id);
  assert.match(html, /id="new-task" href="\/harness\.html"/, 'nút Giao việc mới phải dẫn tới /harness.html');
  assert.match(html, /href="\/glass\.css"/); assert.match(html, /data-vp-home/);
  for (const [name, text] of [['home.js', js]]) { for (const bad of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function']) assert.ok(!text.includes(bad), name + ' không được dùng ' + bad); }
  // Dock chỉ được dùng innerHTML cho hằng số biểu tượng của chính nó.
  const uses = dock.split('\n').filter(l => l.includes('innerHTML')); assert.equal(uses.length, 1); assert.ok(uses[0].includes('ICON['), 'innerHTML của dock chỉ nhận ICON[...]');
  for (const [name, text] of [['home.html', html], ['home.js', js], ['home.css', css], ['glass.css', glass], ['workspace-ui.js', dock]]) {
    assert.ok(!/https?:\/\/(?!localhost|127\.0\.0\.1|www\.w3\.org)/.test(text), name + ' không được gọi địa chỉ ngoài');
    assert.ok(!/@import|url\(\s*['"]?https?:/.test(text), name + ' không được nạp tài nguyên ngoài');
  }
  assert.ok(/prefers-reduced-motion/.test(glass), 'phải tắt chuyển động khi người dùng yêu cầu');
  for (const f of ['agent.html', 'environment.html', 'taikhoan.html', 'projects.html', 'board.html', '2d.html', 'index.html', 'congviec.html', 'hopthu.html', 'tinnhan.html', 'hieusuat.html', 'noiquy.html', 'home.html'])
    assert.ok(read(f).includes('/glass.css'), f + ' phải nạp glass.css');
  for (const href of ['/home.html', '/board.html', '/taikhoan.html', '/tinnhan.html', '/index.html', '/2d.html', '/hieusuat.html', '/attention.html', '/harness.html'])
    assert.ok(dock.includes("'" + href), 'dock thiếu ' + href);
  // Trang chờ xóa: không còn trong menu.
  for (const href of ['/agent.html', '/congviec.html', '/hopthu.html', '/noiquy.html', '/environment.html']) assert.ok(!dock.includes("'" + href + "'"), 'menu còn ' + href);
  for (const label of ['Văn phòng', 'Cần bạn xử lý', 'Harness', 'Công cụ', 'Tài khoản AI', 'Nhật ký', 'Rời dự án']) assert.ok(dock.includes(label), 'dock thiếu ' + label);
  // Bộ màu phẳng: các CSS riêng của trang không được quay lại kính/gradient/màu xanh tím cũ.
  for (const f of ['home.css', 'operations.css', 'projects.css', 'session-rail.css']) {
    const text = read(f);
    assert.ok(!/gradient\(|backdrop-filter/.test(text), f + ' không được dùng gradient hay backdrop-filter');
    assert.ok(!/#3fe0c5|#ffc65c|#b6fff1|rgba\(\s*(?:3|4|27|33),\s*(?:6|8|39|46)/i.test(text), f + ' không được dùng màu xanh tím cũ');
  }
  // Thanh phiên: nút Phiên ẩn/hiện, nhớ lựa chọn, và nút Ẩn trong thanh.
  const rail = read('session-rail.js'), railCss = read('session-rail.css');
  assert.ok(rail.includes("vp-rail:collapsed") && rail.includes('srail-collapse') && rail.includes("'srail-collapsed'"), 'thanh phiên phải có nút ẩn/hiện và nhớ lựa chọn');
  assert.ok(/body\.srail-collapsed \.srail\s*\{\s*display:\s*none/.test(railCss), 'thanh phiên đã ẩn phải display:none');
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(rail), 'session-rail.js không được dùng innerHTML');
  console.log('PASS static: id các khối, không innerHTML/eval/địa chỉ ngoài, mọi trang nạp glass.css, dock đủ mục.');
}

function unit() {
  const NOW = Date.parse('2026-11-01T16:30:00Z');
  const acc = (label, quota, today, extra) => ({ label, quota, today: today || { input: 0, output: 0, requests: 0 }, ...extra });
  // Cửa sổ đã qua giờ đặt lại thì không dùng; độ dài cửa sổ lấy từ *WindowMin.
  const stale = home.quotaOf(acc('a', { primaryPct: 33, primaryResetsAt: '2026-10-31T23:32:59Z', primaryWindowMin: 300, secondaryPct: 95, secondaryResetsAt: '2026-11-04T07:02:32Z', secondaryWindowMin: 10080 }), NOW);
  assert.equal(stale.pct, 95); assert.equal(stale.window, '7 ngày'); assert.equal(stale.stale, true);
  const week = home.quotaOf(acc('a', { primaryPct: 41, primaryResetsAt: '2026-11-06T06:43:53Z', primaryWindowMin: 10080, secondaryPct: null }), NOW);
  assert.equal(week.pct, 41); assert.equal(week.window, '7 ngày');
  assert.equal(home.quotaOf(acc('a', { primaryPct: 80, primaryResetsAt: '2026-10-01T00:00:00Z', primaryWindowMin: 300 }), NOW).pct, null);
  assert.equal(home.quotaOf(acc('a', undefined), NOW).pct, null);

  const usage = { accounts: [acc('Codex · A', null, { input: 100, output: 20, requests: 1 }), acc('9Router · B', null, { input: 5, output: 5, requests: 1 }), acc('9Router · tổng', null, { input: 999, output: 999, requests: 9 }, { overlap: true })] };
  assert.equal(home.tokensToday(usage), 130, 'không cộng mục chỉ để đối chiếu');

  const agent = (key, run, role, status, flag, text, extra) => ({ key, name: 'Thợ · ' + key, role, platform: 'codex', status, flag, lastText: text, lastActive: NOW - 60000, createdAt: NOW - 3600000, harness: true, run, archived: false, ...extra });
  const R = 'Thợ harness · lan-1 · gpt/high', R2 = 'Thợ harness · lan-2 · gpt/high';
  const state = { staffCounts: { active: 2 }, agents: [
    { key: 'ceo', name: 'Thịnh', platform: 'human', status: 'away' },
    agent('old', 'lượt-cũ', R, 'idle', null, 'Đã gộp · 3 test đạt', { createdAt: NOW - 86400000 }),
    agent('t1', 'lượt-mới', R, 'idle', null, 'Đã gộp · 8 test đạt'),
    agent('t2', 'lượt-mới', R, 'active', null, 'Đang làm lượt 1'),
    agent('t3', 'lượt-mới', R2, 'idle', 'blocked', 'Chờ duyệt lại', { lastActive: NOW - 9 * 60000 }),
    agent('t4', 'lượt-mới', R2, 'idle', 'blocked', 'Xung đột khi gộp'),
    agent('t5', 'lượt-mới', R2, 'idle', 'waiting', 'Chờ tới lượt làm'),
  ], events: [] };
  assert.equal(home.activeCount(state), 2);
  assert.deepEqual(['t1', 't2', 't3', 't4', 't5'].map(k => home.taskKind(state.agents.find(a => a.key === k))), ['merged', 'running', 'review', 'bad', 'pending']);
  const run = home.latestRun(state);
  assert.equal(run.name, 'lượt-mới'); assert.equal(run.total, 5); assert.equal(run.merged, 1); assert.equal(run.running, 1); assert.equal(run.needs, 2);
  assert.deepEqual(run.lanes.map(l => [l.name, l.items.length]), [['lan-1', 2], ['lan-2', 3]], 'mỗi tài khoản một làn, thứ tự giữ nguyên');
  assert.equal(home.latestRun({ agents: [{ key: 'ceo', platform: 'human' }] }), null, 'không có lượt ⇒ null');

  const runner = { autoChoice: { label: 'Codex · 2106 · gpt-6.1-sol · high' }, tasks: [
    { createdAt: new Date(NOW - 21 * 3600000).toISOString(), projectName: 'P', proposal: { review: { decision: 'pending' }, files: [{ path: 'Backend/README.md' }] } },
    { createdAt: new Date(NOW - 3600000).toISOString(), proposal: { review: { decision: 'approved' }, files: [] } } ] };
  const items = home.reviewItems(runner, state, NOW, 'P');
  assert.equal(items.length, 3, 'một đề xuất pending + hai thợ chờ duyệt/xung đột'); assert.equal(items[0].kind, 'proposal'); assert.equal(items[0].href, '/agent.html');
  assert.match(items[0].what, /Backend\/README\.md/); assert.ok(items.every(i => i.href && i.action));
  // Ưu tiên cảnh báo: tài khoản ≥ 90% kèm tài khoản Tự chọn → việc chờ duyệt cũ nhất → "Mọi thứ ổn".
  const hot = { accounts: [acc('Codex · .codex', { primaryPct: 95, primaryResetsAt: '2026-11-04T07:00:00Z', primaryWindowMin: 10080 })] };
  const f1 = home.finding({ usage: hot, runner, items, now: NOW });
  assert.equal(f1.tone, 'bad'); assert.match(f1.text, /95%/); assert.match(f1.text, /7 ngày/); assert.match(f1.text.replace(/\W+/g, ' '), /Codex 2106/);
  const f2 = home.finding({ usage: { accounts: [] }, runner, items, now: NOW }); assert.equal(f2.tone, 'warn'); assert.match(f2.text, /3 mục/); assert.match(f2.text, /Backend\/README\.md/);
  const f3 = home.finding({ usage: { accounts: [] }, runner: { tasks: [] }, items: [], now: NOW }); assert.equal(f3.tone, 'ok'); assert.match(f3.text, /Mọi thứ ổn/);
  const f4 = home.finding({ usage: { accounts: [] }, runner: { tasks: [] }, items: [], now: NOW, down: ['9Router'] }); assert.equal(f4.tone, 'warn'); assert.match(f4.text, /9Router không phản hồi/); assert.doesNotMatch(f4.text, /Mọi thứ ổn/);
  const rows = home.attentionRows([{ kind: 'reply', title: 'Sửa form', label: 'Đã kết thúc lượt', text: 'x', since: NOW - 60000, session: { project: 'Herness AI', platform: 'codex' } }, { kind: 'harness', title: 'Thợ · A', label: 'Harness cần xem', text: 'Xung đột', since: NOW, href: '/harness.html' }]);
  assert.equal(rows[0].where, 'Herness AI · Codex'); assert.equal(rows[0].href, '/attention.html'); assert.match(rows[0].what, /đã kết thúc lượt/); assert.equal(rows[1].href, '/harness.html');
  assert.match(home.finding({ usage: hot, runner: { tasks: [] }, items: [], now: NOW }).text, /chưa có tài khoản dự phòng/i);

  const events = Array.from({ length: 12 }, (_, i) => ({ t: NOW - i * 60000, from: 't1', kind: 'harness', title: 'Thợ · t1: Đã gộp · ' + i + ' test đạt' }));
  const feed = home.activity({ ...state, events }, NOW);
  assert.ok(feed.length >= 6 && feed.length <= 8, 'hiện 6–8 sự kiện'); assert.ok(feed.every((r, i) => i === 0 || feed[i - 1].at >= r.at), 'mới nhất trước');
  assert.ok(feed.every(r => !r.what.startsWith(r.who + ': ')), 'không lặp tên người ở đầu câu'); assert.ok(!feed.some(r => /Chờ tới lượt/.test(r.what)), 'thợ đang xếp hàng không phải hoạt động');
  console.log('PASS unit: hạn mức còn hiệu lực, token loại mục đối chiếu, lượt harness mới nhất, mục chờ bạn, thứ tự ưu tiên cảnh báo, hoạt động.');
}

async function http() {
  const dir = path.join(scratch, 'live'), proj = path.join(dir, 'du-an-gia'), emptyHome = path.join(dir, 'home');
  fs.mkdirSync(path.join(proj, 'src'), { recursive: true }); fs.mkdirSync(emptyHome, { recursive: true }); fs.writeFileSync(path.join(proj, 'README.md'), '# Dự án giả\n');
  const probe = net.createServer(); await new Promise((r, j) => probe.once('error', j).listen(0, '127.0.0.1', r)); const port = probe.address().port; await new Promise(r => probe.close(r));
  const cfg = path.join(dir, 'config.json');
  fs.writeFileSync(cfg, JSON.stringify({ port, dataDir: path.join(dir, 'data'), ownerName: 'Fixture', modelProfiles: [{ id: 'codex-test', label: 'Codex thử', provider: 'codex-cli', model: 'm', effort: 'low' }] }));
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, USERPROFILE: emptyHome, HOME: emptyHome, APPDATA: path.join(dir, 'appdata'), LOCALAPPDATA: path.join(dir, 'local'), TEMP: process.env.TEMP, TMP: process.env.TMP, VP_CONFIG_FILE: cfg, PORT: String(port) };
  let output = ''; const child = fork(path.join(ROOT, 'server.js'), [], { env, execArgv: [], windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  child.stdout.on('data', c => output = (output + c).slice(-3000)); child.stderr.on('data', c => output = (output + c).slice(-3000));
  const base = 'http://127.0.0.1:' + port, get = (route, headers = {}) => fetch(base + route, { headers, redirect: 'manual', signal: AbortSignal.timeout(10000) });
  try {
    for (let i = 0; i < 60; i++) { try { if ((await get('/workspace/status')).status === 200) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
    for (const [route, type] of [['/home.html', /text\/html/], ['/home.js', /javascript/], ['/home.css', /text\/css/], ['/glass.css', /text\/css/], ['/workspace-ui.js', /javascript/], ['/projects.html', /text\/html/], ['/agent.css', /text\/css/]]) {
      const r = await get(route); assert.equal(r.status, 200, route); assert.match(r.headers.get('content-type'), type, route); await r.arrayBuffer();
    }
    const html = await (await get('/home.html')).text(); assert.match(html, /Tổng quan/); assert.match(html, /id="lanes"/);
    const before = await get('/', { Accept: 'text/html' }); assert.equal(before.status, 302); assert.equal(before.headers.get('location'), '/projects.html', 'chưa chọn dự án ⇒ về trang chọn dự án');
    const act = await fetch(base + '/workspace/activate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: proj }) }); assert.equal(act.status, 200, await act.clone().text());
    for (let i = 0; i < 80; i++) { const s = await (await get('/workspace/status')).json(); if (s.ready && !s.changing) break; await new Promise(r => setTimeout(r, 150)); }
    const after = await get('/', { Accept: 'text/html' }); assert.equal(after.status, 302); assert.equal(after.headers.get('location'), '/index.html', '/ phải chuyển tới Văn phòng');
    for (const route of ['/workspace/status', '/runner/status', '/accounts/usage', '/state', '/environment/status']) {
      const r = await get(route); assert.equal(r.status, 200, route); assert.match(r.headers.get('content-type'), /application\/json/, route); JSON.parse(await r.text());
    }
    const state = await (await get('/state')).json(); assert.ok(Array.isArray(state.agents) && typeof state.staffCounts.active === 'number' && Array.isArray(state.events));
    const runner = await (await get('/runner/status')).json(); assert.ok(Array.isArray(runner.tasks) && Array.isArray(runner.profiles));
    const usage = await (await get('/accounts/usage')).json(); assert.ok(Array.isArray(usage.accounts));
    // Trang chạy được với dữ liệu thật của API này: các hàm tính không ném lỗi và cho kết quả có cấu trúc.
    const items = home.reviewItems(runner, state, Date.now(), 'du-an-gia'); const f = home.finding({ usage, runner, items, now: Date.now() });
    assert.ok(['ok', 'warn', 'bad'].includes(f.tone) && f.text); home.latestRun(state); home.activity(state, Date.now()); home.tokensToday(usage);
    assert.equal((await get('/home.html', { Origin: 'https://ngoai.invalid' })).status, 403, 'Origin lạ phải bị chặn');
    console.log('PASS http: trang/asset phục vụ đúng loại, / chuyển tới /index.html khi đã chọn dự án, 5 API trả JSON, hàm tính chạy được trên dữ liệu API.');
  } catch (error) { console.error(output); throw error; }
  finally { const ended = new Promise(r => child.once('exit', r)); child.kill(); await ended; }
}

(async () => { try { staticChecks(); unit(); await http(); console.log('PASS verify-home'); } finally { fs.rmSync(scratch, { recursive: true, force: true }); } })().catch(e => { console.error(e); process.exitCode = 1; });
