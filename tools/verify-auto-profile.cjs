'use strict';
// Kiểm thử hồ sơ "Tự chọn" bằng dữ liệu giả trong work/ và tiến trình Codex giả. Không gọi model, không đọc ~/.codex hay 9Router thật.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..');
const { chooseProfile } = require(path.join(ROOT, 'lib/auto-profile.js'));
const { AgentRunner } = require(path.join(ROOT, 'lib/agent-runner.js'));
const { profilesFrom, publicProfiles } = require(path.join(ROOT, 'lib/model-providers.js'));
const { codexQuota } = require(path.join(ROOT, 'lib/account-usage.js'));
// Ghi lại mọi lần mở file có tên auth.json: chỉ được kiểm tồn tại, không được mở để đọc.
const opened = [];
for (const name of ['readFileSync', 'openSync']) { const original = fs[name]; fs[name] = function (file, ...rest) { if (/auth.json$/i.test(String(file))) opened.push(String(file)); return original.call(this, file, ...rest); }; }
fs.mkdirSync(path.join(ROOT, 'work'), { recursive: true });
const scratch = fs.mkdtempSync(path.join(ROOT, 'work/auto-profile-proof-'));
const MARK = 'AUTH_MUST_NOT_LEAK', H = 3600000, D = 24 * H;
const write = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const pad = n => String(n).padStart(2, '0'), at = t => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ' ' + pad(d.getDate()) + '/' + pad(d.getMonth() + 1); };
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---------- 1. chooseProfile: bảng tình huống ----------
const NOW = Date.parse('2026-11-01T08:00:00Z');
const mk = (id, name) => ({ id, label: 'Codex · ' + name + ' · gpt-6.1-sol · high', provider: 'codex-cli', model: 'gpt-6.1-sol', effort: 'high' });
const A = mk('codex-a', 'tài khoản 1'), B = mk('codex-b', 'tài khoản 2106'), R = { id: 'router', label: '9Router · gpt-6.1-sol', provider: 'http-router', model: 'cx/gpt-6.1-sol', effort: null };
const q = (primary, secondary, { pr = NOW + 2 * H, sr = NOW + 3 * D } = {}) => ({ primaryPct: primary, primaryResetsAt: new Date(pr).toISOString(), secondaryPct: secondary, secondaryResetsAt: new Date(sr).toISOString(), primaryWindowMin: 300, secondaryWindowMin: 10080 });
const both = { 'codex-a': true, 'codex-b': true };
const sig = o => ({ cliAvailable: true, hasAuth: both, quota: {}, tokens: {}, router: {}, ...o });
const cases = [
  ['một tài khoản 95% + một chưa biết ⇒ chưa biết', [A, B], sig({ quota: { 'codex-a': q(10, 95) } }), 'codex-b', [/^Chọn Codex · tài khoản 2106: /, new RegExp('tài khoản kia đã dùng 95% hạn mức 7 ngày \\(đặt lại ' + at(NOW + 3 * D).replace('/', '\\/') + '\\)'), /chưa có số liệu/]],
  ['30% và 60% ⇒ 30%', [A, B], sig({ quota: { 'codex-a': q(5, 60), 'codex-b': q(5, 30) } }), 'codex-b', [/30% hạn mức 7 ngày/]],
  ['kỳ đã đặt lại ⇒ coi 0%', [A, B], sig({ quota: { 'codex-a': q(80, 95, { pr: NOW - H, sr: NOW - H }), 'codex-b': q(5, 20) } }), 'codex-a', [/0% hạn mức/, /đã đặt lại/]],
  ['chỉ cửa sổ 7 ngày đã qua, cửa sổ 5 giờ còn ⇒ lấy cửa sổ còn hiệu lực', [A, B], sig({ quota: { 'codex-a': q(70, 99, { sr: NOW - H }), 'codex-b': q(5, 65) } }), 'codex-b', [/65% hạn mức 7 ngày/]],
  ['hạn mức của hai cửa sổ ⇒ lấy max', [A, B], sig({ quota: { 'codex-a': q(88, 10), 'codex-b': q(20, 40) } }), 'codex-b', [/40%/]],
  ['cả hai ≥ 90% + router ok ⇒ router', [A, B, R], sig({ quota: { 'codex-a': q(5, 95), 'codex-b': q(91, 5) }, router: { router: { ok: true } } }), 'router', [/gần hết hạn mức/]],
  ['cả hai ≥ 90% + router hỏng ⇒ Codex thấp nhất, lý do gần hết', [A, B, R], sig({ quota: { 'codex-a': q(5, 97), 'codex-b': q(5, 92) }, router: { router: { ok: false } } }), 'codex-b', [/mọi tài khoản đều gần hết hạn mức/, /92%/]],
  ['cả hai ≥ 90% + không có router ⇒ Codex thấp nhất', [A, B], sig({ quota: { 'codex-a': q(5, 93), 'codex-b': q(5, 99) } }), 'codex-a', [/mọi tài khoản đều gần hết hạn mức/]],
  ['đúng 90% bị loại, 89% còn', [A, B], sig({ quota: { 'codex-a': q(5, 90), 'codex-b': q(5, 89) } }), 'codex-b', [/89%/]],
  ['thiếu auth.json ⇒ bị loại dù hạn mức tốt', [A, B], sig({ hasAuth: { 'codex-a': true, 'codex-b': false }, quota: { 'codex-a': q(5, 80), 'codex-b': q(1, 1) } }), 'codex-a', [/80%/]],
  ['không có tài khoản nào đăng nhập + router ok ⇒ router', [A, B, R], sig({ hasAuth: {}, router: { router: { ok: true } } }), 'router', [/chưa có tài khoản Codex dùng được/]],
  ['không có Codex CLI + router hỏng ⇒ hồ sơ Codex đầu', [A, B, R], sig({ cliAvailable: false, router: { router: { ok: false } } }), 'codex-a', [/mặc định/]],
  ['hòa ⇒ ít token 24 giờ hơn', [A, B], sig({ quota: { 'codex-a': q(5, 30), 'codex-b': q(5, 30) }, tokens: { 'codex-a': 5000, 'codex-b': 100 } }), 'codex-b', [/ít token hơn/]],
  ['hòa token ⇒ theo thứ tự khai báo', [A, B], sig({ quota: { 'codex-a': q(5, 30), 'codex-b': q(5, 30) }, tokens: { 'codex-a': 7, 'codex-b': 7 } }), 'codex-a', [/thứ tự khai báo/]],
  ['cả hai chưa biết ⇒ theo token rồi thứ tự', [A, B], sig({ tokens: { 'codex-a': 9, 'codex-b': 3 } }), 'codex-b', [/chưa có số liệu/]],
  ['chưa biết đứng sau số liệu dưới 50%', [A, B], sig({ quota: { 'codex-a': q(5, 45) } }), 'codex-a', [/45%/]],
  ['chưa biết đứng trước số liệu từ 50%', [A, B], sig({ quota: { 'codex-a': q(5, 50) } }), 'codex-b', [/chưa có số liệu/]],
  ['chỉ một ứng viên dùng được', [A, B], sig({ hasAuth: { 'codex-b': true } }), 'codex-b', [/chưa đăng nhập hoặc không dùng được/]],
  ['cùng tài khoản ⇒ không luân phiên theo token', [A, B], sig({ account: { 'codex-a': 'same', 'codex-b': 'same' }, quota: { 'codex-a': q(5, 20), 'codex-b': q(5, 20) }, tokens: { 'codex-a': 9999, 'codex-b': 0 } }), 'codex-a', [/cùng tài khoản/]],
  ['cùng tài khoản ⇒ không né hạn mức qua hồ sơ số cũ', [A, B, R], sig({ account: { 'codex-a': 'same', 'codex-b': 'same' }, quota: { 'codex-a': q(5, 95), 'codex-b': q(5, 10) }, router: { router: { ok: true } } }), 'router', [/gần hết hạn mức/]],
];
for (const [name, profiles, signals, expected, patterns] of cases) {
  const out = chooseProfile(profiles, signals, NOW);
  assert.equal(out.profileId, expected, name + ' → ' + out.profileId + ' | ' + out.reason);
  for (const re of patterns) assert.match(out.reason, re, name + ' | ' + out.reason);
  assert.ok(typeof out.reason === 'string' && out.reason.length < 400);
}

