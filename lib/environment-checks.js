'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { projectDirectory } = require('./project-files');
const { recordCheck } = require('./check-history');
const ARGS = Object.freeze(['-I', '-S', '--version']);
const TARGETS = Object.freeze([
  { path: '.venv', kind: 'folder', label: 'Folder môi trường .venv' },
  { path: '.venv/pyvenv.cfg', kind: 'file', label: 'Cấu hình nhận diện .venv' },
  { path: '.venv/Scripts/python.exe', kind: 'file', label: 'File Python của .venv (chỉ xem sự tồn tại)' },
  { path: 'requirements.txt', kind: 'file', label: 'Dependency runtime' },
  { path: 'requirements-lock.txt', kind: 'file', label: 'File khóa dependency' },
  { path: 'pyproject.toml', kind: 'file', label: 'Khai báo dự án Python (nếu dùng)' }
]);
function fail(message, status = 400) { return Object.assign(new Error(message), { status }); }
function inFolder(folder, file) { const relative = path.relative(folder, file); return relative === '' || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)); }
function fingerprint(file) {
  const info = fs.lstatSync(file, { bigint: true });
  if (info.isSymbolicLink() || !info.isFile()) throw fail('Python hệ thống là liên kết hoặc không còn là file thường.');
  return [info.ino, info.size, info.mtimeNs, info.birthtimeNs].map(String).join(':');
}
function discoverPython(projectPath, env = process.env) {
  const installations = [path.join(env.LOCALAPPDATA || path.join(os.homedir(), 'AppData/Local'), 'Programs/Python')];
  for (const root of [env.ProgramFiles, env['ProgramFiles(x86)']].filter(Boolean)) installations.push(root);
  const pathEntries = String(env.PATH || '').split(path.delimiter).map(p => path.resolve(p).toLowerCase());
  const candidates = [];
  for (const parent of installations) {
    try {
      for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.isSymbolicLink() || !/^Python3\d{1,2}$/.test(entry.name)) continue;
        const folder = path.join(parent, entry.name), file = path.join(folder, 'python.exe');
        try {
          if (fs.lstatSync(file).isSymbolicLink() || !fs.statSync(file).isFile()) continue;
          const actual = fs.realpathSync(file);
          if (!inFolder(fs.realpathSync(parent), actual) || inFolder(projectPath, actual)) continue;
          const rank = pathEntries.indexOf(path.resolve(folder).toLowerCase());
          candidates.push({ executable: actual, fingerprint: fingerprint(actual), rank: rank === -1 ? Number.MAX_SAFE_INTEGER : rank, versionHint: Number(entry.name.slice(6)) });
        } catch {}
      }
    } catch {}
  }
  candidates.sort((a, b) => a.rank - b.rank || b.versionHint - a.versionHint);
  return candidates.length ? { executable: candidates[0].executable, fingerprint: candidates[0].fingerprint } : null;
}
function inspect(folder, target) {
  try {
    let file = folder; const parts = target.path.split('/');
    for (let i = 0; i < parts.length; i++) {
      file = path.join(file, parts[i]); const stat = fs.lstatSync(file);
      if (stat.isSymbolicLink() || (stat.isFile() && stat.nlink !== 1)) return { ...target, status: 'blocked', detail: 'Liên kết bị chặn; không đi theo tới nơi khác.' };
      if (i < parts.length - 1 && !stat.isDirectory()) return { ...target, status: 'blocked', detail: 'Thành phần đường dẫn không phải folder thường.' };
    }
    if (!inFolder(folder, fs.realpathSync(file))) return { ...target, status: 'blocked', detail: 'Mục đã chuyển ra ngoài folder được duyệt.' };
    const stat = fs.lstatSync(file), valid = target.kind === 'folder' ? stat.isDirectory() : stat.isFile();
    return { ...target, status: valid ? 'present' : 'blocked', bytes: stat.isFile() ? stat.size : null, detail: valid ? 'Có mặt; không đọc nội dung và không thực thi.' : 'Loại mục không đúng với kiểm tra.' };
  } catch (error) { return { ...target, status: error.code === 'ENOENT' ? 'missing' : 'error', detail: error.code === 'ENOENT' ? 'Không tìm thấy tại thời điểm kiểm tra.' : 'Không đọc được metadata của mục.' }; }
}
class EnvironmentChecks {
  constructor(store, { discover = discoverPython, launch = spawn, timeoutMs = 5000 } = {}) {
    this.store = store; this.discover = discover; this.launch = launch; this.timeoutMs = timeoutMs; this.plans = new Map(); this.current = null;
  }
  directory(id) { if (!/^[a-f0-9]{24}$/.test(id)) throw fail('Dự án không hợp lệ.'); return path.join(this.store, id, 'environment'); }
  latest(project) {
    if (!project || project.mode !== 'project') return null;
    try {
      const result = JSON.parse(fs.readFileSync(path.join(this.directory(project.id), 'latest.json'), 'utf8'));
      if (result.projectId !== project.id) return null;
      if (['running', 'cancelling'].includes(result.status) && result.id !== this.current?.result.id) { result.status = 'interrupted'; result.finishedAt = new Date().toISOString(); result.error = 'Văn phòng dừng trong khi kiểm tra; không tự chạy lại.'; this.persist(result); }
      return result;
    } catch { return null; }
  }
  persist(result) { const dir = this.directory(result.projectId); fs.mkdirSync(dir, { recursive: true }); const file = path.join(dir, 'latest.json'); fs.writeFileSync(file + '.tmp', JSON.stringify(result, null, 2)); fs.renameSync(file + '.tmp', file); recordCheck(this.store, 'metadata', result); }
  clearPlans() { this.plans.clear(); }
  plan(project, input, generation) {
    if (input.projectId !== project?.id || input.generation !== generation) throw fail('Dự án đã thay đổi.', 409);
    if (input.command || input.args || input.executable) throw fail('Chỉ có các kiểm tra cố định, không nhận lệnh tùy ý.');
    const folder = projectDirectory(project, input.directory || ''), python = this.discover(folder.root);
    const plan = Object.freeze({ id: crypto.randomBytes(32).toString('hex'), projectId: project.id, generation, directory: folder.name, actual: folder.actual, python, createdAt: Date.now(), expiresAt: Date.now() + 5 * 60000 });
    for (const [id, old] of this.plans) if (old.expiresAt <= Date.now()) this.plans.delete(id);
    while (this.plans.size >= 10) this.plans.delete(this.plans.keys().next().value);
    this.plans.set(plan.id, plan);
    return { id: plan.id, projectId: plan.projectId, directory: plan.directory, expiresAt: plan.expiresAt, command: python ? { executable: python.executable, args: ARGS, purpose: 'Lấy phiên bản Python hệ thống; cách ly môi trường và tắt nạp site.' } : null, checks: TARGETS, note: 'Chỉ metadata .venv/dependency; không đọc .env, cài gói, chạy Python của dự án hoặc chạy backend. Kết quả lưu tại văn phòng, không gửi tới model.' };
  }
  backendVerification(project) {
    if (!project || project.mode !== 'project') return null;
    try {
      const file = path.join(this.directory(project.id), 'backend-smoke.json'), stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 32768) return null;
      const report = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (report.schemaVersion !== 1 || report.projectId !== project.id || report.directory !== 'Backend' ||
          !['passed', 'blocked', 'failed'].includes(report.status) || !Number.isFinite(Date.parse(report.finishedAt))) return null;
      const runtime = Array.isArray(report.runtime) ? report.runtime : [];
      const health = report.health && Number.isInteger(report.health.httpStatus) ? {
        httpStatus: report.health.httpStatus, status: report.health.status === 'ok' ? 'ok' : 'unknown',
        supabaseConfigured: report.health.supabaseConfigured === true
      } : null;
      const configuration = report.configuration ? {
        valid: report.configuration.valid === true, supabaseConfigured: report.configuration.supabaseConfigured === true,
        goongConfigured: report.configuration.goongConfigured === true
      } : null;
      const pipCheck = ['passed', 'failed'].includes(report.pipCheck) ? report.pipCheck : 'unknown';
      const runtimeCompatible = runtime.length > 0 && runtime.every(item => item.compatible === true);
      if (report.status === 'passed' && (pipCheck !== 'passed' || !runtimeCompatible ||
          health?.httpStatus !== 200 || health.status !== 'ok' || !health.supabaseConfigured ||
          !configuration?.valid || !configuration.supabaseConfigured || report.stopped !== true ||
          report.sourceUnchanged !== true || report.externalRequests !== 0)) return null;
      // Only explicit evidence fields reach the browser; never raw configuration or error output.
      return { status: report.status, directory: 'Backend', finishedAt: new Date(report.finishedAt).toISOString(),
        pipCheck, runtimeCount: runtime.length, runtimeCompatible,
        lockDifferenceCount: Array.isArray(report.lockDifferences) ? report.lockDifferences.length : null,
        configuration, health, stopped: report.stopped === true, sourceUnchanged: report.sourceUnchanged === true,
        externalRequests: Number.isSafeInteger(report.externalRequests) && report.externalRequests >= 0 ? report.externalRequests : null };
    } catch { return null; }
  }
  status(project) { return { busy: !!this.current, result: this.current && this.current.result.projectId === project?.id ? this.current.result : this.latest(project), backendVerification: this.backendVerification(project) }; }
  start(project, input, generation) {
    if (project?.mode !== 'project' || input.projectId !== project.id || input.generation !== generation) throw fail('Dự án đã thay đổi.', 409);
    if (input.command || input.args || input.executable) throw fail('Không nhận lệnh tùy ý.');
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.requestId || '')) throw fail('Thiếu mã yêu cầu hợp lệ.');
    const previous = this.latest(project);
    if (previous?.requestId === input.requestId) { if (previous.planReceipt !== crypto.createHash('sha256').update(String(input.planId)).digest('hex')) throw fail('Mã yêu cầu đã dùng cho kế hoạch khác.', 409); return previous; }
    if (this.current) throw fail('Đang có một kiểm tra môi trường chạy.', 409);
    if (input.confirm !== true) throw fail('Cần duyệt kế hoạch trước khi chạy.');
    const plan = this.plans.get(input.planId);
    if (!plan || plan.projectId !== project.id || plan.generation !== generation || plan.expiresAt <= Date.now()) throw fail('Kế hoạch hết hạn hoặc không thuộc dự án; hãy xem lại.', 409);
    const folder = projectDirectory(project, plan.directory);
    if (folder.actual !== plan.actual) throw fail('Folder đã thay đổi; hãy xem lại kế hoạch.', 409);
    if (plan.python && fingerprint(plan.python.executable) !== plan.python.fingerprint) throw fail('Python đã thay đổi sau khi xem kế hoạch.', 409);
    const result = { id: 'env-' + input.requestId, requestId: input.requestId, projectId: project.id, projectName: project.name, directory: plan.directory, planReceipt: crypto.createHash('sha256').update(plan.id).digest('hex'), createdAt: new Date().toISOString(), status: 'running', python: plan.python ? { executable: plan.python.executable, args: ARGS, status: 'running' } : { status: 'not_found', detail: 'Không tìm thấy Python trong các thư mục cài đặt hệ thống được nhận diện.' }, checks: [], summary: '', limitations: 'Sự tồn tại .venv/file dependency không xác nhận các gói đã cài đầy đủ hoặc backend chạy được.' };
    const context = path.join(this.directory(project.id), result.id); fs.mkdirSync(context, { recursive: true });
    const control = { result, child: null, timer: null, stopReason: null, output: '', received: 0, done: null };
    control.done = new Promise(resolve => { control.resolve = resolve; }); this.current = control; this.plans.delete(plan.id); this.persist(result);
    const finish = error => {
      if (this.current !== control) return;
      clearTimeout(control.timer);
      if (control.stopReason) { result.status = control.stopReason === 'timeout' ? 'timed_out' : control.stopReason === 'output-limit' ? 'failed' : 'cancelled'; result.error = control.stopReason === 'timeout' ? 'Kiểm tra quá 5 giây nên đã dừng.' : control.stopReason === 'output-limit' ? 'Đầu ra vượt giới hạn nên đã dừng; không lưu nội dung bất thường.' : 'Đã dừng khi đổi/rời dự án hoặc theo yêu cầu.'; }
      else {
        try { const current = projectDirectory(project, plan.directory); result.checks = TARGETS.map(target => inspect(current.actual, target)); }
        catch { error = 'Không còn xác minh được folder được duyệt.'; }
        result.status = error ? 'failed' : 'completed'; result.error = error || null;
        result.summary = error ? 'Không hoàn tất kiểm tra.' : `Đã ghi nhận tình trạng Python và metadata ${result.checks.length} mục. Đây không phải xác nhận backend chạy được.`;
      }
      result.finishedAt = new Date().toISOString(); this.persist(result); this.current = null; control.resolve();
    };
    if (!plan.python) { finish(); return result; }
    try {
      const env = {}; for (const key of ['SystemRoot', 'WINDIR']) if (process.env[key]) env[key] = process.env[key]; env.PYTHONDONTWRITEBYTECODE = '1';
      const child = this.launch(plan.python.executable, [...ARGS], { cwd: context, env, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }); control.child = child;
      const collect = chunk => { control.received += chunk.length; if (control.received > 8192) { control.stopReason = 'output-limit'; child.kill(); return; } control.output += chunk.toString('utf8'); };
      child.stdout.on('data', collect); child.stderr.on('data', collect);
      child.once('error', () => { result.python.status = 'failed'; finish('Không khởi động được kiểm tra phiên bản Python.'); });
      child.once('close', code => {
        const match = control.output.trim().match(/^Python (\d+\.\d+\.\d+(?:[a-z0-9.+-]*)?)$/i); result.python.exitCode = code;
        if (code === 0 && match && !control.stopReason) { result.python.status = 'available'; result.python.version = match[1]; }
        else { result.python.status = 'failed'; result.python.detail = 'Không nhận được phiên bản hợp lệ; không lưu đầu ra bất thường.'; }
        finish(control.stopReason ? null : result.python.status === 'failed' ? 'Kiểm tra phiên bản Python chưa thành công.' : null);
      });
      control.timer = setTimeout(() => { control.stopReason = 'timeout'; child.kill(); }, this.timeoutMs);
    } catch { result.python.status = 'failed'; finish('Không mở được tiến trình kiểm tra.'); }
    return result;
  }
  async stop() {
    const control = this.current; if (!control) return;
    control.stopReason = control.stopReason || 'user'; control.result.status = 'cancelling'; this.persist(control.result); control.child?.kill();
    let timer; try { await Promise.race([control.done, new Promise((_, reject) => { timer = setTimeout(() => reject(fail('Chưa xác nhận kiểm tra đã dừng.', 503)), 6000); })]); } finally { clearTimeout(timer); }
  }
}
module.exports = { EnvironmentChecks, discoverPython, inspect, ARGS };