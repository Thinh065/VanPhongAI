'use strict';
const crypto = require('node:crypto');
const { hasSecret, readSelected } = require('./project-files');
const MAX_OUTPUT = 65536;
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const fail = message => Object.assign(new Error(message), { status: 400 });
function unified(name, before, after) {
  const split = text => text ? text.replace(/\n$/, '').split('\n') : [];
  const a = split(before), b = split(after), aNL = before.endsWith('\n'), bNL = after.endsWith('\n');
  // A last line without newline only matches the other file's last line without newline, so every context row has the same EOF state on both sides.
  const keyA = i => a[i] + (i === a.length - 1 && !aNL ? '\0' : ''), keyB = i => b[i] + (i === b.length - 1 && !bNL ? '\0' : '');
  let prefix = 0, suffix = 0;
  while (prefix < a.length && prefix < b.length && keyA(prefix) === keyB(prefix)) prefix++;
  while (a.length - suffix > prefix && b.length - suffix > prefix && keyA(a.length - suffix - 1) === keyB(b.length - suffix - 1)) suffix++;
  const start = Math.max(0, prefix - 3), endA = a.length - Math.max(0, suffix - 3), endB = b.length - Math.max(0, suffix - 3);
  const countA = endA - start, countB = endB - start;
  const rows = ['--- ' + JSON.stringify('a/' + name), '+++ ' + JSON.stringify('b/' + name), '@@ -' + (countA ? start + 1 : start) + ',' + countA + ' +' + (countB ? start + 1 : start) + ',' + countB + ' @@'];
  const add = (sign, text, index, lines, newline) => { rows.push(sign + text); if (index === lines.length - 1 && !newline) rows.push('\\ No newline at end of file'); };
  for (let i = start; i < prefix; i++) add(' ', a[i], i, a, aNL);
  for (let i = prefix; i < a.length - suffix; i++) add('-', a[i], i, a, aNL);
  for (let i = prefix; i < b.length - suffix; i++) add('+', b[i], i, b, bNL);
  for (let i = a.length - suffix; i < endA; i++) add(' ', a[i], i, a, aNL);
  return { diff: rows.join('\n') + '\n', removed: a.length - suffix - prefix, added: b.length - suffix - prefix };
}
function buildProposal(text, preview) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_OUTPUT || hasSecret(text)) throw fail('Đề xuất vượt giới hạn hoặc có dấu hiệu chứa thông tin nhạy cảm.');
  let data; try { data = JSON.parse(text); } catch { throw fail('Agent chưa trả đề xuất đúng định dạng JSON.'); }
  if (!data || Object.keys(data).some(k => !['summary', 'changes'].includes(k)) || typeof data.summary !== 'string' || !data.summary.trim() || data.summary.length > 1200 || !Array.isArray(data.changes) || !data.changes.length || data.changes.length > 8) throw fail('Đề xuất cần mô tả và từ 1 đến 8 chỉnh sửa cụ thể.');
  const groups = new Map(); let bytes = 0;
  for (const edit of data.changes) {
    if (!edit || Object.keys(edit).some(k => !['path', 'oldText', 'newText'].includes(k)) || typeof edit.oldText !== 'string' || !edit.oldText || typeof edit.newText !== 'string' || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(edit.oldText + edit.newText)) throw fail('Mỗi chỉnh sửa cần đoạn gốc và đoạn thay thế hợp lệ.');
    // Bidi overrides and zero-width characters can make a diff read differently from what it does; refuse them in new text.
    if (/[​-‏‪-‮⁠-⁤⁦-⁩﻿]/.test(edit.newText)) throw fail('Đoạn thay thế chứa ký tự ẩn hoặc đảo chiều văn bản; không nhận đề xuất này.');
    const source = preview.files.find(file => file.path === edit.path);
    if (!source) throw fail('Đề xuất chứa file ngoài bản nội dung đã được duyệt gửi.');
    const oldText = edit.oldText.replace(/\r\n?/g, '\n'), newText = edit.newText.replace(/\r\n?/g, '\n');
    bytes += Buffer.byteLength(oldText) + Buffer.byteLength(newText);
    if (bytes > 32768 || oldText === newText) throw fail('Đề xuất không có thay đổi hoặc vượt giới hạn 32 KiB chỉnh sửa.');
    const position = source.text.indexOf(oldText);
    if (position < 0 || source.text.indexOf(oldText, position + 1) !== -1) throw fail('Đoạn gốc không khớp duy nhất với bản đã xem trước.');
    const group = groups.get(edit.path) || { source, edits: [] };
    if (group.edits.some(e => position < e.end && position + oldText.length > e.start)) throw fail('Các chỉnh sửa bị chồng lấn.');
    group.edits.push({ start: position, end: position + oldText.length, newText }); groups.set(edit.path, group);
  }
  const files = [];
  for (const [name, { source, edits }] of groups) {
    let after = source.text;
    for (const edit of edits.sort((a, b) => b.start - a.start)) after = after.slice(0, edit.start) + edit.newText + after.slice(edit.end);
    if (after === source.text) throw fail('Các chỉnh sửa không tạo ra thay đổi thực tế.');
    if (hasSecret(after)) throw fail('Nội dung đề xuất có dấu hiệu chứa thông tin nhạy cảm.');
    files.push({ path: name, baseSha256: source.sha256, afterSha256: digest(after), editCount: edits.length, ...unified(name, source.text, after) });
  }
  const result = { summary: data.summary.trim(), files };
  return { ...result, hash: digest(JSON.stringify(result)), review: { decision: 'pending' } };
}
function checkSources(project, sources) {
  try { for (const source of sources) if (readSelected(project, source.path).sha256 !== source.sha256) return false; return true; }
  catch { return false; }
}
module.exports = { buildProposal, checkSources, unified, MAX_OUTPUT };