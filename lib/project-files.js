'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { TextDecoder } = require('node:util');
const LIMITS = Object.freeze({ maxFiles: 5, maxFileBytes: 32768, maxTotalBytes: 65536, previewMinutes: 10 });
const EXTENSIONS = new Set(['.md', '.txt', '.json', '.yaml', '.yml', '.toml', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.html', '.css', '.scss', '.sql', '.prisma', '.vue', '.svelte']);
const OMIT_DIRS = new Set(['node_modules', 'vendor', 'dist', 'build', 'coverage', 'workspaces', 'venv', 'env', '__pycache__', 'target']);
function fail(message, status = 400) { return Object.assign(new Error(message), { status }); }
function relativeName(value, allowRoot = false) {
  if (typeof value !== 'string' || value.length > 500 || /[\\:\x00-\x1f]/.test(value) || path.posix.isAbsolute(value) || path.win32.isAbsolute(value)) throw fail('Đường dẫn file không hợp lệ.');
  if (value === '' && allowRoot) return '';
  const parts = value.split('/');
  if (parts.some(p => !p || p === '.' || p === '..' || /[. ]$/.test(p))) throw fail('Chỉ chọn file bên trong dự án, bằng đường dẫn tương đối.');
  // Windows 8.3 short names (CLAUDE~1, CREDEN~1) would slip past the blocked-name checks, which only see the name as typed.
  if (parts.some(p => /~\d/.test(p))) throw fail('Không dùng tên rút gọn dạng 8.3; hãy chọn file theo tên đầy đủ.');
  return parts.join('/');
}
function allowedPart(name) {
  return !name.startsWith('.') && !OMIT_DIRS.has(name.toLowerCase()) && !/(?:secret|credential|password|passwd|keystore|id_rsa|id_ed25519)|(?:^|[._-])(?:token|auth)(?:[._-]|$)|\.(?:pem|key|p12|pfx|sqlite|db|log)$/i.test(name);
}
function within(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}
function locate(project, relative, directory = false) {
  if (!project || project.mode !== 'project') throw fail('Chọn dự án thật trước khi chọn file.', 409);
  const name = relativeName(relative, directory);
  const parts = name ? name.split('/') : [];
  if (parts.some(p => !allowedPart(p))) throw fail('Mục này thuộc nhóm bị chặn vì có thể chứa dữ liệu nhạy cảm hoặc dữ liệu sinh tự động.');
  const root = fs.realpathSync(project.path);
  if (path.relative(path.resolve(project.path), root) !== '') throw fail('Folder dự án đã chuyển hướng. Hãy chọn lại dự án.', 409);
  let target = root;
  for (const part of parts) {
    target = path.join(target, part);
    const info = fs.lstatSync(target);
    if (info.isSymbolicLink()) throw fail('Không cho chọn liên kết hoặc folder chuyển hướng.');
  }
  const actual = fs.realpathSync(target), info = fs.lstatSync(actual);
  if (!within(root, actual)) throw fail('File nằm ngoài dự án đang chọn.');
  if (directory ? !info.isDirectory() : !info.isFile()) throw fail(directory ? 'Không phải folder.' : 'Không phải file văn bản thường.');
  if (!directory && (!EXTENSIONS.has(path.extname(name).toLowerCase()) || info.nlink !== 1)) throw fail('Loại file hoặc liên kết cứng này chưa được phép gửi.');
  return { root, target, actual, info, identity: fs.lstatSync(actual, { bigint: true }), name };
}
function sameFile(handle, named) {
  // This Windows runtime reports dev=0 for named stats but the real volume ID for fstat.
  const volumeMatches = process.platform === 'win32' && named.dev === 0n ? true : handle.dev === named.dev;
  return volumeMatches && handle.ino === named.ino && handle.birthtimeNs === named.birthtimeNs;
}
function hasSecret(text) {
  if (/-----BEGIN (?:[A-Z ]*PRIVATE KEY|OPENSSH PRIVATE KEY)-----/.test(text)) return true;
  if (/\b(?:sk|rk|pk|ghp|gho|github_pat|xox[abp])[-_][A-Za-z0-9_-]{12,}\b|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bAIza[A-Za-z0-9_-]{30,}\b/.test(text)) return true;
  if (/\b[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/.test(text)) return true;
  if (/\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqps?):\/\/[^\s/:]+:[^\s/@]+@/i.test(text)) return true;
  const assignments = /["']?\b(?:password|passwd|token|secret|authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret[_-]?key|private[_-]?key)\b["']?\s*[:=]\s*(?:["']([^"'\r\n]+)["']|([^\s,;#}\r\n]+))/gi;
  for (const m of text.matchAll(assignments)) {
    const value = (m[1] || m[2] || '').trim();
    if (!value || /^(?:process\.env\b|os\.getenv\b|os\.environ\b|env\(|\$\{|<|null\b|None\b|undefined\b)/.test(value)) continue;
    return true;
  }
  return false;
}
function readSelected(project, name, { raw = false } = {}) {
  const selected = locate(project, name);
  if (selected.info.size > LIMITS.maxFileBytes) throw fail('File vượt giới hạn 32 KiB: ' + name);
  const fd = fs.openSync(selected.target, fs.constants.O_RDONLY | (process.platform === 'win32' ? 0 : fs.constants.O_NOFOLLOW));
  try {
    const before = fs.fstatSync(fd);
    if (!before.isFile() || before.nlink !== 1 || before.size > LIMITS.maxFileBytes || !sameFile(fs.fstatSync(fd, { bigint: true }), selected.identity)) throw fail('File đã thay đổi hoặc không còn là file thường.');
    const buffer = Buffer.alloc(LIMITS.maxFileBytes + 1), count = fs.readSync(fd, buffer, 0, buffer.length, 0);
    const after = fs.fstatSync(fd), rechecked = locate(project, name);
    if (count !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs || !sameFile(fs.fstatSync(fd, { bigint: true }), rechecked.identity) || selected.actual !== rechecked.actual) throw fail('File đã thay đổi trong lúc đọc. Hãy xem trước lại.');
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, count)).replace(/\r\n?/g, '\n'); }
    catch { throw fail('File phải là văn bản UTF-8: ' + name); }
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw fail('File có nội dung nhị phân: ' + name);
    if (hasSecret(text)) throw fail('File có dấu hiệu chứa khóa hoặc thông tin đăng nhập, chưa được phép gửi: ' + name);
    const file = { path: name, text, bytes: Buffer.byteLength(text), lines: text.split('\n').length, sha256: crypto.createHash('sha256').update(text).digest('hex') };
    if (raw) { file.raw = Buffer.from(buffer.subarray(0, count)); file.rawSha256 = crypto.createHash('sha256').update(file.raw).digest('hex'); }
    return Object.freeze(file);
  } finally { fs.closeSync(fd); }
}
function replaceSelected(project, name, content, expectedRawSha256) {
  // Only replaces an existing allowed file whose current bytes are exactly the expected ones.
  if (!Buffer.isBuffer(content) || content.length > LIMITS.maxFileBytes) throw fail('Nội dung ghi vượt giới hạn 32 KiB: ' + name);
  if (readSelected(project, name, { raw: true }).rawSha256 !== expectedRawSha256) throw fail('File đã thay đổi trước khi ghi: ' + name, 409);
  const { actual } = locate(project, name), temp = path.join(path.dirname(actual), '.vp-' + crypto.randomBytes(8).toString('hex') + '.tmp');
  try { fs.writeFileSync(temp, content, { flag: 'wx' }); fs.renameSync(temp, actual); }
  catch (error) { try { fs.unlinkSync(temp); } catch {} throw fail('Không ghi được file ' + name + ': ' + (error.code || 'lỗi hệ thống'), 500); }
  if (readSelected(project, name, { raw: true }).rawSha256 !== crypto.createHash('sha256').update(content).digest('hex')) throw fail('Nội dung sau khi ghi không khớp: ' + name, 500);
}
class ProjectFiles {
  constructor({ now = () => Date.now() } = {}) { this.now = now; this.previews = new Map(); }
  clear() { this.previews.clear(); }
  prune() { for (const [id, preview] of this.previews) if (preview.expiresAt <= this.now()) this.previews.delete(id); }
  list(project, directory = '') {
    const folder = locate(project, directory, true), entries = [];
    let omitted = 0;
    for (const item of fs.readdirSync(folder.actual, { withFileTypes: true })) {
      if (!allowedPart(item.name) || item.isSymbolicLink() || (!item.isDirectory() && (!item.isFile() || !EXTENSIONS.has(path.extname(item.name).toLowerCase())))) { omitted++; continue; }
      const relative = [folder.name, item.name].filter(Boolean).join('/');
      try {
        const value = locate(project, relative, item.isDirectory());
        if (!item.isDirectory() && value.info.size > LIMITS.maxFileBytes) { omitted++; continue; }
        entries.push({ path: relative, name: item.name, type: item.isDirectory() ? 'folder' : 'file', bytes: item.isFile() ? value.info.size : null });
      } catch { omitted++; }
    }
    entries.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'folder' ? -1 : 1));
    return { directory: folder.name, parent: folder.name.includes('/') ? folder.name.slice(0, folder.name.lastIndexOf('/')) : folder.name ? '' : null, entries: entries.slice(0, 200), omitted: omitted + Math.max(0, entries.length - 200), limits: LIMITS };
  }
  preview(project, paths, generation) {
    if (!Array.isArray(paths) || paths.length === 0 || paths.length > LIMITS.maxFiles || new Set(paths).size !== paths.length) throw fail('Chọn từ 1 đến 5 file khác nhau.');
    const files = paths.map(name => readSelected(project, relativeName(name)));
    const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
    if (bytes > LIMITS.maxTotalBytes) throw fail('Tổng nội dung vượt giới hạn 64 KiB. Hãy chọn ít file hơn.');
    this.prune();
    while (this.previews.size >= 10) this.previews.delete(this.previews.keys().next().value);
    const preview = Object.freeze({ id: crypto.randomBytes(32).toString('hex'), projectId: project.id, generation, createdAt: this.now(), expiresAt: this.now() + LIMITS.previewMinutes * 60000, bytes, files: Object.freeze(files) });
    this.previews.set(preview.id, preview);
    return preview;
  }
  peek(project, id, generation) {
    this.prune(); const preview = this.previews.get(id);
    if (!preview || preview.projectId !== project.id || preview.generation !== generation) throw fail('Bản xem trước đã hết hạn hoặc dự án đã thay đổi. Hãy xem trước lại.', 409);
    return preview;
  }
  consume(id) { this.previews.delete(id); }
}
function citations(result, sources) {
  const valid = [], invalid = [];
  for (const match of result.matchAll(/\[([^\]\r\n]+):L(\d+)(?:-L?(\d+))?\]/g)) {
    const source = sources.find(s => s.path === match[1]), start = Number(match[2]), end = Number(match[3] || match[2]);
    if (!source || start < 1 || end < start || end > source.lines) invalid.push(match[0]);
    else valid.push({ path: source.path, start, end, sha256: source.sha256 });
  }
  return { valid, invalid, warning: invalid.length ? 'Có tham chiếu ngoài các file hoặc dòng đã gửi; cần kiểm tra lại căn cứ.' : !valid.length ? 'Kết quả chưa có tham chiếu [file:Ldòng] hợp lệ; cần kiểm tra lại căn cứ.' : null };
}
module.exports = { ProjectFiles, LIMITS, readSelected, replaceSelected, hasSecret, citations, projectDirectory: (project, directory = "") => locate(project, directory, true) };