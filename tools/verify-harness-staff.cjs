'use strict';
// Thợ harness hiện như nhân sự: đọc state.json giả (không gọi model) rồi dựng văn phòng riêng qua server.js trên cổng tự chọn.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), net = require('node:net');
const { fork } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..'), fixture = fs.mkdtempSync(path.join(ROOT, 'work', 'harness-staff-proof-'));
const { readHarnessStaff } = require('../lib/harness-staff');
const MARK = 'WORKER_TEXT_MUST_NOT_SHOW', H = 3600000, MIN = 60000, NOW = Date.now();
const projA = path.join(fixture, 'Du an A'), projB = path.join(fixture, 'Du an B');
for (const p of [projA, projB]) fs.mkdirSync(p, { recursive: true });
const iso = ms => new Date(ms).toISOString();

const attempt = (n, { ago = MIN, checks = [{ exit: 0, pass: 22 }], worker = 'completed', outside = [], usage = { input_tokens: 1000, cached_input_tokens: 400, output_tokens: 100 } } = {}) =>
  ({ n, feedback: null, worker: { status: worker, finalMessage: 'Báo cáo ' + MARK + ' dài dòng\nhai dòng', usage }, changed: ['a.js'], outside, checks, diffStat: '1 file', finishedAt: iso(NOW - ago) });
const entry = (status, attempts = [], extra = {}) => ({ status, attempts, ...extra });
const planTask = (id, title) => ({ id, title, account: 'tk-a', model: 'gpt-6.1-sol', effort: 'high', owns: ['a.js'], prompt: 'Lời giao việc ' + MARK, dependsOn: [] });
const ID = ['run', 'wait', 'blk', 'rev', 'rev2', 'rev3', 'conf', 'intf', 'chk', 'mrg'];
function mineState(projectPath) {
  const tasks = {
    run: entry('running', [attempt(1, { ago: 20 * MIN, checks: [{ exit: 1 }] })]),
    wait: entry('pending'), blk: entry('blocked'),
    rev: entry('needs_review', [attempt(1, { checks: [{ exit: 1, pass: 3 }] })]),
    rev2: entry('needs_review', [attempt(1, { worker: 'failed' })]),
    rev3: entry('needs_review', [attempt(1, { outside: ['x.js'] })]),
    conf: entry('conflict', [attempt(1)], { conflict: MARK }), intf: entry('integration_failed', [attempt(1)]),
    chk: entry('checked', [attempt(1)]),
    mrg: entry('merged', [attempt(1, { checks: [{ exit: 0, pass: 10 }] }), attempt(2, { checks: [{ exit: 0, pass: 12 }] })], { integrationChecks: [{ exit: 0, pass: 22 }] }),
  };
  return { id: 'luot-a', name: 'Luot A', createdAt: iso(NOW - 2 * H), status: 'running', plan: { project: projectPath, goal: MARK, tasks: ID.map(i => planTask(i, i === 'run' ? 'Viết màn hình ' + 'rất dài '.repeat(20) : 'Việc ' + i)) }, tasks };
}
function finishedState(id, project, ageMs, status) {
  const tasks = { t1: entry('merged', [attempt(1, { ago: ageMs })]), t2: entry('needs_review', [attempt(1, { ago: ageMs, checks: [{ exit: 1 }] })]) };
  return { id, name: id, createdAt: iso(NOW - ageMs - H), status, ...(status === 'accepted' ? { acceptedAt: iso(NOW - ageMs) } : {}), plan: { project, goal: 'g', tasks: [planTask('t1', 'Xong 1'), planTask('t2', 'Xong 2')] }, tasks };
}
function write(dir, state, name = 'state.json') { fs.mkdirSync(path.join(dir, state ? state.id : '_'), { recursive: true }); if (state) fs.writeFileSync(path.join(dir, state.id, name), JSON.stringify(state, null, 2)); }

