'use strict';
// Thợ harness hiện như nhân sự của văn phòng. Chỉ ĐỌC <STORE>/harness/<lượt>/state.json (do lib/harness.js ghi);
// thợ chạy Codex --ephemeral nên không có nhật ký phiên để văn phòng đọc. Không đưa lời giao việc hay báo cáo của thợ lên bảng:
// dòng trạng thái chỉ sinh từ các trường có cấu trúc (status, attempts, checks).
const fs = require('node:fs');
const path = require('node:path');

const ARCHIVE_AFTER = 6 * 3600000; // lượt kết thúc mà đầu việc im quá 6 giờ thì archived (như quy tắc gộp nhân sự)
const ABANDON_AFTER = 24 * 3600000; // lượt bỏ dở (chưa kết thúc) im quá 24 giờ cũng vào mục Lịch sử, không chiếm bàn mãi
const STALE_RUNNING = 90 * 60000;  // đang "running" nhưng state.json không đổi quá lâu: tiến trình đã chết, đừng báo đang làm mãi
const MAX_RUNS = 40, MAX_BYTES = 2 * 1024 * 1024, MAX_TASKS = 24, CACHE_MS = 2000, LINE_MAX = 80;
const norm = p => String(p || '').replace(/\\/g, '/').replace(/^\/\/\?\//, '').replace(/\/+$/, '').toLowerCase();
const oneLine = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const num = v => (Number.isFinite(+v) && +v > 0 ? +v : 0);
const ms = v => { const t = Date.parse(v || ''); return Number.isFinite(t) ? t : 0; };

const cache = new Map();

// Trạng thái harness → { status, flag, text }.
function describe(entry, mtime, t) {
  const attempts = Array.isArray(entry.attempts) ? entry.attempts : [], last = attempts[attempts.length - 1] || null, n = attempts.length;
  const checks = last && Array.isArray(last.checks) ? last.checks : [];
  switch (entry.status) {
    case 'running':
      if (t - mtime > STALE_RUNNING) return { status: 'idle', flag: 'blocked', text: 'Mất dấu, không thấy cập nhật' };
      return { status: 'active', flag: null, text: 'Đang làm lượt ' + (n + 1) };
    case 'pending': return { status: 'idle', flag: 'waiting', text: 'Chờ tới lượt làm' };
    case 'blocked': return { status: 'idle', flag: 'waiting', text: 'Chờ đầu việc phụ thuộc xong' };
    case 'needs_review': {
      const why = !last ? '' : last.worker && last.worker.status !== 'completed' ? 'Thợ dừng giữa chừng · ' : last.outside && last.outside.length ? 'Sửa ngoài phạm vi · ' : checks.some(c => c.exit !== 0) ? 'Kiểm chưa đạt · ' : '';
      return { status: 'idle', flag: 'blocked', text: why + 'Chờ duyệt lại' };
    }
    case 'conflict': return { status: 'idle', flag: 'blocked', text: 'Xung đột khi gộp' };
    case 'integration_failed': return { status: 'idle', flag: 'blocked', text: 'Gộp xong nhưng kiểm tích hợp hỏng' };
    case 'checked': return { status: 'idle', flag: null, text: 'Đạt kiểm · chờ gộp' };
    case 'merged': {
      const src = Array.isArray(entry.integrationChecks) && entry.integrationChecks.length ? entry.integrationChecks : checks;
      const pass = src.reduce((s, c) => s + num(c.pass), 0);
      return { status: 'idle', flag: null, text: pass ? 'Đã gộp · ' + pass + ' test đạt' : 'Đã gộp' };
    }
    default: return { status: 'idle', flag: null, text: 'Chưa rõ trạng thái' };
  }
}

function runFinished(state, tasks) {
  if (state.status === 'accepted') return true;
  const ids = Object.keys(tasks);
  return ids.length > 0 && ids.every(id => ['merged', 'needs_review'].includes(tasks[id] && tasks[id].status));
}

// An accepted run is merged into the project and needs nothing more: its workers go to the archive at once.
// A run still awaiting review stays visible however old, because the owner has to act on it.
function rowsOfRun(state, mtime, t) {
  const plan = state.plan || {}, tasks = state.tasks || {}, runId = String(state.id || ''), runName = oneLine(state.name || runId, 40);
  const created = ms(state.createdAt) || mtime, finished = runFinished(state, tasks), out = [];
  for (const task of (Array.isArray(plan.tasks) ? plan.tasks : []).slice(0, MAX_TASKS)) {
    const entry = tasks[task && task.id];
    if (!entry || typeof entry !== 'object') continue;
    const d = describe(entry, mtime, t), attempts = Array.isArray(entry.attempts) ? entry.attempts : [], last = attempts[attempts.length - 1];
    const usage = { input: 0, cached: 0, output: 0, total: 0 };
    for (const a of attempts) { const u = a && a.worker && a.worker.usage; if (u) { usage.input += num(u.input_tokens); usage.cached += num(u.cached_input_tokens); usage.output += num(u.output_tokens); } }
    usage.total = usage.input + usage.output;
    const waiting = ['running', 'pending', 'blocked'].includes(entry.status); // chưa có lượt xong: lấy lúc lượt harness cập nhật gần nhất
    const lastActive = waiting ? mtime : ms(last && last.finishedAt) || (state.status === 'accepted' && ms(state.acceptedAt)) || created;
    out.push({
      key: 'h-' + runId + '-' + task.id, runId, runStatus: ['ready', 'running', 'awaiting_review', 'accepted'].includes(state.status) ? state.status : null, taskId: String(task.id), run: runName,
      name: 'Thợ · ' + oneLine(task.title || task.id, 33), role: 'Thợ harness · ' + oneLine(task.account || '?', 30) + ' · ' + oneLine(task.model || '?', 30) + '/' + oneLine(task.effort || '?', 12),
      platform: 'codex', room: 'codex', status: d.status, flag: d.flag, lastText: oneLine(d.text, LINE_MAX), lastActive, createdAt: created, usage, taskStatus: entry.status, attempts: attempts.length,
      archived: d.status !== 'active' && (state.status === 'accepted' || (finished && t - lastActive > ARCHIVE_AFTER) || t - lastActive > ABANDON_AFTER),
    });
  }
  return out;
}

// Đọc mọi lượt harness của một dự án. harnessDir có thể chưa tồn tại (trả []).
function readHarnessStaff({ harnessDir, projectPath, now } = {}) {
  const t = now == null ? Date.now() : +now, ck = harnessDir + '|' + projectPath;
  const hit = cache.get(ck);
  if (now == null && hit && t - hit.at < CACHE_MS) return hit.rows;
  const want = norm(projectPath), found = [];
  let dirs = [];
  try { dirs = fs.readdirSync(harnessDir, { withFileTypes: true }).filter(e => e.isDirectory() && e.name !== 'plans'); } catch { return []; }
  for (const e of dirs) {
    const f = path.join(harnessDir, e.name, 'state.json');
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (!st.isFile() || st.size > MAX_BYTES) continue;
    found.push({ f, mtime: st.mtimeMs });
  }
  found.sort((a, b) => b.mtime - a.mtime);
  const rows = [];
  for (const { f, mtime } of found.slice(0, MAX_RUNS)) {
    let state; try { state = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { continue; }
    if (!state || typeof state !== 'object' || !state.plan || !want || norm(state.plan.project) !== want) continue;
    rows.push(...rowsOfRun(state, mtime, t));
  }
  if (now == null) { if (!cache.has(ck) && cache.size >= 24) cache.delete(cache.keys().next().value); cache.set(ck, { at: t, rows }); }
  return rows;
}

module.exports = { readHarnessStaff, ARCHIVE_AFTER, STALE_RUNNING, LINE_MAX };
