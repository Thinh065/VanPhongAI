'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { discoverPython } = require('./environment-checks');
const { projectDirectory } = require('./project-files');
const { recordCheck } = require('./check-history');
const TAGZIN = 'C:\\Code\\New folder\\tagzin';
const RUNNER = path.join(__dirname, 'backend-process.py');
const STATES = new Set(['running', 'cancelling', 'passed', 'blocked', 'failed', 'cancelled', 'timed_out', 'interrupted']);
const PHASES = new Set(['preflight', 'packages', 'configuration', 'starting', 'health', 'stopping']);
const ERRORS = {
  dependency_missing: 'Thiếu gói hoặc phiên bản không phù hợp; chưa chạy backend.',
  dependency_conflict: 'Các gói đã cài có xung đột; chưa chạy backend.',
  config_missing: 'Thiếu cấu hình Supabase; chưa chạy backend.',
  config_invalid: 'Cấu hình backend không hợp lệ; giá trị được giữ kín.',
  startup_failed: 'Backend chưa khởi động được trong thời gian cho phép.',
  health_failed: 'Đường /health chưa trả kết quả hợp lệ.',
  source_changed: 'Mã hoặc cấu hình đã thay đổi; hãy lập kế hoạch mới.',
  external_blocked: 'Lượt thử đã chặn thao tác ngoài phạm vi localhost.',
  internal_error: 'Không hoàn tất lượt kiểm chứng; không lưu đầu ra thô.'
};
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const digest = text => crypto.createHash('sha256').update(text).digest('hex');
function only(input, fields) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !fields.includes(k))) throw fail('Chỉ nhận thao tác kiểm chứng cố định, không nhận lệnh hoặc tham số tùy ý.');
}
function stamp(file) {
  const s = fs.lstatSync(file, { bigint: true });
  if (!s.isFile() || s.isSymbolicLink() || s.nlink !== 1n || s.size > 2n * 1024n * 1024n) throw fail('File trong kế hoạch không phải file thường hoặc quá lớn.');
  return digest(fs.readFileSync(file)) + ':' + s.ino + ':' + s.mtimeNs;
}
function manifest(folder) {
  const files = [];
  function add(relative, optional = false) {
    const file = path.join(folder, relative);
    if (optional && !fs.existsSync(file)) { files.push({ path: relative, stamp: null }); return; }
    files.push({ path: relative, stamp: stamp(file) });
  }
  function walk(relative) {
    const dir = path.join(folder, relative), st = fs.lstatSync(dir);
    if (!st.isDirectory() || st.isSymbolicLink() || !fs.realpathSync(dir).startsWith(folder + path.sep)) throw fail('Folder backend không hợp lệ.');
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name === '__pycache__') continue;
      const item = relative + '/' + entry.name;
      if (entry.isSymbolicLink()) throw fail('Không chạy backend qua liên kết.');
      if (entry.isDirectory()) walk(item);
      else if (entry.name.endsWith('.py')) add(item);
      if (files.length > 100) throw fail('Mã backend vượt phạm vi kiểm chứng hiện tại.');
    }
  }
  walk('app');
  for (const item of ['requirements.txt', 'requirements-lock.txt', '.venv/pyvenv.cfg']) add(item);
  add('.env', true);
  for (const part of ['.venv', '.venv/Lib', '.venv/Lib/site-packages']) {
    const dir = path.join(folder, part), st = fs.lstatSync(dir);
    if (!st.isDirectory() || st.isSymbolicLink() || !fs.realpathSync(dir).startsWith(folder + path.sep)) throw fail('Folder .venv không hợp lệ.');
  }
  return files;
}
function safeReport(raw, projectId) {
  if (!raw || !['passed', 'blocked', 'failed'].includes(raw.status) || !Array.isArray(raw.runtime) || raw.runtime.length > 32) throw fail('Kết quả không hợp lệ.');
  const allowed = new Set(['fastapi', 'uvicorn', 'httpx', 'pydantic-settings', 'PyJWT']);
  const runtime = raw.runtime.map(r => {
    if (!r || !allowed.has(r.name) || (r.version !== null && !/^[0-9][a-z0-9.+-]{0,40}$/i.test(r.version)) || typeof r.compatible !== 'boolean') throw fail('Kết quả gói không hợp lệ.');
    return { name: r.name, version: r.version, compatible: r.compatible };
  });
  const configuration = raw.configuration ? { valid: raw.configuration.valid === true, supabaseConfigured: raw.configuration.supabaseConfigured === true, goongConfigured: raw.configuration.goongConfigured === true } : null;
  const health = raw.health && Number.isInteger(raw.health.httpStatus) ? { httpStatus: raw.health.httpStatus, status: raw.health.status === 'ok' ? 'ok' : 'unknown', supabaseConfigured: raw.health.supabaseConfigured === true } : null;
  const report = { schemaVersion: 1, projectId, directory: 'Backend', status: raw.status, runtime, configuration, health,
    pipCheck: ['passed', 'failed'].includes(raw.pipCheck) ? raw.pipCheck : 'unknown',
    lockDifferences: Array.from({ length: Number.isInteger(raw.lockDifferenceCount) && raw.lockDifferenceCount >= 0 && raw.lockDifferenceCount <= 1000 ? raw.lockDifferenceCount : 1 }, () => ({})),
    sourceUnchanged: raw.sourceUnchanged === true, stopped: raw.stopped === true,
    externalRequests: Number.isInteger(raw.externalRequests) && raw.externalRequests >= 0 ? raw.externalRequests : 1,
    finishedAt: new Date().toISOString() };
  if (report.status === 'passed' && (runtime.length !== 5 || new Set(runtime.map(r => r.name)).size !== 5 || runtime.some(r => !r.compatible) || report.pipCheck !== 'passed' || !configuration?.valid || !configuration.supabaseConfigured || health?.httpStatus !== 200 || health.status !== 'ok' || !health.supabaseConfigured || !report.sourceUnchanged || !report.stopped || report.externalRequests !== 0)) throw fail('Không đủ bằng chứng để ghi nhận đạt.');
  return { report, error: ERRORS[raw.errorCode] || (raw.status === 'passed' ? null : ERRORS.internal_error) };
}
class BackendChecks {
  constructor(store, { launch = spawn, discover = discoverPython, projectPath = TAGZIN, timeoutMs = 45000 } = {}) {
    this.store = store; this.launch = launch; this.discover = discover; this.projectPath = path.resolve(projectPath); this.timeoutMs = timeoutMs; this.plans = new Map(); this.current = null;
  }
  supported(project) { return project?.mode === 'project' && path.resolve(project.path || '').toLowerCase() === this.projectPath.toLowerCase(); }
  directory(project) { if (!/^[a-f0-9]{24}$/.test(project?.id || '')) throw fail('Dự án không hợp lệ.'); return path.join(this.store, project.id, 'environment'); }
  save(project, name, value) { const dir = this.directory(project); fs.mkdirSync(dir, { recursive: true }); const file = path.join(dir, name); fs.writeFileSync(file + '.tmp', JSON.stringify(value, null, 2)); fs.renameSync(file + '.tmp', file); if (name === 'backend-run.json') recordCheck(this.store, 'backend', { ...value, directory: 'Backend' }); }
  latest(project) {
    if (!project || project.mode !== 'project') return null;
    try {
      const file = path.join(this.directory(project), 'backend-run.json'), stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 8192) return null;
      const run = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (run.projectId !== project.id || !STATES.has(run.status) || !/^backend-[a-f0-9-]{36}$/.test(run.id)) return null;
      if (['running', 'cancelling'].includes(run.status) && run.id !== this.current?.run.id) {
        run.status = 'interrupted'; run.error = 'Văn phòng đã gián đoạn; lượt thử không tự chạy lại.'; run.finishedAt = new Date().toISOString(); this.save(project, 'backend-run.json', run);
      }
      return run;
    } catch { return null; }
  }
  status(project) {
    const raw = this.current?.run.projectId === project?.id ? this.current?.run : this.latest(project);
    const run = raw ? { id: raw.id, projectId: raw.projectId, status: raw.status, phase: PHASES.has(raw.phase) ? raw.phase : 'preflight', createdAt: raw.createdAt, finishedAt: raw.finishedAt || null, stopped: raw.stopped === true,
      error: raw.errorCode ? ERRORS[raw.errorCode] || ERRORS.internal_error : ['interrupted', 'cancelled', 'timed_out'].includes(raw.status) ? { interrupted: 'Lượt thử bị gián đoạn và không tự chạy lại.', cancelled: 'Đã dừng lượt thử.', timed_out: 'Lượt thử quá thời gian nên đã dừng.' }[raw.status] : raw.status === 'failed' ? ERRORS.internal_error : null } : null;
    return { busy: !!this.current, supported: this.supported(project), run };
  }
  clearPlans() { this.plans.clear(); }
  plan(project, input, generation) {
    only(input, ['projectId', 'generation']);
    if (!this.supported(project)) throw fail('Hiện chỉ hỗ trợ kiểm chứng TAGZIN đã được duyệt.');
    if (input.projectId !== project.id || input.generation !== generation) throw fail('Dự án đã thay đổi.', 409);
    const folder = projectDirectory(project, 'Backend'), python = this.discover(folder.root);
    if (!python) throw fail('Chưa tìm thấy Python hệ thống phù hợp.');
    const files = manifest(folder.actual), signature = digest(JSON.stringify(files)), pythonStamp = stamp(python.executable), runnerStamp = stamp(RUNNER);
    const plan = { id: crypto.randomBytes(32).toString('hex'), projectId: project.id, generation, folder: folder.actual, files, signature, executable: python.executable, pythonStamp, runnerStamp, expiresAt: Date.now() + 300000 };
    for (const [id, old] of this.plans) if (old.expiresAt <= Date.now()) this.plans.delete(id);
    while (this.plans.size >= 10) this.plans.delete(this.plans.keys().next().value);
    this.plans.set(plan.id, plan);
    return { id: plan.id, projectId: project.id, directory: 'Backend', expiresAt: plan.expiresAt,
      command: { executable: python.executable, args: ['-I', '-B', '-S', RUNNER] },
      steps: ['Kiểm tra gói hiện có trong Backend/.venv, không cài đặt.', 'Nạp mã backend và cấu hình Backend/.env tại máy; không hiện giá trị khóa.', 'Khởi động một tiến trình trên 127.0.0.1 với cổng riêng, gọi GET /health.', 'Tự dừng khi xong, hết 45 giây hoặc đổi/rời dự án; chặn kết nối ngoài localhost.'],
      note: 'Lượt này thực thi mã TAGZIN bằng gói trong .venv. Không dùng phiên đăng nhập, không gọi cloud hoặc model, không sửa dự án. Cần duyệt kế hoạch mới nếu mã/cấu hình thay đổi.' };
  }
  start(project, input, generation) {
    only(input, ['projectId', 'generation', 'planId', 'requestId', 'confirm']);
    if (!this.supported(project) || input.projectId !== project.id || input.generation !== generation) throw fail('Dự án đã thay đổi.', 409);
    if (input.confirm !== true || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.requestId || '')) throw fail('Cần duyệt kế hoạch và mã yêu cầu hợp lệ.');
    const receipt = digest(String(input.planId)), previous = this.latest(project);
    if (previous?.requestId === input.requestId) { if (previous.planReceipt !== receipt) throw fail('Mã yêu cầu đã dùng cho kế hoạch khác.', 409); return this.status(project).run; }
    if (this.current) throw fail('Đang có lượt kiểm chứng backend.', 409);
    const plan = this.plans.get(input.planId);
    if (!plan || plan.projectId !== project.id || plan.generation !== generation || plan.expiresAt <= Date.now()) throw fail('Kế hoạch hết hạn hoặc không thuộc dự án; hãy xem lại.', 409);
    const folder = projectDirectory(project, 'Backend');
    if (folder.actual !== plan.folder || digest(JSON.stringify(manifest(folder.actual))) !== plan.signature || stamp(plan.executable) !== plan.pythonStamp || stamp(RUNNER) !== plan.runnerStamp) throw fail(ERRORS.source_changed, 409);
    const run = { id: 'backend-' + input.requestId, requestId: input.requestId, projectId: project.id, planReceipt: receipt, status: 'running', phase: 'preflight', createdAt: new Date().toISOString(), stopped: false };
    const control = { run, child: null, timer: null, forceTimer: null, stopReason: null, pending: '', bytes: 0, report: null };
    control.done = new Promise(resolve => { control.resolve = resolve; }); this.current = control; this.plans.delete(plan.id); this.save(project, 'backend-run.json', run);
    const finish = code => {
      if (this.current !== control) return;
      clearTimeout(control.timer); clearTimeout(control.forceTimer); run.stopped = true; run.finishedAt = new Date().toISOString();
      if (control.stopReason) run.status = control.stopReason === 'timeout' ? 'timed_out' : control.stopReason === 'protocol' ? 'failed' : 'cancelled';
      else if (code === 0 && control.report && !control.pending.trim()) { run.status = control.report.report.status; run.errorCode = control.report.errorCode; const proof = control.report.report; run.evidence = { projectId: proof.projectId, status: proof.status, runtime: proof.runtime.slice(0, 5), pipCheck: proof.pipCheck, configuration: proof.configuration, health: proof.health, sourceUnchanged: proof.sourceUnchanged, stopped: proof.stopped, externalRequests: proof.externalRequests }; this.save(project, 'backend-smoke.json', control.report.report); }
      else { run.status = 'failed'; run.errorCode = 'internal_error'; }
      this.save(project, 'backend-run.json', run); this.current = null; control.resolve();
    };
    try {
      const env = { PYTHONDONTWRITEBYTECODE: '1', PIP_CONFIG_FILE: process.platform === 'win32' ? 'NUL' : '/dev/null', PIP_NO_INDEX: '1', PIP_DISABLE_PIP_VERSION_CHECK: '1' };
      for (const key of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP']) if (process.env[key]) env[key] = process.env[key];
      const child = this.launch(plan.executable, ['-I', '-B', '-S', RUNNER], { cwd: this.directory(project), env, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] }); control.child = child;
      child.stdin.on('error', () => {});
      child.stdout.on('data', chunk => {
        if (this.current !== control) return;
        control.bytes += chunk.length;
        if (control.bytes > 32768) { this.requestStop('protocol'); return; }
        control.pending += chunk.toString('utf8'); let nl;
        while ((nl = control.pending.indexOf('\n')) >= 0) {
          const line = control.pending.slice(0, nl); control.pending = control.pending.slice(nl + 1);
          try {
            const event = JSON.parse(line);
            if (event.event === 'phase' && PHASES.has(event.phase)) { run.phase = event.phase; this.save(project, 'backend-run.json', run); }
            else if (event.event === 'result' && !control.report) { const safe = safeReport(event.result, project.id); control.report = { ...safe, errorCode: Object.hasOwn(ERRORS, event.result.errorCode) ? event.result.errorCode : null }; }
            else throw Error();
          } catch { this.requestStop('protocol'); }
        }
      });
      // Never save or forward raw stderr, which can include configuration values.
      child.stderr.on('data', chunk => { control.bytes += chunk.length; if (control.bytes > 32768) this.requestStop('protocol'); });
      child.once('error', () => finish(null)); child.once('close', finish);
      child.stdin.write(JSON.stringify({ folder: plan.folder, files: plan.files }) + '\n');
      control.timer = setTimeout(() => this.requestStop('timeout'), this.timeoutMs);
    } catch { finish(null); }
    return this.status(project).run;
  }
  requestStop(reason = 'user') {
    const c = this.current; if (!c || c.stopReason) return;
    c.stopReason = reason; c.run.status = 'cancelling';
    c.child?.stdin.write('stop\n');
    c.forceTimer = setTimeout(() => c.child?.kill(), 1500);
  }
  async stop(reason = 'user') {
    const c = this.current; if (!c) return;
    this.requestStop(reason);
    let timer; try { await Promise.race([c.done, new Promise((_, reject) => { timer = setTimeout(() => reject(fail('Chưa xác nhận backend đã dừng; không chuyển dự án.', 503)), 6000); })]); } finally { clearTimeout(timer); }
  }
}
module.exports = { BackendChecks, safeReport, manifest };