// ---- 1. đọc trực tiếp ----
const hdir = path.join(fixture, 'harness-unit');
write(hdir, mineState(projA.replace(/\\/g, '/').toUpperCase()));                       // khác hoa thường và dấu gạch: vẫn khớp
write(hdir, { ...mineState(projB), id: 'luot-b' });                                       // dự án khác
write(hdir, finishedState('xong-cu', projA, 7 * H, 'accepted'));
write(hdir, finishedState('vua-gop', projA, 10 * MIN, 'accepted'));                       // vừa gộp vào main 10 phút trước → vào lịch sử ngay                          // kết thúc 7 giờ trước → archived
write(hdir, finishedState('xong-moi', projA, 1 * H, 'awaiting_review'));                  // kết thúc 1 giờ trước → còn hiện
write(hdir, finishedState('bo-do', projA, 30 * H, 'needs_attention'));                    // lượt dở dang nhưng cũ quá 24 giờ: chỉ t1/t2 đều xong nên archived
write(hdir, { ...finishedState('plans', projA, MIN, 'accepted') });                       // thư mục "plans" bị bỏ qua
fs.mkdirSync(path.join(hdir, 'rac'), { recursive: true }); fs.mkdirSync(path.join(hdir, 'hong'), { recursive: true }); fs.writeFileSync(path.join(hdir, 'hong', 'state.json'), '{không phải json');
fs.writeFileSync(path.join(hdir, 'stray.json'), '{}');
const rows = readHarnessStaff({ harnessDir: hdir, projectPath: projA, now: NOW });
const mine = rows.filter(r => r.runId === 'luot-a'), by = Object.fromEntries(mine.map(r => [r.taskId, r]));
assert.equal(mine.length, 10); assert.ok(!rows.some(r => r.runId === 'luot-b' || r.runId === 'plans'), 'dự án khác hoặc thư mục plans lọt vào');
assert.deepEqual(readHarnessStaff({ harnessDir: hdir, projectPath: projB, now: NOW }).map(r => r.runId), Array(10).fill('luot-b'));
assert.deepEqual(readHarnessStaff({ harnessDir: path.join(fixture, 'khong-co'), projectPath: projA, now: NOW }), []);
const map = { run: ['active', null], wait: ['idle', 'waiting'], blk: ['idle', 'waiting'], rev: ['idle', 'blocked'], rev2: ['idle', 'blocked'], rev3: ['idle', 'blocked'], conf: ['idle', 'blocked'], intf: ['idle', 'blocked'], chk: ['idle', null], mrg: ['idle', null] };
for (const [id, [status, flag]] of Object.entries(map)) { assert.equal(by[id].status, status, id); assert.equal(by[id].flag, flag, id); assert.equal(by[id].platform, 'codex'); assert.equal(by[id].room, 'codex'); assert.equal(by[id].key, 'h-luot-a-' + id); assert.equal(by[id].run, 'Luot A'); }
assert.equal(by.run.lastText, 'Đang làm lượt 2'); assert.equal(by.mrg.lastText, 'Đã gộp · 22 test đạt'); assert.equal(by.rev.lastText, 'Kiểm chưa đạt · Chờ duyệt lại');
assert.equal(by.rev2.lastText, 'Thợ dừng giữa chừng · Chờ duyệt lại'); assert.equal(by.rev3.lastText, 'Sửa ngoài phạm vi · Chờ duyệt lại');
assert.ok(by.run.name.startsWith('Thợ · Viết màn hình') && by.run.name.length <= 40, by.run.name); assert.equal(by.wait.name, 'Thợ · Việc wait');
assert.equal(by.wait.role, 'Thợ harness · tk-a · gpt-6.1-sol/high');
assert.deepEqual(by.mrg.usage, { input: 2000, cached: 800, output: 200, total: 2200 }); assert.equal(by.wait.usage.total, 0);
assert.ok(Math.abs(by.chk.lastActive - (NOW - MIN)) < 1000); assert.equal(by.run.createdAt, NOW - 2 * H);
for (const r of rows) { assert.ok(r.lastText.length <= 80 && r.lastText.length > 0 && !/[\r\n]/.test(r.lastText), r.key); }
assert.ok(!JSON.stringify(rows).includes(MARK), 'chữ của thợ hoặc lời giao việc lọt lên dữ liệu nhân sự');
assert.ok(mine.every(r => !r.archived), 'lượt đang chạy không được archived');
assert.ok(rows.filter(r => r.runId === 'vua-gop').length > 0 && rows.filter(r => r.runId === 'vua-gop').every(r => r.archived), 'lượt đã gộp vào main vào lịch sử ngay, không chờ 6 giờ');
const oldRun = rows.filter(r => r.runId === 'xong-cu'), newRun = rows.filter(r => r.runId === 'xong-moi'), gone = rows.filter(r => r.runId === 'bo-do');
assert.ok(oldRun.length === 2 && oldRun.every(r => r.archived), 'lượt accepted > 6 giờ phải archived'); assert.ok(newRun.length === 2 && newRun.every(r => !r.archived), 'lượt vừa xong chưa archived');
assert.ok(gone.every(r => r.archived));
assert.deepEqual(readHarnessStaff({ harnessDir: hdir, projectPath: projA, now: NOW + 7 * H }).filter(r => r.runId === 'xong-moi').map(r => r.archived), [true, true], 'sau 6 giờ thì archived');
assert.equal(readHarnessStaff({ harnessDir: hdir, projectPath: projA, now: NOW + 3 * H }).find(r => r.key === 'h-luot-a-run').status, 'idle', 'state.json không đổi quá 90 phút thì không còn báo đang làm');
// giới hạn: file quá lớn bị bỏ qua
const big = path.join(hdir, 'qua-lon'); fs.mkdirSync(big); fs.writeFileSync(path.join(big, 'state.json'), JSON.stringify({ ...finishedState('qua-lon', projA, MIN, 'accepted'), pad: 'x'.repeat(2.2 * 1024 * 1024) }));
assert.ok(!readHarnessStaff({ harnessDir: hdir, projectPath: projA, now: NOW }).some(r => r.runId === 'qua-lon'));

