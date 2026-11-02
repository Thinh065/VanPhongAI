'use strict';
// Native actions live with the office tools. Never accept a command, executable or script from HTTP.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (s, status = 400) => Object.assign(Error(s), { status });
const literal = s => "'" + String(s).replace(/'/g, "''") + "'";
function programs(env = process.env) {
  const claude = path.join(env.APPDATA || '', 'npm', 'claude.ps1');
  const local = path.join(env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps', 'wt.exe');
  // App hosts can redirect LOCALAPPDATA. Windows' execution aliases remain under the user's real profile.
  let terminal = fs.existsSync(local) ? local : path.join(env.USERPROFILE || os.homedir(), 'AppData', 'Local', 'Microsoft', 'WindowsApps', 'wt.exe');
  let terminalAvailable = fs.existsSync(terminal);
  if (!terminalAvailable && process.platform === 'win32') {
    // Windows execution aliases can be runnable while fs.stat/exists report false.
    const found = spawnSync('where.exe', ['wt.exe'], { env, encoding: 'utf8', windowsHide: true, timeout: 3000 });
    const first = String(found.stdout || '').trim().split(/\r?\n/)[0];
    if (found.status === 0 && path.isAbsolute(first) && /(?:^|[\\/])wt\.exe$/i.test(first)) { terminal = first; terminalAvailable = true; }
  }
  return { claude, terminal, available: process.platform === 'win32' && fs.existsSync(claude) && terminalAvailable };
}
function sessionScript(project, session, claude = programs().claude) {
  if (!UUID.test(session.sessionId || '') || !['codex', 'claude'].includes(session.platform)) throw fail('Mã phiên không hợp lệ.');
  if (session.platform === 'codex') return "Start-Process -FilePath " + literal('codex://threads/' + session.sessionId);
  return "Set-Location -LiteralPath " + literal(project.path) + "\n& " + literal(claude) + ' --resume ' + literal(session.sessionId);
}
function harnessPrompt(project, goal, root, branch, accounts) {
  const cli = path.join(root, 'tools', 'harness.cjs');
  const plans = path.join(root, 'workspaces', 'harness', 'plans');
  return [
    'Bạn là kỹ sư trưởng Claude điều phối harness hiện có của Văn phòng AI. Người dùng giao việc sau:', goal,
    '', 'Dự án: ' + project.path, 'Nhánh gốc hiện tại: ' + branch,
    'Đọc AGENTS.md/CLAUDE.md của dự án và tuân thủ trước khi làm. Không tự commit/cất/xóa thay đổi có sẵn.',
    'Đọc mã harness tại ' + path.join(root, 'lib', 'harness.js') + ' và CLI ' + cli + ' để dùng đúng hợp đồng. Không tạo một harness khác.',
    'Tài khoản Codex có thể dùng (chỉ đường dẫn đăng nhập, không đọc auth.json): ' + JSON.stringify(accounts),
    'Lập kế hoạch JSON vào ' + plans + ' với project, goal, base đúng nhánh trên, accounts và tasks. Mỗi task có id,title,prompt,owns,account,model,effort,dependsOn. Dùng model gpt-6.1-sol / high trừ khi người dùng chọn khác.',
    'Chọn checks là các đối số Node phù hợp dự án theo hợp đồng hiện có; nếu dự án cần bộ chạy khác mà harness chưa hỗ trợ thì báo rõ, không báo kiểm tra đạt giả.',
    'Tách phạm vi file không chồng lấn; công việc phụ thuộc phải có dependsOn. Không cài gói, không truy cập dịch vụ hay gửi dữ liệu ngoài phạm vi công việc.',
    'Giải thích kế hoạch trước khi gọi start/run. Dùng node ' + JSON.stringify(cli) + ' start <plan.json>, run <run-id>, report <run-id>.',
    'Codex làm trong git worktree riêng. Bạn đọc báo cáo, diff và bằng chứng kiểm tra; khi cần dùng rework kèm file nhận xét, tối đa số lượt harness cho phép. Không suy từ test xanh thành đã duyệt mã.',
    'Sau khi xong, báo các file đổi, kết quả kiểm tra thật, rủi ro và mã lượt. DỪNG chờ chủ duyệt trước accept; không tự gộp vào nhánh gốc. Không cleanup trước khi chủ xem.',
    'Nếu cần quyền hoặc thiếu thông tin, hỏi người dùng tại phiên Claude này. Giữ cơ chế duyệt quyền chuẩn, không bỏ qua quyền.'
  ].join('\n');
}
class DesktopActions {
  constructor({ launch = spawn, git = spawnSync, env = process.env, root = path.resolve(__dirname, '..') } = {}) {
    this.launch = launch; this.git = git; this.env = env; this.root = root; this.requests = new Map(); this.last = new Map();
  }
  async start(project, input, script, interactive) {
    if (!/^[a-zA-Z0-9-]{12,80}$/.test(input.requestId || '')) throw fail('Thiếu mã yêu cầu mở phiên.');
    const signature = JSON.stringify([project.id, script, interactive]), key = input.requestId;
    if (this.requests.has(key)) { const old = this.requests.get(key); if (old.signature !== signature) throw fail('Mã yêu cầu đã được dùng cho thao tác khác.', 409); return old.promise; }
    if (Date.now() - (this.last.get(signature) || 0) < 5000) throw fail('Vừa mở phiên này. Hãy kiểm tra cửa sổ vừa mở.', 429);
    const p = programs(this.env);
    if (process.platform !== 'win32' || (interactive && !p.available)) throw fail('Cần Windows Terminal và Claude Code đã cài trên máy.', 503);
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const exe = interactive ? p.terminal : path.join(this.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
    // Terminal treats semicolons as its own separators, even without a shell. Only fixed arguments and base64 reach it.
    const args = interactive ? ['-w', 'new', 'new-tab', 'powershell.exe', '-NoProfile', '-NoExit', '-EncodedCommand', encoded] : ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded];
    const promise = new Promise((resolve, reject) => {
      const child = this.launch(exe, args, { shell: false, windowsHide: !interactive, stdio: 'ignore', env: this.env });
      const timer = setTimeout(() => { child.kill(); reject(fail('Chưa xác nhận được cửa sổ đã mở. Kiểm tra trước khi thử lại.', 504)); }, 10000);
      child.once('error', () => { clearTimeout(timer); reject(fail('Không mở được ứng dụng. Kiểm tra cài đặt trên máy.', 503)); });
      child.once('close', code => { clearTimeout(timer); code === 0 ? resolve({ ok: true, message: 'Đã gửi yêu cầu mở ứng dụng. Hãy kiểm tra cửa sổ trên máy.' }) : reject(fail('Ứng dụng chưa nhận yêu cầu mở.', 503)); });
    });
    this.last.set(signature, Date.now()); this.requests.set(key, { signature, promise });
    if (this.requests.size > 200) this.requests.delete(this.requests.keys().next().value);
    return promise;
  }
  openSession(project, session, input) { return this.start(project, input, sessionScript(project, session, programs(this.env).claude), session.platform === 'claude'); }
  startHarness(project, input, profiles = []) {
    if (input.confirm !== true || typeof input.goal !== 'string' || input.goal.trim().length < 10 || input.goal.length > 2000) throw fail('Nhập yêu cầu 10–2.000 ký tự và xác nhận mở Claude.');
    const git = args => this.git('git', args, { cwd: project.path, encoding: 'utf8', windowsHide: true, timeout: 5000 });
    const status = git(['status', '--porcelain']);
    if (status.status !== 0) throw fail('Folder này cần là kho Git để dùng harness.');
    if (status.stdout.trim()) throw fail('Dự án có thay đổi chưa commit. Hãy xử lý các thay đổi trước khi chạy harness.', 409);
    const branch = git(['symbolic-ref', '--short', 'HEAD']);
    if (branch.status !== 0) throw fail('Hãy chọn một nhánh Git trước khi dùng harness.', 409);
    const accounts = { chinh: null };
    for (const p of profiles) if (p.provider === 'codex-cli' && p.home) accounts[p.id] = p.home;
    const prompt = harnessPrompt(project, input.goal.trim(), this.root, branch.stdout.trim(), accounts);
    const script = 'Set-Location -LiteralPath ' + literal(project.path) + '\n& ' + literal(programs(this.env).claude) + ' ' + literal(prompt);
    return this.start(project, input, script, true);
  }
}
module.exports = { DesktopActions, sessionScript, harnessPrompt, literal, programs };
