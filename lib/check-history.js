'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const ID = /^(env|backend)-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const STATES = { metadata: new Set(['completed', 'failed', 'cancelled', 'timed_out', 'interrupted']), backend: new Set(['passed', 'blocked', 'failed', 'cancelled', 'timed_out', 'interrupted']) };
function normalize(kind, value) {
  if (!Object.hasOwn(STATES, kind) || !value || !STATES[kind].has(value.status) || !ID.test(value.id || '') || !value.id.startsWith(kind === 'metadata' ? 'env-' : 'backend-') || !/^[a-f0-9]{24}$/.test(value.projectId || '')) return null;
  const start = Date.parse(value.createdAt), finish = Date.parse(value.finishedAt);
  if (!Number.isFinite(start) || !Number.isFinite(finish) || finish < start) return null;
  const directory = kind === 'backend' ? 'Backend' : value.directory;
  if (typeof directory !== 'string' || directory.length > 500 || /[\r\n\x00]/.test(directory)) return null;
  return { id: value.id, kind, projectId: value.projectId, directory, status: value.status,
    createdAt: new Date(start).toISOString(), finishedAt: new Date(finish).toISOString(),
    stopped: kind === 'backend' ? value.stopped === true : null };
}
function detailsFor(row, value) {
  if (row.kind === 'metadata') {
    const source = value.details || value;
    if (!source.python && !source.checks?.length) return null;
    const python = source.python || {};
    const targets = new Set(['.venv', '.venv/pyvenv.cfg', '.venv/Scripts/python.exe', 'requirements.txt', 'requirements-lock.txt', 'pyproject.toml']);
    const checks = (Array.isArray(source.checks) ? source.checks : []).filter(c => c && targets.has(c.path) && ['present', 'missing', 'blocked', 'error'].includes(c.status)).slice(0, 6).map(c => ({ path: c.path, status: c.status, bytes: Number.isSafeInteger(c.bytes) && c.bytes >= 0 ? c.bytes : null }));
    return { kind: 'metadata', python: { status: ['available', 'failed', 'not_found'].includes(python.status) ? python.status : 'unknown', version: typeof python.version === 'string' && /^[0-9]+\.[0-9]+\.[a-z0-9.+-]{1,30}$/i.test(python.version) ? python.version : null, exitCode: Number.isInteger(python.exitCode) ? python.exitCode : null }, checks };
  }
  const source = value.details || value.evidence;
  if (!source || source.projectId !== row.projectId || source.status !== row.status) return null;
  const names = new Set(['fastapi', 'uvicorn', 'httpx', 'pydantic-settings', 'PyJWT']);
  const runtime = (Array.isArray(source.runtime) ? source.runtime : []).filter(r => r && names.has(r.name)).slice(0, 5).map(r => ({ name: r.name, version: typeof r.version === 'string' && /^[0-9][a-z0-9.+-]{0,40}$/i.test(r.version) ? r.version : null, compatible: r.compatible === true }));
  const configuration = source.configuration ? { valid: source.configuration.valid === true, supabaseConfigured: source.configuration.supabaseConfigured === true } : null;
  const health = source.health && Number.isInteger(source.health.httpStatus) && source.health.httpStatus >= 100 && source.health.httpStatus <= 599 ? { httpStatus: source.health.httpStatus, status: source.health.status === 'ok' ? 'ok' : 'unknown', supabaseConfigured: source.health.supabaseConfigured === true } : null;
  return { kind: 'backend', projectId: row.projectId, status: row.status, pipCheck: ['passed', 'failed'].includes(source.pipCheck) ? source.pipCheck : 'unknown', runtime, configuration, health,
    sourceUnchanged: source.sourceUnchanged === true, stopped: source.stopped === true,
    externalRequests: Number.isSafeInteger(source.externalRequests) && source.externalRequests >= 0 ? source.externalRequests : null };
}
function readEntry(file, projectId, id) {
  const info = fs.lstatSync(file);
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size > 8192) throw Error('Invalid history file');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')), row = normalize(raw.kind, raw);
  if (!row || row.projectId !== projectId || row.id !== id) throw Error('Invalid history identity');
  return { row, raw };
}
function writeEntry(file, value) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(value), { flag: 'wx' }); fs.renameSync(temporary, file);
}
function directory(store, id) {
  if (!/^[a-f0-9]{24}$/.test(id || '')) throw Error('Invalid project');
  const dir = path.join(store, id, 'environment', 'history');
  fs.mkdirSync(dir, { recursive: true });
  if (fs.lstatSync(dir).isSymbolicLink()) throw Error('Linked history');
  return dir;
}
function recordCheck(store, kind, value) {
  const row = normalize(kind, value); if (!row) return true;
  try {
    const dir = directory(store, row.projectId), file = path.join(dir, row.id + '.json');
    const details = detailsFor(row, value);
    if (fs.existsSync(file)) {
      const existing = readEntry(file, row.projectId, row.id);
      // Enrich only an identical terminal summary, without replacing any existing evidence.
      if (existing.raw.details === undefined && details && JSON.stringify(existing.row) === JSON.stringify(row)) writeEntry(file, { ...existing.row, details });
      return true;
    }
    writeEntry(file, details ? { ...row, details } : row);
    return true;
  } catch { return false; }
}
const STATUS_LABELS = { completed: 'Hoàn tất', passed: 'Đạt', blocked: 'Chưa đủ điều kiện', failed: 'Chưa đạt', cancelled: 'Đã dừng', timed_out: 'Hết thời gian', interrupted: 'Gián đoạn' };
const fold = value => value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd');
function readCheckHistory(store, project, options = {}) {
  const kind = options.kind || 'all', status = options.status || 'all', query = options.q || '', pageInput = String(options.page || '1');
  if (!['all', 'metadata', 'backend'].includes(kind) || (status !== 'all' && !Object.hasOwn(STATUS_LABELS, status)) || typeof query !== 'string' || query.length > 120 || /[\x00-\x1f]/.test(query) || !/^[1-9][0-9]{0,5}$/.test(pageInput)) throw Object.assign(Error('Bộ lọc hoặc trang lịch sử không hợp lệ.'), { status: 400 });
  const empty = { entries: [], total: 0, matched: 0, page: 1, pages: 1, pageSize: 50, error: null };
  if (!project || project.mode !== 'project') return empty;
  try {
    const dir = directory(store, project.id), rows = []; let invalid = false;
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.json') || !ID.test(name.slice(0, -5))) continue;
      try {
        const { row } = readEntry(path.join(dir, name), project.id, name.slice(0, -5));
        rows.push(row);
      } catch { invalid = true; }
    }
    rows.sort((a, b) => b.finishedAt.localeCompare(a.finishedAt) || b.id.localeCompare(a.id));
    const needle = fold(query.trim());
    const matched = rows.filter(row => (kind === 'all' || row.kind === kind) && (status === 'all' || row.status === status) && (!needle || fold([row.id, row.directory, row.kind, row.kind === 'backend' ? 'Thử backend' : 'Kiểm tra metadata', row.status, STATUS_LABELS[row.status], row.finishedAt].join(' ')).includes(needle)));
    const pages = Math.max(1, Math.ceil(matched.length / 50)), page = Math.min(Number(pageInput), pages);
    return { entries: matched.slice((page - 1) * 50, page * 50), total: rows.length, matched: matched.length, page, pages, pageSize: 50, error: invalid ? 'Một số bản ghi không hợp lệ đã được bỏ qua.' : null };
  } catch { return { ...empty, error: 'Chưa đọc được lịch sử kiểm chứng.' }; }
}
function readCheckDetail(store, project, id) {
  if (project?.mode !== 'project' || !ID.test(id || '')) throw Object.assign(Error('Mã lượt kiểm chứng không hợp lệ.'), { status: 400 });
  try {
    const { row, raw } = readEntry(path.join(directory(store, project.id), id + '.json'), project.id, id);
    const details = raw.details ? detailsFor(row, raw) : null;
    return { entry: row, details, available: !!details };
  } catch (error) {
    throw Object.assign(Error(error.code === 'ENOENT' ? 'Không có lượt kiểm chứng này trong dự án đang chọn.' : 'Chưa đọc được bản ghi chi tiết.'), { status: error.code === 'ENOENT' ? 404 : 503 });
  }
}
function exportCheckReport(store, project, id) {
  const data = readCheckDetail(store, project, id), row = data.entry, d = data.details;
  const lines = ['BÁO CÁO KIỂM CHỨNG', '', 'Dự án: ' + project.name + ' (' + row.projectId + ')', 'Mã lượt: ' + row.id, 'Loại: ' + (row.kind === 'backend' ? 'Thử backend' : 'Kiểm tra metadata'), 'Kết quả: ' + STATUS_LABELS[row.status], 'Folder: ' + (row.directory || '/'), 'Bắt đầu (UTC): ' + row.createdAt, (row.status === 'interrupted' ? 'Phát hiện gián đoạn (UTC): ' : 'Kết thúc (UTC): ') + row.finishedAt, ''];
  if (!d) lines.push('Lượt này chỉ còn bản tóm tắt; chi tiết từng bước chưa được lưu.');
  else if (d.kind === 'metadata') {
    lines.push('Python: ' + (d.python.version || d.python.status));
    if (d.python.exitCode !== null) lines.push('Mã thoát: ' + d.python.exitCode);
    const labels = { present: 'Có mặt', missing: 'Không có', blocked: 'Bị chặn', error: 'Không đọc được' };
    for (const c of d.checks) lines.push(c.path + ': ' + labels[c.status] + (c.bytes === null ? '' : ' (' + c.bytes + ' byte)'));
  } else {
    lines.push('Kiểm tra gói: ' + ({ passed: 'Đạt', failed: 'Chưa đạt', unknown: 'Chưa có kết quả' }[d.pipCheck]));
    for (const pkg of d.runtime) lines.push(pkg.name + ': ' + (pkg.version || 'Chưa tìm thấy') + ' - ' + (pkg.compatible ? 'Đáp ứng yêu cầu' : 'Chưa đáp ứng yêu cầu'));
    if (d.configuration) lines.push('Cấu hình hợp lệ: ' + (d.configuration.valid ? 'Có' : 'Chưa xác nhận'), 'Có cấu hình Supabase: ' + (d.configuration.supabaseConfigured ? 'Có' : 'Không'));
    if (d.health) lines.push('/health: HTTP ' + d.health.httpStatus + ' - ' + d.health.status);
    lines.push('Tiến trình đã dừng: ' + (d.stopped ? 'Có' : 'Chưa xác nhận'), 'Nguồn giữ nguyên: ' + (d.sourceUnchanged ? 'Có' : 'Chưa xác nhận'));
    if (d.externalRequests !== null) lines.push('Yêu cầu ngoài localhost: ' + d.externalRequests);
  }
  lines.push('', 'Báo cáo phản ánh thời điểm đã ghi, không chạy lại kiểm tra.', 'Health và metadata không xác minh đăng nhập, cloud, schema hoặc quyền dữ liệu.');
  return lines.join('\n') + '\n';
}
module.exports = { recordCheck, readCheckHistory, readCheckDetail, exportCheckReport };