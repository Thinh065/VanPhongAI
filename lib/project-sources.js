'use strict';
const fs = require('node:fs');
const path = require('node:path');
const norm = p => path.resolve(p).replace(/\\/g, '/').replace(/^\/\/\?\//, '').replace(/\/+$/, '').toLowerCase();
const belongs = (cwd, projects) => typeof cwd === 'string' && projects.some(p => norm(cwd) === norm(p) || norm(cwd).startsWith(norm(p) + '/'));
function contained(file, root) {
  try {
    const a = fs.realpathSync(file), b = fs.realpathSync(root), rel = path.relative(b, a);
    return !!rel && !rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel) && fs.statSync(a).isFile() && a.endsWith('.jsonl');
  } catch { return false; }
}
// Tiêu đề phiên để gộp nhân sự: bỏ khoảng trắng thừa, không phân biệt hoa thường.
const normTitle = t => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
// Tên mặc định "Codex <mã>" / "Claude <mã>" sinh từ id (phiên chưa có tiêu đề): không dùng để gộp.
const isDefaultTitle = (t, platform, id) => {
  const n = normTitle(t);
  if (!n) return true;
  const pre = String(id || '').slice(0, platform === 'codex' ? 13 : 8).toLowerCase();
  return n === (platform === 'codex' ? 'codex ' : 'claude ') + pre || /^(codex|claude) [0-9a-f][0-9a-f-]{7,}$/.test(n);
};
function codexEntries(cfg, projects) {
  const entries = [], notes = [];
  let db;
  try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(path.join(cfg.codexDir, 'state_5.sqlite'), { readOnly: true });
    const columns = db.prepare('PRAGMA table_info(threads)').all().map(r => r.name);
    if (!['id', 'cwd', 'rollout_path', 'title'].every(k => columns.includes(k))) throw Error('index schema');
    const expression = "lower(rtrim(replace(cwd, char(92), '/'), '/'))";
    const query = db.prepare(`SELECT id,cwd,rollout_path,title FROM threads WHERE ${expression}=? OR ${expression} LIKE ? ESCAPE '\\'`);
    for (const project of projects) {
      // Codex on Windows may index an equivalent extended-length path (\\?\C:\...).
      for (const p of [norm(project), '//?/' + norm(project)]) {
        const prefix = p.replace(/[\\%_]/g, c => '\\' + c) + '/%';
        for (const row of query.all(p, prefix)) {
          if (belongs(row.cwd, projects) && contained(row.rollout_path, path.join(cfg.codexDir, 'sessions'))) {
            entries.push({ id: row.id, file: row.rollout_path, name: String(row.title || '').trim() || 'Codex ' + row.id.slice(0, 13) });
          }
        }
      }
    }
  } catch {
    notes.push('Không đọc được chỉ mục Codex cục bộ. Chưa quét lịch sử thay thế; cần Node hỗ trợ SQLite và chỉ mục threads tương thích.');
  } finally { db?.close(); }
  return { entries: [...new Map(entries.map(e => [e.id, e])).values()], notes };
}
// Only a bounded prefix of a journal in the selected project directory is considered.
function claudeProjectMatches(file, projects, root) {
  if (!contained(file, root)) return false;
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(1024 * 1024), n = fs.readSync(fd, buffer, 0, buffer.length, 0);
    const text = buffer.subarray(0, n).toString('utf8'), last = text.lastIndexOf('\n');
    for (const line of (n === buffer.length ? text.slice(0, Math.max(0, last)) : text).split('\n')) {
      let record;
      try { record = JSON.parse(line); } catch { continue; }
      if (typeof record.cwd === 'string') return belongs(record.cwd, projects);
    }
    return false;
  } finally { fs.closeSync(fd); }
}
module.exports = { norm, belongs, contained, codexEntries, claudeProjectMatches, normTitle, isDefaultTitle };