# Bàn giao cho Codex — Văn phòng AI — 02/11/2026

Đây là bản cập nhật sau `docs/BAN-GIAO-2026-11-02.md` do Claude soạn. Khi hai bản khác nhau, dùng tình trạng và yêu cầu mới trong bản này. Gốc kho: `C:\Code\van-phong-ai`. Giao tiếp với chủ và chữ trên giao diện bằng tiếng Việt dễ hiểu.

## 1. Đọc trước khi làm tiếp

**Chủ đã yêu cầu DỪNG thử Harness và không sử dụng tài khoản Claude hiện có.** Giữ yêu cầu này cho đến khi chủ cho phép lại rõ ràng. Không mở Claude, chạy Harness thật hoặc gửi việc cho model để kiểm thử.

Chủ đã tự đăng nhập hai tài khoản Codex khác nhau, rồi đóng cả hai Terminal. Đăng nhập vẫn được lưu:

- `C:\Users\Tran Thinh\.codex`: tài khoản **…2106**, gói **Plus**; ứng dụng desktop dùng hồ sơ này.
- `C:\Users\Tran Thinh\.codex-2`: tài khoản **…2004**, gói **Free**.

Thông tin trên đã được kiểm bằng `codex app-server` và trang Tài khoản AI trong lượt này, không đọc `auth.json`. **Thông tin “hai thư mục cùng đăng nhập 2106” trong bản cũ đã hết hiệu lực.** Không tự đăng nhập lại hoặc đăng xuất tài khoản của chủ.

## 2. Tình trạng kho và văn phòng

- Nhánh `main`, commit đầu nhánh khi bàn giao: `6e8f067`.
- Các thay đổi dưới đây **chưa commit, chưa push**. Bảo toàn chúng; kiểm `git status` và `git diff` trước khi sửa.
- Văn phòng đã được bật lại tại `http://localhost:7788`; trang đang dùng là `/attention.html`. Khi nhận việc, kiểm tra lại vì tiến trình có thể đã dừng sau phiên này.
- Dự án đang chọn lần cuối: `C:\Code\Herness AI`, ID `16a191586d75b4dec3eaa8d3`. Các bộ lọc thanh phiên không đổi dự án này.
- Lần thử Harness đã bị dừng theo lệnh chủ trước khi có lượt Harness mới. Kho Herness AI sạch ở lần kiểm tra sau khi dừng. Không suy từ đó rằng đã thử xong Harness từ đầu đến cuối.
- Không có công việc mới nào được chủ giao ngoài các phần đã hoàn tất bên dưới. Các mục “còn lại” là gợi ý cho lần giao việc tiếp, không phải lệnh tự chạy.

## 3. Những phần đã hoàn tất

### 3.1. Tín hiệu trạng thái cục bộ

- `tools/hook-signal.cjs` nhận JSON từ hook và chỉ ghi thêm dòng vào `workspaces/_signals/claude.jsonl` hoặc `codex.jsonl`.
- Không gọi mạng/model, không trả quyết định cho phép/từ chối. Không lưu prompt, thông báo gốc hoặc câu trả lời: dùng câu cố định theo loại sự kiện để tránh lọt bí mật.
- Giới hạn đầu vào 128 KiB; stdin không kết thúc sau 150 ms thì thoát 0. Lỗi đọc/ghi/JSON cũng không chặn phiên và không in stdout/stderr.
- `lib/session-signals.js` chỉ đọc tối đa 1 MiB phần cuối mỗi file; bỏ dòng hỏng, file liên kết, tín hiệu quá 24 giờ hoặc ở tương lai quá ngưỡng cho phép.
- Chỉ ghép tín hiệu vào **phiên đã có trong nhật ký**, khớp toàn bộ ID, nền tảng và folder. Tín hiệu không được tự tạo phiên.
- `server.js` thêm `signal` vào phiên trong `/attention/state`; chỉ trả loại, thời điểm và câu cố định, không trả nội dung JSON gốc.
- `public/session-attention.js` là nguồn chung cho hàng chờ và các số đếm. Tín hiệu mới hơn lần nhập/phản hồi/hoàn tất mới nhất thay trạng thái cũ. Quyền đứng đầu, tiếp theo chờ nhập, rồi các việc khác và phản hồi. Không tạo thêm câu đoán trùng với tín hiệu đã có; không che câu hỏi trong sổ phát sinh sau tín hiệu.
- “Đã xem tất cả” giữ yêu cầu quyền/chờ nhập trực tiếp; việc xem không có nghĩa đã trả lời hoặc duyệt quyền.

