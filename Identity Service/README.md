# Identity Service (cổng 8081)

Gộp Auth Service và phần người dùng của User Service theo kiến trúc v2.0: trả lời câu hỏi “ai là ai, được làm gì”.
Đăng ký và khóa tài khoản giờ chạy trong một giao dịch, không còn cơ chế bù trừ giữa hai service.

| Module | Trách nhiệm | Bảng |
|---|---|---|
| `auth` | Đăng ký, đăng nhập, đăng xuất, làm mới token, khóa tạm khi sai mật khẩu, quên mật khẩu bằng OTP | `auth_accounts`, `refresh_tokens`, `login_attempts`, `password_reset_otps` |
| `users` | Hồ sơ người dùng, vai trò, quyền, hồ sơ nhân viên, danh bạ | `users`, `roles`, `user_roles`, `authorities`, `role_authorities`, `staff_profiles` |

Hồ sơ khách hàng (`customers`) chuyển sang Event Service (module sales) ở giai đoạn sau.

## API

| Nhóm | Endpoint |
|---|---|
| Xác thực (công khai) | `POST /auth/register`, `/auth/login`, `/auth/refresh-token`, `/auth/logout`, `/auth/forgot-password`, `/auth/reset-password` |
| Người dùng | `GET /me`, `GET·POST /users`, `GET·PATCH·DELETE /users/{id}`, `PUT /users/{id}/status`, `PUT·DELETE /users/{id}/roles/{code}`, `GET·POST /users/{id}/staff-profile` |
| Vai trò, quyền, danh bạ | `GET·POST /roles`, `DELETE /roles/{code}`, `PUT·DELETE /roles/{code}/authorities/{code}`, `POST /authorities`, `GET /directory` |
| Nội bộ (`X-Internal-Service-Key`) | `GET /internal/users/{id}/status`, `GET /internal/directory` |

Front-end giữ nguyên tiền tố `/api/auth` và `/api/users`; cả hai trỏ về cổng 8081.

## Thay đổi so với Auth + User Service

- Access token mang `roles`: Event Service đọc vai trò từ token, không gọi sang Identity ở mỗi request.
- Đăng ký ghi `users`, `auth_accounts`, vai trò `customer` trong một giao dịch; email trong `BOOTSTRAP_ADMIN_EMAILS` nhận thêm `admin`.
- Khóa/vô hiệu tài khoản đổi cả `users.status` lẫn `auth_accounts.status` và thu hồi mọi refresh token ngay.
- Gán/gỡ vai trò thu hồi refresh token, nên quyền cũ chỉ còn tối đa 15 phút.
- Refresh token có `family_id`: token đã xoay vòng bị dùng lại thì thu hồi cả chuỗi phiên.
- Quên mật khẩu (FR-04): OTP 6 số, lưu SHA-256, hết hạn 10 phút, tối đa 5 lần nhập sai, dùng một lần; đặt lại thành công thì thu hồi mọi phiên.
  Chưa có Notification Service nên ở dev OTP được ghi ra log khi `OTP_DEV_LOG=true`.
- Admin tạo người dùng sẽ tạo luôn tài khoản đăng nhập (mật khẩu ban đầu tùy chọn).
- Thêm vai trò `accountant` (Kế toán, UC-14); `manager` có sẵn trong migration.
- Bỏ `/auth/introspect` và `/internal/users` (không còn cần khi cùng một service).

## Chạy

```powershell
node scripts/setup-env.mjs --pg-password <mật khẩu>     # sinh Identity Service/.env
powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1
```

Chuyển dữ liệu từ hai database cũ (chạy sau khi Identity khởi động một lần): xem đầu file `scripts/migrate-from-v1.sql`.
Database `event-auth-service`, `event-user-service` không bị sửa và được giữ đến khi nghiệm thu.

Build dùng chung thư mục `.build/target-auth` với Auth Service cũ (cùng bộ dependency) để không phải biên dịch lại.