// ---- 2. qua server.js ----
const home = path.join(fixture, 'home'), cfg = path.join(fixture, 'config.json'), STORE = path.join(fixture, 'workspaces'), delay = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(path.join(home, '.codex'), { recursive: true }); fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
let gateway, output = '';
async function freePort() { const probe = net.createServer(); await new Promise((r, j) => probe.once('error', j).listen(0, '127.0.0.1', r)); const p = probe.address().port; await new Promise(r => probe.close(r)); return p; }
(async () => {
  try {
    const port = await freePort();
    fs.writeFileSync(cfg, JSON.stringify({ port, host: '127.0.0.1', projects: [projA], claudeDir: path.join(home, '.claude'), codexDir: path.join(home, '.codex'), dataDir: path.join(fixture, 'demo-data'), rulesFile: path.join(fixture, 'no-rules.md'), ownerName: 'Test owner' }));
    fs.mkdirSync(path.join(fixture, 'demo-data'), { recursive: true });
    const live = path.join(STORE, 'harness'); // <STORE>/harness cạnh <STORE>/<id dự án>/data
    write(live, { ...mineState(projA), id: 'live-a' }); write(live, { ...mineState(projB), id: 'live-b' }); write(live, finishedState('live-old', projA, 7 * H, 'accepted'));
    const env = { ...process.env, USERPROFILE: home, VP_CONFIG_FILE: cfg, PORT: String(port) };
    gateway = fork(path.join(ROOT, 'server.js'), [], { env, execArgv: [], windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] }); gateway.stdout.on('data', c => output += c); gateway.stderr.on('data', c => output += c);
    async function api(route, body) { const r = await fetch('http://127.0.0.1:' + port + route, { method: body === undefined ? 'GET' : 'POST', headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(12000) }); const text = await r.text(); let data = text; try { data = JSON.parse(text); } catch {} return { status: r.status, data }; }
    for (let i = 0; i < 80; i++) { try { if ((await api('/workspace/status')).status === 200) break; } catch {} await delay(100); }
    assert.equal((await api('/workspace/activate', { path: projA })).status, 200);
    let state; for (let i = 0; i < 60; i++) { state = (await api('/state')).data; if (state.agents && state.agents.some(a => a.key === 'h-live-a-run')) break; await delay(200); }
    const hs = state.agents.filter(a => /^h-/.test(a.key));
    assert.equal(hs.length, 12, 'mười đầu việc của live-a + hai của live-old, không có live-b'); assert.ok(!hs.some(a => a.key.startsWith('h-live-b-')));
    const run = hs.find(a => a.key === 'h-live-a-run');
    assert.equal(run.status, 'active'); assert.equal(run.platform, 'codex'); assert.equal(run.room, 'codex'); assert.equal(run.count, 1); assert.equal(run.members.length, 1); assert.equal(run.archived, false); assert.equal(run.harness, true); assert.equal(run.lastText, 'Đang làm lượt 2');
    assert.equal(hs.find(a => a.key === 'h-live-a-mrg').lastText, 'Đã gộp · 22 test đạt'); assert.equal(hs.find(a => a.key === 'h-live-a-rev').flag, 'blocked'); assert.equal(hs.find(a => a.key === 'h-live-a-wait').flag, 'waiting');
    assert.ok(hs.filter(a => a.key.startsWith('h-live-old-')).every(a => a.archived));
    for (const a of ['name', 'role', 'status', 'flag', 'where', 'hist', 'lastText', 'lastActive', 'usage', 'run']) assert.ok(a in run, a);
    // số đếm: 1 đang làm; chờ/chặn = wait, blk, rev×3, conf, intf = 7; rảnh = chk, mrg = 2; archived 2
    assert.deepEqual(state.staffCounts, { cards: 12, sessions: 12, active: 1, waiting: 7, idle: 2, archived: 2 });
    assert.ok(!JSON.stringify(state).includes(MARK), 'chữ của thợ lọt vào /state');
    assert.ok(state.events.some(e => e.kind === 'harness' && e.from === 'h-live-a-run' && e.to === 'ceo' && /Đang làm lượt 2/.test(e.title) && e.title.length <= 110), 'thiếu sự kiện bắt đầu làm');
    const keys = new Set(state.agents.map(a => a.key)); assert.ok(state.events.every(e => keys.has(e.from) && keys.has(e.to)), 'sự kiện trỏ tới thẻ không có');
    assert.ok((await api('/tongquan')).status === 200 && (await api('/perf')).status === 200 && (await api('/docs')).status === 200, 'API khác vỡ khi có thợ harness');
    // nhắn tin tới thợ → 400 thân thiện; tới người không có → vẫn 400 chung; JSON hỏng không làm sập
    const msg = await api('/chat/send', { to: 'h-live-a-run', text: 'xin chào' }); assert.equal(msg.status, 400); assert.match(msg.data.error, /Thợ harness/); assert.match(msg.data.error, /không nhận tin nhắn/);
    assert.equal((await api('/chat/send', { to: 'x-khong-co', text: 'xin chào' })).status, 400);
    // đổi file: thợ running xong và gộp ⇒ lần đọc sau thấy 'idle' kèm sự kiện mới
    const f = path.join(live, 'live-a', 'state.json'), st = JSON.parse(fs.readFileSync(f, 'utf8'));
    st.tasks.run = entry('merged', [attempt(1), attempt(2, { ago: 0, checks: [{ exit: 0, pass: 5 }] })], { integrationChecks: [{ exit: 0, pass: 5 }] }); fs.writeFileSync(f, JSON.stringify(st));
    for (let i = 0; i < 40; i++) { state = (await api('/state')).data; if (state.agents.find(a => a.key === 'h-live-a-run').status === 'idle') break; await delay(250); }
    const after = state.agents.find(a => a.key === 'h-live-a-run'); assert.equal(after.status, 'idle'); assert.equal(after.lastText, 'Đã gộp · 5 test đạt'); assert.equal(state.staffCounts.active, 0);
    assert.ok(state.events.some(e => e.kind === 'harness' && e.from === 'h-live-a-run' && /Đã gộp/.test(e.title)), 'thiếu sự kiện đã gộp');
    // và ngược lại: một đầu việc chuyển sang running ⇒ 'active'
    st.tasks.wait = entry('running', []); fs.writeFileSync(f, JSON.stringify(st));
    for (let i = 0; i < 40; i++) { state = (await api('/state')).data; if (state.agents.find(a => a.key === 'h-live-a-wait').status === 'active') break; await delay(250); }
    assert.equal(state.agents.find(a => a.key === 'h-live-a-wait').lastText, 'Đang làm lượt 1'); assert.equal(state.staffCounts.active, 1);
    // đổi dự án sang B: chỉ còn thợ của B
    assert.equal((await api('/workspace/activate', { path: projB })).status, 200);
    for (let i = 0; i < 40; i++) { state = (await api('/state')).data; if (state.agents.some(a => /^h-live-b-/.test(a.key))) break; await delay(250); }
    assert.equal(state.agents.filter(a => /^h-/.test(a.key)).length, 10); assert.ok(state.agents.every(a => !a.key.startsWith('h-live-a-')));
    console.log('PASS: thợ harness đọc từ state.json đúng dự án (không phân biệt hoa thường/dấu gạch), ánh xạ status/flag, lastText ≤ 80 ký tự không lộ lời giao việc/báo cáo, archived sau 6 giờ, số đếm, sự kiện dòng thời gian, nhắn tin bị từ chối thân thiện, đổi file thì /state đổi theo.');
  } finally {
    if (gateway) { const child = gateway; gateway = null; await new Promise(resolve => { child.once('exit', resolve); child.kill(); }); }
    try { fs.rmSync(fixture, { recursive: true, force: true }); } catch {}
  }
})().catch(e => { console.error(e); console.error(output.slice(-2000)); process.exitCode = 1; });