**Giới hạn đã xác minh:** Codex `notify` hiện chỉ báo `agent-turn-complete`. Không dùng `approval-requested` của TUI để khẳng định notify bắt được duyệt quyền. Các yêu cầu duyệt quyền Codex vẫn có thể bị bỏ sót.

Phần Claude đã có bộ đọc và kiểm thử giả: `Notification/permission_prompt` là duyệt quyền; `idle_prompt`, elicitation và `agent_needs_input` là chờ nhập; `Stop` là xong lượt; `UserPromptSubmit`, `PostToolUse`, `PostToolUseFailure` chuyển sang làm tiếp. Thông báo đăng nhập/plugin bị bỏ qua. **Chưa bật hook Claude, không dùng tài khoản Claude để kiểm thật.**

### 3.2. Cấu hình notify Codex

`tools/setup-signals.cjs` hỗ trợ `status`, `enable`, `disable`, có thể chọn tên thư mục Codex đã khai báo:

```powershell
node tools/setup-signals.cjs status .codex-2
node tools/setup-signals.cjs enable .codex-2
node tools/setup-signals.cjs disable .codex-2
```

Công cụ giữ BOM/CRLF và phần cấu hình còn lại, sao lưu trước khi thay đổi, dùng khối đánh dấu riêng. Nếu có notify khác hoặc khối đánh dấu đã bị sửa thì từ chối ghi đè.

- Hồ sơ `.codex-2` **đã bật notify của văn phòng** trước khi chủ đăng nhập lại/mở CLI.
- Bản sao lưu tạo trong lượt này: `.codex-2/config.toml.vp-1793595531805-36fb57.bak`.
- Hồ sơ `.codex` có notify sẵn của **`codex-computer-use.exe`**. Đã giữ nguyên, không thay hoặc nối thêm lệnh. Không làm hỏng công cụ này để thêm thông báo văn phòng.
- Chưa thử notify bằng một lượt model thật; bộ nhận được kiểm với JSON/tiến trình giả. Không hứa mọi ứng dụng desktop hoặc phiên đang mở sẽ phát notify.

### 3.3. “Tự chọn” tài khoản

- `server.js` truyền cùng hàm `liveQuota` của trang Tài khoản AI vào `AgentRunner`.
- `lib/agent-runner.js` ưu tiên hạn mức trực tiếp; thiếu hoặc lỗi thì lùi về `codexQuota` từ nhật ký. Một thư mục dùng chung một lần hỏi trong đợt làm mới.
- Email được chuẩn hóa và băm thành định danh nhóm nội bộ. Nhãn/lý do dùng email đã che qua `displayEmail`; trạng thái không xuất email gốc.
- `lib/auto-profile.js` coi những hồ sơ cùng tài khoản là một ứng viên: đại diện đầu tiên dùng được, cộng token văn phòng, lấy mức sử dụng cao nhất để tránh chọn số cũ ở hồ sơ khác. Lỗi kết nối giữ nhóm tài khoản đã biết; email mới trả về cập nhật lại nhóm.
- Cấu hình cục bộ đã đổi nhãn hồ sơ phụ sang “hồ sơ phụ”, nhưng **giữ ID `codex-2106`** để giữ liên kết lịch sử. ID này hiện trỏ vào `.codex-2`/tài khoản 2004: không suy tài khoản từ tên ID.
- `VP_LIVE_QUOTA=0` vẫn tắt hỏi Codex thật trong máy chủ kiểm thử.

Hướng dẫn mở hai CLI và các màn hình đã gặp nằm tại `docs/DANG-NHAP-HAI-CODEX.md`. Chủ tự thao tác đăng nhập. Đã hướng dẫn bỏ qua cập nhật, tiếp tục không tin các hook chưa rà soát, và chọn “Run without daemon this time” khi CLI báo khác thiết lập dịch vụ chung; không khởi động lại daemon đang phục vụ các phiên khác.

### 3.4. Menu kính và phân phiên theo folder — yêu cầu mới nhất

Chủ phản ánh menu chọn trong thanh phiên bị xám, thô và lệch theme. Ảnh thực tế là bộ chọn tài khoản. Đã sửa trong `public/session-rail.js` và `.css`:

