-- Đăng ký hai bước: thông tin đăng ký chờ xác thực OTP gửi qua email.
-- Tài khoản (users, auth_accounts) chỉ được tạo khi người dùng nhập đúng mã.
CREATE TABLE pending_registrations (
    email VARCHAR(254) PRIMARY KEY,
    full_name VARCHAR(160) NOT NULL,
    phone VARCHAR(32),
    password_hash TEXT NOT NULL,
    otp_hash CHAR(64) NOT NULL,
    attempt_count SMALLINT NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    expires_at TIMESTAMPTZ NOT NULL,
    requested_ip INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_pending_registrations_expiry ON pending_registrations(expires_at);

-- Tài khoản tạo bằng Google không có mật khẩu người dùng biết; ghi lại nguồn đăng ký
ALTER TABLE auth_accounts ADD COLUMN IF NOT EXISTS auth_provider VARCHAR(20) NOT NULL DEFAULT 'password'
    CHECK (auth_provider IN ('password', 'google'));
