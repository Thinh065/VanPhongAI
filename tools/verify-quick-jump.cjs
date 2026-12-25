'use strict';
// Kiểm thử hộp tìm nhanh Ctrl+K và ma trận linh vật Mèo Cà Vạt trong public/ui-shell.js.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'public', 'ui-shell.js'), 'utf8');
const shell = require('../public/ui-shell.js');

assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|eval\(|new Function/.test(src), 'ui-shell.js cấm innerHTML/eval');
assert.ok(!/https?:\/\//.test(src), 'ui-shell.js không chứa URL ngoài');

// Chuẩn hóa tiếng Việt không dấu cho hộp tìm nhanh Ctrl+K
assert.equal(shell.normSearch('Hội Đồng Đàn Ong'), 'hoi dong dan ong');
assert.equal(shell.normSearch('Tài Khoản Đỏ'), 'tai khoan do');
assert.equal(shell.PAGES.length, 6, 'hộp tìm nhanh đủ 6 trang hệ thống (không còn projects.html)');
assert.ok(shell.PAGES.some((p) => p.href === '/chi-huy.html'), 'hộp tìm nhanh có Bảng chỉ huy');

// Kiểm tra đối xứng & kích thước ma trận pixel Mèo Cà Vạt (28x20 và 16x12)
assert.equal(shell.CAT_FULL.length, 20);
assert.ok(shell.CAT_FULL.every((r) => r.length === 28), 'mỗi hàng Mèo Cà Vạt lớn phải đúng 28 pixel');
assert.ok(shell.CAT_FULL.some((r) => r.includes('KK')) && shell.CAT_FULL.some((r) => r.includes('RRRR')), 'phải có nút thắt và thân cà vạt đỏ hình thoi');

assert.equal(shell.CAT_MINI.length, 12);
assert.ok(shell.CAT_MINI.every((r) => r.length === 16), 'mỗi hàng huy hiệu Mèo Cà Vạt nhỏ phải đúng 16 pixel');

console.log('PASS verify-quick-jump: Ctrl+K chuẩn hóa tiếng Việt, đủ 6 trang, ma trận pixel Mèo Cà Vạt chuẩn 28x20 & 16x12.');
