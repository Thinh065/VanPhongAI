# Lộ trình Đóng gói Thành Phần mềm Desktop (Windows / macOS)

Tài liệu này tổng hợp phương án kỹ thuật để chuyển **Văn phòng AI** từ bản chạy cục bộ (`http://localhost:7788`) thành **phần mềm desktop độc lập (`.exe` / `.msi` / `.dmg`)** sau khi bạn duyệt xong trải nghiệm local.

---

## 1. Tại sao kiến trúc hiện tại đã sẵn sàng đóng gói?

Bản local hiện tại đã được tách lớp rõ ràng, không phụ thuộc CDN hay dịch vụ bên thứ ba:

- **Tầng giao diện (`public/`)**: 100% HTML/CSS/JS thuần, không kéo thư viện mạng ngoài, đã tách riêng bộ đa ngôn ngữ `public/i18n.js` (`Tiếng Việt` / `English`), bộ render Markdown thuần DOM `public/markdown-view.js`, và khung trình duyệt tích hợp `public/browser-pane.js`.
- **Tầng động cơ cục bộ (`server.js` + `lib/`)**: Chạy hoàn toàn trên `127.0.0.1`, giao tiếp với các CLI thật trên máy (`claude`, `codex`, `gemini`) qua SSE streaming (`lib/live-chat-engine.js`), và quản lý công cụ dự án (`lib/workbench-tools.js`: Tệp, Git Diff, Terminal, Artifact Preview, Quét cổng local).
- **Kho dữ liệu tách biệt**: Toàn bộ phiên chat (`_sessions/`), lượt Hội đồng (`_council/`), ngăn tài khoản (`_agy-slots/`) và danh sách thư mục dự án (`added-projects.json`) nằm gọn trong 1 thư mục `workspaces/` dựa theo biến môi trường `VP_CONFIG_FILE`.

---

## 2. Chọn ngôn ngữ & bộ khung đóng gói phù hợp

Có 2 lựa chọn thực tế nhất để đóng gói thành phần mềm desktop thương mại (tương đương kiến trúc của **Claude Desktop**, **Cursor**, **VS Code**):

| Tiêu chí | Phương án A: **Electron + TypeScript** (giống Claude Desktop) | Phương án B: **Tauri 2 (Rust + WebView2)** |
|---|---|---|
| **Trình duyệt tích hợp mở web ngoài** | **Xuất sắc** — dùng `WebContentsView` / `<webview>` của Chromium, mở được **mọi trang web** kể cả trang chặn `X-Frame-Options: DENY` (GitHub, Figma, Notion, Google...) | Hạn chế hơn với web ngoài trong `<iframe>` (cần mở cửa sổ WebView phụ của OS cho trang chặn nhúng) |
| **Kích thước bộ cài Windows** | ~95–130 MB (đóng gói sẵn Chromium + Node.js) | **~12–18 MB** (dùng sẵn Microsoft Edge WebView2 trên Windows 10/11) |
| **Mức tốn RAM khi chạy** | Trung bình (180–320 MB) | **Rất nhẹ** (60–110 MB) |
| **Tái sử dụng mã `server.js` + `lib/`** | **100% trực tiếp** trong Main Process Node.js (không cần viết lại) | 100% qua Sidecar (Node SEA) hoặc chuyển dần các module nhạy hiệu năng sang **Rust** |
| **Kiểm soát CLI, Terminal (PTY), Keychain** | Đầy đủ (`node-pty`, `safeStorage`, `autoUpdater`, system tray) | Đầy đủ (`portable-pty`, `keyring` crate, `tauri-plugin-updater`, system tray) |

### Khuyến nghị chọn ngôn ngữ cho giai đoạn đóng gói

1. **Nếu ưu tiên Trình duyệt tích hợp toàn năng giống Claude Desktop** (xem trực tiếp mọi web, đăng nhập, kiểm tra giao diện ngay cạnh khung chat):
   - Chọn **Electron + TypeScript** (giữ nguyên toàn bộ `lib/` chuyển dần sang `.ts` + thêm `electron-builder` tạo file cài `VanPhongAI-Setup.exe`).
   - Thay `<iframe class="bp-frame">` trong `public/browser-pane.js` bằng `WebContentsView` qua IPC (`window.vpDesktop.browserNavigate(url)`) — phần giao diện thanh công cụ giữ nguyên 100%.
2. **Nếu ưu tiên phần mềm siêu nhẹ, khởi động tức thì, bảo mật cao**:
   - Chọn **Tauri 2 (Rust backend + WebView2 frontend)**: chuyển dần tầng đọc tệp, quét tiến trình/cổng và quản lý phiên trong `lib/` sang **Rust** (an toàn bộ nhớ, biên dịch ra 1 file `.exe` duy nhất, không cần cài Node.js trên máy người dùng).

---

## 3. Các bước kỹ thuật cần làm khi bạn duyệt sang pha Đóng gói

1. **Thư mục dữ liệu chuẩn hệ điều hành**:
   - Đổi mặc định `VP_CONFIG_FILE` từ thư mục mã nguồn sang `%APPDATA%\VanPhongAI\config.json` (Windows) hoặc `~/Library/Application Support/VanPhongAI/config.json` (macOS) để nâng cấp phiên bản không mất lịch sử phiên.
2. **Cổng động & Mã phiên bảo vệ nội bộ**:
   - Chạy máy chủ cục bộ ở cổng ngẫu nhiên (`PORT=0`) thay vì cố định `7788`, sinh 1 mã `VP_SESSION_TOKEN` ngẫu nhiên mỗi lần mở app để chỉ cửa sổ desktop của ứng dụng mới gọi được API nội bộ.
3. **Biến Terminal thành PTY thật (`node-pty` / `portable-pty`)**:
   - Nâng cấp bảng Terminal đáy từ `child_process.spawn` lên pseudo-terminal thật để hỗ trợ màu ANSI, tương tác phím mũi tên và lệnh TUI.
4. **Hộp thoại chọn thư mục gốc của OS**:
   - Gắn thêm nút mở Windows Explorer / macOS Finder native (`dialog.showOpenDialog`) bên cạnh bộ duyệt thư mục trong ứng dụng.
5. **Đóng gói bộ cài & tự động cập nhật**:
   - Windows: đóng gói `.exe` (NSIS) / `.msi`, ký số mã nguồn (Code Signing) để tránh cảnh báo SmartScreen.
   - Chạy sẵn ở khay hệ thống (System Tray) và bật phím tắt toàn cục (ví dụ `Ctrl+Shift+Space`) để gọi nhanh khung chat như Claude Desktop.
