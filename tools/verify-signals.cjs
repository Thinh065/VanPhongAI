'use strict';
// Tất cả tín hiệu/cấu hình là giả trong work/. Không gọi model hay mở ứng dụng.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { spawnSync, spawn } = require('node:child_process');
const { signalFrom, readSignals, withSignal, TAIL_BYTES } = require('../lib/session-signals');
const { writeSignal, COMPACT_ABOVE } = require('./hook-signal.cjs');
const { planConfig, updateHome } = require('./setup-signals.cjs');
const attention = require('../public/session-attention');
const ROOT = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(ROOT, 'work'), { recursive: true });
const tmp = fs.mkdtempSync(path.join(ROOT, 'work/signals-proof-')), store = path.join(tmp, 'workspaces');
const id = '11111111-1111-4111-8111-111111111111', id2 = '11111111-1111-4111-8111-222222222222', now = Date.now();
const secret = 'UNRECOGNIZABLE_PRIVATE_CREDENTIAL', cwd = path.join(tmp, 'project');
const payload = { session_id: id, cwd, hook_event_name: 'Notification', notification_type: 'permission_prompt', message: secret, prompt: secret };
const permission = signalFrom('claude', payload, now);
assert.equal(permission.event, 'permission'); assert.ok(permission.message.length <= 200); assert.ok(!JSON.stringify(permission).includes(secret));
assert.equal(signalFrom('claude', { ...payload, notification_type: 'auth_success' }), null);
assert.equal(signalFrom('claude', { ...payload, notification_type: 'plugin_notification' }), null);
assert.equal(signalFrom('claude', { ...payload, notification_type: 'idle_prompt' }).event, 'input');
assert.equal(signalFrom('claude', { ...payload, hook_event_name: 'Stop' }).event, 'completed');
assert.equal(signalFrom('claude', { ...payload, hook_event_name: 'UserPromptSubmit' }).event, 'working');
assert.equal(signalFrom('claude', { ...payload, hook_event_name: 'PostToolUse' }).event, 'working', 'công cụ đã chạy xóa trạng thái chờ quyền cũ');
assert.equal(signalFrom('codex', { type: 'approval-requested', 'thread-id': id, cwd }), null, 'notify không hỗ trợ báo duyệt quyền Codex');
assert.equal(signalFrom('codex', { type: 'agent-turn-complete', 'thread-id': id, cwd, 'last-assistant-message': secret }).event, 'completed');
assert.equal(signalFrom('claude', { ...payload, session_id: '../bad' }), null);
assert.equal(signalFrom('claude', { ...payload, cwd: '../outside' }), null);
writeSignal(store, 'claude', payload, now - 1000);
const file = path.join(store, '_signals/claude.jsonl');
fs.appendFileSync(file, 'not JSON\n' + JSON.stringify({ ...permission, t: now + 3600000 }) + '\n' + JSON.stringify({ ...permission, t: now - 25 * 3600000 }) + '\n');
assert.equal(readSignals(store, now).get('claude:' + id).t, now - 1000, 'không dùng dòng hỏng/cũ/tương lai');
const session = { key: 'claude:' + id, sessionId: id, platform: 'claude', cwd, name: 'Phiên thử', status: 'active', lastUserAt: now - 2000, lastTextAt: now - 3000 };
assert.equal(withSignal(session, readSignals(store, now)).signal.event, 'permission');
assert.ok(!withSignal({ ...session, cwd: path.join(tmp, 'other') }, readSignals(store, now)).signal);
assert.ok(!withSignal({ ...session, sessionId: id2 }, readSignals(store, now)).signal);
// Chỉ đọc đuôi: dòng cũ nằm ngoài giới hạn không được dùng; không dùng message từ file đã bị sửa.
fs.writeFileSync(file, JSON.stringify(permission) + '\n' + 'x'.repeat(TAIL_BYTES + 10) + '\n' + JSON.stringify({ ...permission, sessionId: id2, message: secret }) + '\n');
const tail = readSignals(store, now); assert.ok(!tail.has('claude:' + id)); assert.equal(tail.size, 1); assert.ok(!JSON.stringify([...tail.values()]).includes(secret));
// Tự nén khi file tín hiệu vượt ngưỡng COMPACT_ABOVE: giữ lại đuôi gần nhất, không phình đĩa vô hạn.
fs.writeFileSync(file, ('x'.repeat(200) + '\n').repeat(Math.ceil((COMPACT_ABOVE + 4096) / 201)) + JSON.stringify({ ...permission, sessionId: id2, t: now - 500 }) + '\n');
assert.ok(fs.statSync(file).size > COMPACT_ABOVE);
assert.equal(writeSignal(store, 'claude', payload, now - 100), true);
assert.ok(fs.statSync(file).size <= TAIL_BYTES + 1024, 'file tín hiệu phải được nén gọn sau khi vượt ngưỡng');
assert.equal(readSignals(store, now).get('claude:' + id2).t, now - 500, 'giữ nguyên tín hiệu mới trong phần đuôi khi nén');
assert.equal(readSignals(store, now).get('claude:' + id).t, now - 100, 'ghi được tín hiệu mới ngay lúc nén');

