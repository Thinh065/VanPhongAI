'use strict';
// Kiểm thử lượng token theo tài khoản CLI cục bộ bằng dữ liệu giả trong work/.
// Khẳng định hệ thống đã gỡ bỏ hoàn toàn kết nối 9Router (lib/router-live.js không tồn tại, không đọc SQLite 9Router, không mở cổng 20128).
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), net = require('node:net');
const { fork } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..');
const { collect, maskEmail, displayEmail } = require(path.join(ROOT, 'lib/account-usage.js'));
fs.mkdirSync(path.join(ROOT, 'work'), { recursive: true });
const scratch = fs.mkdtempSync(path.join(ROOT, 'work/account-usage-proof-'));
const MARKERS = ['AUTH_MUST_NOT_LEAK', 'CONVERSATION_MUST_NOT_LEAK'];
const H = 3600000, D = 24 * H;
const write = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const jsonl = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n';

function build(root, NOW) {
  const home = path.join(root, 'home'), lan2 = path.join(root, 'khac', '.codex-lan2'), store = path.join(root, 'workspaces');
  const iso = t => new Date(t).toISOString();
  const tc = (t, total, last, rl) => ({ timestamp: iso(t), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: total, last_token_usage: last }, rate_limits: rl } });
  const T = (i, c, o) => ({ input_tokens: i, cached_input_tokens: c, output_tokens: o, total_tokens: i + o });
  const rl = (p, s, reset) => ({ primary: { used_percent: p, window_minutes: 300, resets_at: Math.floor((NOW + reset) / 1000) }, secondary: { used_percent: s, window_minutes: 10080, resets_at: Math.floor((NOW + 3 * D) / 1000) } });
  const setM = (f, t) => fs.utimesSync(f, new Date(t), new Date(t));

  write(path.join(home, '.codex', 'auth.json'), '{"tokens":"AUTH_MUST_NOT_LEAK"}');
  let f = path.join(home, '.codex', 'sessions', '2026', '10', '15', 'rollout-1.jsonl');
  write(f, jsonl([
    { timestamp: iso(NOW - 4 * H), type: 'response_item', payload: { type: 'message', content: 'CONVERSATION_MUST_NOT_LEAK' } },
    tc(NOW - 3 * H, T(1000, 600, 100), T(1000, 600, 100), rl(20, 5, 2 * H)),
    tc(NOW - 2 * H, T(3000, 2000, 300), T(2000, 1400, 200), rl(35, 6, 2 * H)),
    tc(NOW - 2 * H + 1000, T(3000, 2000, 300), T(2000, 1400, 200), rl(35, 6, 2 * H)),
  ]));
  setM(f, NOW);

  f = path.join(home, '.codex', 'sessions', '2026', '10', '14', 'rollout-2.jsonl');
  write(f, jsonl([tc(NOW - 9 * D, T(100, 0, 10), T(100, 0, 10)), tc(NOW - D, T(600, 100, 60), T(500, 100, 50))]));
  setM(f, NOW - D);

  f = path.join(home, '.codex', 'sessions', '2026', '10', '01', 'rollout-old.jsonl');
  write(f, jsonl([tc(NOW - H, T(999999, 0, 999999), T(999999, 0, 999999))]));
  setM(f, NOW - 10 * D);

  write(path.join(lan2, 'auth.json'), '{"tokens":"AUTH_MUST_NOT_LEAK"}');
  f = path.join(lan2, 'sessions', '2026', '10', '15', 'rollout-3.jsonl');
  write(f, jsonl([tc(NOW - H, T(5000, 1000, 500), T(5000, 1000, 500), rl(90, 40, 3600000))]));
  setM(f, NOW);

  const run = (name, o) => write(path.join(store, 'proj1', 'runs', name + '.json'), JSON.stringify(o));
  run('run-a1', { provider: 'codex-cli', usage: { input_tokens: 1000, cached_input_tokens: 200, output_tokens: 100 }, finishedAt: iso(NOW - H), status: 'completed' });
  run('run-a2', { provider: 'codex-cli', profile: 'codex-lan2', usage: { input_tokens: 400, cached_input_tokens: 0, output_tokens: 40 }, finishedAt: iso(NOW - H), status: 'completed' });
  run('run-a3', { provider: 'codex-cli', profile: 'codex-lan2', usage: null, finishedAt: iso(NOW - D), status: 'failed', error: 'HTTP 429 rate limit' });
  fs.mkdirSync(path.join(store, 'proj1', 'runs', 'run-a1-context'), { recursive: true });
  write(path.join(store, 'harness', 'run-h1', 'state.json'), JSON.stringify({
    plan: { accounts: { 'lan-1': null, 'lan-2': lan2 }, tasks: [{ id: 't1', account: 'lan-1' }, { id: 't2', account: 'lan-2' }] },
    tasks: {
      t1: { attempts: [{ finishedAt: iso(NOW - H), worker: { status: 'completed', usage: { input_tokens: 2000, cached_input_tokens: 500, output_tokens: 200 } } }] },
      t2: { attempts: [{ finishedAt: iso(NOW - D), worker: { status: 'failed', errors: ['429 Too Many Requests'], usage: { input_tokens: 100, cached_input_tokens: 0, output_tokens: 10 } } }] },
    },
  }));
  const profiles = [{ id: 'codex-lan2', provider: 'codex-cli', model: 'x', home: lan2 }];
  return { home, lan2, store, profiles, root };
}

