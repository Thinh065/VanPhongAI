# Hai tài khoản Codex trên một máy Windows

Mỗi cửa sổ dùng `CODEX_HOME` riêng. Biến này chỉ có tác dụng trong cửa sổ đó; không dùng `setx` để đổi đăng nhập toàn máy.

- `C:\Users\Tran Thinh\.codex`: giữ tài khoản 2106 đang dùng với ứng dụng Codex.
- `C:\Users\Tran Thinh\.codex-2`: dành cho tài khoản 2004. Trước lần đăng nhập mới, thư mục này cũng đang dùng 2106.

## Đăng nhập tài khoản 2004

Mở PowerShell mới và chạy từng dòng. Đăng xuất ở đây chỉ xóa đăng nhập dạng file trong **hồ sơ phụ**; không đổi hồ sơ chính. Lịch sử phiên vẫn được giữ.

```powershell
$env:CODEX_HOME = "$env:USERPROFILE\.codex-2"
codex -c 'cli_auth_credentials_store="file"' logout
codex -c 'cli_auth_credentials_store="file"' login
```

Trong trình duyệt, chọn đúng tài khoản 2004. Nếu trình duyệt đang đăng nhập 2106, chọn đổi tài khoản. Tự nhập mật khẩu/xác minh trong trình duyệt; không gửi thông tin đó vào chat.

Sau khi đăng nhập thành công, mở CLI của tài khoản này trong cùng cửa sổ:

```powershell
codex -c 'cli_auth_credentials_store="file"'
```

Những lần sau chỉ cần đặt `CODEX_HOME` rồi mở CLI; không cần đăng xuất/đăng nhập lại. Có thể dùng `codex -c 'cli_auth_credentials_store="file"' login status` để kiểm tra cách đăng nhập của hồ sơ phụ.

## Mở tài khoản 2106 cùng lúc

Trong PowerShell khác:

```powershell
$env:CODEX_HOME = "$env:USERPROFILE\.codex"
codex
```

Tên cửa sổ chỉ là nhãn. Tài khoản thực tế do đăng nhập trong thư mục quyết định. Một cửa sổ CLI chỉ dùng một `CODEX_HOME`; hai cửa sổ có thể làm việc đồng thời. Ứng dụng desktop hiện vẫn dùng hồ sơ chính, không tự chuyển sang tài khoản của cửa sổ phụ.

## Kiểm tra trong Văn phòng AI

Mở `http://localhost:7788/taikhoan.html`. Sau lần làm mới hạn mức (có bộ nhớ đệm khoảng 90 giây), hai email khác nhau sẽ thành hai thẻ Codex riêng. Nhãn hồ sơ cũ có thể chứa 2106; hãy dựa vào email đã che mà Codex trả về, không dựa vào tên hồ sơ.

Nếu hai thư mục vẫn cùng email, chức năng Tự chọn coi chúng là một tài khoản và không luân phiên để né hạn mức. Đăng nhập 9Router không tự tạo đăng nhập cho Codex CLI.

Đăng nhập bằng ChatGPT dùng quyền/hạn mức của gói tài khoản; không cần API key. Đăng nhập bằng API key có cách tính phí riêng, nên không dùng lựa chọn đó cho quy trình này.

Nguồn: [OpenAI — Authentication](https://developers.openai.com/codex/auth/).

## Các màn hình đã gặp khi mở CLI

- **Hooks need review**: nếu chưa kiểm tra các hook, chọn **Continue without trusting** để mở CLI trước; chỉ tin hook sau khi đã đọc nó. Đăng nhập hai tài khoản không yêu cầu tin toàn bộ hook.
- **Background server has incompatible feature settings**: chọn **Run without daemon this time** để không khởi động lại dịch vụ chung đang phục vụ ứng dụng Codex. Dòng api_key_model_discovery là tên tính năng, không phải yêu cầu nhập API key.
- **Update available**: có thể chọn **Skip** để hoàn tất đăng nhập trước; cập nhật là việc riêng.

Đã xác nhận ngày 02/11/2026: hai hồ sơ thực tế là …2106 (Plus) và …2004 (Free), đều trả được hạn mức trực tiếp.
