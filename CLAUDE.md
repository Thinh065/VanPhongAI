# Dành cho agent AI

Nếu chủ của bạn gửi link kho này để cài văn phòng ảo: đọc và làm theo **HUONG-DAN-CHO-AGENT.md** (cài, kiểm, điền sổ, báo lại chủ).
Nếu bạn được giao sửa mã văn phòng: máy chủ `server.js` + `lib/` chỉ đọc nhật ký phiên và sổ `data/`; công cụ ghi sổ là `tools/vp.js`; giao diện ở `public/`. Không thêm thư viện ngoài, không gửi dữ liệu ra ngoài.

## Khi sửa mã văn phòng

- **Bàn giao mới nhất:** `docs/BAN-GIAO-2026-11-02.md` (tình trạng, kiến trúc mới, bất biến, bẫy, việc còn lại). Đọc trước khi nhận việc.
- **Bản đồ.** `server.js` (cổng 7788): chọn dự án, chạy một `office-server.js` cho dự án đang chọn và một bản chỉ đọc toàn máy cho `/attention/state`, rồi chuyển tiếp các API. `lib/`: harness (`harness.js`, `harness-staff.js`), giao việc (`agent-runner.js`, `auto-profile.js`), số liệu tài khoản (`account-usage.js`). `public/`: `glass.css` là kiểu chung (glass bubble), `workspace-ui.js` là thanh điều hướng ngang, mỗi trang một cặp html/js. `tools/harness.cjs` chạy harness; `tools/verify-*.cjs` là kiểm thử.
- **Kiểm thử.** Không có `npm test`. Chạy `node tools/verify-<phần>.cjs` của phần vừa sửa; trước khi commit chạy hết `tools/verify-*.cjs` trừ `verify-local.cjs` (cần văn phòng thật ở cổng 7788). Dữ liệu giả nằm trong `work/`.
- **Quy ước.** Chữ trên giao diện bằng tiếng Việt dễ hiểu. Dữ liệu lên trang chỉ qua `textContent`/`createElement`. Chỉ nghe 127.0.0.1; API không trả đường dẫn đầy đủ, token hay nội dung hội thoại ngoài trang đã định. Không thêm thư viện, font hay tài nguyên ngoài.
- **Trang đã ẩn khỏi menu** (chờ xóa): `agent.html`, `congviec.html`, `hopthu.html`, `noiquy.html`, `environment.html`. Đừng thêm tính năng mới vào đó.
- **Ghi lại.** Thay đổi lớn ghi vào `HUONG-DAN-CUC-BO.md` (mục có ngày); bất biến mới ghi vào `.agents/skills/van-phong-ai-check/SKILL.md`. Commit đứng tên chủ kho, không thêm dòng đồng tác giả AI.
