-- Đổi mật khẩu 2 bước: mật khẩu mới (đã băm) chờ người dùng nhập OTP gửi về email tài khoản
CREATE TABLE password_change_requests (
    user_id UUID PRIMARY KEY REFERENCES auth_accounts(user_id) ON DELETE CASCADE,
    new_password_hash TEXT NOT NULL,
    otp_hash CHAR(64) NOT NULL,
    attempt_count SMALLINT NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
