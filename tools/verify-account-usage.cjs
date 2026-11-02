'use strict';
// Kiểm thử trang Tài khoản AI bằng dữ liệu giả trong work/. Không đọc 9Router, ~/.codex hay sổ lượt thật.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), net = require('node:net'), crypto = require('node:crypto');
const { fork } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const ROOT = path.resolve(__dirname, '..');
const { collect, maskEmail } = require(path.join(ROOT, 'lib/account-usage.js'));
fs.mkdirSync(path.join(ROOT, 'work'), { recursive: true });
const scratch = fs.mkdtempSync(path.join(ROOT, 'work/account-usage-proof-'));
const MARKERS = ['LOGIN_TOKEN_MUST_NOT_LEAK', 'APIKEY_MUST_NOT_LEAK', 'AUTH_MUST_NOT_LEAK', 'CONVERSATION_MUST_NOT_LEAK'];
const H = 3600000, D = 24 * H;
const write = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const jsonl = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n';

// Dựng toàn bộ dữ liệu giả quanh mốc NOW: home mặc định, home thứ hai, 9Router, sổ lượt văn phòng, harness.
function build(root, NOW) {
  const home = path.join(root, 'home'), lan2 = path.join(root, 'khac', '.codex-lan2'), appData = path.join(root, 'appdata'), store = path.join(root, 'workspaces');
  const iso = t => new Date(t).toISOString();
  const tc = (t, total, last, rl) => ({ timestamp: iso(t), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: total, last_token_usage: last }, rate_limits: rl } });
  const T = (i, c, o) => ({ input_tokens: i, cached_input_tokens: c, output_tokens: o, total_tokens: i + o });
  const rl = (p, s, reset) => ({ primary: { used_percent: p, window_minutes: 300, resets_at: Math.floor((NOW + reset) / 1000) }, secondary: { used_percent: s, window_minutes: 10080, resets_at: Math.floor((NOW + 3 * D) / 1000) } });
  const setM = (f, t) => fs.utimesSync(f, new Date(t), new Date(t));
  // Codex mặc định (~/.codex): auth.json chứa dấu hiệu không được lộ.
  write(path.join(home, '.codex', 'auth.json'), '{"tokens":"AUTH_MUST_NOT_LEAK"}');
  let f = path.join(home, '.codex', 'sessions', '2026', '10', '15', 'rollout-1.jsonl');
  write(f, jsonl([{ timestamp: iso(NOW - 4 * H), type: 'response_item', payload: { type: 'message', content: 'CONVERSATION_MUST_NOT_LEAK' } },
    tc(NOW - 3 * H, T(1000, 600, 100), T(1000, 600, 100), rl(20, 5, 2 * H)),
    tc(NOW - 2 * H, T(3000, 2000, 300), T(2000, 1400, 200), rl(35, 6, 2 * H)),
    tc(NOW - 2 * H + 1000, T(3000, 2000, 300), T(2000, 1400, 200), rl(35, 6, 2 * H))])); setM(f, NOW);
  f = path.join(home, '.codex', 'sessions', '2026', '10', '14', 'rollout-2.jsonl'); // có một sự kiện cũ 9 ngày làm mốc, ngoài cửa sổ
  write(f, jsonl([tc(NOW - 9 * D, T(100, 0, 10), T(100, 0, 10)), tc(NOW - D, T(600, 100, 60), T(500, 100, 50))])); setM(f, NOW - D);
  f = path.join(home, '.codex', 'sessions', '2026', '10', '01', 'rollout-old.jsonl'); // file sửa đổi quá 8 ngày: không được quét
  write(f, jsonl([tc(NOW - H, T(999999, 0, 999999), T(999999, 0, 999999))])); setM(f, NOW - 10 * D);
  // Codex thứ hai (khai báo bằng home trong hồ sơ).
  write(path.join(lan2, 'auth.json'), '{"tokens":"AUTH_MUST_NOT_LEAK"}');
  f = path.join(lan2, 'sessions', '2026', '10', '15', 'rollout-3.jsonl');
  write(f, jsonl([tc(NOW - H, T(5000, 1000, 500), T(5000, 1000, 500), rl(90, 40, 3600000))])); setM(f, NOW);
  // 9Router giả.
  const dbFile = path.join(appData, '9router', 'db', 'data.sqlite'); fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec('CREATE TABLE providerConnections (id TEXT PRIMARY KEY, provider TEXT, authType TEXT, name TEXT, email TEXT, priority INTEGER, isActive INTEGER, data TEXT, createdAt TEXT, updatedAt TEXT);' +
    'CREATE TABLE usageHistory (id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, provider TEXT, model TEXT, connectionId TEXT, apiKey TEXT, endpoint TEXT, promptTokens INTEGER, completionTokens INTEGER, cost REAL, status TEXT, tokens TEXT, meta TEXT);');
  const ic = db.prepare('INSERT INTO providerConnections VALUES (?,?,?,?,?,?,?,?,?,?)');
  ic.run('conn-a', 'codex', 'oauth', 'A', 'trinh.test@gmail.com', 1, 1, 'LOGIN_TOKEN_MUST_NOT_LEAK', iso(NOW - 30 * D), iso(NOW));
  ic.run('conn-b', 'codex', 'oauth', 'B', 'bo@example.org', 2, 1, 'LOGIN_TOKEN_MUST_NOT_LEAK', iso(NOW - 29 * D), iso(NOW));
  const iu = db.prepare('INSERT INTO usageHistory (timestamp, provider, model, connectionId, apiKey, endpoint, promptTokens, completionTokens, cost, status, tokens, meta) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  const row = (t, conn, p, c, o, status, tokens) => iu.run(iso(t), 'codex', 'm', conn, 'APIKEY_MUST_NOT_LEAK', '/v1/chat', p, o, 0, status, tokens === undefined ? JSON.stringify({ cached_tokens: c }) : tokens, '{}');
  row(NOW - 2 * H, 'conn-a', 1000, 400, 100, 'ok'); row(NOW - H, 'conn-a', 500, 0, 50, 'ok'); row(NOW - D, 'conn-a', 2000, 1000, 200, 'ok');
  row(NOW - 3 * D, 'conn-a', 300, 0, 30, '429'); row(NOW - 3 * D + H, 'conn-a', 100, 0, 10, 'error'); row(NOW - 9 * D, 'conn-a', 5000, 0, 500, 'ok');
  row(NOW - H, 'conn-b', 700, 0, 70, 'ok', 'khong-phai-json'); row(NOW - H, 'conn-gone', 10, 0, 1, 'ok');
  db.close();
  // Sổ lượt văn phòng (runs) và harness.
  const run = (name, o) => write(path.join(store, 'proj1', 'runs', name + '.json'), JSON.stringify(o));
  run('run-a1', { provider: 'codex-cli', usage: { input_tokens: 1000, cached_input_tokens: 200, output_tokens: 100 }, finishedAt: iso(NOW - H), status: 'completed' }); // cũ: không có profile
  run('run-a2', { provider: 'codex-cli', profile: 'codex-lan2', usage: { input_tokens: 400, cached_input_tokens: 0, output_tokens: 40 }, finishedAt: iso(NOW - H), status: 'completed' });
  run('run-a3', { provider: 'codex-cli', profile: 'codex-lan2', usage: null, finishedAt: iso(NOW - D), status: 'failed', error: 'HTTP 429 rate limit' });
  run('run-a4', { provider: 'http-router', profile: 'router-x', usage: { input_tokens: 300, output_tokens: 30 }, finishedAt: iso(NOW - H), status: 'completed' });
  fs.mkdirSync(path.join(store, 'proj1', 'runs', 'run-a1-context'), { recursive: true });
  write(path.join(store, 'harness', 'run-h1', 'state.json'), JSON.stringify({ plan: { accounts: { 'lan-1': null, 'lan-2': lan2 }, tasks: [{ id: 't1', account: 'lan-1' }, { id: 't2', account: 'lan-2' }] },
    tasks: { t1: { attempts: [{ finishedAt: iso(NOW - H), worker: { status: 'completed', usage: { input_tokens: 2000, cached_input_tokens: 500, output_tokens: 200 } } }] },
      t2: { attempts: [{ finishedAt: iso(NOW - D), worker: { status: 'failed', errors: ['429 Too Many Requests'], usage: { input_tokens: 100, cached_input_tokens: 0, output_tokens: 10 } } }] } } }));
  const profiles = [{ id: 'codex-lan2', provider: 'codex-cli', model: 'x', home: lan2 }, { id: 'router-x', provider: 'http-router', model: 'y', baseUrl: 'http://127.0.0.1:20128' }];
  return { home, lan2, appData, store, profiles, dbFile, root };
}
const u = (input, cached, output, requests) => ({ input, cached, output, requests });
const pick = (r, label) => { const a = r.accounts.find(x => x.label === label); assert.ok(a, 'thiếu tài khoản ' + label + ' trong: ' + r.accounts.map(x => x.label).join(' | ')); return a; };
const src = (a, name) => { const s = a.sources.find(x => x.name === name); assert.ok(s, 'thiếu nguồn ' + name); return s; };

