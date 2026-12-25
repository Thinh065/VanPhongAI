'use strict';
// Kiểm thử toàn diện Kho Ngăn Antigravity Cục bộ (lib/agy-slots.js),
// Phiên Chat có UUID thật & Hội đồng Đàn Ong HITL (lib/agy-council.js) + HTTP API trong server.js.
// Khẳng định:
// 1. Kho OAuth và Hội đồng khởi tạo TRỐNG 100% (không tự nhồi tài khoản giả hay phiên hội đồng mẫu).
// 2. Không còn bất kỳ tham chiếu 9Router nào trên toàn bộ 6 trang giao diện mới.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { fork } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const { AgySlotVault } = require('../lib/agy-slots');
const { AgyCouncilEngine, UUID_RE, COUNCIL_ID_RE } = require('../lib/agy-council');

fs.mkdirSync(path.join(ROOT, 'work'), { recursive: true });
const scratch = fs.mkdtempSync(path.join(ROOT, 'work/council-proof-'));

function unitTests() {
  for (const page of ['index.html', 'index.js', 'hoi-dong.html', 'hoi-dong.js', 'taikhoan.html', 'taikhoan.js']) {
    const content = fs.readFileSync(path.join(ROOT, 'public', page), 'utf8');
    assert.ok(!/9router/i.test(content), page + ' không được chứa chữ 9Router');
  }

  const store = path.join(scratch, 'unit-store');
  const vault = new AgySlotVault(store);
  const initialPub = vault.listPublic();
  assert.equal(initialPub.slots.length, 0, 'mặc định kho OAuth phải trống 100%, không có tài khoản dựng sẵn');
  assert.equal(initialPub.summary.directLocalOnly, true);

  const engine = new AgyCouncilEngine(store, vault);
  assert.equal(engine.listCouncilRuns().length, 0, 'mặc định không có phiên hội đồng dựng sẵn');
  assert.throws(() => engine.dispatchCouncil({ prompt: 'Chưa có tài khoản' }), /Chưa có tài khoản/);

  // Quét chỉ-đọc thư mục CLI giả lập trên máy
  const fakeHome = path.join(scratch, 'fake-user-home');
  fs.mkdirSync(path.join(fakeHome, '.gemini'), { recursive: true });
  fs.writeFileSync(path.join(fakeHome, '.gemini', 'oauth_creds.json'), '{"secret":"DO_NOT_READ"}');
  const discovered = vault.discoverHostClis({ userHome: fakeHome });
  assert.equal(discovered.addedCount, 1, 'nhận diện đúng CLI sẵn có trên máy qua fs.existsSync');
  assert.ok(!JSON.stringify(discovered).includes('DO_NOT_READ'), 'tuyệt đối không đọc nội dung file khóa');

  // Thêm ngăn cô lập mới, che email và chặn dán API key
  const s1 = vault.upsertSlot({
    id: 'slot-02',
    name: 'Antigravity · Ngăn 02',
    email: 'nhanvien.mau2004@gmail.com',
    modelId: 'claude-opus-4-6',
    roleId: 'security',
    quota5hPct: 2,
  });
  const s2 = vault.upsertSlot({
    id: 'slot-03',
    name: 'Antigravity · Ngăn 03',
    email: 'new.engineer99@gmail.com',
    modelId: 'claude-sonnet-4-6',
    roleId: 'verifier',
    quota5hPct: 95,
  });
  assert.equal(s2.modelId, 'claude-sonnet-4-6');
  const pub = vault.listPublic();
  const serialized = JSON.stringify(pub);
  assert.ok(!serialized.includes('nhanvien.mau2004@gmail.com'), 'email gốc phải được che');
  assert.ok(!serialized.includes('new.engineer99@gmail.com'), 'email ngăn mới cũng phải được che');
  assert.ok(!serialized.includes(store), 'đường dẫn tuyệt đối trên máy không được lộ');
  assert.throws(() => vault.upsertSlot({ email: 'sk-1234567890abcdefghij' }), /token|API key/);

  const slotEnv = vault.buildSlotEnv(s1.id, { PATH: 'P', SystemRoot: 'S' });
  assert.ok(slotEnv.GEMINI_CLI_HOME.endsWith(path.join('_agy-slots', 'slot-02', 'home')));

  // Phiên chat UUID v4 thật + cảnh báo chạm trần 5 giờ & đổi ngăn giữ nguyên ID phiên
  const sess = engine.createSession({
    slotId: 'slot-02',
    project: { id: 'p1', name: 'van-phong-ai', path: ROOT },
    useWorktree: true,
    initialPrompt: 'Kiểm tra khóa token=MY_SUPER_SECRET_12345 trên nhánh mới',
  });
  assert.match(sess.id, UUID_RE, 'phiên phải có UUID v4 thật');
  assert.ok(!JSON.stringify(sess).includes('MY_SUPER_SECRET_12345'), 'bí mật trong tin nhắn phải được che');
  const lastAssistant = sess.messages.at(-1);
  assert.ok(lastAssistant.quotaAlert, 'ngăn còn <= 5% hạn mức 5h phải bật thẻ cảnh báo chuyển Acc');
  assert.equal(lastAssistant.quotaAlert.suggestedSlotId, 'slot-03');

  const switched = engine.switchSessionSlot(sess.id, 'slot-03');
  assert.equal(switched.id, sess.id, 'chuyển tài khoản giữ nguyên UUID phiên');
  assert.equal(switched.slotId, 'slot-03');

  // Hội đồng Đàn Ong đấu thầu + Cổng Chủ Duyệt HITL
  const run = engine.dispatchCouncil({
    prompt: 'Tối ưu đóng luồng đọc nhật ký khi chuyển dự án',
    project: { id: 'p1', name: 'van-phong-ai', path: ROOT },
  });
  assert.match(run.id, COUNCIL_ID_RE);
  assert.equal(run.status, 'awaiting_hitl', 'phải dừng ở cổng HITL trước khi gộp');
  assert.equal(run.proposals.length, 3);
  assert.equal(run.bees.length, 3);

  assert.throws(() => engine.decideCouncil({ runId: run.id, action: 'approve', note: 'api_key=abcdef123456789' }), /khóa bí mật/);
  const switchedProp = engine.decideCouncil({ runId: run.id, action: 'switch', proposalId: 'B' });
  assert.equal(switchedProp.winnerId, 'B');
  const approved = engine.decideCouncil({ runId: run.id, action: 'approve', note: 'Đồng ý gộp bản B.' });
  assert.equal(approved.status, 'approved');

  // Cho phép xóa sạch mọi ngăn về 0
  for (const s of vault.listPublic().slots) vault.deleteSlot(s.id);
  assert.equal(vault.listPublic().slots.length, 0, 'cho phép xóa hết các ngăn về trạng thái rỗng');

  console.log('PASS unit: khởi tạo trống 100%, quét CLI cục bộ an toàn, phiên UUID thật, tự gợi ý đổi Acc 5h và cổng HITL.');
}

