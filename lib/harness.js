'use strict';
// Harness: Claude plans, Codex workers implement each task in an isolated git worktree, the harness checks and reports.
// Nothing reaches the project's base branch until accept() is called after review.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh']);
const RUN_ID = /^(?:run-[0-9a-f]{12}|[a-z0-9][a-z0-9-]{1,50})$/;
// "Video Studio 1.json" → "video-studio-1"; Vietnamese marks are dropped so names stay valid git branch parts.
const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const LIMITS = Object.freeze({ tasks: 12, promptChars: 12000, taskMinutes: 25, checkMinutes: 5, reworks: 2, output: 4000000 });

// Commits are made under the repository's own git identity (the owner's), so history names the person, not the tool.
// Only a repository with no identity configured at all falls back to a placeholder.
const identity = new Map();
function identityFlags(cwd) {
  if (!identity.has(cwd)) {
    const name = spawnSync('git', ['config', 'user.name'], { cwd, encoding: 'utf8', windowsHide: true }).stdout.trim();
    const email = spawnSync('git', ['config', 'user.email'], { cwd, encoding: 'utf8', windowsHide: true }).stdout.trim();
    identity.set(cwd, name && email ? [] : ['-c', 'user.name=' + (name || 'harness'), '-c', 'user.email=' + (email || 'harness@localhost')]);
  }
  return identity.get(cwd);
}
function git(cwd, args, { allowFail = false } = {}) {
  const r = spawnSync('git', ['-c', 'core.autocrlf=false', ...identityFlags(cwd), ...args], { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0 && !allowFail) throw fail('git ' + args.join(' ') + ' thất bại: ' + (r.stderr || r.stdout || '').trim().slice(0, 400), 500);
  return r;
}
// Minimal glob: ** spans folders, * stays inside one folder. Paths use forward slashes.
function globRegex(glob) {
  const body = glob.split('/').map(part => part === '**' ? '(?:.*/)?' : part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]') + '/').join('').replace(/(?:\(\?:\.\*\/\)\?)$/, '.*').replace(/\/$/, '');
  return new RegExp('^' + body + '$');
}
const owned = (file, globs) => globs.some(g => globRegex(g).test(file));

function loadPlan(file) {
  let plan; try { plan = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch (e) { throw fail('Không đọc được kế hoạch: ' + e.message); }
  if (!plan || typeof plan.project !== 'string' || !path.isAbsolute(plan.project)) throw fail('Kế hoạch cần "project" là đường dẫn tuyệt đối.');
  if (typeof plan.goal !== 'string' || !plan.goal.trim()) throw fail('Kế hoạch cần "goal".');
  plan.base = plan.base || 'main';
  if (plan.name !== undefined) { plan.name = slug(plan.name); if (!plan.name || plan.name === 'plans') throw fail('Tên kế hoạch không hợp lệ.'); }
  if (!/^[A-Za-z0-9._/-]{1,60}$/.test(plan.base)) throw fail('Nhánh gốc không hợp lệ.');
  plan.accounts = plan.accounts || { chinh: null };
  for (const [name, home] of Object.entries(plan.accounts)) {
    if (!ID.test(name)) throw fail('Tên tài khoản không hợp lệ: ' + name);
    if (home !== null && (typeof home !== 'string' || !path.isAbsolute(home))) throw fail('Thư mục đăng nhập của ' + name + ' phải là đường dẫn tuyệt đối hoặc null (mặc định).');
  }
  plan.checks = plan.checks || [['--test']];
  if (!Array.isArray(plan.checks) || !plan.checks.every(c => Array.isArray(c) && c.every(a => typeof a === 'string' && a.length < 200))) throw fail('"checks" là danh sách đối số cho node, ví dụ [["--test"]].');
  if (!Array.isArray(plan.tasks) || !plan.tasks.length || plan.tasks.length > LIMITS.tasks) throw fail('Kế hoạch cần 1–' + LIMITS.tasks + ' đầu việc.');
  const ids = new Set();
  for (const t of plan.tasks) {
    if (!t || !ID.test(t.id || '') || ids.has(t.id)) throw fail('Mã đầu việc không hợp lệ hoặc trùng: ' + (t && t.id));
    ids.add(t.id);
    if (typeof t.prompt !== 'string' || t.prompt.length < 20 || t.prompt.length > LIMITS.promptChars) throw fail('Lời giao việc của ' + t.id + ' cần 20–' + LIMITS.promptChars + ' ký tự.');
    if (!Object.hasOwn(plan.accounts, t.account || '')) throw fail('Đầu việc ' + t.id + ' dùng tài khoản chưa khai báo.');
    if (typeof t.model !== 'string' || !/^[A-Za-z0-9._-]{1,60}$/.test(t.model)) throw fail('Model của ' + t.id + ' không hợp lệ.');
    if (!EFFORTS.has(t.effort)) throw fail('Effort của ' + t.id + ' phải là low/medium/high/xhigh.');
    if (!Array.isArray(t.owns) || !t.owns.length || !t.owns.every(g => typeof g === 'string' && g && !g.startsWith('/') && !g.includes('..') && !g.includes('\\'))) throw fail('Đầu việc ' + t.id + ' cần "owns": các mẫu file tương đối được phép sửa.');
    t.dependsOn = t.dependsOn || [];
  }
  for (const t of plan.tasks) for (const d of t.dependsOn) if (!ids.has(d) || d === t.id) throw fail('Phụ thuộc không hợp lệ: ' + t.id + ' → ' + d);
  // Tasks in the same wave must not own overlapping paths, or their branches would conflict.
  waves(plan.tasks).forEach(wave => {
    for (let i = 0; i < wave.length; i++) for (let j = i + 1; j < wave.length; j++) {
      const a = wave[i], b = wave[j], clash = a.owns.find(g => b.owns.includes(g) || b.owns.some(h => globRegex(h).test(g) || globRegex(g).test(h)));
      if (clash) throw fail('Hai việc chạy song song ' + a.id + ' và ' + b.id + ' cùng sở hữu "' + clash + '". Tách file hoặc thêm dependsOn.');
    }
  });
  return plan;
}
function waves(tasks) {
  const done = new Set(), out = [];
  let left = tasks.slice();
  while (left.length) {
    const ready = left.filter(t => t.dependsOn.every(d => done.has(d)));
    if (!ready.length) throw fail('Kế hoạch có vòng phụ thuộc.');
    out.push(ready); ready.forEach(t => done.add(t.id)); left = left.filter(t => !ready.includes(t));
  }
  return out;
}

function workerPrompt(plan, task, feedback) {
  return [
    'Bạn là thợ Codex trong một harness nhiều agent. Kỹ sư trưởng (Claude) đã lập kế hoạch; bạn làm ĐÚNG MỘT đầu việc dưới đây.',
    'Thư mục hiện tại là bản sao riêng của dự án (git worktree). Đọc AGENTS.md trước và tuân thủ nó.',
    'Mục tiêu chung của dự án: ' + plan.goal,
    '',
    '## Đầu việc: ' + task.id + (task.title ? ' — ' + task.title : ''),
    task.prompt,
    '',
    '## Phạm vi file được phép tạo/sửa',
    task.owns.map(g => '- ' + g).join('\n'),
    'Không sửa, xóa hay đổi tên file nào ngoài danh sách trên, kể cả để "tiện tay". Nếu thật sự cần, dừng và giải thích trong báo cáo.',
    '',
    '## Kiểm tra',
    'Chạy `npm test` (tức `node --test`) trước khi kết thúc và sửa tới khi đạt. Không có mạng; không cài gói.',
    feedback ? '\n## Nhận xét từ lượt duyệt trước — sửa đúng các điểm này\n' + feedback : '',
    '',
    '## Báo cáo cuối lượt (tiếng Việt, ngắn)',
    'Đã làm gì; file đã tạo/sửa; lệnh test đã chạy và kết quả thật; điều chưa làm được hoặc giả định đã đặt.',
  ].join('\n');
}

function codexArgs(cwd, task) {
  return ['exec', '--ignore-user-config', '--ignore-rules', '--ephemeral', '--sandbox', 'workspace-write', '--json', '--color', 'never', '--skip-git-repo-check', '-C', cwd,
    '-m', task.model, '-c', 'model_reasoning_effort="' + task.effort + '"', '-c', 'approval_policy="never"', '-c', 'web_search="disabled"',
    '-c', 'windows.sandbox="elevated"', '-c', 'sandbox_workspace_write.network_access=false',
    '--disable', 'multi_agent', '--disable', 'hooks', '--disable', 'skill_mcp_dependency_install', '-'];
}
function codexEnv(home, env = process.env) {
  const allowed = ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'COMSPEC', 'PATHEXT', 'HOMEDRIVE', 'HOMEPATH'];
  const out = Object.fromEntries(allowed.filter(k => env[k]).map(k => [k, env[k]]));
  if (home) out.CODEX_HOME = home;
  return out;
}

// Runs one Codex worker and resolves with its events summary. `launch` is injectable for tests.
function runWorker({ binary, launch = spawn, cwd, task, prompt, home, logFile, timeoutMs }) {
  return new Promise(resolve => {
    const child = launch(binary, codexArgs(cwd, task), { cwd, env: codexEnv(home), windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
    const log = fs.createWriteStream(logFile, { flags: 'a' });
    const out = { status: 'running', finalMessage: '', usage: null, commands: [], fileChanges: 0, errors: [], received: 0 };
    let pending = '', stderr = '', done = false;
    const finish = status => { if (done) return; done = true; clearTimeout(timer); out.status = status; log.end(); resolve(out); };
    const timer = setTimeout(() => { out.errors.push('Quá ' + Math.round(timeoutMs / 60000) + ' phút; đã dừng.'); kill(); finish('timed_out'); }, timeoutMs);
    const kill = () => { if (!child.pid) return; if (process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); else child.kill('SIGTERM'); };
    child.on('error', e => { out.errors.push('Không chạy được Codex: ' + e.message); finish('failed'); });
    child.stdin.on('error', () => {});
    child.stderr.on('data', c => { stderr = (stderr + c).slice(-4000); });
    child.stdout.on('data', chunk => {
      if (done) return; // a stopped worker can still flush output; the log is already closed
      log.write(chunk); out.received += chunk.length;
      if (out.received > LIMITS.output) { out.errors.push('Đầu ra quá lớn; đã dừng.'); kill(); return finish('failed'); }
      pending += chunk.toString('utf8'); let nl;
      while ((nl = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, nl); pending = pending.slice(nl + 1);
        let e; try { e = JSON.parse(line); } catch { continue; }
        const it = e.item || {};
        if (e.type === 'item.completed' && it.type === 'agent_message') out.finalMessage = String(it.text || '').slice(0, 8000);
        if (e.type === 'item.completed' && it.type === 'command_execution') out.commands.push({ command: String(it.command || '').slice(0, 300), exit: it.exit_code ?? null });
        if (e.type === 'item.completed' && it.type === 'file_change') out.fileChanges++;
        if (['mcp_tool_call', 'web_search', 'collab_tool_call'].includes(it.type)) { out.errors.push('Thợ gọi công cụ không cho phép: ' + it.type); kill(); return finish('failed'); }
        if (e.type === 'turn.completed') out.usage = e.usage || null;
        if (e.type === 'turn.failed' || e.type === 'error') out.errors.push(String(e.message || e.error?.message || 'Codex báo lỗi.').slice(0, 400));
      }
    });
    child.on('close', code => {
      if (code !== 0 && stderr.trim()) out.errors.push(stderr.trim().split('\n').slice(-3).join(' ').slice(0, 400));
      finish(code === 0 && out.finalMessage ? 'completed' : 'failed');
    });
    child.stdin.end(prompt);
  });
}

function runChecks(cwd, checks, minutes) {
  return checks.map(args => {
    const r = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', windowsHide: true, timeout: minutes * 60000, maxBuffer: 16 * 1024 * 1024, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP } });
    const output = ((r.stdout || '') + (r.stderr || '')).trim();
    const tally = k => { const m = output.match(new RegExp('^# ' + k + ' (\\d+)', 'm')); return m ? Number(m[1]) : null; };
    return { command: 'node ' + args.join(' '), exit: r.status, timedOut: !!r.error && r.error.code === 'ETIMEDOUT', pass: tally('pass'), fail: tally('fail'), tail: output.slice(-1500) };
  });
}

class Harness {
  constructor({ store, binary, launch, now = () => new Date() } = {}) { this.store = store; this.binary = binary; this.launch = launch; this.now = now; }
  // Run ids are readable names ("video-studio-1"); old random ids ("run-<hex>") still load. "plans" is the folder of plan files.
  runDir(runId) { if (!RUN_ID.test(runId || '') || runId === 'plans') throw fail('Tên lượt không hợp lệ.'); return path.join(this.store, runId); }
  save(state) { const f = path.join(this.runDir(state.id), 'state.json'); fs.writeFileSync(f + '.tmp', JSON.stringify(state, null, 2)); fs.renameSync(f + '.tmp', f); }
  load(nameOrId) {
    const read = id => JSON.parse(fs.readFileSync(path.join(this.runDir(id), 'state.json'), 'utf8'));
    try { return read(nameOrId); } catch {}
    // An older run can also be found by the name it was given later (state.name).
    for (const dir of fs.existsSync(this.store) ? fs.readdirSync(this.store) : []) {
      if (dir === 'plans' || !RUN_ID.test(dir)) continue;
      try { const s = read(dir); if (s.name === nameOrId) return s; } catch {}
    }
    throw fail('Không tìm thấy lượt ' + nameOrId, 404);
  }
  freeName(base) { let name = base, n = 2; while (fs.existsSync(path.join(this.store, name))) name = base.replace(/-\d+$/, '') + '-' + n++; return name; }

  start(planFile) {
    const plan = loadPlan(planFile);
    if (git(plan.project, ['rev-parse', '--is-inside-work-tree'], { allowFail: true }).stdout.trim() !== 'true') throw fail('Dự án chưa là kho git.');
    if (git(plan.project, ['status', '--porcelain']).stdout.trim()) throw fail('Dự án đang có thay đổi chưa commit; commit hoặc cất đi trước khi chạy harness.');
    for (const [name, home] of Object.entries(plan.accounts)) if (home && !fs.existsSync(path.join(home, 'auth.json'))) throw fail('Tài khoản ' + name + ' chưa đăng nhập Codex (thiếu ' + path.join(home, 'auth.json') + ').');
    const id = this.freeName(plan.name || slug(path.basename(planFile, '.json')) || 'luot'), base = git(plan.project, ['rev-parse', plan.base]).stdout.trim();
    fs.mkdirSync(this.runDir(id), { recursive: true });
    const integrate = 'harness/' + id + '/tich-hop';
    git(plan.project, ['branch', integrate, base]);
    const state = { id, name: id, createdAt: this.now().toISOString(), plan, base, baseBranch: plan.base, integrate, status: 'ready', tasks: Object.fromEntries(plan.tasks.map(t => [t.id, { status: 'pending', attempts: [] }])) };
    this.save(state);
    return state;
  }

  worktree(state, taskId) {
    const dir = path.join(state.plan.project, '.harness', 'worktrees', state.id, taskId), branch = 'harness/' + state.id + '/' + taskId;
    if (!fs.existsSync(dir)) git(state.plan.project, ['worktree', 'add', '-q', '-b', branch, dir, state.integrate]);
    return { dir, branch };
  }

  async runTask(state, task, feedback) {
    const { dir, branch } = this.worktree(state, task.id), entry = state.tasks[task.id], n = entry.attempts.length + 1;
    if (feedback && n > LIMITS.reworks + 1) throw fail('Đầu việc ' + task.id + ' đã làm lại ' + LIMITS.reworks + ' lần; cần người quyết.', 409);
    const logFile = path.join(this.runDir(state.id), task.id + '-' + n + '.jsonl');
    entry.status = 'running'; this.save(state);
    const before = git(dir, ['rev-parse', 'HEAD']).stdout.trim();
    const worker = await runWorker({ binary: this.binary, launch: this.launch, cwd: dir, task, prompt: workerPrompt(state.plan, task, feedback), home: state.plan.accounts[task.account], logFile, timeoutMs: (task.minutes || LIMITS.taskMinutes) * 60000 });
    git(dir, ['add', '-A']);
    const changed = git(dir, ['diff', '--cached', '--name-only', before]).stdout.trim().split('\n').filter(Boolean);
    const outside = changed.filter(f => !owned(f, task.owns));
    if (changed.length) git(dir, ['commit', '-q', '-m', 'harness ' + state.id + ': ' + task.id + ' (lượt ' + n + ')']);
    const checks = runChecks(dir, state.plan.checks, LIMITS.checkMinutes);
    const diff = git(dir, ['diff', state.integrate + '...HEAD']).stdout;
    fs.writeFileSync(path.join(this.runDir(state.id), task.id + '-' + n + '.diff'), diff);
    const ok = worker.status === 'completed' && changed.length > 0 && !outside.length && checks.every(c => c.exit === 0);
    entry.attempts.push({ n, feedback: feedback || null, startedFrom: before, worker: { ...worker, received: undefined }, changed, outside, checks, diffStat: git(dir, ['diff', '--stat', state.integrate + '...HEAD']).stdout.trim().split('\n').slice(-1)[0] || '', finishedAt: this.now().toISOString() });
    entry.status = ok ? 'checked' : 'needs_review'; entry.branch = branch;
    this.save(state);
    return entry;
  }

  // Runs pending tasks wave by wave; a wave's checked branches are merged into the integration branch before the next wave starts.
  // One lane per account: lanes run in parallel, tasks inside a lane run one after another (one Codex session per account at a time).
  async run(runId) {
    const state = this.load(runId); state.status = 'running'; this.save(state);
    for (const wave of waves(state.plan.tasks)) {
      const todo = wave.filter(t => ['pending', 'blocked'].includes(state.tasks[t.id].status));
      const ready = todo.filter(t => t.dependsOn.every(d => state.tasks[d].status === 'merged'));
      todo.filter(t => !ready.includes(t)).forEach(t => { state.tasks[t.id].status = 'blocked'; });
      const lanes = new Map(); for (const t of ready) { if (!lanes.has(t.account)) lanes.set(t.account, []); lanes.get(t.account).push(t); }
      await Promise.all([...lanes.values()].map(async lane => { for (const t of lane) await this.runTask(state, t); }));
      for (const t of ready) if (state.tasks[t.id].status === 'checked') this.merge(state, t.id);
    }
    state.status = Object.values(state.tasks).every(t => t.status === 'merged') ? 'awaiting_review' : 'needs_attention';
    this.save(state);
    return state;
  }

  merge(state, taskId) {
    const entry = state.tasks[taskId], wt = this.worktree(state, taskId);
    const tmp = path.join(state.plan.project, '.harness', 'worktrees', state.id, '_tich-hop');
    if (!fs.existsSync(tmp)) git(state.plan.project, ['worktree', 'add', '-q', tmp, state.integrate]);
    const r = git(tmp, ['merge', '--no-ff', '-q', '-m', 'harness ' + state.id + ': gộp ' + taskId, wt.branch], { allowFail: true });
    if (r.status !== 0) { git(tmp, ['merge', '--abort'], { allowFail: true }); entry.status = 'conflict'; entry.conflict = (r.stdout + r.stderr).trim().slice(0, 800); }
    else { entry.status = 'merged'; const checks = runChecks(tmp, state.plan.checks, LIMITS.checkMinutes); entry.integrationChecks = checks; if (!checks.every(c => c.exit === 0)) entry.status = 'integration_failed'; }
    this.save(state);
    return entry;
  }

  // Sends one task back with review notes; its worktree and branch continue from the previous attempt.
  async rework(runId, taskId, feedback) {
    const state = this.load(runId), task = state.plan.tasks.find(t => t.id === taskId);
    if (!task) throw fail('Không có đầu việc ' + taskId);
    if (typeof feedback !== 'string' || feedback.trim().length < 10) throw fail('Cần nhận xét cụ thể (≥ 10 ký tự).');
    const wasMerged = state.tasks[taskId].status === 'merged';
    const entry = await this.runTask(state, task, feedback.trim());
    if (entry.status === 'checked') this.merge(state, taskId);
    if (wasMerged && state.tasks[taskId].status !== 'merged') state.status = 'needs_attention';
    else if (Object.values(state.tasks).every(t => t.status === 'merged')) state.status = 'awaiting_review';
    this.save(state);
    return state;
  }

  // Re-runs the checks on a task's branch without calling the worker, after the reviewer fixed something outside the task
  // (a broken base, a shared test). The worker's own result (files, scope) is kept; only the checks are new.
  recheck(runId, taskId) {
    const state = this.load(runId), task = state.plan.tasks.find(t => t.id === taskId), entry = state.tasks[taskId];
    if (!task || !entry) throw fail('Không có đầu việc ' + taskId);
    const last = entry.attempts[entry.attempts.length - 1];
    // A conflict can come from the integration side (e.g. a reviewer's fix left it dirty); once that is cleared the same branch merges again.
    if (!last || !['needs_review', 'conflict'].includes(entry.status)) throw fail('Chỉ kiểm tra lại đầu việc đang chờ duyệt lại hoặc bị xung đột khi gộp.', 409);
    const { dir } = this.worktree(state, taskId);
    if (git(dir, ['status', '--porcelain']).stdout.trim()) throw fail('Nhánh của ' + taskId + ' có thay đổi chưa commit.', 409);
    const checks = runChecks(dir, state.plan.checks, LIMITS.checkMinutes);
    last.rechecks = [...(last.rechecks || []), { at: this.now().toISOString(), checks }];
    const ok = last.worker.status === 'completed' && last.changed.length > 0 && !last.outside.length && checks.every(c => c.exit === 0);
    if (ok) { last.checks = checks; entry.status = 'checked'; this.save(state); this.merge(state, taskId); }
    else this.save(state);
    if (state.tasks[taskId].status === 'merged' && Object.values(state.tasks).every(t => t.status === 'merged')) { state.status = 'awaiting_review'; this.save(state); }
    return state;
  }

  // Fast-forwards (or merges) the reviewed integration branch into the project's base branch.
  accept(runId) {
    const state = this.load(runId);
    if (state.status !== 'awaiting_review') throw fail('Chỉ nhận lượt ở trạng thái chờ duyệt (mọi đầu việc đã gộp và đạt kiểm tra).', 409);
    if (git(state.plan.project, ['status', '--porcelain']).stdout.trim()) throw fail('Dự án có thay đổi chưa commit; không gộp.', 409);
    const current = git(state.plan.project, ['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();
    if (current !== state.baseBranch) throw fail('Dự án đang ở nhánh ' + current + ', không phải ' + state.baseBranch + '.', 409);
    git(state.plan.project, ['merge', '--no-ff', '-q', '-m', 'harness ' + state.id + ': ' + state.plan.goal.slice(0, 60), state.integrate]);
    state.status = 'accepted'; state.acceptedAt = this.now().toISOString(); state.acceptedCommit = git(state.plan.project, ['rev-parse', 'HEAD']).stdout.trim();
    this.save(state);
    return state;
  }

  cleanup(runId) {
    const state = this.load(runId), root = path.join(state.plan.project, '.harness', 'worktrees', state.id);
    if (fs.existsSync(root)) for (const name of fs.readdirSync(root)) git(state.plan.project, ['worktree', 'remove', '--force', path.join(root, name)], { allowFail: true });
    git(state.plan.project, ['worktree', 'prune'], { allowFail: true });
    return state;
  }

  report(runId) {
    const s = this.load(runId), lines = ['# Lượt ' + (s.name || s.id) + (s.name && s.name !== s.id ? ' (' + s.id + ')' : '') + ' · ' + s.status, 'Mục tiêu: ' + s.plan.goal, 'Nhánh tích hợp: ' + s.integrate, ''];
    for (const t of s.plan.tasks) {
      const e = s.tasks[t.id], a = e.attempts[e.attempts.length - 1];
      lines.push('## ' + t.id + ' · ' + e.status + ' · ' + t.account + ' · ' + t.model + '/' + t.effort + ' · ' + e.attempts.length + ' lượt');
      if (!a) { lines.push('(chưa chạy)', ''); continue; }
      lines.push('Thợ: ' + a.worker.status + (a.worker.usage ? ' · token vào ' + a.worker.usage.input_tokens + ' / ra ' + a.worker.usage.output_tokens : '') + ' · ' + a.diffStat);
      lines.push('File: ' + (a.changed.join(', ') || '(không đổi gì)'));
      if (a.outside.length) lines.push('NGOÀI PHẠM VI: ' + a.outside.join(', '));
      for (const c of a.checks) lines.push('Kiểm tra `' + c.command + '`: exit ' + c.exit + (c.pass != null ? ' · pass ' + c.pass + ' / fail ' + c.fail : ''));
      for (const c of e.integrationChecks || []) lines.push('Sau khi gộp `' + c.command + '`: exit ' + c.exit + (c.pass != null ? ' · pass ' + c.pass + ' / fail ' + c.fail : ''));
      if (e.conflict) lines.push('XUNG ĐỘT khi gộp: ' + e.conflict);
      if (a.worker.errors.length) lines.push('Lỗi: ' + a.worker.errors.join(' | '));
      lines.push('Báo cáo của thợ:', a.worker.finalMessage || '(trống)', '');
    }
    return lines.join('\n');
  }
}
module.exports = { Harness, loadPlan, waves, owned, globRegex, workerPrompt, codexArgs, codexEnv, LIMITS };
