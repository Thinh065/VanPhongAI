'use strict';
// Applies an approved proposal to the selected project with a byte-exact backup, and restores it on request.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { readSelected, replaceSelected, LIMITS } = require('./project-files');
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
function applyUnified(before, diff) {
  // Inverse of change-proposals.unified(): one hunk, verified afterwards by the caller's hash.
  const a = before ? before.replace(/\n$/, '').split('\n') : [], rows = diff.replace(/\n$/, '').split('\n');
  const header = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@$/.exec(rows[2] || '');
  if (!header) throw fail('Bản diff không đúng định dạng.', 409);
  const start = Number(header[2]) ? Number(header[1]) - 1 : Number(header[1]), out = a.slice(0, start);
  let index = start, last = null, newEndsWithoutNewline = false;
  for (const row of rows.slice(3)) {
    if (row === '\\ No newline at end of file') { if (last === '+' || last === ' ') newEndsWithoutNewline = true; continue; }
    const sign = row[0], text = row.slice(1); last = sign;
    if (!sign || !' -+'.includes(sign)) throw fail('Bản diff không đúng định dạng.', 409);
    if (sign !== '+') { if (a[index] !== text) throw fail('Bản diff không khớp nội dung hiện tại.', 409); index++; }
    if (sign !== '-') out.push(text);
  }
  const rest = a.slice(index), newline = rest.length ? before.endsWith('\n') : out.length > 0 && !newEndsWithoutNewline;
  return out.concat(rest).join('\n') + (newline && out.length + rest.length ? '\n' : '');
}
function encodeLike(raw, text) {
  const hasBom = raw.subarray(0, 3).equals(BOM), body = raw.subarray(hasBom ? 3 : 0).toString('utf8');
  const crlf = /\r\n/.test(body), lf = /(?:^|[^\r])\n/.test(body);
  if ((crlf && lf) || /\r(?!\n)/.test(body)) throw fail('File dùng kiểu xuống dòng lẫn lộn; chưa áp dụng tự động để tránh đổi định dạng.', 409);
  const encoded = Buffer.from(crlf ? text.replace(/\n/g, '\r\n') : text, 'utf8');
  return hasBom ? Buffer.concat([BOM, encoded]) : encoded;
}
function backupDir(store, task, applyId) {
  if (!/^[a-f0-9]{24}$/.test(task.projectId) || !/^run-[a-f0-9-]{36}$/.test(task.id) || !/^[a-f0-9-]{36}$/.test(applyId || '')) throw fail('Bản ghi áp dụng không hợp lệ.', 409);
  return path.join(store, task.projectId, 'backups', task.id, applyId);
}
function restore(project, entries, state, from) {
  // Restores files currently holding the applied bytes; files already back to original are left alone.
  const pending = [];
  for (const entry of entries) {
    if (entry.written === false) continue; // never written by this apply: the file is not ours to judge or restore
    let current; try { current = readSelected(project, entry.path, { raw: true }).rawSha256; } catch { current = null; }
    if (current === entry.beforeRawSha256) continue;
    if (current !== entry.afterRawSha256) throw fail('File ' + entry.path + ' đã bị sửa sau khi áp dụng. Không ghi đè; hãy xử lý thủ công bằng bản sao lưu.', 409);
    pending.push(entry);
  }
  for (const entry of pending) {
    if (!/^\d\.orig$/.test(entry.backup || '')) throw fail('Bản ghi sao lưu không hợp lệ.', 409);
    const original = fs.readFileSync(path.join(from, entry.backup));
    if (digest(original) !== entry.beforeRawSha256) throw fail('Bản sao lưu của ' + entry.path + ' không còn nguyên vẹn.', 500);
    replaceSelected(project, entry.path, original, entry.afterRawSha256);
    state.restored = (state.restored || 0) + 1;
  }
}
function applyProposal(store, project, task, persist) {
  const proposal = task.proposal, previous = proposal.apply?.status;
  if (proposal.review.decision !== 'approved') throw fail('Chỉ áp dụng đề xuất đã được duyệt.', 409);
  if (previous === 'applied') return task;
  if (previous === 'applying' || previous === 'partial') throw fail('Lượt áp dụng trước chưa hoàn tất. Hãy khôi phục bản gốc trước.', 409);
  const plan = proposal.files.map(file => {
    let current; try { current = readSelected(project, file.path, { raw: true }); } catch (error) { throw fail('Không đọc lại được ' + file.path + ': ' + error.message, 409); }
    if (current.sha256 !== file.baseSha256) throw fail('Nội dung ' + file.path + ' đã khác bản đã duyệt. Cần tạo đề xuất mới.', 409);
    const after = applyUnified(current.text, file.diff);
    if (digest(after) !== file.afterSha256) throw fail('Kết quả dựng lại cho ' + file.path + ' không khớp đề xuất.', 409);
    const bytes = encodeLike(current.raw, after);
    if (bytes.length > LIMITS.maxFileBytes) throw fail('File sau khi sửa vượt giới hạn 32 KiB: ' + file.path, 409);
    return { path: file.path, original: current.raw, bytes, beforeRawSha256: current.rawSha256, afterRawSha256: digest(bytes) };
  });
  const applyId = crypto.randomUUID(), dir = backupDir(store, task, applyId);
  fs.mkdirSync(dir, { recursive: true });
  const entries = plan.map((item, i) => { const backup = i + '.orig'; fs.writeFileSync(path.join(dir, backup), item.original, { flag: 'wx' }); return { path: item.path, backup, beforeRawSha256: item.beforeRawSha256, afterRawSha256: item.afterRawSha256, written: false }; });
  const state = { id: applyId, status: 'applying', startedAt: new Date().toISOString(), files: entries };
  proposal.apply = state; persist(task);
  try {
    // Mark each file before its write and persist after, so an interrupted run still knows which files may hold applied bytes.
    plan.forEach((item, i) => { entries[i].written = true; replaceSelected(project, item.path, item.bytes, item.beforeRawSha256); persist(task); });
  } catch (error) {
    // Only the file being written when the error hit is uncertain: unless it now holds our bytes, this apply did not change it.
    const failing = entries.filter(entry => entry.written).pop();
    if (failing) { let current; try { current = readSelected(project, failing.path, { raw: true }).rawSha256; } catch { current = null; } if (current !== failing.afterRawSha256) failing.written = false; }
    try { restore(project, entries, state, dir); state.status = 'failed'; state.error = 'Áp dụng thất bại và đã khôi phục bản gốc: ' + error.message; }
    catch (undo) { state.status = 'partial'; state.error = 'Áp dụng thất bại, chưa khôi phục được hết: ' + undo.message; }
    state.finishedAt = new Date().toISOString(); persist(task);
    throw fail(state.error, error.status || 500);
  }
  state.status = 'applied'; state.finishedAt = new Date().toISOString(); persist(task);
  return task;
}
function rollbackProposal(store, project, task, persist) {
  const state = task.proposal.apply;
  if (state?.status === 'rolled_back') return task;
  if (!state || !['applied', 'applying', 'partial'].includes(state.status)) throw fail('Đề xuất này chưa được áp dụng nên không có gì để khôi phục.', 409);
  const dir = backupDir(store, task, state.id);
  restore(project, state.files, state, dir);
  state.status = 'rolled_back'; state.rolledBackAt = new Date().toISOString(); delete state.error; persist(task);
  return task;
}
module.exports = { applyProposal, rollbackProposal, applyUnified, encodeLike };