// ---------- 2. codexQuota: chỉ đọc nhật ký phiên, không đọc auth.json ----------
const iso = t => new Date(t).toISOString();
const tc = (t, rl) => ({ timestamp: iso(t), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 10, cached_input_tokens: 0, output_tokens: 1, total_tokens: 11 }, last_token_usage: { input_tokens: 10, cached_input_tokens: 0, output_tokens: 1, total_tokens: 11 } }, rate_limits: rl } });
const rl = (p, s, now) => ({ primary: { used_percent: p, window_minutes: 300, resets_at: Math.floor((now + 2 * H) / 1000) }, secondary: { used_percent: s, window_minutes: 10080, resets_at: Math.floor((now + 3 * D) / 1000) } });
const T0 = Date.now(), homeA = path.join(scratch, 'home-a'), homeB = path.join(scratch, 'home-b'), homeNone = path.join(scratch, 'home-none');
write(path.join(homeA, 'auth.json'), '{"tokens":"' + MARK + '"}'); write(path.join(homeB, 'auth.json'), '{"tokens":"' + MARK + '"}');
write(path.join(homeA, 'sessions/2026/11/01/rollout-1.jsonl'), [tc(T0 - 3 * H, rl(10, 90, T0)), tc(T0 - H, rl(12, 95, T0))].map(r => JSON.stringify(r)).join('\n') + '\n');
fs.mkdirSync(homeNone, { recursive: true });
const qn = (p, s) => ({ primaryPct: p, primaryResetsAt: iso(Date.now() + 2 * H), secondaryPct: s, secondaryResetsAt: iso(Date.now() + 3 * D), primaryWindowMin: 300, secondaryWindowMin: 10080 });
const profilesCfg = [{ id: 'codex-a', label: 'Codex · tài khoản 1 · gpt-6.1-sol · high', provider: 'codex-cli', model: 'gpt-6.1-sol', effort: 'high', home: homeA }, { id: 'codex-b', label: 'Codex · tài khoản 2106 · gpt-6.1-sol · high', provider: 'codex-cli', model: 'gpt-6.1-sol', effort: 'high', home: homeB }];

