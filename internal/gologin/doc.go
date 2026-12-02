// Package gologinkit là engine GoLogin dùng chung cho các app multiprofile.
//
// Kit sở hữu TOÀN BỘ logic gologin, gate theo orbita major version:
//   - <147  (model cũ): ghi full config vào Default/Preferences.
//   - >=147 (model orbita mã hoá): orbita tự bắt tay X25519 + fetch config
//     mã hoá từ api_domain; kit chạy local service (singleton/process,
//     gologin.localhost + free port, registry in-memory) cấp config.
//
// Các app (multiprofile-v2-windows, multiprofile-v2-auto) import kit này thay
// vì nhúng logic gologin trong pkg/profile.
package gologin
