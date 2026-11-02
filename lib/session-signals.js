'use strict';
// Tín hiệu cục bộ chỉ bổ sung cho phiên đã tìm thấy trong nhật ký; không tạo phiên hay cấp quyền.
const fs = require('node:fs');
const path = require('node:path');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MESSAGES = Object.freeze({ permission: 'Phiên đang yêu cầu bạn duyệt quyền.', input: 'Phiên đang chờ bạn nhập hoặc trả lời.', completed: 'Phiên đã kết thúc lượt.', working: 'Bạn vừa gửi yêu cầu mới.' });
const TAIL_BYTES = 1024 * 1024, AGE_MS = 24 * 3600000;
const folderKey = p => typeof p === 'string' && p.length <= 1000 && path.isAbsolute(p) ? path.normalize(p.replace(/^\\\\\?\\/, '')).replace(/[\\/]+$/, '').toLowerCase() : '';

function signalFrom(tool, payload, t = Date.now()) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  let event, sessionId;
  if (tool === 'claude') {
    sessionId = payload.session_id;
    if (payload.hook_event_name === 'Stop') event = 'completed';
    if (['UserPromptSubmit', 'PostToolUse', 'PostToolUseFailure'].includes(payload.hook_event_name)) event = 'working';
    if (payload.hook_event_name === 'Notification') {
      if (payload.notification_type === 'permission_prompt') event = 'permission';
      if (['idle_prompt', 'elicitation_dialog', 'elicitation_url_dialog', 'agent_needs_input'].includes(payload.notification_type)) event = 'input';
    }
  } else if (tool === 'codex') {
    sessionId = payload['thread-id'];
    if (payload.type === 'agent-turn-complete') event = 'completed';
  }
  if (!event || !UUID.test(sessionId || '') || !folderKey(payload.cwd)) return null;
  // Không lưu message/prompt/nội dung trả lời: câu cố định tránh lọt bí mật có định dạng chưa biết.
  return { t, tool, event, sessionId: sessionId.toLowerCase(), cwd: payload.cwd, message: MESSAGES[event] };
}

function readSignals(store, now = Date.now()) {
  const found = new Map(), dir = path.join(store, '_signals');
  try { if (!fs.lstatSync(dir).isDirectory() || fs.lstatSync(dir).isSymbolicLink()) return found; } catch { return found; }
  for (const tool of ['claude', 'codex']) {
    let fd;
    try {
      const file = path.join(dir, tool + '.jsonl'), stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      fd = fs.openSync(file, 'r');
      const size = fs.fstatSync(fd).size, start = Math.max(0, size - TAIL_BYTES), data = Buffer.alloc(Math.min(size, TAIL_BYTES));
      const bytes = fs.readSync(fd, data, 0, data.length, start), text = data.subarray(0, bytes).toString('utf8');
      const lines = text.split('\n'); if (start) lines.shift(); // phần dòng bị cắt ở đầu
      for (const line of lines) {
        let row; try { row = JSON.parse(line); } catch { continue; }
        if (row.tool !== tool || !Object.hasOwn(MESSAGES, row.event) || (tool === 'codex' && row.event !== 'completed') || !UUID.test(row.sessionId || '') || !folderKey(row.cwd) || !Number.isFinite(row.t) || row.t > now + 5000 || now - row.t > AGE_MS) continue;
        const key = tool + ':' + row.sessionId.toLowerCase(), old = found.get(key);
        if (!old || row.t >= old.t) found.set(key, { t: row.t, tool, event: row.event, sessionId: row.sessionId, cwd: row.cwd, message: MESSAGES[row.event] });
      }
    } catch { /* file thiếu, đang ghi hoặc chưa đọc được: vẫn đọc nhật ký như trước */ }
    finally { if (fd !== undefined) fs.closeSync(fd); }
  }
  return found;
}

function withSignal(session, signals) {
  const row = signals.get(session.platform + ':' + String(session.sessionId || '').toLowerCase());
  if (!row || folderKey(row.cwd) !== folderKey(session.cwd)) return session;
  return { ...session, signal: { event: row.event, t: row.t, message: row.message } };
}

module.exports = { signalFrom, readSignals, withSignal, MESSAGES, TAIL_BYTES };