(async () => {
  const quotaA = await codexQuota(homeA, { now: T0, cacheMs: 0 });
  assert.equal(quotaA.secondaryPct, 95); assert.equal(quotaA.primaryPct, 12); assert.equal(quotaA.secondaryWindowMin, 10080);
  assert.equal(await codexQuota(homeB, { now: T0, cacheMs: 0 }), null, 'thư mục chưa có nhật ký ⇒ chưa biết');
  assert.equal(await codexQuota(path.join(scratch, 'khong-co'), { now: T0, cacheMs: 0 }), null);
  assert.equal(await codexQuota('relative/path'), null);
  assert.ok(!JSON.stringify(quotaA).includes(MARK));

  // ---------- 3. AgentRunner ----------
  const project = { id: 'c'.repeat(24), mode: 'project', name: 'Fixture', path: path.join(scratch, 'project') };
  fs.mkdirSync(project.path, { recursive: true }); fs.writeFileSync(path.join(project.path, 'README.md'), 'x');
  assert.throws(() => profilesFrom([{ id: 'auto', provider: 'codex-cli', model: 'm' }]), /không hợp lệ/);
  const pub = publicProfiles(profilesFrom(profilesCfg)); assert.equal(pub[0].id, 'codex-sol-high');
  let serial = 0; const rid = () => '12345678-1234-4234-8234-' + String(++serial).padStart(12, '0');
  const body = (extra = {}) => ({ projectId: project.id, requestId: rid(), mode: 'structure-only', question: 'Kiểm tra cấu trúc', ...extra });
  const fakeCodex = options => spawn(process.execPath, ['-e', "process.stdin.resume();process.stdin.on('end',()=>{const emit=e=>console.log(JSON.stringify(e));emit({type:'turn.started'});emit({type:'item.completed',item:{type:'agentMessage',text:'xong'}});emit({type:'turn.completed'});});"], options);
  let launches = [];
  const make = (dir, extra = {}) => new AgentRunner(path.join(scratch, dir), { profiles: profilesCfg, codexHome: homeNone, binary: () => process.execPath, launch: (_b, args, options) => { launches.push({ args, options }); return fakeCodex(options); }, timeoutMs: 20000, ...extra });
  const settle = async runner => { for (let i = 0; i < 300 && runner.current; i++) await wait(20); assert.ok(!runner.current, 'tác vụ chưa dừng'); };

  // 3a. Quota thật từ nhật ký giả: A 95% (7 ngày), B chưa biết, mặc định không có auth.json ⇒ chọn B.
  const runner = make('store-real');
  const status0 = runner.status(project);
  assert.equal(status0.profiles[0].id, 'auto'); assert.equal(status0.profiles[0].provider, 'auto'); assert.match(status0.profiles[0].label, /Tự chọn/);
  assert.deepEqual(status0.profiles.slice(1).map(p => p.id), ['codex-sol-high', 'codex-a', 'codex-b']);
  assert.ok(status0.autoChoice && status0.autoChoice.profileId && status0.autoChoice.label && status0.autoChoice.reason);
  await runner.warmAuto();
  const status1 = runner.status(project);
  assert.equal(status1.autoChoice.profileId, 'codex-b'); assert.match(status1.autoChoice.reason, /tài khoản kia đã dùng 95% hạn mức 7 ngày \(đặt lại \d\d:\d\d \d\d\/\d\d\)/);
  assert.equal(status1.autoChoice.label, profilesCfg[1].label);
  const health = await runner.health('auto'); assert.equal(health.ok, true); assert.equal(health.profile, 'codex-b'); assert.equal(health.autoChoice.profileId, 'codex-b');
  assert.equal((await runner.health()).profile, 'codex-b'); assert.equal((await runner.health('codex-a')).profile, 'codex-a'); assert.equal((await runner.health('codex-a')).autoChoice, undefined);

  const first = body({ profile: 'auto' });
  const task = runner.start(project, first);
  assert.equal(task.profile, 'codex-b'); assert.equal(task.requestedProfile, 'auto'); assert.match(task.autoReason, /tài khoản kia đã dùng 95%/); assert.equal(task.provider, 'codex-cli');
  assert.equal(launches.length, 1); assert.equal(launches[0].options.env.CODEX_HOME, homeB);
  assert.equal(runner.start(project, first).id, task.id, 'gửi lại cùng requestId ⇒ cùng tác vụ'); assert.equal(launches.length, 1);
  await settle(runner);
  const done = runner.tasks(project).find(t => t.id === task.id);
  assert.equal(done.status, 'completed'); assert.equal(done.profile, 'codex-b'); assert.equal(done.requestedProfile, 'auto');
  assert.equal(runner.start(project, first).id, task.id, 'đã xong vẫn trả tác vụ cũ');
  // Thiếu `profile` cũng là tự chọn.
  const implicit = runner.start(project, body()); assert.equal(implicit.requestedProfile, 'auto'); assert.equal(implicit.profile, 'codex-b'); await settle(runner);
  // Chọn tay vẫn chạy như cũ, không có requestedProfile.
  const manual = runner.start(project, body({ profile: 'codex-a' }));
  assert.equal(manual.profile, 'codex-a'); assert.equal(manual.requestedProfile, undefined); assert.equal(manual.autoReason, undefined); assert.equal(launches.at(-1).options.env.CODEX_HOME, homeA); await settle(runner);
  assert.throws(() => runner.start(project, body({ profile: 'khong-co' })), /Hồ sơ model không hợp lệ/);
  assert.throws(() => runner.start(project, body({ profile: null })), /Hồ sơ model không hợp lệ/);
  // Mã yêu cầu auto không dùng lại được cho hồ sơ tay (và ngược lại), hay cho nội dung khác.
  assert.throws(() => runner.start(project, { ...first, profile: 'codex-b' }), /Mã yêu cầu đã được dùng/);
  assert.throws(() => runner.start(project, { ...first, question: 'Câu hỏi khác' }), /Mã yêu cầu đã được dùng/);
  assert.throws(() => runner.start(project, { projectId: project.id, requestId: manual.requestId, question: manual.question, mode: 'structure-only', profile: 'auto' }), /Mã yêu cầu đã được dùng/);

  // 3b. Tính lại tối đa 30 giây một lần; dữ liệu đổi thì start() vẫn idempotent dù lựa chọn đổi.
  const live = { 'codex-a': qn(5, 10), 'codex-b': null };
  let quotaCalls = 0;
  const flip = make('store-flip', { quota: async home => { quotaCalls++; return home === homeA ? live['codex-a'] : live['codex-b']; } });
  await flip.warmAuto(); assert.equal(flip.status(project).autoChoice.profileId, 'codex-a'); // A 10% (<50) đứng trước B chưa biết
  const calls = quotaCalls; flip.status(project); flip.status(project); assert.equal(quotaCalls, calls, 'status không quét lại trong 30 giây');
  const again = body({ profile: 'auto' });
  const t1 = flip.start(project, again); assert.equal(t1.profile, 'codex-a'); await settle(flip);
  live['codex-a'] = qn(5, 96); await flip.warmAuto(); assert.equal(flip.status(project).autoChoice.profileId, 'codex-b');
  const t2 = flip.start(project, again); assert.equal(t2.id, t1.id); assert.equal(t2.profile, 'codex-a', 'lựa chọn đổi nhưng gửi lại vẫn là tác vụ cũ');
  const launchedNow = launches.length;
  const t3 = flip.start(project, body({ profile: 'auto' })); assert.equal(t3.profile, 'codex-b'); assert.ok(launches.length > launchedNow); await settle(flip);

  // 3c. Hòa hạn mức ⇒ chọn theo token văn phòng đã dùng trong 24 giờ (từ runs/*.json).
  const tieStore = path.join(scratch, 'store-tie');
  const runFile = (id, profile, tokens, when) => write(path.join(tieStore, project.id, 'runs', 'run-' + id + '.json'), JSON.stringify({ id: 'run-' + id, projectId: project.id, profile, provider: 'codex-cli', status: 'completed', createdAt: iso(when), finishedAt: iso(when), usage: { input_tokens: tokens, cached_input_tokens: 0, output_tokens: 1 }, question: 'q', mode: 'structure-only' }));
  runFile('aaaaaaaa-aaaa-4aaa-8aaa-000000000001', 'codex-a', 9000, Date.now() - H); runFile('aaaaaaaa-aaaa-4aaa-8aaa-000000000002', 'codex-b', 100, Date.now() - 2 * H);
  runFile('aaaaaaaa-aaaa-4aaa-8aaa-000000000003', 'codex-b', 999999, Date.now() - 3 * D); // quá 24 giờ: không tính
  const tieRunner = make('store-tie', { quota: async () => qn(5, 20) });
  await tieRunner.warmAuto(); assert.equal(tieRunner.status(project).autoChoice.profileId, 'codex-b'); assert.match(tieRunner.status(project).autoChoice.reason, /ít token hơn/);

  // 3d. Mọi Codex ≥ 90% + router ok ⇒ chạy qua router; router hỏng ⇒ Codex thấp nhất.
  const cfgWithRouter = [...profilesCfg, { id: 'router-x', label: '9Router · cx/gpt-6.1-sol', provider: 'http-router', model: 'cx/gpt-6.1-sol', baseUrl: 'http://127.0.0.1:9' }];
  let routerOk = true, requests = 0;
  const viaRouter = make('store-router', { profiles: cfgWithRouter, quota: async home => (home === homeA ? qn(5, 91) : qn(95, 5)), probe: async () => ({ ok: routerOk }), request: async () => { requests++; return { text: 'trả lời', usage: { input_tokens: 3, output_tokens: 1 }, model: 'cx/gpt-6.1-sol', finishReason: 'stop' }; } });
  await viaRouter.warmAuto(); const rc = viaRouter.status(project).autoChoice; assert.equal(rc.profileId, 'router-x'); assert.match(rc.reason, /gần hết hạn mức/);
  const rt = viaRouter.start(project, body({ profile: 'auto' })); assert.equal(rt.profile, 'router-x'); assert.equal(rt.provider, 'http-router'); assert.equal(rt.requestedProfile, 'auto'); await settle(viaRouter); assert.equal(requests, 1);
  assert.equal(viaRouter.tasks(project)[0].status, 'completed');
  routerOk = false; await viaRouter.warmAuto(); const rc2 = viaRouter.status(project).autoChoice; assert.equal(rc2.profileId, 'codex-a'); assert.match(rc2.reason, /mọi tài khoản đều gần hết hạn mức/);

  // 3e. Hạn mức trực tiếp ưu tiên nhật ký, gộp email không phân biệt hoa/thường; lỗi thì lùi về log.
  let liveFails = false, fallbackCalls = 0;
  const liveRunner = make('store-live', { live: async home => { if (liveFails) throw Error('offline'); return home === homeA ? { email: 'Same@Example.invalid', quota: qn(5, 80) } : home === homeB ? { email: 'same@example.invalid', quota: qn(5, 10) } : null; }, quota: async home => { fallbackCalls++; return home === homeA ? qn(5, 1) : qn(5, 60); } });
  await liveRunner.warmAuto();
  assert.equal(liveRunner.status(project).autoChoice.profileId, 'codex-a', 'cùng email chỉ chọn đại diện đầu, dùng số trực tiếp cao nhất');
  assert.match(liveRunner.status(project).autoChoice.reason, /80%/); assert.match(liveRunner.status(project).autoChoice.reason, /cùng tài khoản/);
  assert.equal(fallbackCalls, 1, 'chỉ home mặc định thiếu số trực tiếp mới đọc log');
  liveFails = true; await liveRunner.warmAuto(); assert.ok(fallbackCalls > 1); assert.match(liveRunner.status(project).autoChoice.reason, /60%/);
  assert.match(liveRunner.status(project).autoChoice.reason, /cùng tài khoản/, 'mất kết nối không quên các hồ sơ đã biết cùng tài khoản');
  assert.ok(!JSON.stringify(liveRunner.status(project)).toLowerCase().includes('same@example.invalid'));
  assert.match(liveRunner.status(project).autoChoice.label, /s…@example.invalid/, 'tên hiển thị lấy email đã che, không dùng nhãn tài khoản cũ');
  const opposite = make('store-live-precedence', { live: async home => ({ email: home === homeA ? 'a@example.invalid' : 'b@example.invalid', quota: home === homeA ? qn(5, 80) : qn(5, 10) }), quota: async () => { throw Error('không được gọi khi đã có quota trực tiếp'); } });
  await opposite.warmAuto(); assert.equal(opposite.status(project).autoChoice.profileId, 'codex-b', 'hai tài khoản khác nhau xếp theo hạn mức trực tiếp');

  // 3f. Không lộ nội dung auth.json ở bất kỳ đâu; file task không chứa đường dẫn khóa hay marker.
  const everything = JSON.stringify([status0, status1, health, quotaA, runner.tasks(project), flip.status(project), tieRunner.status(project), viaRouter.status(project)]);
  assert.ok(!everything.includes(MARK), 'nội dung auth.json lộ ra kết quả');
  assert.deepEqual(opened.filter(f => !f.startsWith(scratch) || !/auth.json$/.test(f)), []); assert.ok(!opened.some(f => f.startsWith(scratch)), 'auth.json bị mở để đọc: ' + opened.join(', '));
  for (const dir of [path.join(scratch, 'store-real'), path.join(scratch, 'store-flip')]) for (const f of fs.readdirSync(path.join(dir, project.id, 'runs')).filter(n => n.endsWith('.json'))) assert.ok(!fs.readFileSync(path.join(dir, project.id, 'runs', f), 'utf8').includes(MARK));
  console.log('PASS: chooseProfile (' + cases.length + ' tình huống: loại ≥90%, chưa biết xếp giữa, kỳ đã đặt lại = 0%, thiếu auth.json, router ok/hỏng, hòa theo token 24 giờ); codexQuota chỉ đọc nhật ký; status().profiles[0] là auto + autoChoice không quét lại trong 30 giây; start(auto) ghi profile thật + requestedProfile + autoReason, gửi lại cùng requestId vẫn cùng tác vụ dù lựa chọn đổi; chọn tay như cũ; qua router khi mọi Codex gần hết; auth.json không bị đọc. Tiến trình giả, không gọi model.');
})().catch(e => { console.error(e); process.exitCode = 1; });
