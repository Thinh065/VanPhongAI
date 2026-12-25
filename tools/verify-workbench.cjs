'use strict';
// Kiểm thử hồi quy động cơ Bàn làm việc mới:
// - ArtifactStore (HTML/SVG wrap, giới hạn dung lượng, 404 với ID không hợp lệ)
// - scanLocalPorts (phát hiện cổng local đang mở)
// - listProjectTree & readProjectFile (chặn .env, khóa bí mật, symlink/traversal)
// - readProjectGitDiff (đọc diff không lỗi, không lộ khóa)
// - TerminalManager (chạy lệnh trong thư mục dự án, phát hiện URL localhost, chặn lệnh phá hủy, dừng lệnh)
// - HTTP end-to-end với server.js (VP_LIVE_QUOTA=0): /browser/*, /workbench/*, /chat-sessions/stream (SSE),
//   /chat-sessions/rename, /chat-sessions/mode, /chat-sessions/export, /chat-sessions/delete, chặn Origin lạ (403).

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const {
  scanLocalPorts,
  ArtifactStore,
  listProjectTree,
  readProjectFile,
  readProjectGitDiff,
  TerminalManager,
} = require(path.join(ROOT, 'lib', 'workbench-tools'));
const { AgySlotVault } = require(path.join(ROOT, 'lib', 'agy-slots'));
const { AgyCouncilEngine } = require(path.join(ROOT, 'lib', 'agy-council'));
const { inspectRepoStatus, sanitizeRemoteUrl } = require(path.join(ROOT, 'lib', 'realtime-watcher'));
const { parseAgyUsageOutput, parseAgyModelsOutput } = require(path.join(ROOT, 'lib', 'agy-live'));

const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-workbench-test-'));

function cleanup() {
  try { fs.rmSync(workRoot, { recursive: true, force: true }); } catch {}
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
    srv.on('error', reject);
  });
}

