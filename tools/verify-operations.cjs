'use strict';
// Fixture only. Native windows and model calls are never launched by this proof.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), net = require('node:net');
const { EventEmitter } = require('node:events');
const { fork } = require('node:child_process');
const { DesktopActions, sessionScript, harnessPrompt } = require('./desktop-actions.cjs');
const attention = require('../public/session-attention');
const ROOT = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(ROOT, 'work'), { recursive: true });
const tmp = fs.mkdtempSync(path.join(ROOT, 'work/operations-proof-'));
const id1 = '11111111-1111-4111-8111-111111111111', id2 = '11111111-1111-4111-8111-222222222222', now = Date.now();
const a = (id, extra = {}) => ({ key: 'x-' + id, sessionId: id, platform: 'codex', name: 'Tên trùng', status: 'idle', lastText: 'Phản hồi', lastUserAt: now - 10000, lastTextAt: now - 1000, ...extra });
async function unit() {
  const s1 = a(id1), s2 = a(id2);
  let items = attention.items({ sessions: [s1, s2] }, {}, {}, now);
  assert.equal(items.length, 2); assert.notEqual(items[0].id, items[1].id); assert.notEqual(items[0].session.sessionId, items[1].session.sessionId);
  assert.equal(attention.items({ sessions: [s1, s2] }, {}, { [items[0].id]: now }, now).length, 1);
  const later = a(id1, { completedAt: now - 20000, lastUserAt: now - 500, lastTextAt: now - 1000 });
  assert.equal(attention.items({ sessions: [later] }, {}, {}, now).length, 0, 'old completion cannot complete a new request');
  assert.equal(attention.items({ sessions: [a(id1, { status: 'active' })] }, {}, {}, now).length, 0);
  const auto = a(id1, { auto: true, completedAt: now - 1000 });
  assert.equal(attention.items({ sessions: [auto] }, {}, {}, now).length, 0, 'automatic completion does not wait for a person');
  assert.equal(attention.items({ sessions: [a(id1, { auto: true })] }, {}, {}, now).length, 0, 'automatic reply does not wait for a person');
  for (const event of ['completed', 'permission', 'input']) {
    const signaled = { ...auto, signal: { t: now, event, message: 'Tín hiệu' } };
    const list = attention.items({ sessions: [signaled] }, {}, {}, now);
    assert.equal(list.length, event === 'completed' ? 0 : 1, 'automatic signal ' + event);
    if (list.length) assert.equal(list[0].kind, event);
  }
  assert.equal(attention.items({ sessions: [auto], sessionAsks: [{ who: auto.key, since: now, text: 'Cần duyệt?', exact: true }] }, {}, {}, now)[0].kind, 'question', 'automatic explicit question still needs a person');
  const questions = Array.from({ length: 20 }, (_, i) => ({ who: s1.key, since: now - i, text: 'Hỏi ' + i, exact: true, id: String(i) }));
  assert.equal(attention.items({ sessions: [s1], sessionAsks: questions }, {}, {}, now).length, 20, 'all questions, no 14-row truncation');
  items = attention.items({ sessions: [s1, s2], sessionAsks: [{ who: s1.key, text: 'Chọn?', since: now - 1000, exact: true }] }, {}, {}, now);
  assert.equal(items[0].kind, 'question'); assert.equal(items.filter(i => i.kind === 'reply').length, 1);
  const acknowledged = attention.items({ sessions: [s1, s2], sessionAsks: [{ who: s1.key, text: 'Chọn?', since: now - 1000, exact: true }] }, {}, { [items[0].id]: now }, now);
  assert.equal(acknowledged.length, 1, 'acknowledged question must not reappear as a duplicate reply');
  assert.equal(attention.readSeen('x', { getItem: () => '{bad' }).constructor, Object);
  // Phản hồi / kết thúc lượt và câu đoán là đang hỏi hết hạn sau 6 giờ; câu hỏi chắc chắn thì còn.
  const old = now - attention.REPLY_MS - 60000;
  assert.equal(attention.items({ sessions: [a(id1, { lastUserAt: old - 1000, lastTextAt: old })] }, {}, {}, now).length, 0, 'reply older than 6h leaves the queue');
  assert.equal(attention.items({ sessions: [a(id1, { lastUserAt: now - 5 * 3600000, lastTextAt: now - 5 * 3600000 + 1000 })] }, {}, {}, now).length, 1, 'reply within 6h stays');
  assert.equal(attention.items({ sessions: [s1], sessionAsks: [{ who: s1.key, text: 'đoán', since: old, exact: false }] }, {}, {}, now).filter(i => i.kind === 'question').length, 0, 'old guessed question expires');
  assert.equal(attention.items({ sessions: [s1], sessionAsks: [{ who: s1.key, text: 'hỏi thật', since: old, exact: true }] }, {}, {}, now).filter(i => i.kind === 'question').length, 1, 'exact question stays');
  // Đã xem tất cả: ẩn câu hỏi và phản hồi, không ẩn harness hay đề xuất.
  const mem = new Map(), store = { getItem: k => mem.get(k) || null, setItem: (k, v) => mem.set(k, v) };
  const mixed = { sessions: [s1, s2], agents: [{ key: 'h-1', harness: true, flag: 'blocked', name: 'Thợ', lastText: 'x', lastActive: now }] }, run = { tasks: [{ id: 't1', createdAt: new Date(now).toISOString(), proposal: { review: { decision: 'pending' }, files: [] } }] };
  const before = attention.items(mixed, run, {}, now); assert.equal(before.length, 4);
  assert.equal(attention.markAllSeen(before, store, now), 2);
  assert.deepEqual(attention.items(mixed, run, attention.readSeen(attention.SEEN_SCOPE, store), now).map(i => i.kind).sort(), ['harness', 'proposal'], 'mark-all keeps harness and proposals');
  const hostile = "C:/a'; Write-Output 'MUST_NOT_RUN'; #";
  const script = sessionScript({ path: hostile }, { sessionId: id1, platform: 'claude' }, 'C:/claude.ps1');
  assert.ok(script.includes("'C:/a''; Write-Output ''MUST_NOT_RUN''; #'"));
  assert.throws(() => sessionScript({ path: '.' }, { platform: 'claude', sessionId: 'id; bad' }), /Mã phiên/);
  assert.ok(sessionScript({}, { sessionId: id1, platform: 'codex' }).includes('codex://threads/' + id1));
  const home = path.join(tmp, 'home'), env = { ...process.env, APPDATA: home, LOCALAPPDATA: home };
  for (const f of ['npm/claude.ps1', 'Microsoft/WindowsApps/wt.exe']) { fs.mkdirSync(path.dirname(path.join(home, f)), { recursive: true }); fs.writeFileSync(path.join(home, f), 'fake'); }
  const launched = [], launch = (exe, args, opts) => { launched.push({ exe, args, opts }); const child = new EventEmitter(); child.kill = () => {}; setImmediate(() => child.emit('close', 0)); return child; };
  const project = { id: 'p', path: hostile }, h = new DesktopActions({ env, launch, root: ROOT, git: (_exe, args) => ({ status: 0, stdout: args[0] === 'status' ? '' : 'main\n' }) });
  const input = { requestId: 'request-123456789', goal: "Làm việc với '; Write-Output 'bad'", confirm: true };
  if (process.platform === 'win32') {
    await h.startHarness(project, input); await h.startHarness(project, input); assert.equal(launched.length, 1, 'duplicate request never opens two windows');
    assert.equal(launched[0].opts.shell, false); assert.ok(!launched[0].args.some(a => a.includes(hostile)));
    const encoded = launched[0].args.at(-1); assert.match(encoded, /^[A-Za-z0-9+/=]+$/);
    const decoded = Buffer.from(encoded, 'base64').toString('utf16le'); assert.ok(decoded.includes("'C:/a''; Write-Output ''MUST_NOT_RUN''; #'"));
    assert.ok(!decoded.includes('--dangerously-skip-permissions'));
    await assert.rejects(h.startHarness(project, { ...input, goal: 'Changed goal' }), /thao tác khác/);
  }
  assert.throws(() => h.startHarness(project, { ...input, confirm: false }), /xác nhận/);
  const dirty = new DesktopActions({ env, launch, git: () => ({ status: 0, stdout: ' M source.js' }) });
  assert.throws(() => dirty.startHarness(project, input), /chưa commit/);
  const prompt = harnessPrompt({ path: 'p' }, 'goal', ROOT, 'main', {}); assert.match(prompt, /DỪNG/); assert.match(prompt, /Không tạo một harness khác/);
  console.log('PASS unit: 6-hour expiry, mark all seen, distinct sessions, completion freshness, untruncated questions, acknowledgement, native argument quoting, duplicate opens, clean Git and explicit confirmation.');
}
async function http() {
  const cfg = path.join(tmp, 'config.json'), project = path.join(tmp, 'project'), home = path.join(tmp, 'empty-home'); fs.mkdirSync(project); fs.mkdirSync(home);
  // Một phiên Codex giả ở folder khác dự án đang chọn: trang Cần bạn xử lý (toàn máy) vẫn phải thấy nó.
  const elsewhere = path.join(tmp, 'du-an-khac'), day = path.join(home, '.codex', 'sessions', '2026', '11', '02'); fs.mkdirSync(elsewhere); fs.mkdirSync(day, { recursive: true });
  const user = text => ({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } });
  fs.writeFileSync(path.join(day, 'rollout-' + id2 + '.jsonl'), [
    { type: 'session_meta', payload: { id: id2, cwd: elsewhere, originator: 'codex_exec', timestamp: new Date().toISOString() } },
    user('# AGENTS.md instructions for fixture\n<INSTRUCTIONS>Không dùng làm tên</INSTRUCTIONS>'),
    user('<environment_context>Không dùng làm tên</environment_context>'),
    user('<environment_context>Folder</environment_context>\nSửa bộ đọc\nphiên. Câu sau không thuộc tên.'),
    { type: 'event_msg', payload: { type: 'task_complete' }, timestamp: new Date().toISOString() }
  ].map(JSON.stringify).join('\n') + '\n');
  // Tài khoản Codex thứ hai (home của hồ sơ codex-cli) và một phiên Claude có phiên con (subagent) kèm file .meta.json.
  const id3 = '11111111-1111-4111-8111-333333333333', id4 = '11111111-1111-4111-8111-444444444444', day2 = path.join(home, '.codex-b', 'sessions', '2026', '11', '02'); fs.mkdirSync(day2, { recursive: true });
  fs.writeFileSync(path.join(day2, 'rollout-' + id4 + '.jsonl'), JSON.stringify({ type: 'session_meta', payload: { id: id4, cwd: elsewhere, originator: 'codex_cli_rs', source: 'cli', timestamp: new Date().toISOString() } }) + '\n');
  // Phiên con Codex tự tạo (Guardian review duyệt quyền) cũng là tự động dù chạy trong ứng dụng.
  const id5 = '11111111-1111-4111-8111-888888888888';
  fs.writeFileSync(path.join(day2, 'rollout-' + id5 + '.jsonl'), JSON.stringify({ type: 'session_meta', payload: { id: id5, cwd: elsewhere, originator: 'codex_work_desktop', source: { subagent: { other: 'guardian' } }, timestamp: new Date().toISOString() } }) + '\n');
  const cdir = path.join(home, '.claude', 'projects', 'du-an-khac'), subs = path.join(cdir, id3, 'subagents'); fs.mkdirSync(subs, { recursive: true });
  fs.writeFileSync(path.join(cdir, id3 + '.jsonl'), JSON.stringify({ type: 'user', entrypoint: 'sdk-cli', cwd: elsewhere, sessionId: id3, timestamp: new Date().toISOString(), message: { role: 'user', content: 'Làm phần A' } }) + '\n');
  const claudeCases = [
    ['555555555555', { entrypoint: 'sdk-ts' }, true],
    ['666666666666', { argv: ['claude', '-p'] }, true],
    ['777777777777', {}, false]
  ].map(([suffix, meta, expected]) => {
    const sid = '11111111-1111-4111-8111-' + suffix;
    fs.writeFileSync(path.join(cdir, sid + '.jsonl'), [
      { type: 'file-history-snapshot' },
      { ...meta, cwd: elsewhere, type: 'user', sessionId: sid, timestamp: new Date().toISOString(), message: { role: 'user', content: 'Ví dụ entrypoint sdk-cli và cờ -p trong lời nói không phải metadata' } }
    ].map(JSON.stringify).join('\n') + '\n');
    return [sid, expected];
  });
  fs.writeFileSync(path.join(subs, 'agent-abc123.jsonl'), '{}\n'); fs.writeFileSync(path.join(subs, 'agent-abc123.meta.json'), JSON.stringify({ agentType: 'Explore', description: 'Tìm chỗ đọc phiên', model: 'haiku', finished: true }));
  const probe = net.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r)); const port = probe.address().port; await new Promise(r => probe.close(r));
  fs.writeFileSync(cfg, JSON.stringify({ port, dataDir: path.join(tmp, 'data'), modelProfiles: [{ id: 'codex-b', label: 'Codex · tài khoản B · m1 · high', provider: 'codex-cli', model: 'm1', effort: 'high', home: path.join(home, '.codex-b') }] }));
  let out = ''; const child = fork(path.join(ROOT, 'server.js'), [], { env: { ...process.env, VP_CONFIG_FILE: cfg, PORT: String(port), VP_LIVE_QUOTA: '0', USERPROFILE: home, HOME: home, APPDATA: home, LOCALAPPDATA: home }, execArgv: [], windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  child.stdout.on('data', c => out += c); child.stderr.on('data', () => {});
  const base = 'http://127.0.0.1:' + port, get = route => fetch(base + route, { signal: AbortSignal.timeout(6000) });
  const post = (route, body, headers = {}) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(6000) });
  try {
    let ready = false; for (let i = 0; i < 60; i++) { try { if ((await get('/workspace/status')).ok) { ready = true; break; } } catch {} await new Promise(r => setTimeout(r, 100)); } assert.ok(ready, out);
    for (const route of ['/index.html', '/hoi-dong.html', '/taikhoan.html', '/phien-moi.html', '/phien.html', '/session-attention.js', '/design-system.css', '/ui-shell.js']) assert.equal((await get(route)).status, 200, route);
    let machine = { sessions: [] }; for (let i = 0; i < 50 && !machine.sessions.length; i++) { const r = await get('/attention/state'); assert.equal(r.status, 200, 'machine state needs no selected project'); machine = await r.json(); if (!machine.sessions.length) await new Promise(r => setTimeout(r, 200)); }
    assert.ok(Array.isArray(machine.sessionAsks)); const other = machine.sessions.find(x => x.sessionId === id2);
    assert.ok(other, 'session of another folder is listed'); assert.equal(other.project, 'du-an-khac'); assert.equal(other.folder, elsewhere, 'folder of the session'); assert.equal(other.account, 'codex'); assert.ok(machine.sessions.every(x => !('cwd' in x)));
    assert.equal(other.name, 'Sửa bộ đọc phiên.', 'first real user sentence supplies the name');
    for (let i = 0; i < 50 && !(machine.sessions.some(x => x.sessionId === id4) && machine.sessions.some(x => x.sessionId === id3 && x.subs.length)); i++) { await new Promise(r => setTimeout(r, 200)); machine = await (await get('/attention/state')).json(); }
    assert.equal(machine.sessions.find(x => x.sessionId === id4)?.account, 'codex-1', 'second Codex home is its own account');
    const labels = Object.fromEntries((machine.accounts || []).map(a => [a.id, a.label])); assert.equal(labels['codex-1'], 'Codex · tài khoản B'); assert.equal(labels.claude, 'Claude');
    const main = machine.sessions.find(x => x.sessionId === id3); assert.ok(main, 'Claude session listed'); assert.equal(main.account, 'claude');
    const signalDir = path.join(tmp, 'workspaces', '_signals'); fs.mkdirSync(signalDir, { recursive: true });
    const signalAt = Date.now(); fs.writeFileSync(path.join(signalDir, 'codex.jsonl'), JSON.stringify({ t: signalAt, tool: 'codex', event: 'completed', sessionId: id2, cwd: elsewhere, message: 'PRIVATE_SIGNAL_MUST_NOT_LEAK' }) + '\n');
    machine = await (await get('/attention/state')).json();
    assert.equal(machine.sessions.find(x => x.sessionId === id2)?.signal?.event, 'completed', 'signal is attached without restarting worker');
    assert.equal(machine.sessions.find(x => x.sessionId === id2)?.signal?.t, signalAt);
    assert.ok(!JSON.stringify(machine).includes('PRIVATE_SIGNAL_MUST_NOT_LEAK'), 'raw signal content is not returned');
    fs.appendFileSync(path.join(signalDir, 'codex.jsonl'), JSON.stringify({ t: signalAt + 1, tool: 'codex', event: 'completed', sessionId: id2, cwd: project }) + '\n');
    machine = await (await get('/attention/state')).json(); assert.equal(machine.sessions.find(x => x.sessionId === id2)?.signal, null, 'a signal from a different folder cannot claim the session');
    assert.deepEqual(main.subs.map(x => [x.id, x.title, x.type, x.finished]), [['abc123', 'Tìm chỗ đọc phiên', 'Explore', true]], 'Claude sub-sessions under the main one');
    assert.equal((await post('/desktop/open-session', { scope: 'machine', platform: 'codex', sessionId: id1, requestId: 'machine-request-1234' })).status, 404, 'machine scope still needs a real session');
    assert.equal((await post('/desktop/open-session', {})).status, 409);
    assert.equal((await post('/desktop/open-session', {}, { Origin: 'https://outside.invalid' })).status, 403);
    assert.equal((await post('/desktop/open-session', {}, { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await post('/workspace/activate', { path: project })).status, 200);
    const ws = await (await get('/workspace/status')).json(), input = { projectId: ws.active.id, generation: ws.generation, platform: 'codex', sessionId: id1, requestId: 'http-request-123456' };
    assert.equal((await post('/desktop/open-session', input)).status, 404, 'cannot launch a foreign session');
    assert.equal((await post('/desktop/open-session', { ...input, generation: 'stale' })).status, 409);
    assert.equal((await post('/desktop/start-harness', { ...input, confirm: false, goal: 'A fixture harness request' })).status, 400);
    const state = await (await get('/state')).json(); assert.ok(Array.isArray(state.sessions)); assert.ok(Array.isArray(state.sessionAsks));
    await post('/workspace/leave', {});
    assert.equal(other.auto, true, 'codex_exec is automatic in the public API');
    assert.equal(attention.items({ sessions: [other] }, {}, {}, Date.now()).length, 0);
    assert.equal(machine.sessions.find(x => x.sessionId === id4)?.auto, false, 'interactive Codex stays interactive');
    assert.equal(machine.sessions.find(x => x.sessionId === '11111111-1111-4111-8111-888888888888')?.auto, true, 'Codex subagent (Guardian review) is automatic');
    assert.equal(main.auto, true, 'Claude SDK metadata is automatic');
    for (const [sid, expected] of claudeCases) assert.equal(machine.sessions.find(s => s.sessionId === sid)?.auto, expected, 'Claude metadata ' + sid);
    console.log('PASS HTTP: machine-wide attention without a project (accounts per Codex home, folder, Claude sub-sessions), new pages, JSON/Origin boundaries, selected project/generation/session membership, no native launch, per-session state.');
  } finally { if (child.exitCode === null) child.kill(); await new Promise(r => setTimeout(r, 200)); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} }
}
(async () => { await unit(); await http(); console.log('PASS operations (no real model or native app launched).'); })().catch(e => { console.error(e); process.exitCode = 1; });
