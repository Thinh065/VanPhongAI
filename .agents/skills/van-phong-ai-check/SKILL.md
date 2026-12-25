---
name: van-phong-ai-check
description: Kiểm tra hồi quy văn phòng AI tại C:/Code/van-phong-ai sau khi sửa bộ đọc nhật ký, chuyển dự án, hòm thư, phần chọn file cho agent hoặc kiểm tra môi trường. Dùng cho lỗi bỏ sót/gộp phiên, lẫn trạng thái và bộ theo dõi không dừng; kiểm thử với dữ liệu giả lập trước khi kiểm tra dự án thật.
---

# Kiểm tra văn phòng AI

Thư mục gốc là ba cấp trên thư mục chứa SKILL.md này. Mã sản phẩm nằm trong thư mục gốc; dùng đường dẫn tuyệt đối khi chạy.

## Kiểm thử thường dùng

Chạy `node <gốc>/tools/verify-projects.cjs`. Script tự tạo thư mục người dùng và hai dự án giả lập trong work/, mở cổng thử 7799, rồi dừng tiến trình thử. Giữ phiên văn phòng thật trên 7788 nguyên trạng. Nếu 7799 đã được tiến trình khác dùng, báo xung đột thay vì dừng tiến trình đó.

Chỉ kết luận đạt khi lệnh trả mã 0 và dòng PASS. Bài kiểm thử sở hữu các điều kiện: đường dẫn Windows mở rộng, Claude có bản ghi mở đầu trước cwd, từ chối nguồn sai dự án hoặc vượt giới hạn, hai phiên trùng tiền tố vẫn tách biệt, đổi A/B không lẫn thư, bộ cũ và SSE dừng, yêu cầu chuyển đồng thời bị chặn, dữ liệu và lựa chọn được giữ sau khởi động lại.

Nếu thất bại, dùng lỗi làm đầu mối, sửa tại lớp sở hữu hành vi rồi chạy lại. Giữ định danh bằng toàn bộ ID phiên; mã ngắn chỉ để hiển thị. Không thay kiểm tra dự án bằng quét rộng toàn bộ lịch sử để làm test xanh.

## Khi yêu cầu kiểm tra văn phòng đang chạy

Đọc `/workspace/status` trước. Nếu văn phòng chưa bật và việc bật đã được giao, dùng `scripts/start-local.ps1`; khi cần dừng, dùng `scripts/stop-local.ps1` để tránh dừng nhầm ứng dụng.

`tools/verify-local.cjs` chỉ áp dụng khi đang ở bản mẫu có thư thử đã hoàn tất. Nó có gửi yêu cầu không hợp lệ và kiểm tra dữ liệu mẫu; không chạy nó như bài kiểm tra tổng quát trên dự án thật.

Chỉ đọc nhật ký thật hoặc chuyển dự án thật khi người dùng đã chỉ định phạm vi đó. Script `work/verify-tagzin-live.cjs` là bằng chứng riêng của lần kiểm tra TAGZIN, không phải mặc định của skill: nó đọc TAGZIN và chuyển TAGZIN → mẫu → rời → TAGZIN. Đọc script trước khi tái dùng và bảo toàn lựa chọn hiện tại theo yêu cầu người dùng.

Kết quả đúng từ API và metadata không thay thế kiểm tra trực quan. Nếu trình duyệt bị tắt, báo rõ phần chưa nhìn được. Trạng thái làm/rảnh/nghỉ suy ra từ log; không gọi đó là bằng chứng agent đang thực thi.

## Ranh giới

Giữ dữ liệu thử, log và sổ văn phòng trong thư mục văn phòng. Không sửa TAGZIN, AGENTS.md/CLAUDE.md của dự án khác, cấu hình cá nhân hoặc toàn cục. Skill không cấp quyền gửi việc, mở agent, cài hook, dùng API trả phí hay công khai máy chủ.

Báo ngắn gọn: hành vi đã kiểm chứng, bài kiểm thử đạt/thất bại, dự án hiện đang chọn và giới hạn còn lại. Không in nội dung hội thoại hoặc bí mật để làm bằng chứng.
## Khi sửa luồng agent thực thi

Chạy thêm `node <gốc>/tools/verify-runner.cjs`. Bài này chỉ dùng tiến trình giả lập, không gọi model: kiểm tra đầu vào chỉ gồm metadata, không kế thừa biến khóa API, cờ CLI chỉ đọc/công cụ tắt, không chạy trùng, một tác vụ tại một thời điểm, sự kiện camelCase/snake_case, kết quả/hòm thư theo dự án, lỗi, hủy, timeout và dừng con khi văn phòng mất kết nối. Bài kiểm thử không thay thế xác minh bằng model thật.

