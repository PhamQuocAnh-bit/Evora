# Bảo mật API & hướng dẫn chạy tích hợp

Áp dụng cho Auth Service (8081), User Service (8082), Event Service (8083) và Front-end (chế độ `VITE_DATA_MODE=api`).

## Các lớp bảo vệ

| Lớp | Biện pháp | Vị trí |
|---|---|---|
| Truyền tải | CORS theo danh sách origin (`CORS_ALLOWED_ORIGINS`), không dùng `*`; header `nosniff`, `X-Frame-Options: DENY`, CSP `default-src 'none'`, `Cache-Control: no-store`, HSTS, `X-Request-Id` | `src/adapters/hardening.rs` (cả 3 service) |
| Chống lạm dụng | Rate limit theo IP: chung 300/phút; đăng nhập 10/phút; đăng ký 5/10 phút; form yêu cầu công khai 20/10 phút → `429` + `Retry-After` | `hardening.rs`, `main.rs` |
| Đầu vào | Giới hạn body 64 KB (`413`), timeout 15 s, mọi lỗi (JSON sai, sai Content-Type…) trả về JSON `{code, message}`; truy vấn SQL tham số hóa | `hardening.rs`, repository |
| Mật khẩu | Argon2id; chạy băm giả cho email không tồn tại (chống dò tài khoản qua thời gian); thông báo lỗi giống nhau | Auth `application.rs` |
| Khóa tài khoản | Sai 5 lần → khóa 15 phút (`429 ACCOUNT_TEMPORARILY_LOCKED`); ghi `login_attempts` (IP, lý do) | Auth `postgres.rs` |
| Token | JWT HS256 có `iss`, `aud=event-management-api`, `typ=access`, `exp` (15 phút); các service bắt buộc kiểm `aud`/`typ`; từ chối `alg=none`; refresh token xoay vòng, chỉ lưu SHA-256, thu hồi khi đăng xuất | `security.rs`, `identity.rs` |
| Nội bộ | `/internal/users`, `/auth/introspect` yêu cầu `x-internal-service-key`, so sánh thời gian hằng | `secure_eq` |
| Phân quyền | Vai trò lấy từ User Service (không tin client); kiểm tra quyền sở hữu (IDOR) trước khi tiết lộ trạng thái | Event `application/*` |
| Nhất quán | Đăng ký Auth tự tạo hồ sơ User Service, lỗi thì hủy tài khoản (bù trừ) | Auth `register_with_profile` |

**Lỗi đã sửa:** QLSK bất kỳ đổi được trạng thái sự kiện người khác; điều kiện hoàn tất chỉ xét công việc nhìn thấy; danh sách công việc lặp dòng; nhân viên tạo yêu cầu hộ bị thành "chủ" yêu cầu; không cập nhật được % tiến độ khi đang thực hiện; phản hồi báo giá lộ trạng thái cho người ngoài.

**Còn lại (đề xuất):** access token chưa thu hồi được trước hạn; rate limit lưu trong bộ nhớ (nhiều instance nên dùng Redis); refresh token ở `localStorage` (production nên chuyển sang cookie `HttpOnly; Secure; SameSite=Strict`); chưa có đăng nhập Google phía server, đổi mật khẩu, File Service.

## Chạy hệ thống thật

```powershell
cd D:\PTIT\DoAnTotNghiep\Code
node scripts/setup-env.mjs --pg-password <mật_khẩu_postgres>   # sinh .env + secret ngẫu nhiên
powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1 # build + chạy 3 service
node scripts/seed-dev.mjs                                          # tạo tài khoản mẫu 6 vai trò
cd Front-end; npm run dev                                          # giao diện ở chế độ API
```

## Kiểm thử

```powershell
# Unit test (không cần database)
cd "Auth Service";  cargo test     # 28 test
cd "User Service";  cargo test     # 22 test
cd "Event Service"; cargo test     # 17 test
# Tích hợp bảo mật + luồng nghiệp vụ (cần 3 service đang chạy) → ghi TEST-REPORT.md
node scripts/api-test.mjs
```

Nếu ổ C gần đầy, đặt `TEMP`/`TMP`/`CARGO_TARGET_DIR` sang ổ D trước khi chạy `cargo` (script `start-backend.ps1` đã làm sẵn).
