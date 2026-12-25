'use strict';
// Kiểm thử hệ giao diện mới (Folvra Vellum × React Bits Pro × Mèo Cà Vạt):
// - Kiểm tra tĩnh: 6 trang + CSS/JS sạch 100% (không innerHTML/eval/tài nguyên ngoài, có prefers-reduced-motion, các trang cũ đã xóa hẳn).
// - Kiểm thử HTTP: phục vụ đúng MIME, điều hướng / trước và sau khi chọn dự án, chuyển hướng đường dẫn cũ, chặn Origin lạ 403.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { fork } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');

fs.mkdirSync(path.join(ROOT, 'work'), { recursive: true });
const scratch = fs.mkdtempSync(path.join(ROOT, 'work/home-v2-proof-'));

function staticChecks() {
  const htmlFiles = ['index.html', 'chi-huy.html', 'hoi-dong.html', 'taikhoan.html', 'phien-moi.html', 'phien.html'];
  const jsFiles = ['i18n.js', 'markdown-view.js', 'browser-pane.js', 'sidebar-hub.js', 'ui-shell.js', 'stage-3d.js', 'index.js', 'hoi-dong.js', 'chi-huy.js', 'ngan-ha.js', 'taikhoan.js', 'phien-moi.js', 'phien.js', 'session-attention.js'];
  const css = read('design-system.css');

  // 1. Các trang cũ (kể cả projects.html đã gộp vào khung chat) đã được xóa hoàn toàn khỏi public/
  const removedLegacy = [
    'glass.css', 'workspace-ui.js', 'home.html', 'home.js', 'home.css',
    'agent.html', 'agent.js', 'agent.css', 'environment.html', 'environment.js', 'environment.css',
    'congviec.html', 'hopthu.html', 'noiquy.html', 'board.html', '2d.html', 'harness.html', 'attention.html',
    'projects.html', 'projects.js',
  ];
  for (const old of removedLegacy) {
    assert.equal(fs.existsSync(path.join(PUB, old)), false, 'tệp giao diện cũ phải được xóa: ' + old);
  }

  // 2. Mọi trang mới nạp design-system.css & ui-shell.js, không gọi tài nguyên ngoài
  for (const f of htmlFiles) {
    const html = read(f);
    assert.ok(html.includes('/design-system.css'), f + ' phải nạp /design-system.css');
    assert.ok(html.includes('/ui-shell.js'), f + ' phải nạp /ui-shell.js');
    assert.ok(!/https?:\/\/(?!localhost|127\.0\.0\.1|www\.w3\.org)/.test(html), f + ' không gọi địa chỉ ngoài');
    assert.ok(!/@import|@font-face|fonts\.googleapis/.test(html), f + ' không tải font ngoài');
  }

  // 3. Toàn bộ JS chỉ dùng createElement/textContent, cấm innerHTML/eval
  for (const f of jsFiles) {
    const js = read(f);
    for (const bad of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function']) {
      assert.ok(!js.includes(bad), f + ' không được dùng ' + bad);
    }
    assert.ok(!/https?:\/\/(?!localhost|127\.0\.0\.1)/.test(js), f + ' không chứa URL ngoài');
  }

  // 4. Hệ token màu Folvra Vellum, Studio Dark & hỗ trợ giảm chuyển động
  assert.match(css, /html\[data-world="folvra"\]/);
  assert.match(css, /html\[data-world="claude-dark"\]/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.ok(!/@import|url\(\s*['"]?https?:/.test(css), 'design-system.css không nạp tài nguyên ngoài');

  // 5. Linh vật Mèo Cà Vạt có mặt trên trang Tạo phiên mới và Phiên chat; không còn đường dẫn /projects.html
  assert.match(read('phien-moi.html'), /data-tie-cat="perched"/);
  assert.match(read('phien.html'), /data-tie-cat="mini"/);
  for (const f of htmlFiles) {
    assert.ok(!read(f).includes('/projects.html'), f + ' không còn liên kết tới /projects.html');
  }

  console.log('PASS static: 5 trang mới nạp design-system.css, 0 innerHTML/eval/URL ngoài, projects.html và trang cũ đã xóa sạch, có Mèo Cà Vạt & prefers-reduced-motion.');
}

async function httpChecks() {
  const dir = path.join(scratch, 'live');
  const proj = path.join(dir, 'du-an-gia');
  const emptyHome = path.join(dir, 'home');
  fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
  fs.mkdirSync(emptyHome, { recursive: true });
  fs.writeFileSync(path.join(proj, 'README.md'), '# Dự án giả\n');

  const probe = net.createServer();
  await new Promise((r, j) => probe.once('error', j).listen(0, '127.0.0.1', r));
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));

  const cfg = path.join(dir, 'config.json');
  fs.writeFileSync(cfg, JSON.stringify({
    port,
    dataDir: path.join(dir, 'data'),
    ownerName: 'Fixture',
    modelProfiles: [{ id: 'codex-test', label: 'Codex thử', provider: 'codex-cli', model: 'm', effort: 'low' }],
  }));

  const env = {
    VP_LIVE_QUOTA: '0',
    VP_NO_BROWSER: '1',
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    USERPROFILE: emptyHome,
    HOME: emptyHome,
    APPDATA: path.join(dir, 'appdata'),
    LOCALAPPDATA: path.join(dir, 'local'),
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    VP_CONFIG_FILE: cfg,
    PORT: String(port),
  };

  let output = '';
  const child = fork(path.join(ROOT, 'server.js'), [], { env, execArgv: [], windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  child.stdout.on('data', (c) => { output = (output + c).slice(-3000); });
  child.stderr.on('data', (c) => { output = (output + c).slice(-3000); });

  const base = 'http://127.0.0.1:' + port;
  const get = (route, headers = {}) => fetch(base + route, { headers, redirect: 'manual', signal: AbortSignal.timeout(10000) });

  try {
    for (let i = 0; i < 60; i++) {
      try { if ((await get('/workspace/status')).status === 200) break; } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }

    const routes = [
      ['/index.html', /text\/html/],
      ['/hoi-dong.html', /text\/html/],
      ['/chi-huy.html', /text\/html/],
      ['/chi-huy.css', /text\/css/],
      ['/chi-huy.js', /javascript/],
      ['/ngan-ha.js', /javascript/],
      ['/taikhoan.html', /text\/html/],
      ['/phien-moi.html', /text\/html/],
      ['/phien.html', /text\/html/],
      ['/design-system.css', /text\/css/],
      ['/i18n.js', /javascript/],
      ['/markdown-view.js', /javascript/],
      ['/browser-pane.js', /javascript/],
      ['/sidebar-hub.js', /javascript/],
      ['/ui-shell.js', /javascript/],
      ['/stage-3d.js', /javascript/],
      ['/vendor/three/build/three.module.js', /javascript/],
    ];
    for (const [route, type] of routes) {
      const r = await get(route);
      assert.equal(r.status, 200, route);
      assert.match(r.headers.get('content-type'), type, route);
      await r.arrayBuffer();
    }

    // Chuyển hướng đường dẫn cũ (bao gồm /projects.html -> /phien.html) sang trang mới tương ứng
    const legacyHome = await get('/home.html');
    assert.equal(legacyHome.status, 302);
    assert.equal(legacyHome.headers.get('location'), '/index.html');
    const legacyHarness = await get('/harness.html');
    assert.equal(legacyHarness.status, 302);
    assert.equal(legacyHarness.headers.get('location'), '/hoi-dong.html');
    const legacyProjects = await get('/projects.html');
    assert.equal(legacyProjects.status, 302);
    assert.equal(legacyProjects.headers.get('location'), '/phien.html');

    // Khi chưa chọn dự án: / dẫn thẳng tới /phien.html (đã tích hợp chọn thư mục kiểu Claude)
    const before = await get('/', { Accept: 'text/html' });
    assert.equal(before.status, 302);
    assert.equal(before.headers.get('location'), '/phien.html');

    // Kích hoạt dự án giả -> / dẫn tới /index.html (Sa bàn 3D)
    const act = await fetch(base + '/workspace/activate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: proj }),
    });
    assert.equal(act.status, 200);

    const after = await get('/', { Accept: 'text/html' });
    assert.equal(after.status, 302);
    assert.equal(after.headers.get('location'), '/phien.html');

    for (const apiRoute of ['/workspace/status', '/agy/slots', '/council/state', '/chat-sessions/list', '/accounts/usage', '/state']) {
      const r = await get(apiRoute);
      assert.equal(r.status, 200, apiRoute);
      assert.match(r.headers.get('content-type'), /application\/json/, apiRoute);
      JSON.parse(await r.text());
    }

    assert.equal((await get('/index.html', { Origin: 'https://ngoai.invalid' })).status, 403, 'Origin lạ phải bị chặn 403');
    assert.equal((await get('/vendor/..%5cserver.js')).status, 403, 'Chặn leo thư mục Windows backslash qua /vendor/');
    const normTraversal = await get('/vendor/../server.js');
    assert.equal(normTraversal.status, 404, 'Đường dẫn chuẩn hóa ra ngoài public không được trả mã nguồn');
    console.log('PASS http: 6 trang + Three.js cục bộ phục vụ 200, điều hướng chuẩn, 6 API JSON sống, chặn Origin lạ.');
  } catch (err) {
    console.error(output);
    throw err;
  } finally {
    const ended = new Promise((r) => child.once('exit', r));
    child.kill();
    await ended;
  }
}

(async () => {
  try {
    staticChecks();
    await httpChecks();
    console.log('PASS verify-home');
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