Trang giao việc là `/agent.html`; trạng thái là `/runner/status`. Việc gửi `/runner/start` dùng hạn mức tài khoản ChatGPT đã đăng nhập và gửi câu hỏi cùng tên các mục cấp đầu của dự án; chỉ làm trong phạm vi người dùng đã giao. Sau lỗi hoặc auto-review từ chối, giữ trạng thái thật và báo nguyên nhân, không đổi sang đường gọi khác để chạy lại. Lượt lỗi không được ghi thành hoàn tất.
## Khi sửa phần chọn file cho agent

Chạy `node <gốc>/tools/verify-project-files.cjs` và `node <gốc>/tools/verify-file-api.cjs`. Hai bài dùng file/dự án giả và không gọi model thật. Kiểm chứng phạm vi folder, liên kết/chuyển hướng/ADS, tên nhạy cảm và dấu hiệu khóa, UTF-8/kích thước, xác nhận trước khi gửi, bản xem trước bất biến/đúng dự án/hết hạn, chống chạy trùng, chỉ nội dung đã chọn được truyền, và tham chiếu file/dòng. Bài HTTP mở cổng thử tự chọn và dừng khi xong.

Nội dung thật chỉ được gửi khi người dùng chọn file, xem trước và xác nhận trên web trong phạm vi đã giao. `/runner/files` chỉ liệt kê tên và metadata; `/runner/preview` đọc các file được chọn vào RAM cục bộ; `/runner/start` là bước gửi tới Codex. Không dùng một lần duyệt đọc nhật ký hoặc danh sách folder làm quyền gửi nội dung mã nguồn. Bản xem trước phải bị vô hiệu khi đổi dự án; giữ hash và số dòng làm dấu vết, không lưu riêng toàn bộ nội dung nguồn vào lịch sử tác vụ.

Kiểm tra tên file và số dòng của căn cứ chỉ xác minh phạm vi, không chứng minh kết luận của model là đúng. Nếu thiếu hoặc sai tham chiếu, giữ kết quả với lưu ý thay vì gắn nhãn đã xác minh.
## Khi sửa kiểm tra môi trường

Chạy `node <gốc>/tools/verify-environment.cjs` và `node <gốc>/tools/verify-environment-api.cjs`. Hai bài dùng dữ liệu và tiến trình giả lập, không gọi model hay chạy Python của dự án. Bài HTTP mở cổng thử tự chọn rồi dừng khi xong. Kiểm chứng kế hoạch đúng dự án/thế hệ/hết hạn/một lần dùng, xác nhận rõ ràng, chống chạy trùng, khóa với tác vụ model, hủy/timeout/giới hạn đầu ra, định danh executable, metadata và kết quả tách theo dự án.

Trang `/environment.html` dùng luồng lập kế hoạch → duyệt → chạy → kết quả. API ở `/environment/{status,plan,start,cancel}`. Luồng metadata chỉ chạy Python hệ thống ở vị trí cài đặt được nhận diện với `-I -S --version`, trong folder trống riêng của văn phòng; metadata chỉ dành cho các mục cố định trong kế hoạch. Luồng metadata không thực thi mã dự án hoặc gói trong `.venv`. Skill không tự cấp quyền cài gói, nhập mô-đun dự án, chạy backend hoặc lệnh tùy ý.

Đổi/rời dự án phải hủy kiểm tra đang chạy và vô hiệu kế hoạch cũ. Đọc kết quả đã lưu trước khi cân nhắc chạy thật lại. Chỉ thực hiện lượt thật trong phạm vi người dùng đã giao; tệp môi trường có mặt không chứng minh gói đã cài hoặc backend hoạt động.

### Báo cáo thử backend đã được duyệt riêng

Khi sửa cách hiển thị bằng chứng backend, chạy thêm `node <gốc>/tools/verify-backend-report.cjs`; bài HTTP môi trường cũng kiểm tra báo cáo không lẫn khi đổi/rời dự án. Hai bài chỉ đọc bằng chứng giả lập, không chạy backend. Báo cáo `environment/backend-smoke.json` nằm trong vùng riêng của dự án; chỉ các trường cho phép được đưa lên web. Trạng thái đạt phải có kết quả gói/runtime, HTTP health 200, cấu hình hợp lệ, xác nhận đã dừng, không đổi nguồn và không có kết nối ngoài localhost. Kết quả này là lịch sử, không phải giám sát tiến trình.

`work/verify-tagzin-backend.py` là bằng chứng của lượt TAGZIN được duyệt riêng: nó nạp cấu hình, chạy Python của .venv và thử backend, khác với kế hoạch metadata trên web. Không tự chạy lại script này như bài hồi quy; cần phạm vi người dùng cho phép thực thi backend. Không suy từ HTTP health thành kết nối Supabase, đăng nhập hoặc dịch vụ Goong đã hoạt động.


### Khi sửa thao tác thử backend trên web

