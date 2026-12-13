-- Đổi email đăng nhập: email mới chỉ có hiệu lực sau khi người dùng nhập đúng OTP gửi tới email mới.
-- Mỗi người dùng chỉ có một yêu cầu đang chờ; yêu cầu mới thay yêu cầu cũ.
CREATE TABLE email_change_requests (
    user_id UUID PRIMARY KEY REFERENCES auth_accounts(user_id) ON DELETE CASCADE,
    new_email VARCHAR(254) NOT NULL,
    otp_hash CHAR(64) NOT NULL,
    attempt_count SMALLINT NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ghi lại lý do thu hồi phiên khi đổi mật khẩu / đổi email
ALTER TABLE refresh_tokens DROP CONSTRAINT IF EXISTS refresh_tokens_revoked_reason_check;
ALTER TABLE refresh_tokens ADD CONSTRAINT refresh_tokens_revoked_reason_check
    CHECK (revoked_reason IN ('rotated', 'logout', 'reuse_detected', 'account_changed', 'password_reset', 'password_changed', 'email_changed'));