async function httpTests() {
  const dir = path.join(scratch, 'http');
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });

  const probe = net.createServer();
  await new Promise((r, j) => probe.once('error', j).listen(0, '127.0.0.1', r));
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));

  const cfg = path.join(dir, 'config.json');
  fs.writeFileSync(cfg, JSON.stringify({ port, dataDir: path.join(dir, 'data'), ownerName: 'Fixture' }));

  const child = fork(path.join(ROOT, 'server.js'), [], {
    env: {
      ...process.env,
      VP_LIVE_QUOTA: '0',
      VP_NO_BROWSER: '1',
      USERPROFILE: home,
      HOME: home,
      APPDATA: home,
      LOCALAPPDATA: home,
      VP_CONFIG_FILE: cfg,
      PORT: String(port),
    },
    execArgv: [],
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });

  const base = 'http://127.0.0.1:' + port;
  const api = async (route, bodyObj, headers = {}) => {
    const res = await fetch(base + route, {
      method: bodyObj === undefined ? 'GET' : 'POST',
      headers: { ...(bodyObj === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: bodyObj === undefined ? undefined : JSON.stringify(bodyObj),
      signal: AbortSignal.timeout(8000),
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  };

  try {
    for (let i = 0; i < 60; i++) {
      try { if ((await api('/workspace/status')).status === 200) break; } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }

    assert.equal((await api('/agy/slots', undefined, { Origin: 'https://evil.invalid' })).status, 403);
    const slots0 = await api('/agy/slots');
    assert.equal(slots0.status, 200);
    assert.equal(slots0.data.slots.length, 0, 'HTTP /agy/slots khởi tạo trống sạch');

    const council0 = await api('/council/state');
    assert.equal(council0.status, 200);
    assert.equal(council0.data.current, null, 'HTTP /council/state không tự tạo lượt hội đồng giả');

    const added = await api('/agy/slots', {
      name: 'Antigravity · Ngăn 01',
      email: 'dev.test01@gmail.com',
      modelId: 'gemini-4-carbon',
      roleId: 'architect',
    });
    assert.equal(added.status, 200);
    assert.equal(added.data.vault.slots.length, 1);

    const created = await api('/chat-sessions/create', {
      slotId: added.data.slot.id,
      useWorktree: true,
      initialPrompt: 'Khởi tạo phiên thật từ bài kiểm thử HTTP',
    });
    assert.equal(created.status, 201);
    assert.match(created.data.session.id, UUID_RE);

    const msg = await api('/chat-sessions/message', {
      id: created.data.session.id,
      text: 'Bước tiếp theo kiểm tra trạng thái kho',
    });
    assert.equal(msg.status, 200);
    assert.equal(msg.data.session.messages.length, 4);

    const dispatched = await api('/council/dispatch', {
      prompt: 'Đấu thầu tài khoản cục bộ cho bộ đọc phiên',
      mode: 'council',
    });
    assert.equal(dispatched.status, 201);
    assert.equal(dispatched.data.current.status, 'awaiting_hitl');

    const decided = await api('/council/decide', {
      runId: dispatched.data.current.id,
      action: 'approve',
      note: 'Chủ văn phòng duyệt gộp.',
    });
    assert.equal(decided.status, 200);
    assert.equal(decided.data.current.status, 'approved');

    console.log('PASS http: khởi tạo trống sạch, thêm ngăn, tạo phiên UUID thật và duyệt HITL hoạt động mượt.');
  } finally {
    const ended = new Promise((r) => child.once('exit', r));
    child.kill();
    await ended;
  }
}

(async () => {
  try {
    unitTests();
    await httpTests();
    console.log('PASS verify-council-ui');
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