Chạy `node <gốc>/tools/verify-backend.cjs`, `node <gốc>/tools/verify-backend-api.cjs`, `node <gốc>/tools/verify-backend-process.cjs` và `node <gốc>/tools/verify-backend-ui.cjs`. Bộ điều phối/API/UI dùng dự án và tiến trình giả; bài process dùng Python hệ thống với package giả trong work/, không chạy TAGZIN. Chỉ kết luận đạt khi các lệnh trả 0/PASS. Giữ kiểm chứng trực quan riêng; bài DOM giả không thay thế nhìn giao diện.

`/backend/plan`, `/backend/start`, `/backend/cancel` sở hữu luồng xem kế hoạch → duyệt → chạy → tự dừng. Hiện chỉ cho TAGZIN đã định danh, folder Backend. Kế hoạch 5 phút, một lần dùng, ràng buộc dự án/thế hệ, mã/config/interpreter/runner. Không nhận lệnh, executable, args hoặc folder tùy ý. Tác vụ model, metadata và thử backend khóa lẫn nhau. Đổi/rời phải chờ tiến trình thử dừng và xóa kế hoạch cũ; pipe EOF khiến Python tự thoát nếu văn phòng bị tắt. Hủy, timeout và gián đoạn không được ghi thành đạt.

Lượt thử này nạp mã và .env cục bộ, dùng Python hệ thống -I -B -S và gói trong .venv; bỏ qua .pth/sitecustomize. Chỉ localhost, một process/cổng riêng, không subprocess/reload/install/cloud/model. Giữ giá trị cấu hình và stderr kín. Python 3.10 có probe phiên bản Windows bằng subprocess: chặn bằng PermissionError để thư viện dùng cách dự phòng native; một lỗi bị chặn chưa được xử lý vẫn phải làm lượt thử thất bại. Giữ bài hồi quy này cùng kiểm tra chặn mạng/ghi dự án và EOF.

Tiến trình/thời điểm/trạng thái lượt gần nhất ở environment/backend-run.json; kết quả đã lọc ở backend-smoke.json. Trang environment hiển thị riêng tiến trình hiện tại và bằng chứng đã hoàn tất. Chỉ một lượt thật khi cần và đã được người dùng giao; `work/verify-tagzin-backend-web.cjs` thực sự chạy backend, không phải bài hồi quy mặc định. HTTP health không xác minh khóa/schema/RLS, đăng nhập hoặc dịch vụ địa chỉ.


### Khi sửa lịch sử kiểm chứng

Chạy `node <gốc>/tools/verify-check-history.cjs`, `node <gốc>/tools/verify-environment-api.cjs`, `node <gốc>/tools/verify-backend.cjs` và `node <gốc>/tools/verify-backend-ui.cjs`. Dùng dữ liệu/tiến trình giả, không chạy lượt thật chỉ để tạo lịch sử. Kiểm chứng ghi một lần theo ID sau trạng thái kết thúc, không ghi bước tiến trình, giữ nguyên bản ghi kết thúc khi gửi lại; khôi phục trạng thái gián đoạn; không lẫn khi đổi/rời dự án; chỉ trường cho phép được lưu và trả về.

Bản tóm tắt nằm tại workspaces/<id>/environment/history/<run-id>.json. `/environment/history?projectId=<id>` chỉ đọc cho dự án đang chọn; GET nhận lại các lượt gần nhất còn trong latest.json/backend-run.json vào lịch sử nhưng không thực thi kiểm tra. Không tuyên bố khôi phục những lượt cũ đã bị ghi đè. API chia trang 50 bản theo thời điểm, vẫn giữ mọi bản trên đĩa. Bộ lọc kind/status/q tìm trong toàn bộ lịch sử trước khi chia trang; page chọn trang cũ hơn. Từ khóa không dấu được chuẩn hóa, không chạy regex từ đầu vào. Lỗi đọc/ghi lịch sử phải được báo, không đưa stderr, cấu hình hoặc nội dung nguồn vào bản ghi. DOM giả chỉ xác minh logic, không thay kiểm tra trực quan.


#### Chi tiết từng lượt

Mỗi history/<run-id>.json có thể kèm details đã lọc. `/environment/history/detail?projectId=<id>&runId=<run-id>` chỉ đọc đúng lượt của dự án đang chọn, không chạy kiểm tra. Danh sách vẫn trả bản tóm tắt; giao diện dùng disclosure và tải chi tiết khi mở. Giữ kiểm tra ID/namespace, file thường, kích thước, projectId và danh sách trường cho phép; không đưa lỗi thô/config/source vào chi tiết.

Bản tóm tắt terminal giữ nguyên. Chỉ bổ sung details còn thiếu khi ID, loại, projectId, trạng thái, folder và timestamps khớp hoàn toàn; chi tiết đã có không bị thay thế. Metadata cũ có thể nhận lại dữ liệu từ latest.json. Backend mới gắn evidence của chính lượt vào backend-run.json trước khi lưu lịch sử. Không gán backend-smoke cũ cho một run chỉ dựa vào thời điểm gần nhau; nếu thiếu liên kết thì trả available=false và ghi rõ chỉ còn tóm tắt.