- Thay select mặc định của hệ điều hành bằng menu kính, dùng màu/bo góc của theme hiện có. Nền menu đủ đậm để chữ bên dưới không xuyên qua gây khó đọc.
- Hai bộ chọn **Tài khoản** và **Folder**, kết hợp được với tìm kiếm phiên/đường dẫn. Lựa chọn được nhớ trong trình duyệt.
- Hỗ trợ mũi tên, Home/End, Enter/Space; Escape trả focus, Tab/bấm ngoài đóng menu. Tự làm mới không thay phần menu đang có focus.
- Giữ thứ tự **Chờ bạn / Đang làm / Rảnh**. Trong mỗi trạng thái, nhóm theo **toàn bộ đường dẫn folder**, không theo tên cuối đường dẫn.
- Hiện tên folder, đường dẫn đầy đủ và số phiên trong nhóm. Hai folder cùng tên ở vị trí khác nhau vẫn tách riêng. Phiên con Claude nằm dưới đúng phiên cha.
- “Đã xem hết” của thanh phiên chỉ áp dụng cho những phiên đang lọc, không xóa phản hồi ngoài bộ lọc.
- Footer đếm số phiên/folder đang hiển thị. Các số chờ xử lý trên điều hướng vẫn là số toàn máy, dùng nguồn chung như trước.

`public/attention.js`, `attention.html`, `operations.css` cũng hiển thị đường dẫn trên từng thẻ, tìm được bằng đường dẫn và đếm folder bằng đường dẫn thay vì tên trùng nhau. Bộ lọc bên trái **chỉ lọc thanh phiên**, không đổi dự án đang chọn hoặc tự lọc cả khung chính.

## 4. Bản đồ thay đổi chưa commit

Các file đã sửa:

- Máy chủ và chọn tài khoản: `server.js`, `lib/agent-runner.js`, `lib/auto-profile.js`.
- Giao diện/hàng chờ: `public/session-attention.js`, `public/session-rail.js`, `public/session-rail.css`, `public/attention.html`, `public/attention.js`, `public/operations.css`.
- Kiểm thử: `tools/verify-auto-profile.cjs`, `tools/verify-operations.cjs`.
- Tài liệu: `HUONG-DAN-CUC-BO.md`, `.agents/skills/van-phong-ai-check/SKILL.md`; bản bàn giao cũ có thêm chỉ dẫn tới bản này.

Các file mới cần đi cùng thay đổi nếu sau này commit:

- `lib/session-signals.js`.
- `tools/hook-signal.cjs`, `tools/setup-signals.cjs`, `tools/verify-signals.cjs`.
- `docs/DANG-NHAP-HAI-CODEX.md` và file bàn giao này.

`config.json`, `work/`, `workspaces/` bị bỏ qua trong Git. Không thêm chúng hoặc bản sao cấu hình cá nhân vào commit. Không tự commit/push khi chủ chưa giao.

## 5. Kiểm chứng đã làm và cách chạy lại

Các bài sau đã PASS bằng dữ liệu/tiến trình/máy chủ giả trong lượt này:

```powershell
node tools/verify-signals.cjs
node tools/verify-auto-profile.cjs
node tools/verify-operations.cjs
node tools/verify-runner.cjs
node tools/verify-model-router.cjs
node tools/verify-home.cjs
node tools/verify-account-usage.cjs
node tools/verify-projects.cjs
```

`verify-operations` và `verify-home` đã chạy lại sau phần sửa thanh phiên. Kiểm cú pháp JS và `git diff --check` đạt. **Không khẳng định đã chạy lại toàn bộ verify trong lượt này.** Trước commit, làm các kiểm tra mà `AGENTS.md` yêu cầu. `verify-local.cjs` dành cho bản mẫu, không chạy như bài kiểm tra tổng quát khi chọn dự án thật.

Môi trường Codex từng chặn socket loopback: bài HTTP thất bại ở bước kết nối, sau khi chạy với quyền kết nối cục bộ thì đạt. Phân biệt giới hạn môi trường với lỗi sản phẩm; không làm lỏng Host/Origin để vượt qua bài kiểm tra.

Kiểm tra trình duyệt thật, không cài thư viện mới:

- `work/check-signals-browser.mjs`: nhãn trực tiếp/thứ tự, mở đúng ID bằng launcher giả, không che quyền/chờ nhập khi Đã xem, trạng thái mới xóa quyền cũ; trang Tài khoản AI thực hiển thị đủ hai email đã che khác nhau.
- `work/rail-refresh/check.mjs`: menu, bàn phím, focus khi polling, kết hợp tài khoản/folder và nhớ sau tải lại, hai folder trùng tên, tìm đường dẫn, số đếm, thẻ chính có đường dẫn, mở đúng ID bằng launcher giả, trạng thái trống, không tràn ngang ở **1440/768/390 px**.
- Ảnh và báo cáo tại `work/signals-browser/`, `work/rail-refresh/before/`, `work/rail-refresh/after/`. Đã xem ảnh thực tế và chỉnh lại độ đậm menu sau lần đầu.
- Inspector cuối tại `work/rail-refresh/after/final/report.json`: **0 FAIL, 3 WARN** sau khi cho phép kính/gradient/bóng nút và bóng lớp nổi theo theme đã được chủ chọn. Các cảnh báo còn lại là nền/viền theme hiện có và hai danh sách có độ dài khác nhau; không kéo giãn thẻ rỗng để cân bằng.