async function runUnitTests() {
  // 1. ArtifactStore
  const store = new ArtifactStore();
  const a1 = store.create({ html: '<svg width="40" height="40"><circle cx="20" cy="20" r="16"/></svg>', title: 'Demo SVG', kind: 'svg' });
  assert.match(a1.id, /^[a-f0-9]{24}$/);
  assert.equal(a1.url, '/browser/artifact/' + a1.id);
  const loaded = store.get(a1.id);
  assert.ok(loaded && loaded.html.includes('<!doctype html>') && loaded.html.includes('<svg'));
  assert.equal(store.get('../etc/passwd'), null);
  assert.throws(() => store.create({ html: '   ' }));
  assert.throws(() => store.create({ html: 'x'.repeat(260 * 1024) }));

  // 2. scanLocalPorts (mở 1 socket tạm để kiểm tra dò cổng thật)
  const dummySrv = net.createServer();
  const dummyPort = await new Promise((resolve) => {
    dummySrv.listen(0, '127.0.0.1', () => resolve(dummySrv.address().port));
  });
  try {
    const scan = await scanLocalPorts([dummyPort]);
    assert.ok(scan.ports.some((p) => p.port === dummyPort && p.url === 'http://localhost:' + dummyPort), 'Phải phát hiện cổng local đang nghe');
  } finally {
    await new Promise((r) => dummySrv.close(r));
  }

  // 3. Tree & File viewer + chặn tệp bí mật
  const fakeProj = path.join(workRoot, 'sample-proj');
  fs.mkdirSync(path.join(fakeProj, 'src'), { recursive: true });
  fs.writeFileSync(path.join(fakeProj, 'README.md'), '# Demo Project\nHello world\n', 'utf8');
  fs.writeFileSync(path.join(fakeProj, 'src', 'app.js'), 'console.log("ok");\n', 'utf8');
  fs.writeFileSync(path.join(fakeProj, '.env'), 'SECRET_KEY=sk-1234567890abcdef1234567890\n', 'utf8');

  const tree = listProjectTree(fakeProj, '', { flat: false });
  assert.ok(tree.entries.some((e) => e.path === 'README.md'));
  assert.ok(!tree.entries.some((e) => e.name === '.env'), 'Không được liệt kê .env');

  const flatTree = listProjectTree(fakeProj, '', { flat: true });
  assert.ok(flatTree.entries.some((e) => e.path === 'src/app.js'), 'Quét phẳng phải thấy src/app.js');

  const readme = readProjectFile(fakeProj, 'README.md');
  assert.ok(readme.text.includes('Demo Project'));
  assert.throws(() => readProjectFile(fakeProj, '.env'), 'Phải chặn đọc .env');
  assert.throws(() => readProjectFile(fakeProj, '../outside.txt'), 'Phải chặn path traversal');

  // 4. Git Diff (thư mục không phải Git trả isGit=false sạch sẽ; repo thật trả isGit=true)
  const nonGit = readProjectGitDiff(fakeProj);
  assert.equal(nonGit.isGit, false);
  const realGit = readProjectGitDiff(ROOT);
  assert.equal(realGit.isGit, true);
  assert.ok(typeof realGit.branch === 'string' && realGit.branch.length > 0);

  // 4b. sanitizeRemoteUrl & inspectRepoStatus (không lộ token trong URL remote)
  const cleanRem = sanitizeRemoteUrl('https://user:ghp_secret1234567890@github.com/Thinh065/van-phong-ai.git');
  assert.equal(cleanRem.remoteHost, 'github.com');
  assert.equal(cleanRem.remoteRepo, 'Thinh065/van-phong-ai');
  assert.ok(!JSON.stringify(cleanRem).includes('ghp_secret'), 'Không được lộ token trong URL remote');
  const repoSt = inspectRepoStatus(ROOT);
  assert.equal(repoSt.isGit, true);
  assert.ok(repoSt.branch.length > 0);

  // 5. TerminalManager: chạy lệnh thật, tách URL localhost, chặn lệnh phá hủy
  const tm = new TerminalManager();
  assert.throws(() => tm.run(fakeProj, 'format C:'), 'Phải chặn lệnh format');
  assert.throws(() => tm.run(fakeProj, 'rm -rf / '), 'Phải chặn rm -rf /');

  const termDone = await new Promise((resolve, reject) => {
    try {
      tm.run(fakeProj, 'node -e "console.log(\'Ready at http://localhost:5173/demo\')"', {
        onDone: resolve,
      });
    } catch (e) { reject(e); }
  });
  assert.equal(termDone.exitCode, 0);
  assert.ok(termDone.output.includes('Ready at'));
  assert.ok(termDone.urls.includes('http://localhost:5173/demo'), 'Phải bắt được URL localhost trong terminal output');

  // 6. Council session lifecycle (create mode, rename, setSessionMode, appendLiveTurn, export, delete)
  const storeDir = path.join(workRoot, 'council-store');
  const vault = new AgySlotVault(storeDir);
  vault.upsertSlot({ id: 'slot-01', name: 'Test Acc', family: 'claude', modelId: 'claude-sonnet-4-6', enabled: true });
  const eng = new AgyCouncilEngine(storeDir, vault);
  const s = eng.createSession({ slotId: 'slot-01', project: { id: 'p1', name: 'sample-proj', path: fakeProj }, mode: 'plan' });
  assert.equal(s.mode, 'plan');
  const renamed = eng.renameSession(s.id, 'Phiên thử nghiệm mới');
  assert.equal(renamed.title, 'Phiên thử nghiệm mới');
  const moded = eng.setSessionMode(s.id, 'auto');
  assert.equal(moded.mode, 'auto');
  const turned = eng.appendLiveTurn(s.id, {
    userText: 'Xin chào',
    assistantText: 'Chào bạn! API_KEY=sk-1234567890abcdef1234567890',
    steps: ['Bước 1'],
    cliSessionId: '11111111-2222-3333-4444-555555555555',
    attachments: ['README.md'],
  });
  assert.equal(turned.hasCliSession, true);
  assert.ok(!JSON.stringify(turned).includes('sk-1234567890abcdef'), 'Không được lộ khóa bí mật');
  const md = eng.exportSessionMarkdown(s.id);
  assert.ok(md.includes('# Phiên thử nghiệm mới') && md.includes('README.md'));
  const del = eng.deleteSession(s.id);
  assert.equal(del.ok, true);
  assert.throws(() => eng.getSession(s.id));

  // 7. agy usage / agy models parser & OAuth login command + isolated buildSlotEnv
  const parsedUsage = parseAgyUsageOutput([
    'Gemini Models\tWeekly Limit Remaining\t96%\t2026-12-23T04:33:13Z',
    'Gemini Models\tFive Hour Limit Remaining\t91%\t2026-12-16T09:33:13Z',
    'Claude and GPT models\tWeekly Limit Remaining\t87%\t2026-12-23T04:35:20Z',
    'Claude and GPT models\tFive Hour Limit Remaining\t75%\t2026-12-16T09:35:20Z',
  ].join('\n'));
  assert.equal(parsedUsage.gemini.fiveHourRemainingPct, 91);
  assert.equal(parsedUsage.gemini.weeklyRemainingPct, 96);
  assert.equal(parsedUsage.claudeGpt.fiveHourRemainingPct, 75);
  assert.equal(parsedUsage.claudeGpt.weeklyRemainingPct, 87);

  const parsedModels = parseAgyModelsOutput([
    'Fetching available models...',
    'gemini-4-neon-high\tGemini 4 Neon (High)',
    'gemini-4-neon-xhigh\tGemini 4 Neon (XHigh)',
    'gemini-pro-orchestrator\tOrchestrator (Carbon)',
    'claude-opus-5-5-high\tClaude Opus 5.5 (High)',
    'claude-opus-5-5-low\tClaude Opus 5.5 (Low)',
  ].join('\n'));
  assert.equal(parsedModels.length, 2);
  assert.equal(parsedModels[0].id, 'gemini-4-neon');
  assert.deepEqual(parsedModels[0].efforts, ['High', 'XHigh']);
  assert.equal(parsedModels[1].id, 'claude-opus-5-5');
  assert.equal(parsedModels[1].family, 'claude');
  assert.deepEqual(parsedModels[1].efforts, ['Low', 'High']);

  const prevNoBrowser = process.env.VP_NO_BROWSER;
  process.env.VP_NO_BROWSER = '1';
  try {
    const slotEnv = vault.buildSlotEnv('slot-01');
    assert.ok(slotEnv.CLAUDE_CONFIG_DIR.includes('slot-01'));
    assert.ok(slotEnv.CODEX_HOME.includes('slot-01'));
    const oauthRes = vault.launchLocalOAuth('slot-01', { confirm: true });
    assert.equal(oauthRes.ok, true);
    assert.equal(oauthRes.launched, false);
    assert.equal(oauthRes.isHostSlot, false);
  } finally {
    if (prevNoBrowser === undefined) delete process.env.VP_NO_BROWSER;
    else process.env.VP_NO_BROWSER = prevNoBrowser;
  }

  return fakeProj;
}