Các bài history/API/backend/UI hiện kiểm tra bổ sung chi tiết, tính bất biến, không lộ secret, đọc sai dự án/ID, evidence backend cùng lượt, lazy-load/cache và lượt cũ thiếu dữ liệu. Không chạy TAGZIN thật chỉ để thêm bằng chứng cho tính năng đọc lịch sử.


## Khi sửa luồng đề xuất sửa mã

Chạy `node <gốc>/tools/verify-proposals.cjs`, `node <gốc>/tools/verify-proposal-api.cjs`, `node <gốc>/tools/verify-proposal-ui.cjs` cùng bài runner/file đang bị ảnh hưởng. Dùng agent giả, không gửi source thật hoặc gọi model chỉ để kiểm tra giao diện. Diff có bài `git apply --check` trên fixture, không áp dụng vào dự án thật.

Chế độ `propose-changes` bắt buộc chọn file, xem trước và confirmFiles như selected-files. Model chỉ nhận snapshot đã chọn, không có công cụ. JSON đề xuất chỉ gồm summary và changes (path/oldText/newText), tối đa 8 chỉnh sửa và 32 KiB tổng đoạn gốc/thay thế. Mỗi oldText phải khớp duy nhất và không chồng lấn trong đúng file đã gửi. Không tạo/xóa/đổi tên file. Giữ output thô trong RAM; chỉ lưu đề xuất đã kiểm tra, không lưu JSON lỗi hoặc có dấu hiệu secret. Hash đề xuất bao gồm mô tả và diff đã tạo trên máy chủ.

`POST /runner/review` ràng buộc projectId/generation/taskId/proposalHash và quyết định. Đồng ý cần confirmReview và nguồn hiện tại khớp các hash đã gửi; nếu đổi/mất/bị chặn thì lưu stale và yêu cầu đề xuất mới. Quyết định lặp cùng bản là idempotent; quyết định đối nghịch bị chặn. Duyệt/từ chối chỉ ghi sổ trong văn phòng, không áp dụng diff, chạy test, cài gói hoặc sửa dự án. Áp dụng là bước riêng, xem mục dưới. Bản duyệt là lịch sử của đề xuất tại thời điểm duyệt, không phải chứng nhận mã đúng hoặc có thể áp dụng sau này mà không kiểm tra nguồn lại.

Kiểm thử UI giữ diff mở khi polling, checkbox trước approve và đúng hash; kiểm thử API giữ origin/project guards. Lượt model thật chỉ chạy khi người dùng chọn/xem trước/xác nhận dữ liệu trong phạm vi đã giao; tài khoản có dùng hạn mức. Sau hoàn tất báo rõ giả lập hay thật, chưa áp dụng mã và giới hạn kiểm thử.


### Lọc, phân trang, tải báo cáo và patch, ghi chú duyệt

Lịch sử nhận kind (all/metadata/backend), status trong tập trạng thái terminal, q tối đa 120 ký tự và page là số nguyên dương. Phải lọc trước phân trang, trả matched/total/page/pages; không xóa bản ghi ngoài trang. UI bỏ phản hồi cũ nếu các yêu cầu lọc trả về lệch thứ tự; đổi bộ lọc/lượt mới trở về trang đầu.

`/environment/history/export` chỉ xuất báo cáo text đã lọc theo projectId/runId. `/runner/proposal/export` chỉ xuất patch theo projectId/taskId/proposalHash đã kiểm tra; dùng cùng lớp đọc/kiểm tra đề xuất với review. Các đường tải là GET cục bộ có origin/project guards, attachment/no-store và không chạy lại hoặc áp dụng. Tên file tải chỉ dùng ID hợp lệ. Báo cáo ghi thời điểm UTC và giới hạn health/metadata; không xuất config values/stderr/source.

Review nhận note tùy chọn, tối đa 600 ký tự, chặn control và dấu hiệu credential. Ghi chú không đi tới model, không thuộc hash diff; nó gắn với quyết định đã lưu. Lặp cùng quyết định chỉ idempotent khi note giống nhau; đổi note/quyết định sau khi ghi bị chặn. Polling giữ bản nháp note và diff đang mở; khi quyết định xong, note chỉ đọc.

Kiểm tra các nhánh này bằng verify-check-history, verify-environment-api, verify-backend-ui, verify-proposals, verify-proposal-api và verify-proposal-ui. Dùng fixture >50 lượt để chứng minh lọc toàn bộ và trang sau; thử tải sai dự án/hash, secret trong note, tải không sửa file và quyết định lặp. Không dùng model thật cho việc thêm nút xuất/lọc.

### Áp dụng đề xuất và khôi phục

