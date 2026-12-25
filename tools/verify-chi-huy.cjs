'use strict';
// Kiểm phần gom số liệu của Bảng chỉ huy (public/chi-huy.js) bằng dữ liệu giả: phiên rơi đúng bảng, không đếm hai lần, thiếu nguồn thì không bịa số.
const assert = require('node:assert/strict');
const { gop, lau, xepGhe } = require('../public/chi-huy.js');
const attention = require('../public/session-attention.js');
const now = Date.parse('2026-12-25T05:00:00Z'), M = 60000;
const p = (i, o) => ({ key: 'claude:' + i, sessionId: '0000000' + i + '-0000-4000-8000-000000000000', platform: 'claude', name: 'Phiên ' + i, project: 'P', status: 'idle', lastUserAt: 0, completedAt: 0, lastTextAt: 0, lastActive: now, sub: 0, subs: [], auto: false, signal: null, ...o });
const sessions = [
  p(1, { status: 'active', lastUserAt: now - 9 * M, sub: 1, subs: [{ id: 'a', at: now - M, description: 'Dò lỗi' }, { id: 'b', at: now - 9 * M, description: 'Đã nghỉ' }] }),
  p(2, { status: 'active', auto: true, lastUserAt: now - M }),
  p(3, { lastUserAt: now - 30 * M, lastTextAt: now - 12 * M }),
  p(4, { lastUserAt: now - 40 * M, lastTextAt: now - 60 * M }),
  p(5, { lastUserAt: now - 50 * M, completedAt: now - 20 * M }),
  p(6, { lastUserAt: now - 900 * M, completedAt: now - 800 * M }),
];
const sessionAsks = [{ id: 'q', who: 'claude:3', since: now - 12 * M, text: 'Chọn A hay B?', exact: true, answered: false }];
const day = { now, state: { now, sessions, sessionAsks, agents: [] }, runner: { tasks: [] },
  council: { runs: [{ id: 'r', status: 'awaiting_hitl', prompt: 'Chọn', updatedAt: new Date(now - M).toISOString() }], vault: { slots: [{}, {}] } },
  docs: { goi: [{ ten: 'g', items: [{ id: '1', dat: true }, { id: '2', dat: false }] }], canAnh: [{ ma: 'C1', viec: 'Quyết', mo: true }, { ma: 'C2', viec: 'Cũ', mo: false }], noiQuy: { sections: [{ title: 'Điều 1' }, { title: '' }] } },
  plugins: { plugins: [{ enabled: true }, { enabled: false }] }, ports: { ports: [{ port: 3000 }] } };
const o = gop(day, {}, attention), ten = (l) => l.map((x) => x.name || x.ten);
assert.deepEqual(ten(o.chay), ['Phiên 1']);
assert.deepEqual(ten(o.dut), ['Phiên 4'], 'bạn nhắn sau câu trả lời cuối mà phiên đã im = dừng giữa chừng');
assert.deepEqual(ten(o.xong), ['Phiên 5'], 'chỉ tính 6 giờ gần nhất, phiên đang chờ bạn không nằm ở Vừa xong');
assert.deepEqual(ten(o.can), ['Phiên 3', 'Hội đồng chờ duyệt', 'Quyết']);
assert.deepEqual(ten(o.ngam).sort(), ['Dò lỗi', 'Phiên 2'], 'chỉ đếm thợ phụ còn chạy');
assert.deepEqual([o.viec.tong, o.viec.con, o.viec.cho, o.viec.dat], [3, 1, 1, 1]);
assert.deepEqual(o.he, { tho: 2, kyNang: 1, luat: 1, cong: 1 });
assert.equal(o.tinhTrang, 'cho');
const t = gop({ now, state: { sessions: [], sessionAsks: [], agents: [] } }, {}, attention);
assert.equal(t.tinhTrang, 'ranh'); assert.equal(t.viec.co, false); assert.ok(Object.values(t.he).every(Number.isNaN), 'thiếu nguồn thì để trống, không ghi 0');
assert.equal(gop({ now, state: { sessions: [sessions[0]], sessionAsks: [], agents: [] } }, {}, attention).tinhTrang, 'chay');
assert.deepEqual([lau(42000), lau(5 * M), lau(125 * M), lau(3000 * M)], ['42 giây', '5 phút', '2 giờ 5 phút', '2 ngày']);
// Thẻ phiên: việc cần bạn được chỗ trước, phiên đang hiện thì không đổi chỗ, phiên thừa không bị giấu.
const hang = (x) => x.ghe.map((g) => g && g.phien.name + ':' + g.kieu);
assert.deepEqual(hang(xepGhe([], o, 6)), [null, 'Phiên 3:cho', 'Phiên 4:dut', 'Phiên 1:chay', 'Phiên 5:xong', null]);
const g1 = xepGhe([], o, 6).ghe, o2 = gop({ ...day, state: { now, sessions: [p(7, { status: 'active', lastUserAt: now }), ...sessions.filter((a) => a.name !== 'Phiên 4')], sessionAsks, agents: [] } }, {}, attention);
assert.deepEqual(hang(xepGhe(g1, o2, 6)).slice(1, 5), ['Phiên 3:cho', 'Phiên 7:chay', 'Phiên 1:chay', 'Phiên 5:xong'], 'phiên mới vào chỗ vừa trống, phiên cũ giữ chỗ');
const it = xepGhe([], o, 2); assert.deepEqual(hang(it), ['Phiên 3:cho', 'Phiên 4:dut']); assert.deepEqual(it.du.map((m) => m.phien.name), ['Phiên 1']);
const daiXong = gop({ now, state: { sessions: [p(8, { lastUserAt: now - 1200 * M, completedAt: now - 10 * M }), p(9, { lastUserAt: now - 200 * M, completedAt: now - 180 * M }), p(1, { status: 'active', lastUserAt: now - 5 * M })], sessionAsks: [], agents: [] } }, {}, attention);
assert.deepEqual(hang(xepGhe([], daiXong, 5)).filter(Boolean), ['Phiên 1:chay', 'Phiên 8:xong'], 'xong quá 2 giờ thì rời chỗ');
console.log('PASS verify-chi-huy: xếp chỗ, gom phiên, việc chờ, chạy ngầm, sổ việc và số hệ thống đúng');