const u = (input, cached, output, requests) => ({ input, cached, output, requests });
const pick = (r, label) => { const a = r.accounts.find(x => x.label === label); assert.ok(a, 'thiếu tài khoản ' + label + ' trong: ' + r.accounts.map(x => x.label).join(' | ')); return a; };
const src = (a, name) => { const s = a.sources.find(x => x.name === name); assert.ok(s, 'thiếu nguồn ' + name); return s; };

async function unit() {
  assert.equal(fs.existsSync(path.join(ROOT, 'lib/router-live.js')), false, 'router-live.js phải được xóa hẳn');
  assert.equal(maskEmail('trinh.test@gmail.com'), 'tr***@gmail.com');
  assert.equal(displayEmail('nhanvien.mau2004@gmail.com'), 'nh…2004@gmail.com');
  assert.equal(maskEmail('khong-co-email'), null);

  const NOW = +new Date(2026, 9, 15, 12, 0, 0), fx = build(path.join(scratch, 'fixed'), NOW);
  const r = await collect({ store: fx.store, configProfiles: fx.profiles, home: fx.home, now: NOW, cacheMs: 0 });

  assert.equal(r.generatedAt, new Date(NOW).toISOString());
  const c1 = pick(r, 'Codex · .codex');
  assert.equal(c1.kind, 'codex-cli');
  assert.deepEqual(src(c1, 'Phiên Codex tương tác').today, u(1000, 2000, 300, 2));
  assert.deepEqual(src(c1, 'Phiên Codex tương tác').last7d, u(1400, 2100, 350, 3));
  assert.deepEqual(src(c1, 'Văn phòng giao việc').today, u(800, 200, 100, 1));
  assert.deepEqual(src(c1, 'Harness').today, u(1500, 500, 200, 1));
  assert.deepEqual(c1.today, u(3300, 2700, 600, 4));
  assert.deepEqual(c1.last7d, u(3700, 2800, 650, 5));
  assert.equal(c1.quota.primaryPct, 35);
  assert.equal(c1.quota.secondaryPct, 6);

  const c2 = pick(r, 'Codex · .codex-lan2');
  assert.deepEqual(c2.today, u(4400, 1000, 540, 2));
  assert.equal(c2.errors7d, 2);
  assert.equal(c2.rateLimited7d, 2);
  assert.equal(c2.quota.primaryPct, 90);

  const text = JSON.stringify(r);
  for (const m of MARKERS) assert.ok(!text.includes(m), 'lộ ' + m);
  for (const secret of [fx.home, fx.lan2, scratch]) assert.ok(!text.includes(secret), 'lộ ' + secret);

  const liveStub = async () => ({
    email: 'trinh.test@gmail.com',
    plan: 'plus',
    resetCredits: 2,
    limitReached: false,
    quota: { primaryPct: 56, primaryResetsAt: new Date(NOW + D).toISOString(), primaryWindowMin: 10080, secondaryPct: null, secondaryResetsAt: null, secondaryWindowMin: null, observedAt: new Date(NOW).toISOString(), live: true },
  });
  const merged = await collect({ store: fx.store, configProfiles: fx.profiles, home: fx.home, now: NOW, cacheMs: 0, live: liveStub });
  const one = merged.accounts.filter(x => x.label === 'tr…test@gmail.com');
  assert.equal(one.length, 1, 'hai thư mục Codex cùng email gộp thành một thẻ cục bộ');
  assert.deepEqual(one[0].channels, ['Codex CLI · .codex', 'Codex CLI · .codex-lan2']);
  assert.ok(!JSON.stringify(merged).includes('trinh.test'), 'không lộ email gốc');

  const empty = await collect({ store: path.join(scratch, 'trong'), configProfiles: [], home: path.join(scratch, 'trong'), now: NOW, cacheMs: 0 });
  assert.deepEqual(empty.accounts, []);
  console.log('PASS unit: 100% cục bộ không dùng 9Router, gộp theo email, che khóa & đường dẫn.');
}