Chạy `node <gốc>/tools/verify-proposal-apply.cjs` cùng verify-proposals, verify-proposal-api và verify-proposal-ui. Bài này dùng dự án fixture và agent giả, có ghi file trong work/. Không dùng nó để ghi dự án thật.

`POST /runner/apply` (confirmApply) và `POST /runner/rollback` (confirmRollback) ràng buộc projectId/generation/taskId/proposalHash, chỉ chạy khi văn phòng rảnh (không có tác vụ model/metadata/backend, không đang đổi dự án). `lib/proposal-apply.js` sở hữu luồng: chỉ đề xuất approved; đọc lại từng file bằng cùng bộ kiểm tra phạm vi/liên kết/secret, so hash nội dung với baseSha256, dựng lại nội dung từ diff và so afterSha256; giữ BOM và CRLF/LF gốc, từ chối file xuống dòng lẫn lộn. Kiểm tra toàn bộ trước khi ghi file đầu tiên.

Bản gốc byte-exact lưu ở workspaces/<id>/backups/<task-id>/<apply-id>/; trạng thái `applying` được ghi trước khi sửa dự án. Mỗi file ghi qua file tạm cùng folder rồi đổi tên, chỉ khi byte hiện tại đúng bản mong đợi, và đọc lại sau khi ghi. Lỗi giữa chừng khôi phục các file đã ghi (failed); không khôi phục được thì partial. Khôi phục chỉ ghi file còn đúng byte đã áp dụng; nếu có file bị sửa sau đó thì từ chối toàn bộ, không ghi đè. Áp dụng/khôi phục lặp là idempotent; có thể áp dụng lại sau rolled_back/failed nếu nguồn vẫn khớp.

Một lần duyệt đề xuất không phải quyền áp dụng: người dùng phải tích xác nhận ghi riêng trên web. Không tự áp dụng vào TAGZIN hoặc dự án thật nào khi người dùng chưa giao rõ dự án/file đó. Áp dụng không chạy test hay build; báo người dùng kiểm chứng bằng test của dự án.

## Khi sửa hồ sơ model hoặc router

Chạy `node <gốc>/tools/verify-model-router.cjs` cùng verify-runner, verify-proposals, verify-proposal-api và verify-proposal-ui. Bài dùng một router giả tương thích OpenAI trên cổng loopback tự chọn và tiến trình giả cho Codex; không gọi model thật, không tốn hạn mức.

`lib/model-providers.js` sở hữu danh sách hồ sơ (`modelProfiles` trong config.json). Hồ sơ đầu luôn là Codex gpt-6.1-sol/high như cũ. Hồ sơ `codex-cli` có thể có `home` (CODEX_HOME riêng, tức một lần `codex login` riêng cho tài khoản ChatGPT khác). Hồ sơ `http-router` chỉ nhận `baseUrl` http trên 127.0.0.1/localhost, `model`, `apiKeyFile` tuyệt đối (đọc mỗi lượt, không lưu vào task/status) và `maxOutputTokens`. Trang web chỉ thấy id/label/provider/model/effort.

