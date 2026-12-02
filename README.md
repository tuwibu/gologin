# GoLogin Standalone

Ứng dụng desktop quản lý profile trình duyệt (Orbita), chạy độc lập 1 file `gologin.exe`, không cần cài đặt.

## Dành cho người dùng

### Yêu cầu hệ thống
- Windows 10/11 64-bit.
- Microsoft Edge WebView2 Runtime (Win11 và hầu hết Win10 đã có). Nếu thiếu, app hiện thông báo kèm link tải: https://developer.microsoft.com/microsoft-edge/webview2/ — cài xong mở lại app. App không tự cài.

### Cách chạy
1. Đặt `gologin.exe` vào một thư mục bất kỳ có quyền ghi (ví dụ `D:\GoLogin\`).
2. Bấm đúp `gologin.exe`.
3. Windows SmartScreen có thể báo "Windows protected your PC" vì exe chưa ký số: bấm **More info → Run anyway**.

### Dữ liệu nằm ở đâu
- Mặc định: thư mục `data\` ngay cạnh `gologin.exe` (database `app.db`, `profiles\`, `browsers\`, `logs\app.log`).
- Nếu thư mục chứa exe không ghi được (ví dụ `Program Files`): dữ liệu vào `%LOCALAPPDATA%\gologin\data`.
- **Sao lưu / chuyển máy** = copy cả thư mục `data\` (tắt app trước khi copy).
- Khi gặp lỗi, gửi file `data\logs\app.log` (xoay vòng 5MB, giữ 3 file cũ).

### Phụ thuộc mạng
- `api-hdx.multiprofile.net`: bắt buộc khi tạo profile mới và tải trình duyệt Orbita lần đầu. Profile đã có + Orbita đã tải thì mở được khi offline.
- `ip.goprofile.workers.dev`: lấy thông tin địa lý (geo) theo IP/proxy.

### Định dạng proxy
Hỗ trợ `http` và `socks5` (có/không xác thực). Các dạng nhập được:
- `host:port`
- `host:port:user:pass`
- `user:pass@host:port`
- `scheme://host:port`, `scheme://user:pass@host:port` (scheme = `http` hoặc `socks5`)

## Dành cho dev

Yêu cầu: Go, Node + yarn 1.x, Wails v3 CLI (`wails3`). Không cần cài `task`, dùng `wails3 task <tên>`.

```bash
wails3 dev                 # chạy dev (hot reload frontend)
wails3 task build:prod     # build release -> bin/gologin.exe
go vet ./... && go test ./... -count=1
```

`build:prod` build frontend trước, sinh `.syso` (icon + version info), rồi `go build -tags production -trimpath -ldflags "-s -w -H windowsgui"`. Không dùng garble/UPX (tránh antivirus báo nhầm).

Đóng dấu version: `wails3 task build:prod EXTRA_LDFLAGS="-X main.Version=1.2.3"` (mặc định `0.1.0`).

Checklist smoke thủ công: `plans/261201-1911-gologin-standalone-wails3/reports/smoke-checklist-261202-portable-manual.md`.
