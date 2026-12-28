# HoCauPhiHo+ iOS (.ipa)

Native iOS ARM64 `WKWebView` wrapper cho `https://hocauphiho.app/` tích hợp sẵn Câu Đài Helper (`documentStart`, tự xoay ngang/dọc, giữ sáng màn hình, hỗ trợ đăng nhập Google popup, giao diện menu ngang gọn 2 cột cho điện thoại).

## Build nhanh không kẹp hàng đợi macOS
- Workflow `.github/workflows/build-ipa.yml` chạy trên `ubuntu-latest` bằng LLVM `clang` + `ld64.lld` + `iPhoneOS16.5.sdk` (sparse checkout + cache).
- Chạy đầy đủ kiểm thử JS (`node --check` + 13 state-machine tests) trước khi biên dịch ARM64 và đóng gói `HoCauPhiHo-Helper-unsigned.ipa`.
- Cài đặt lên iPhone bằng ESign / Sideloadly / AltStore / Feather / TrollStore.