Đường router gọi `POST <baseUrl>/v1/chat/completions` không stream, cùng prompt và cùng rào chắn với đường Codex: chỉ nội dung đã chọn, không công cụ, giới hạn 1 MB đầu ra, lọc secret, một tác vụ một lúc. Hủy/đổi dự án/timeout dùng AbortController. Lỗi HTTP chỉ lưu mã trạng thái và `error.message` đã cắt, không lưu body. Đề xuất sửa mã qua router được bóc đúng một lớp ```json bên ngoài rồi vẫn qua `buildProposal` nghiêm ngặt; văn xuôi bị từ chối.

Router và tài khoản do người dùng cài, đăng nhập và chịu trách nhiệm điều khoản; skill không cấp quyền cài 9Router, đăng nhập hộ hay mở router ra ngoài localhost. `CODEX_HOME` được truyền tới CLI nhưng chưa kiểm chứng với Codex thật rằng `--ignore-user-config` vẫn đọc auth.json ở đó; cần một lượt thật trong phạm vi được giao để xác nhận.

## Khi sửa danh sách nhân sự AI (gộp phiên trùng tiêu đề)

Chạy `node <gốc>/tools/verify-staff-grouping.cjs` cùng verify-projects và verify-local. Bài dùng người dùng giả, hai dự án giả, cổng tự chọn; không đọc `~/.codex`/`~/.claude` thật và không đụng cổng 7788. `verify-local.cjs` mặc định gọi cổng 7788; muốn chạy trên văn phòng mẫu riêng thì đặt `VP_VERIFY_PORT` (dựng `office-server.js` với `VP_CONFIG_FILE` trỏ bản sao config có `keepHours` lớn vì nhật ký trong `demo/` đã quá 24 giờ).

Quy tắc gộp nằm trong `office-server.js` (`groupKeys`, `groupRows`), mọi API đọc từ `snapshot()` nên dùng chung danh sách đã gộp:
- Phiên cùng nền tảng (codex/claude) và cùng tiêu đề chuẩn hóa (trim, gộp khoảng trắng, không phân biệt hoa thường; `normTitle` trong `lib/project-sources.js`) thành một thẻ. Tiêu đề rỗng hoặc mặc định "Codex <mã>"/"Claude <mã>" (`isDefaultTitle`) không gộp.
- Trường thêm trên mỗi nhân sự trong `/state`, `/events`, `/docs`: `count`, `members` (`{sessionId, session, status, lastActiveAt, host}`, mới nhất trước) và `archived`; mọi trường cũ giữ nguyên. Thẻ gộp lấy `name`, phòng, vị trí, `session`/`sessionId` của phiên mới nhất; `status` là mạnh nhất (đang làm > chờ/chặn > rảnh); `key` là mã phiên tạo sớm nhất nên vẫn dùng được cho nhắn tin. Thẻ chủ văn phòng có `count: 1`, `members: []`.
- `archived: true` khi mọi phiên của thẻ rảnh quá 6 giờ (hằng `ARCHIVE_AFTER`). `/state` vẫn trả thẻ archived nhưng `staffCounts` (`cards, sessions, active, waiting, idle, archived`) chỉ đếm thẻ chưa archived; `/tongquan` ẩn thẻ archived nếu không còn việc.
- Token (`lib/perf.js`), tin nhắn gửi/nhận, mã người nhận của `/chat/status` (`outbox[].to`), sự kiện, lượt DEV, người giữ DEV và hộp hỏi đều đổi mã phiên sang mã thẻ; token và tin nhắn cộng dồn cả nhóm.
- Dòng trạng thái (`lastText`): chủ văn phòng chỉ "Có mặt"/"Vắng", không bao giờ có nội dung phiên. Nhân sự AI tối đa 80 ký tự, một dòng, bỏ Markdown/JSON, cắt bằng "…"; nếu việc đang làm là tin nhắn người dùng dài hơn 80 ký tự thì hiện "Đang xử lý yêu cầu". Lời nhắc tự động của Guardian review ("The following is the Codex agent history…") không còn được tính là người gõ. Nội dung đầy đủ chỉ nằm ở `events` (trang Tin nhắn).

Bài kiểm thử khẳng định: năm phiên "Guardian review" (hai gần, ba rảnh > 6 giờ) thành một thẻ `count` 5, trạng thái mạnh nhất, không archived; phiên toàn cũ archived và không vào số đếm (cả trong một dự án chỉ có phiên cũ); phiên không tiêu đề không gộp, cùng tên khác nền tảng không gộp; token gộp 5 × 1100; chip/outbox/sự kiện chỉ còn một mã thẻ; marker `TRANSCRIPT_MUST_NOT_SHOW` đặt trong transcript không xuất hiện ngoài `events`; mọi `lastText` ≤ 80 ký tự một dòng.

## Khi sửa trang Tài khoản AI

Chạy `node <gốc>/tools/verify-account-usage.cjs` (dữ liệu giả trong `work/`: SQLite 9Router giả, hai home Codex, runs và harness giả; có bài HTTP kiểm `/accounts/usage` 200 và Origin lạ ⇒ 403), rồi hồi quy verify-projects, verify-proposal-api, verify-model-router.

`lib/account-usage.js` chỉ đọc (hạn mức trực tiếp qua `lib/codex-live.js` là `codex app-server` tự đọc đăng nhập; tham số `live` của `collect`). Giữ bất biến: email từ Codex hoặc 9Router chỉ dùng để ghép thẻ trong máy chủ, ra ngoài chỉ ở dạng `displayEmail`/`maskEmail`; SELECT liệt kê cột, không `SELECT *`, không chọn `data`/`apiKey`/`meta`; không đọc `auth.json`; không trả đường dẫn đầy đủ, email chưa che, token hay nội dung hội thoại; thiếu hoặc hỏng DB 9Router thì thêm `notes`, không ném lỗi. Bài kiểm thử khẳng định ba chuỗi đánh dấu (token đăng nhập, apiKey, auth.json) không xuất hiện trong JSON. Trang `public/taikhoan.js` chỉ dùng textContent/createElement. Lượt qua router đã nằm trong số 9Router nên mục "lượt của văn phòng" mang cờ `overlap` và không cộng vào tổng.

## Khi sửa thợ harness hiện như nhân sự

Chạy `node <gốc>/tools/verify-harness-staff.cjs` cùng verify-staff-grouping và verify-projects. Bài dùng `state.json` giả trong `work/` và dựng `server.js` trên cổng tự chọn; không gọi model, không đụng cổng 7788 hay `workspaces/harness/` thật.

Thợ harness chạy Codex `--ephemeral` nên không có nhật ký phiên. `lib/harness-staff.js` (`readHarnessStaff`) đọc `<STORE>/harness/<lượt>/state.json` (worker suy ra từ `dataDir/../../harness`, chỉ ở chế độ chọn dự án), giữ lượt có `plan.project` trùng dự án đang chọn (không phân biệt hoa thường, `\`/`/`), mỗi đầu việc thành một thẻ trong `snapshot()` của `office-server.js`, phòng `codex`:
- Trường: `key` `h-<lượt>-<đầu việc>`, `name` "Thợ · <tiêu đề>" (≤ 40 ký tự), `role` "Thợ harness · <tài khoản> · <model>/<effort>", `platform` codex, `count` 1, `members` một phần tử, `harness: true`, `run`, `usage {input, cached, output, total}`. Trạng thái: running ⇒ active; pending/blocked ⇒ idle + flag `waiting`; needs_review/conflict/integration_failed ⇒ idle + flag `blocked`; checked/merged ⇒ idle.
- `lastText` ≤ 80 ký tự chỉ sinh từ trường có cấu trúc (status, số lượt, checks); không bao giờ đưa `finalMessage`, lời giao việc hay mục tiêu lên bảng.
- `archived` khi lượt kết thúc (accepted, hoặc mọi đầu việc merged/needs_review) và đầu việc im quá 6 giờ; lượt bỏ dở im quá 24 giờ cũng archived. "running" mà `state.json` không đổi quá 90 phút bị coi là mất dấu (idle + blocked).
- Giới hạn: 40 lượt mới nhất, mỗi file ≤ 2 MB, 24 đầu việc mỗi lượt, đọc lại sau 2 giây; mỗi lần đổi trạng thái đầu việc có một sự kiện `kind: "harness"` (từ thợ tới `ceo`, trang không cho bay tin/họp). Thợ không nhận tin nhắn: `/chat/send` tới `h-…` trả 400 kèm lời giải thích.
- Trang `board.html`, `2d.html`, `index.html` hiện thợ "Đang làm"/"Chờ tới lượt"/"Cần duyệt" (cờ harness dùng chữ riêng, không phải "chờ lượt DEV").

## Khi sửa hồ sơ "Tự chọn" (auto) của trang Giao việc

Chạy `node <gốc>/tools/verify-auto-profile.cjs` rồi hồi quy verify-model-router, verify-runner, verify-proposal-ui, verify-proposal-api, verify-account-usage (dữ liệu giả trong `work/`; không gọi model, không đọc `~/.codex` thật).

`lib/auto-profile.js` (`chooseProfile`) là hàm thuần: nhận hồ sơ, tín hiệu (`cliAvailable`, `hasAuth`, `quota`, `tokens`, `router`) và giờ hiện tại, trả `{ profileId, reason }`. Giữ bất biến: `auth.json` chỉ được kiểm tồn tại (`fs.existsSync`), không bao giờ mở; hạn mức ưu tiên hàm `live` do server truyền (cùng `liveQuota` của Tài khoản AI), thiếu thì lùi về `codexQuota` (nhật ký). Token 24 giờ qua `officeTokens`. `account[id]` là định danh băm của email; cùng tài khoản chỉ có một ứng viên, cộng token và lấy mức sử dụng cao nhất. Lỗi hỏi trực tiếp giữ nhóm tài khoản đã biết; email mới trả về thay nhóm cũ. Id `auto` được giữ chỗ, `profilesFrom` từ chối hồ sơ cấu hình trùng id này. `AgentRunner.start()` phân giải `auto` thành hồ sơ thật TRƯỚC khi tạo task (ghi `profile` thật, `requestedProfile: 'auto'`, `autoReason`) và kiểm trùng `requestId` theo `requestedProfile || profile`; `status().autoChoice` và `health('auto')` dùng cùng lựa chọn, tính lại tối đa 30 giây một lần. Nguồn lùi về nhật ký có thể cũ vì lượt văn phòng dùng `--ephemeral`; chỉ dữ liệu có `live` mới được coi là hạn mức trực tiếp. Trang `public/agent.js` chỉ dùng textContent/createElement.


## Khi sửa tín hiệu hook cục bộ

Chạy `node tools/verify-signals.cjs` và `node tools/verify-operations.cjs`; khi sửa Tự chọn chạy thêm `verify-auto-profile`, `verify-runner`, `verify-model-router`. Tất cả dùng tín hiệu/cấu hình/tiến trình giả trong `work/`; `VP_LIVE_QUOTA=0` tắt hỏi hạn mức thật ở máy chủ thử.

Công cụ ghi là `tools/hook-signal.cjs`; `lib/session-signals.js` chỉ chuẩn hóa/đọc. Không lưu prompt, message gốc hay câu trả lời: dùng câu cố định theo loại sự kiện. Hook luôn thoát 0, không stdout/stderr, không trả allow/deny. Chỉ đọc đuôi có giới hạn; ghép toàn bộ ID+nền tảng+folder vào phiên đã có trong nhật ký. Tín hiệu không được tạo phiên mới hoặc gọi ứng dụng. Quyền trực tiếp ưu tiên cao nhất; Đã xem tất cả không ẩn quyền/chờ nhập. Cập nhật trạng thái mới phải xóa yêu cầu cũ, không nhân đôi tín hiệu thành câu đoán.

Codex notify chỉ xác nhận xong lượt, không được gắn nhãn duyệt quyền cho sự kiện chưa hỗ trợ. Claude chỉ permission_prompt là duyệt quyền, idle_prompt/elicitation/agent_needs_input là chờ nhập. Kiểm Claude bằng dữ liệu giả khi chủ chưa cho dùng tài khoản. Cấu hình notify có sẵn phải được giữ nguyên; `tools/setup-signals.cjs` sao lưu và từ chối ghi đè cấu hình/khối quản lý đã đổi. Skill không cấp quyền sửa cấu hình cá nhân hoặc chạy model.

## Khi sửa trang Phiên

Chạy `node tools/verify-phien.cjs` và `node tools/verify-operations.cjs`. Giữ: số "Cần bạn" lấy từ `VPAttention.items()` (không tự đoán); dữ liệu lên trang chỉ qua `textContent`/`createElement`; không hiện số liệu không có trong nhật ký. `/attention/session` chỉ đọc, chỉ cho phiên có trong nhật ký toàn máy, tối đa 24 dòng × 700 ký tự và 16 000 ký tự tổng, nội dung đã qua `mask()`, không trả `cwd`/đường dẫn home. Khi chuột/focus trong danh sách, tự làm mới chỉ cập nhật hàng tại chỗ (không đổi thứ tự), bấm hàng mở phiên theo ID. Trang nào có `<body data-no-rail>` thì không nạp thanh phiên trái.

## Khi sửa màu giao diện

Chỉ dùng token của `public/glass.css` (bộ Than ấm). Màu nền tảng là `--claude`/`--codex`; trang không khai báo lại hai biến này, cảnh 3D dùng cùng giá trị (`PCOL`). `verify-home.cjs` chặn gradient, `backdrop-filter` và màu xanh tím cũ trong CSS riêng của trang. Mục "Cần bạn xử lý" nằm dưới mục Phiên trên menu, không thêm lại mục riêng.


## Khi sửa Kho Antigravity Cục bộ, Phiên UUID thật & Hội đồng Đàn Ong HITL

Chạy `node <gốc>/tools/verify-council-ui.cjs`, `node <gốc>/tools/verify-home.cjs`, `node <gốc>/tools/verify-phien.cjs`, `node <gốc>/tools/verify-quick-jump.cjs` và `node <gốc>/tools/verify-account-usage.cjs`.

Giữ các bất biến:
- Không phụ thuộc hay kết nối 9Router (`lib/router-live.js` đã xóa hẳn, `config.json` và `server.js` không mở kết nối `127.0.0.1:20128`, không đọc SQLite 9Router, không còn chữ `9Router` trên giao diện).
- Không tự tạo dữ liệu mẫu dựng sẵn (`zero fake seeds`): kho `lib/agy-slots.js` khởi tạo rỗng (`slots: []`), `/council/state` khởi tạo `current: null`, trang `/phien.html` không tự tạo phiên chat giả khi mở trang.
- `lib/agy-slots.js`: mỗi ngăn tài khoản cô lập tại `workspaces/_agy-slots/<slot-id>/home/`; quét CLI sẵn có trên máy (`discoverHostClis`) và kiểm tra xác thực chỉ dùng `fs.existsSync`, không bao giờ mở đọc token/khóa; email trả ra ngoài luôn qua `displayEmail`, không lộ đường dẫn tuyệt đối của máy chủ; chặn dán `sk-...`/`AIza...` vào định danh; mở đăng nhập OAuth dùng `shell: false` và tôn trọng `VP_NO_BROWSER=1` trong kiểm thử.
- `lib/agy-council.js`: mọi phiên chat tạo mới có UUID v4 thật (`UUID_RE`), mọi nội dung tin nhắn/tiêu đề/ghi chú qua `maskSecrets()` và chặn ghi chú chứa dấu hiệu khóa bí mật; chuyển tài khoản khi chạm trần 5 giờ (`switchSessionSlot`) giữ nguyên UUID phiên; mọi lượt `/council/dispatch` dừng tại `awaiting_hitl` chờ chủ văn phòng quyết định qua `/council/decide`.
- `public/`: 6 trang (`index`, `hoi-dong`, `taikhoan`, `phien-moi`, `phien`, `projects`) nạp `/design-system.css` và `/ui-shell.js` (`Mèo Cà Vạt`), thuần `createElement`/`textContent` (cấm `innerHTML`/`eval`/tài nguyên mạng ngoài), có `@media (prefers-reduced-motion: reduce)` và thanh `.topbar` có nền che chống đè chữ khi cuộn trên các trang dọc.