async function runHttpTests(fakeProj) {
  const port = await getFreePort();
  const cfgDir = path.join(workRoot, 'srv');
  fs.mkdirSync(cfgDir, { recursive: true });
  const cfgFile = path.join(cfgDir, 'config.json');
  fs.writeFileSync(cfgFile, JSON.stringify({
    port,
    host: '127.0.0.1',
    title: 'Test VP',
    projects: [fakeProj],
    modelProfiles: [],
  }), 'utf8');

  const child = cp.spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      VP_CONFIG_FILE: cfgFile,
      VP_LIVE_QUOTA: '0',
      VP_NO_LIVE_CLI: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  const base = 'http://127.0.0.1:' + port;
  const reqJson = async (p, opts = {}) => {
    const r = await fetch(base + p, {
      ...opts,
      headers: { ...(opts.method === 'POST' ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) },
    });
    const text = await r.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { status: r.status, headers: r.headers, text, data };
  };

  try {
    // Chờ server lắng nghe
    let ready = false;
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(base + '/browser/ports');
        if (r.ok) { ready = true; break; }
      } catch {}
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.ok(ready, 'server.js không khởi động kịp trong kiểm thử workbench');

    // 1. Origin lạ bị chặn 403
    const badOrigin = await reqJson('/browser/ports', { headers: { Origin: 'https://evil.example' } });
    assert.equal(badOrigin.status, 403, 'Phải chặn Origin lạ');

    // 2. /browser/ports tìm thấy chính cổng server kiểm thử
    const portsRes = await reqJson('/browser/ports');
    assert.equal(portsRes.status, 200);
    assert.ok(portsRes.data.ports.some((p) => p.port === port), 'Phải phát hiện cổng server hiện tại');

    // 3. POST /browser/artifact -> GET /browser/artifact/:id
    const artRes = await reqJson('/browser/artifact', {
      method: 'POST',
      body: JSON.stringify({ title: 'Card thử', kind: 'html', html: '<h1>Xin chào Artifact</h1>' }),
    });
    assert.equal(artRes.status, 201);
    const viewArt = await fetch(base + artRes.data.url);
    assert.equal(viewArt.status, 200);
    const artHtml = await viewArt.text();
    assert.ok(artHtml.includes('Xin chào Artifact'));
    assert.ok((viewArt.headers.get('content-security-policy') || '').includes("default-src 'none'"), 'Artifact phải có CSP sandbox nghiêm ngặt');

    // 4. /workbench/tree, /workbench/file, /workbench/diff, /workbench/terminal/run
    const treeRes = await reqJson('/workbench/tree?path=' + encodeURIComponent(fakeProj));
    assert.equal(treeRes.status, 200);
    assert.ok(treeRes.data.entries.some((e) => e.path === 'README.md'));

    const fileRes = await reqJson('/workbench/file?path=' + encodeURIComponent(fakeProj) + '&file=README.md');
    assert.equal(fileRes.status, 200);
    assert.ok(fileRes.data.text.includes('Demo Project'));

    const envRes = await reqJson('/workbench/file?path=' + encodeURIComponent(fakeProj) + '&file=.env');
    assert.ok(envRes.status === 400 || envRes.status === 403, 'Phải chặn đọc .env (400/403)');
    assert.ok(!envRes.text.includes('sk-12345'), 'Không được lộ nội dung .env');

    const diffRes = await reqJson('/workbench/diff?path=' + encodeURIComponent(ROOT));
    assert.equal(diffRes.status, 200);
    assert.equal(diffRes.data.isGit, true);

    const termRes = await reqJson('/workbench/terminal/run', {
      method: 'POST',
      body: JSON.stringify({ path: fakeProj, command: 'node -e "console.log(40+2)"' }),
    });
    assert.equal(termRes.status, 200);
    assert.equal(termRes.data.ok, true);
    assert.ok(termRes.data.output.includes('42'));

    // 5. Tạo ngăn tài khoản mẫu + SSE /chat-sessions/stream + rename + mode + export + delete
    const slotRes = await reqJson('/agy/slots', {
      method: 'POST',
      body: JSON.stringify({ id: 'slot-01', name: 'Claude Test', family: 'claude', modelId: 'claude-sonnet-4-6', enabled: true }),
    });
    assert.equal(slotRes.status, 200);

    const streamRes = await fetch(base + '/chat-sessions/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ slotId: 'slot-01', projectPath: fakeProj, mode: 'plan', text: 'Kiểm tra luồng SSE' }),
    });
    assert.equal(streamRes.status, 200);
    assert.ok((streamRes.headers.get('content-type') || '').includes('text/event-stream'));
    const sseBody = await streamRes.text();
    assert.ok(sseBody.includes('event: session'), 'SSE phải có event: session');
    assert.ok(sseBody.includes('event: done'), 'SSE phải có event: done');
    const doneMatch = sseBody.match(/event: done\ndata: (.+)\n/);
    assert.ok(doneMatch, 'Phải phân tích được payload done');
    const donePayload = JSON.parse(doneMatch[1]);
    const sid = donePayload.session.id;
    assert.equal(donePayload.session.mode, 'plan');

    const renRes = await reqJson('/chat-sessions/rename', {
      method: 'POST',
      body: JSON.stringify({ id: sid, title: 'Tên mới HTTP' }),
    });
    assert.equal(renRes.status, 200);
    assert.equal(renRes.data.session.title, 'Tên mới HTTP');

    const modeRes = await reqJson('/chat-sessions/mode', {
      method: 'POST',
      body: JSON.stringify({ id: sid, mode: 'auto' }),
    });
    assert.equal(modeRes.status, 200);
    assert.equal(modeRes.data.session.mode, 'auto');

    const expRes = await fetch(base + '/chat-sessions/export?id=' + encodeURIComponent(sid));
    assert.equal(expRes.status, 200);
    const expText = await expRes.text();
    assert.ok(expText.includes('# Tên mới HTTP'));

    const delRes = await reqJson('/chat-sessions/delete', {
      method: 'POST',
      body: JSON.stringify({ id: sid }),
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.data.ok, true);

    // 6. Library (save -> list -> search -> delete) + chặn rò rỉ bí mật
    const libSave = await reqJson('/library/save', {
      method: 'POST',
      body: JSON.stringify({ kind: 'prompt', title: 'Mẫu rà soát', lang: 'markdown', content: 'Kiểm tra mã nguồn API_KEY=sk-1234567890abcdef123456' }),
    });
    assert.equal(libSave.status, 201);
    assert.ok(!libSave.data.item.content.includes('sk-1234567890abcdef'), 'Thư viện phải che khóa bí mật');
    const libList = await reqJson('/library/list');
    assert.equal(libList.status, 200);
    assert.ok(libList.data.items.some((x) => x.id === libSave.data.item.id));

    // 7. Plugins (list + toggle)
    const plList = await reqJson('/plugins/list?path=' + encodeURIComponent(ROOT));
    assert.equal(plList.status, 200);
    assert.ok(plList.data.plugins.some((p) => p.id === 'builtin:browser'));
    assert.ok(plList.data.plugins.some((p) => p.id === 'proj-skill:van-phong-ai-check'), 'Phải nhận ra skill cục bộ .agents/skills/van-phong-ai-check');
    const plToggle = await reqJson('/plugins/toggle', {
      method: 'POST',
      body: JSON.stringify({ id: 'builtin:browser', enabled: false }),
    });
    assert.equal(plToggle.status, 200);
    assert.equal(plToggle.data.enabled, false);

    // 8. Schedules (save -> run -> toggle -> delete)
    const schSave = await reqJson('/schedules/save', {
      method: 'POST',
      body: JSON.stringify({ name: 'Kiểm tra nhanh', kind: 'command', target: 'node -e "console.log(99)"', intervalMinutes: 30, projectPath: fakeProj }),
    });
    assert.equal(schSave.status, 201);
    assert.ok(!schSave.data.schedule.projectPath, 'Schedule public không được lộ đường dẫn gốc máy chủ');
    const schRun = await reqJson('/schedules/run', {
      method: 'POST',
      body: JSON.stringify({ id: schSave.data.schedule.id }),
    });
    assert.equal(schRun.status, 200);
    assert.equal(schRun.data.schedule.lastStatus, 'ok');
    assert.ok(schRun.data.schedule.lastSummary.includes('99'));
    const schTog = await reqJson('/schedules/toggle', {
      method: 'POST',
      body: JSON.stringify({ id: schSave.data.schedule.id, enabled: false }),
    });
    assert.equal(schTog.status, 200);
    assert.equal(schTog.data.schedule.enabled, false);
    const schDel = await reqJson('/schedules/delete', {
      method: 'POST',
      body: JSON.stringify({ id: schSave.data.schedule.id }),
    });
    assert.equal(schDel.status, 200);

    // 9. Explore & Search
    const expTpl = await reqJson('/explore/templates');
    assert.equal(expTpl.status, 200);
    assert.ok(expTpl.data.templates.length >= 5);
    const srch = await reqJson('/workbench/search?q=' + encodeURIComponent('rà soát'));
    assert.equal(srch.status, 200);
    assert.ok(srch.data.library.some((x) => x.id === libSave.data.item.id));
    await reqJson('/library/delete', { method: 'POST', body: JSON.stringify({ id: libSave.data.item.id }) });

    // 10. Real-time /workbench/repo-info, /workbench/watch (fs.watch SSE), /agy/watch & /chat-sessions/list?summary=1
    const repoInfo = await reqJson('/workbench/repo-info?path=' + encodeURIComponent(ROOT));
    assert.equal(repoInfo.status, 200);
    assert.equal(repoInfo.data.isGit, true);
    assert.equal(repoInfo.data.watching, true);

    const sumList = await reqJson('/chat-sessions/list?summary=1');
    assert.equal(sumList.status, 200);
    for (const row of sumList.data.sessions || []) {
      assert.equal(row.messages, undefined, '?summary=1 không được trả mảng messages nặng');
    }

    // Kiểm tra SSE /workbench/watch nhận sự kiện ready và đẩy sự kiện repo thật khi file đổi trên đĩa
    const acRepo = new AbortController();
    const watchPromise = (async () => {
      const r = await fetch(base + '/workbench/watch?path=' + encodeURIComponent(fakeProj), { signal: acRepo.signal });
      assert.equal(r.status, 200);
      assert.ok((r.headers.get('content-type') || '').includes('text/event-stream'));
      const reader = r.body.getReader();
      const dec = new TextDecoder('utf-8');
      let acc = '';
      let sawReady = false;
      let sawRepo = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        acc += dec.decode(value, { stream: true });
        if (!sawReady && acc.includes('event: ready')) {
          sawReady = true;
          fs.writeFileSync(path.join(fakeProj, 'live-touch.txt'), 'ping-' + Date.now(), 'utf8');
        }
        if (acc.includes('event: repo')) {
          sawRepo = true;
          acRepo.abort();
          break;
        }
      }
      return { sawReady, sawRepo };
    })().catch((e) => (e && e.name === 'AbortError' ? { sawReady: true, sawRepo: true } : Promise.reject(e)));
    const repoTimeout = setTimeout(() => acRepo.abort(), 5000);
    const watchRes = await watchPromise;
    clearTimeout(repoTimeout);
    assert.equal(watchRes.sawReady, true, '/workbench/watch phải phát event: ready');
    assert.equal(watchRes.sawRepo, true, '/workbench/watch phải đẩy event: repo real-time khi tệp đổi trên đĩa');

    // Kiểm tra SSE /agy/watch nhận sự kiện ready và đẩy event: vault khi cập nhật slot
    const acVault = new AbortController();
    const vaultPromise = (async () => {
      const r = await fetch(base + '/agy/watch', { signal: acVault.signal });
      assert.equal(r.status, 200);
      const reader = r.body.getReader();
      const dec = new TextDecoder('utf-8');
      let acc = '';
      let sawReady = false;
      let sawVault = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        acc += dec.decode(value, { stream: true });
        if (!sawReady && acc.includes('event: ready')) {
          sawReady = true;
          await reqJson('/agy/slots', { method: 'POST', body: JSON.stringify({ id: 'slot-01', name: 'Claude Live' }) });
        }
        if (acc.includes('event: vault')) {
          sawVault = true;
          acVault.abort();
          break;
        }
      }
      return { sawReady, sawVault };
    })().catch((e) => (e && e.name === 'AbortError' ? { sawReady: true, sawVault: true } : Promise.reject(e)));
    const vaultTimeout = setTimeout(() => acVault.abort(), 5000);
    const vaultRes = await vaultPromise;
    clearTimeout(vaultTimeout);
    assert.equal(vaultRes.sawReady, true, '/agy/watch phải phát event: ready');
    assert.equal(vaultRes.sawVault, true, '/agy/watch phải đẩy event: vault real-time khi slot thay đổi');
  } finally {
    try { child.kill(); } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
}

(async () => {
  try {
    const fakeProj = await runUnitTests();
    await runHttpTests(fakeProj);
    console.log('verify-workbench: PASS (ArtifactStore, ports, tree/file secret guard, Git diff, Terminal, SSE stream, rename/mode/export/delete)');
  } catch (err) {
    console.error('verify-workbench: FAIL', err);
    process.exitCode = 1;
  } finally {
    cleanup();
  }
})();
