'use strict';
// Dữ liệu mẫu cho hình mẫu, dựng theo số liệu thật của buổi làm việc 01/11/2026 (lượt video-studio-1, tài khoản 2004/2106).
// Mọi tổng đều tính từ các dòng bên dưới, không gõ tay.
window.MAU = (() => {
  const now = '23:41';
  const accounts = [
    { name: 'Codex · 2004', kind: 'Codex CLI', used7d: 95, used5h: null, resets: '14:02 04/11', note: 'Gần hết hạn mức tuần' },
    { name: 'Codex · 2106', kind: 'Codex CLI', used7d: null, used5h: null, resets: null, note: 'Chưa có số liệu, mới đăng nhập' },
    { name: '9Router · tài khoản 1', kind: '9Router', used7d: null, used5h: null, resets: null, note: '3 lượt hôm nay' },
    { name: '9Router · tài khoản 2', kind: '9Router', used7d: null, used5h: null, resets: null, note: 'Chưa dùng' },
  ];
  // Lượt harness: hai làn, hai đợt; số liệu lượt đầu là thật, lượt đang chạy là mẫu.
  const run = {
    name: 'video-studio-2', goal: 'Sửa lỗi nhập liệu và thêm logo/banner vào video', startedAt: '23:18',
    waves: [
      { label: 'Đợt 1', tasks: [
        { id: 'form-limits', lane: 1, title: 'Giới hạn ô nhập + báo lỗi theo ô', status: 'merged', minutes: 9, tests: '41/41' },
        { id: 'brand-assets', lane: 2, title: 'Gắn logo, banner làm nền', status: 'merged', minutes: 14, tests: '44/44' },
      ] },
      { label: 'Đợt 2', tasks: [
        { id: 'render-brand', lane: 1, title: 'Dựng video có logo góc + khung kết', status: 'running', minutes: 6, tests: null },
        { id: 'e2e', lane: 2, title: 'Test xuyên suốt giao diện ↔ máy chủ', status: 'pending', minutes: null, tests: null },
      ] },
    ],
    lanes: { 1: 'Làn 1 · 2106 · gpt-6.1-sol', 2: 'Làn 2 · 2106 · gpt-6.1-sol' },
  };
  const queue = [
    { what: 'Đề xuất sửa Backend/README.md', where: 'TAGZIN · lượt Codex 01/11', age: '21 giờ', action: 'Xem diff' },
    { what: 'Thợ “brand-assets” làm lại lượt 2', where: 'video-studio-2 · đã đạt test, chờ bạn xem', age: '9 phút', action: 'Duyệt' },
  ];
  const activity = [
    { at: '23:38', who: 'Thợ · render-brand', what: 'Bắt đầu lượt 1', result: 'Đang làm', tone: 'running', tokens: null },
    { at: '23:37', who: 'Harness', what: 'Gộp brand-assets vào nhánh tích hợp', result: '44 test đạt', tone: 'ok', tokens: null },
    { at: '23:32', who: 'Thợ · brand-assets', what: 'Gắn logo, banner làm nền', result: 'Đạt kiểm tra', tone: 'ok', tokens: 612400 },
    { at: '23:27', who: 'Thợ · form-limits', what: 'Giới hạn ô nhập + báo lỗi theo ô', result: 'Đạt kiểm tra', tone: 'ok', tokens: 288150 },
    { at: '23:05', who: 'Claude', what: 'Lập kế hoạch video-studio-2 (4 đầu việc)', result: 'Đã giao', tone: 'neutral', tokens: null },
    { at: '22:49', who: '9Router · tài khoản 1', what: 'Viết kịch bản Dr.Air 6 cảnh', result: 'Xong', tone: 'ok', tokens: 9840 },
  ];
  const tasks = run.waves.flatMap(w => w.tasks);
  const running = tasks.filter(t => t.status === 'running').length;
  const done = tasks.filter(t => t.status === 'merged').length;
  const tokensToday = activity.reduce((n, a) => n + (a.tokens || 0), 0);
  console.assert(done + running + tasks.filter(t => t.status === 'pending').length === tasks.length, 'đầu việc cộng đủ');
  console.assert(tokensToday === 612400 + 288150 + 9840, 'token cộng từ các dòng');
  return { now, accounts, run, queue, activity, tasks, running, done, tokensToday,
    services: [{ name: 'Codex CLI', ok: true }, { name: '9Router', ok: true }, { name: 'Website 7801', ok: true }] };
})();