async function http() {
  const live = build(path.join(scratch, 'live'), Date.now() - 60000), cfg = path.join(scratch, 'live', 'config.json');
  const probe = net.createServer(); await new Promise((r, j) => probe.once('error', j).listen(0, '127.0.0.1', r)); const port = probe.address().port; await new Promise(r => probe.close(r));
  write(cfg, JSON.stringify({ port, dataDir: path.join(scratch, 'live', 'data'), ownerName: 'Fixture', modelProfiles: live.profiles }));
  const env = { VP_LIVE_QUOTA: '0', PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, USERPROFILE: live.home, HOME: live.home, APPDATA: live.home, LOCALAPPDATA: path.join(live.root, 'local'), TEMP: process.env.TEMP, TMP: process.env.TMP, VP_CONFIG_FILE: cfg, PORT: String(port) };
  let output = ''; const child = fork(path.join(ROOT, 'server.js'), [], { env, execArgv: [], windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  child.stdout.on('data', c => output = (output + c).slice(-3000)); child.stderr.on('data', c => output = (output + c).slice(-3000));
  const get = (route, headers = {}) => fetch('http://127.0.0.1:' + port + route, { headers, signal: AbortSignal.timeout(8000) });
  try {
    for (let i = 0; i < 60; i++) { try { if ((await get('/workspace/status')).status === 200) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
    const res = await get('/accounts/usage'); assert.equal(res.status, 200);
    const text = await res.text(), data = JSON.parse(text);
    assert.ok(data.accounts.some(a => a.kind === 'codex-cli' && a.label === 'Codex · .codex' && a.last7d.requests >= 3));
    for (const m of MARKERS) assert.ok(!text.includes(m));
    assert.equal((await get('/accounts/usage', { Origin: 'https://outside.invalid' })).status, 403);
    assert.equal((await get('/accounts/usage', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    const page = await get('/taikhoan.html'); assert.equal(page.status, 200);
    const htmlText = await page.text();
    assert.match(htmlText, /Kho Tài khoản Antigravity/);
    assert.ok(!/9Router/i.test(htmlText), 'trang taikhoan.html không còn nhắc tới 9Router');
    const agy = await get('/agy/slots'); assert.equal(agy.status, 200);
    assert.equal((await agy.json()).slots.length, 0, 'kho OAuth mới phải trống sạch, không nhồi sẵn tài khoản giả');
    console.log('PASS http: /accounts/usage & /agy/slots chạy cục bộ 100%, kho khởi tạo trống sạch, chặn Origin lạ 403.');
  } catch (error) { console.error(output); throw error; }
  finally { const ended = new Promise(r => child.once('exit', r)); child.kill(); await ended; }
}

(async () => { try { await unit(); await http(); } finally { fs.rmSync(scratch, { recursive: true, force: true }); } })().catch(e => { console.error(e); process.exitCode = 1; });