async function unit() {
  assert.equal(maskEmail('trinh.test@gmail.com'), 'tr***@gmail.com'); assert.equal(maskEmail('bo@example.org'), 'b***@example.org'); assert.equal(maskEmail('x@y.vn'), 'x***@y.vn'); assert.equal(maskEmail('khong-co-email'), null);
  const NOW = +new Date(2026, 9, 15, 12, 0, 0), fx = build(path.join(scratch, 'fixed'), NOW), dbBefore = crypto.createHash('sha256').update(fs.readFileSync(fx.dbFile)).digest('hex');
  // Ghi lại mọi câu SQL: phải liệt kê cột, không SELECT *, không chạm data/apiKey/meta.
  const sqls = [], proto = DatabaseSync.prototype, orig = proto.prepare;
  proto.prepare = function (sql) { sqls.push(sql); return orig.call(this, sql); };
  let r;
  try { r = await collect({ store: fx.store, configProfiles: fx.profiles, appData: fx.appData, home: fx.home, now: NOW, cacheMs: 0 }); } finally { proto.prepare = orig; }
  assert.ok(sqls.length >= 3, 'phải có truy vấn 9Router');
  for (const s of sqls) { assert.ok(!/select\s+\*/i.test(s), 'SELECT * bị cấm: ' + s); assert.ok(!/\b(apiKey|data|meta)\b/.test(s), 'chạm cột cấm: ' + s); }
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(fx.dbFile)).digest('hex'), dbBefore, 'DB 9Router không được bị ghi');

  assert.equal(r.generatedAt, new Date(NOW).toISOString());
  // 9Router: tài khoản A (hôm nay 2 lượt, hôm qua 1, 3 ngày trước 2 lượt có lỗi/429, 9 ngày trước chỉ vào tổng).
  const a = pick(r, 'codex · tr***@gmail.com');
  assert.equal(a.kind, '9router'); assert.equal(a.maskedEmail, 'tr***@gmail.com');
  assert.deepEqual(a.today, u(1100, 400, 150, 2));
  assert.deepEqual(a.last7d, u(2500, 1400, 390, 5));
  assert.deepEqual(a.total, u(7500, 1400, 890, 6));
  assert.equal(a.errors7d, 2); assert.equal(a.rateLimited7d, 1); assert.equal(a.lastUsedAt, new Date(NOW - H).toISOString());
  assert.deepEqual(src(a, '9Router · mọi lượt qua cổng').last7d, a.last7d);
  const b = pick(r, 'codex · b***@example.org');
  assert.deepEqual(b.today, u(700, 0, 70, 1)); assert.deepEqual(b.total, u(700, 0, 70, 1)); assert.equal(b.errors7d, 0);
  const gone = pick(r, 'codex · kết nối đã xóa'); assert.deepEqual(gone.today, u(10, 0, 1, 1));
  // Codex mặc định: phiên + lượt văn phòng (không profile → mặc định) + harness lane null.
  const c1 = pick(r, 'Codex · .codex');
  assert.equal(c1.kind, 'codex-cli');
  assert.deepEqual(src(c1, 'Phiên Codex tương tác').today, u(1000, 2000, 300, 2));
  assert.deepEqual(src(c1, 'Phiên Codex tương tác').last7d, u(1400, 2100, 350, 3));
  assert.deepEqual(src(c1, 'Văn phòng giao việc').today, u(800, 200, 100, 1));
  assert.deepEqual(src(c1, 'Harness').today, u(1500, 500, 200, 1));
  assert.deepEqual(c1.today, u(3300, 2700, 600, 4)); assert.deepEqual(c1.last7d, u(3700, 2800, 650, 5)); assert.deepEqual(c1.total, u(3700, 2800, 650, 5));
  assert.equal(c1.errors7d, 0);
  assert.equal(c1.quota.primaryPct, 35); assert.equal(c1.quota.secondaryPct, 6); assert.equal(c1.quota.primaryWindowMin, 300);
  assert.equal(c1.quota.primaryResetsAt, new Date(Math.floor((NOW + 2 * H) / 1000) * 1000).toISOString()); assert.equal(c1.quota.observedAt, new Date(NOW - 2 * H + 1000).toISOString());
  // Codex thứ hai: hồ sơ codex-lan2 + harness lane-2 (cùng thư mục) + lượt lỗi 429.
  const c2 = pick(r, 'Codex · .codex-lan2');
  assert.deepEqual(c2.today, u(4400, 1000, 540, 2)); assert.deepEqual(c2.last7d, u(4500, 1000, 550, 3));
  assert.equal(c2.errors7d, 2); assert.equal(c2.rateLimited7d, 2); assert.equal(c2.quota.primaryPct, 90);
  assert.equal(r.accounts.filter(x => x.kind === 'codex-cli').length, 2, 'không tách thêm tài khoản Codex nào khác');
  // Lượt qua router: một mục tổng riêng, đánh dấu đối chiếu.
  const rr = pick(r, '9Router · lượt của văn phòng (tổng)');
  assert.deepEqual(rr.today, u(300, 0, 30, 1)); assert.equal(rr.overlap, true); assert.ok(r.notes.some(n => /không phân bổ được theo tài khoản/.test(n)));
  // Không lộ gì: dấu hiệu, email gốc, đường dẫn đầy đủ, thư mục tạm.
  const text = JSON.stringify(r);
  for (const m of MARKERS) assert.ok(!text.includes(m), 'lộ ' + m);
  for (const secret of ['trinh.test', 'bo@example', fx.home, fx.lan2, scratch, scratch.replace(/\\/g, '\\\\'), path.join('khac'), 'conn-a', 'conn-b']) assert.ok(!text.includes(secret), 'lộ ' + secret);
  // Cache 60 giây: lần hai trả cùng đối tượng.
  const c = await collect({ store: fx.store, configProfiles: fx.profiles, appData: fx.appData, home: fx.home, now: NOW }), d = await collect({ store: fx.store, configProfiles: fx.profiles, appData: fx.appData, home: fx.home, now: NOW });
  assert.equal(c, d);

  // 9Router thiếu: ghi chú thân thiện, vẫn có Codex; lượt router chỉ còn mục tổng (không đánh dấu đối chiếu).
  const none = await collect({ store: fx.store, configProfiles: fx.profiles, appData: path.join(scratch, 'khong-co'), home: fx.home, now: NOW, cacheMs: 0 });
  assert.ok(none.notes.some(n => /9Router/.test(n)), 'phải có ghi chú thiếu 9Router'); assert.ok(!none.accounts.some(x => x.kind === '9router' && x.provider === 'codex'));
  assert.equal(pick(none, 'Codex · .codex').total.requests, 5); assert.ok(!pick(none, '9Router · lượt của văn phòng (tổng)').overlap);
  // 9Router hỏng (không phải SQLite): ghi chú, không ném lỗi.
  const bad = path.join(scratch, 'bad'); write(path.join(bad, '9router', 'db', 'data.sqlite'), 'day khong phai la sqlite '.repeat(200));
  const broken = await collect({ store: fx.store, configProfiles: [], appData: bad, home: fx.home, now: NOW, cacheMs: 0 });
  assert.ok(broken.notes.some(n => /9Router/.test(n))); assert.ok(!JSON.stringify(broken).includes(scratch));
  // Hạn mức trực tiếp (hàm giả thay cho codex app-server): hai thư mục Codex cùng email với kết nối conn-a của 9Router ⇒ một thẻ.
  const liveStub = async dir => ({ email: 'trinh.test@gmail.com', plan: 'plus', resetCredits: 2, limitReached: false, quota: { primaryPct: 56, primaryResetsAt: new Date(NOW + D).toISOString(), primaryWindowMin: 10080, secondaryPct: null, secondaryResetsAt: null, secondaryWindowMin: null, observedAt: new Date(NOW).toISOString(), live: true } });
  const merged = await collect({ store: fx.store, configProfiles: fx.profiles, appData: fx.appData, home: fx.home, now: NOW, cacheMs: 0, live: liveStub });
  const one = merged.accounts.filter(x => x.label === 'tr…test@gmail.com');
  assert.equal(one.length, 1, 'mọi nguồn cùng email gộp thành một thẻ'); assert.equal(one[0].kind, 'account');
  assert.deepEqual(one[0].channels, ['Codex CLI · .codex', 'Codex CLI · .codex-lan2', '9Router']);
  assert.equal(one[0].quota.primaryPct, 56); assert.equal(one[0].quota.live, true); assert.equal(one[0].plan, 'plus'); assert.equal(one[0].resetCredits, 2);
  assert.equal(one[0].total.requests, pick(r, 'Codex · .codex').total.requests + pick(r, 'Codex · .codex-lan2').total.requests + pick(r, 'codex · tr***@gmail.com').total.requests, 'tổng = cộng các nguồn');
  assert.ok(!merged.accounts.some(x => x.label === 'Codex · .codex' || x.label === 'codex · tr***@gmail.com'), 'không còn thẻ rời của tài khoản đã gộp');
  assert.deepEqual(merged.accounts.find(x => x.label === 'b…@example.org')?.channels, ['9Router'], 'kết nối email khác vẫn là thẻ riêng, nhãn theo email');
  assert.ok(merged.notes.some(n => /đang đăng nhập cùng tài khoản/.test(n)), 'báo hai thư mục cùng tài khoản');
  assert.ok(!JSON.stringify(merged).includes('trinh.test'), 'không lộ email gốc');
  const dead = await collect({ store: fx.store, configProfiles: fx.profiles, appData: fx.appData, home: fx.home, now: NOW, cacheMs: 0, live: async () => null });
  assert.equal(pick(dead, 'Codex · .codex').kind, 'codex-cli', 'Codex không trả lời ⇒ giữ thẻ cũ, số từ nhật ký');
  // Không có gì cả: vẫn trả khung hợp lệ.
  const empty = await collect({ store: path.join(scratch, 'trong'), configProfiles: [], appData: path.join(scratch, 'trong'), home: path.join(scratch, 'trong'), now: NOW, cacheMs: 0 });
  assert.deepEqual(empty.accounts, []); assert.ok(Array.isArray(empty.notes));
  console.log('PASS unit: gộp theo email với hạn mức trực tiếp, số liệu hôm nay/7 ngày/tổng theo từng tài khoản, email che, SQL chỉ cột đếm, không lộ dấu hiệu/đường dẫn, thiếu hoặc hỏng DB ⇒ ghi chú.');
}

