-- Giai đoạn 1 (UC-01..04): Hồ sơ sự kiện chi tiết, ghi nhận liên hệ, phiếu đánh giá đầy đủ, thông báo trong hệ thống

-- UC-03: thông tin chi tiết của Hồ sơ sự kiện (đã xác nhận với khách hàng)
ALTER TABLE event_requests
    ADD COLUMN IF NOT EXISTS priority VARCHAR(10) CHECK (priority IS NULL OR priority IN ('low','medium','high')),
    ADD COLUMN IF NOT EXISTS customer_company VARCHAR(200),
    ADD COLUMN IF NOT EXISTS customer_address VARCHAR(255),
    ADD COLUMN IF NOT EXISTS objective TEXT,
    ADD COLUMN IF NOT EXISTS concept TEXT,
    ADD COLUMN IF NOT EXISTS organization_format VARCHAR(100),
    ADD COLUMN IF NOT EXISTS audience TEXT,
    ADD COLUMN IF NOT EXISTS program_outline TEXT,
    ADD COLUMN IF NOT EXISTS service_groups TEXT[] NOT NULL DEFAULT ARRAY[]::text[],
    ADD COLUMN IF NOT EXISTS setup_requirements TEXT,
    ADD COLUMN IF NOT EXISTS constraints_note TEXT;

-- UC-03: Ghi nhận liên hệ (thời gian, kênh, kết quả, ghi chú)
ALTER TABLE consultation_logs
    ALTER COLUMN content DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS contacted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS channel VARCHAR(20) CHECK (channel IS NULL OR channel IN ('phone','email','zalo','meeting','other')),
    ADD COLUMN IF NOT EXISTS result VARCHAR(20) CHECK (result IS NULL OR result IN ('reached','unreachable'));
CREATE INDEX IF NOT EXISTS idx_consultation_logs_request ON consultation_logs(event_request_id, created_at DESC);

-- UC-04: Phiếu đánh giá đầy đủ + lưu nháp (mỗi hồ sơ tối đa 1 bản nháp)
ALTER TABLE request_evaluations
    ADD COLUMN IF NOT EXISTS priority VARCHAR(10) CHECK (priority IS NULL OR priority IN ('low','medium','high')),
    ADD COLUMN IF NOT EXISTS result VARCHAR(20) CHECK (result IS NULL OR result IN ('accept','need_customer','reject')),
    ADD COLUMN IF NOT EXISTS conditions TEXT,
    ADD COLUMN IF NOT EXISTS notes TEXT,
    ADD COLUMN IF NOT EXISTS customer_requests TEXT,
    ADD COLUMN IF NOT EXISTS is_draft BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
CREATE UNIQUE INDEX IF NOT EXISTS uq_request_evaluations_draft ON request_evaluations(event_request_id) WHERE is_draft;
CREATE INDEX IF NOT EXISTS idx_request_evaluations_request ON request_evaluations(event_request_id, created_at DESC);

-- Thông báo trong hệ thống: gửi cho 1 người (recipient_id) hoặc cho mọi người có 1 quyền (recipient_permission)
CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_id UUID,
    recipient_permission VARCHAR(80),
    title VARCHAR(200) NOT NULL,
    body TEXT,
    link VARCHAR(300),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (recipient_id IS NOT NULL OR recipient_permission IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_id, created_at DESC) WHERE recipient_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_permission ON notifications(recipient_permission, created_at DESC) WHERE recipient_permission IS NOT NULL;
-- Đã đọc (áp dụng cho cả thông báo gửi theo quyền)
CREATE TABLE IF NOT EXISTS notification_reads (
    notification_id UUID NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (notification_id, user_id)
);