Các script trong `work/` là bằng chứng cục bộ, không nằm trong Git và phụ thuộc helper Chrome của skill trên máy này. Kiểm tra tồn tại trước khi dùng lại. Không nhầm launcher giả với bằng chứng mở phiên thật hoặc chạy Harness thật.

## 6. Ranh giới cần giữ

- Theo `AGENTS.md`: `server.js`/`lib/` chỉ đọc nhật ký và sổ; thao tác ghi nằm trong `tools/`, giao diện trong `public/`. Không thêm thư viện ngoài hoặc đưa dữ liệu riêng ra dịch vụ khác.
- **Giữ theme glass bubble và thanh điều hướng ngang.** Chủ đã chọn rõ; không đổi sang giao diện phẳng theo gợi ý của skill thiết kế.
- Giao diện dùng `textContent`/`createElement` cho dữ liệu, không `innerHTML` với dữ liệu từ phiên.
- Chỉ nghe `127.0.0.1`; giữ kiểm Host/Origin và POST JSON, ràng buộc dự án/thế hệ/phiên cho thao tác máy.
- Văn phòng chỉ kiểm tồn tại `auth.json`, không mở nội dung. Email gốc chỉ ghép trong máy chủ; chỉ hiển thị dạng che. Giữ SQL 9Router ở SELECT cột cho phép, không đọc khóa hay cột dữ liệu nhạy cảm.
- Giữ ID phiên đầy đủ và folder đúng nguồn; tên ngắn/tên folder không phải định danh. Đường dẫn/nội dung hội thoại chỉ hiện ở các trang cục bộ đã dành cho việc đó.
- Giữ notify hiện có của hồ sơ chính. Không bật hook Claude hoặc sử dụng tài khoản Claude đang bị chủ cấm dùng.
- Các trang đã ẩn vẫn giữ lại: agent, congviec, hopthu, noiquy, environment. Chủ chưa duyệt xóa.

## 7. Việc tiếp theo, khi chủ giao

1. **Trước tiên nhận phản hồi của chủ về menu và cách nhóm folder.** Phần sửa đã hoàn tất, không có lỗi kiểm thử đang chờ xử lý.
2. Nếu chủ muốn kiểm thông báo thật: thống nhất một lượt Codex nhỏ trên tài khoản được phép dùng. Hiện mới chứng minh bộ nhận bằng giả lập; chưa có bằng chứng notify chạy từ đầu đến cuối bằng lượt model thật.
3. Nếu chủ muốn báo trực tiếp cho hồ sơ chính: xem xét cách tích hợp mà vẫn giữ `codex-computer-use.exe`. Chưa có quyền thay/ghi đè notify đó. Không hứa notify có thể bắt duyệt quyền Codex.
4. **Kiểm nút Mở phiên với tài khoản phụ khi được giao:** mã hiện gửi URI `codex://threads/<ID>` cho Codex; kiểm thử hiện mới xác nhận đúng ID bằng launcher giả. Chưa xác minh ứng dụng desktop đang dùng `.codex` có mở đúng phiên thuộc `.codex-2` hay không. Nếu không, cần cách mở CLI đúng CODEX_HOME; chưa triển khai trong lượt này.
5. Chỉ quay lại thử Harness hoặc cấu hình Claude khi chủ cho phép lại. Nếu được giao, dùng harness hiện có, giữ duyệt quyền và dừng trước accept để chủ xem; không tạo bộ điều phối khác.
6. Chế độ toàn máy cho văn phòng 3D, xóa trang ẩn, tối ưu quét đầu và mở rộng hội thoại gần nhất vẫn là các ý tưởng trong bản cũ, chưa được giao triển khai ở lượt này.

Tài liệu tham khảo cho giới hạn đã kiểm: [Codex Authentication](https://developers.openai.com/codex/auth/) và [Codex Advanced configuration — Notifications](https://developers.openai.com/codex/config-advanced/).