async function http() {
  const live = build(path.join(scratch, 'live'), Date.now() - 60000), cfg = path.join(scratch, 'live', 'config.json');
  const probe = net.createServer(); await new Promise((r, j) => probe.once('error', j).listen(0, '127.0.0.1', r)); const port = probe.address().port; await new Promise(r => probe.close(r));
  write(cfg, JSON.stringify({ port, dataDir: path.join(scratch, 'live', 'data'), ownerName: 'Fixture', modelProfiles: live.profiles }));
  const env = { VP_LIVE_QUOTA: '0', PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, USERPROFILE: live.home, HOME: live.home, APPDATA: live.appData, LOCALAPPDATA: path.join(live.root, 'local'), TEMP: process.env.TEMP, TMP: process.env.TMP, VP_CONFIG_FILE: cfg, PORT: String(port) };
  let output = ''; const child = fork(path.join(ROOT, 'server.js'), [], { env, execArgv: [], windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  child.stdout.on('data', c => output = (output + c).slice(-3000)); child.stderr.on('data', c => output = (output + c).slice(-3000));
  const get = (route, headers = {}) => fetch('http://127.0.0.1:' + port + route, { headers, signal: AbortSignal.timeout(8000) });
  try {
    for (let i = 0; i < 60; i++) { try { if ((await get('/workspace/status')).status === 200) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
    const res = await get('/accounts/usage'); assert.equal(res.status, 200); assert.match(res.headers.get('content-type'), /application\/json/);
    const text = await res.text(), data = JSON.parse(text);
    assert.ok(Array.isArray(data.accounts) && Array.isArray(data.notes) && data.generatedAt);
    assert.ok(data.accounts.some(a => a.kind === 'codex-cli' && a.label === 'Codex · .codex' && a.last7d.requests >= 3), 'phải thấy Codex mặc định của dữ liệu giả');
    assert.ok(data.accounts.some(a => a.maskedEmail === 'tr***@gmail.com'));
    for (const m of MARKERS) assert.ok(!text.includes(m)); for (const s of [live.home, live.lan2, 'trinh.test']) assert.ok(!text.includes(s));
    assert.equal((await get('/accounts/usage', { Origin: 'https://outside.invalid' })).status, 403);
    assert.equal((await get('/accounts/usage', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    const page = await get('/taikhoan.html'); assert.equal(page.status, 200); assert.match(page.headers.get('content-type'), /text\/html/); assert.match(await page.text(), /Tài khoản AI/);
    const js = await get('/taikhoan.js'); assert.equal(js.status, 200); assert.match(js.headers.get('content-type'), /javascript/); assert.ok(!/innerHTML/.test(await js.text()), 'trang không được dùng innerHTML');
    assert.match(await (await get('/workspace-ui.js')).text(), /\/taikhoan\.html/);
    console.log('PASS http: /accounts/usage 200 JSON không cần chọn dự án; Origin lạ và cross-site ⇒ 403; trang và script phục vụ qua assets.');
  } catch (error) { console.error(output); throw error; }
  finally { const ended = new Promise(r => child.once('exit', r)); child.kill(); await ended; }
}

(async () => { try { await unit(); await http(); } finally { fs.rmSync(scratch, { recursive: true, force: true }); } })().catch(e => { console.error(e); process.exitCode = 1; });