const signaled = { ...session, signal: { event: 'permission', t: now, message: permission.message } };
const completed = { ...session, key: 'codex:' + id2, sessionId: id2, platform: 'codex', signal: { event: 'completed', t: now, message: 'Xong lượt.' } };
let state = { sessions: [completed, signaled], sessionAsks: [{ who: session.key, since: now - 1500, text: 'câu đoán cũ', exact: false }] };
let rows = attention.items(state, null, {}, now);
assert.deepEqual(rows.map(i => i.kind), ['permission', 'reply'], 'duyệt quyền đứng đầu; không lặp câu đoán và hoàn tất hiện cả khi mtime còn active');
assert.ok(rows.every(i => i.exact));
assert.ok(attention.items({ sessions: [signaled], sessionAsks: [{ id: 'new-note', who: session.key, since: now + 1, text: 'Yêu cầu mới trong sổ', exact: true }] }, null, {}, now + 2).some(i => i.kind === 'question'), 'tín hiệu trước đó không che câu hỏi mới trong sổ');
const seen = Object.fromEntries(rows.map(i => [i.id, now]));
assert.deepEqual(attention.items(state, null, seen, now).map(i => i.kind), ['permission'], 'Đã xem không che yêu cầu quyền trực tiếp');
const storage = { data: '{}', getItem() { return this.data; }, setItem(_k, v) { this.data = v; } };
assert.equal(attention.markAllSeen(rows, storage, now), 1);
assert.deepEqual(attention.items(state, null, JSON.parse(storage.data), now).map(i => i.kind), ['permission']);
for (const event of ['input', 'working', 'completed']) {
  const current = { ...signaled, signal: { event, t: now, message: 'Trạng thái mới' } };
  const result = attention.items({ sessions: [current], sessionAsks: state.sessionAsks }, null, {}, now);
  assert.deepEqual(result.map(i => i.kind), event === 'working' ? [] : [event === 'completed' ? 'reply' : 'input'], 'tín hiệu mới thay trạng thái trước');
}
assert.equal(attention.items({ sessions: [{ ...signaled, lastUserAt: now + 1 }] }, null, {}, now + 2).length, 0, 'yêu cầu mới xóa quyền cũ');
assert.equal(attention.items({ sessions: [{ ...signaled, completedAt: now + 1 }] }, null, {}, now + 2).length, 0, 'hoàn tất trong log xóa quyền cũ (log đang active chưa hiện phản hồi)');
assert.equal(attention.items({ sessions: [{ ...completed, signal: { ...completed.signal, t: now - attention.REPLY_MS - 1 }, lastUserAt: 0, lastTextAt: 0 }] }, null, {}, now).length, 0);

// Cấu hình Codex: giữ nguyên phần còn lại, BOM/CRLF, sao lưu, không ghi đè notify của chủ.
const original = '\uFEFFmodel = "m"\r\n[projects."example"]\r\ntrust_level = "trusted"\r\n';
const enabled = planConfig(original, 'enable'); assert.ok(enabled.changed); assert.ok(enabled.text.endsWith(original.slice(1))); assert.ok(enabled.text.startsWith('\uFEFF#'));
assert.equal(planConfig(enabled.text, 'enable').changed, false);
assert.equal(planConfig(enabled.text, 'disable').text, original);
assert.throws(() => planConfig('notify = ["existing"]\n', 'enable'), /không ghi đè/);
assert.throws(() => planConfig(enabled.text.replace('hook-signal.cjs', 'other.cjs'), 'disable'), /đã thay đổi/);
const home = path.join(tmp, 'codex-home'); fs.mkdirSync(home); fs.writeFileSync(path.join(home, 'config.toml'), original);
const update = updateHome(home, 'enable'); assert.ok(update.changed); assert.equal(fs.readFileSync(path.join(home, update.backup), 'utf8'), original);
assert.equal(updateHome(home, 'status').enabled, true); updateHome(home, 'disable'); assert.equal(fs.readFileSync(path.join(home, 'config.toml'), 'utf8'), original);

// CLI ghi đúng store thử, fail-open và không ghi input bí mật; stdin không kết thúc cũng không treo phiên.
const env = { ...process.env, VP_CONFIG_FILE: path.join(tmp, 'config.json') }, cli = path.join(ROOT, 'tools/hook-signal.cjs');
fs.writeFileSync(file, '');
for (const input of ['not JSON', JSON.stringify(payload), 'x'.repeat(140000)]) {
  const r = spawnSync(process.execPath, [cli, 'claude'], { env, input, encoding: 'utf8', timeout: 3000, windowsHide: true }); assert.equal(r.status, 0); assert.equal(r.stdout, ''); assert.equal(r.stderr, '');
}
const codex = spawnSync(process.execPath, [cli, 'codex', JSON.stringify({ type: 'agent-turn-complete', 'thread-id': id, cwd })], { env, encoding: 'utf8', timeout: 3000, windowsHide: true }); assert.equal(codex.status, 0);
assert.ok(readSignals(store).has('codex:' + id)); assert.ok(!fs.readFileSync(file, 'utf8').includes(secret));
fs.appendFileSync(path.join(store, '_signals/codex.jsonl'), JSON.stringify({ ...permission, tool: 'codex', t: Date.now() }) + '\n');
assert.equal(readSignals(store).get('codex:' + id).event, 'completed', 'không nhận nhãn duyệt quyền Codex chưa được hỗ trợ');
const child = spawn(process.execPath, [cli, 'claude'], { env, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
const timer = setTimeout(() => { child.kill(); process.exitCode = 1; console.error('Hook stdin bị treo'); }, 2500);
child.once('exit', code => { clearTimeout(timer); assert.equal(code, 0); console.log('PASS signals: local-only hooks, fixed private messages, bounded tail, exact event types, session/folder matching, freshness, priority, acknowledgement, configuration backup/idempotency/conflict, fail-open stdin. No models or real personal config.'); });
