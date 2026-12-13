-- T-310 – Notification Service (database event-notification-service), ERD v2.0 A.41–A.44.
-- Nhận sự kiện nghiệp vụ từ outbox_events của Event Service; chống xử lý trùng bằng processed_events.

-- A.41 – Sự kiện đã nhận (inbox chống trùng: outbox có thể gửi lại một sự kiện nhiều lần)
CREATE TABLE processed_events (
    event_id     UUID PRIMARY KEY,
    event_type   VARCHAR(60)  NOT NULL,
    source       VARCHAR(30)  NOT NULL DEFAULT 'event-service',
    processed_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- A.42 – Thông báo trong hệ thống (chuông): cho một người (recipient_id) hoặc mọi người có một quyền (recipient_permission)
CREATE TABLE notifications (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_event_id      UUID NULL REFERENCES processed_events (event_id),
    recipient_id         UUID NULL,
    recipient_permission VARCHAR(80) NULL,
    category             VARCHAR(30) NOT NULL DEFAULT 'system'
        CHECK (category IN ('request', 'quotation', 'event', 'task', 'payment', 'system')),
    title                VARCHAR(200) NOT NULL,
    body                 TEXT NULL,
    link                 VARCHAR(300) NULL,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT notifications_recipient_chk CHECK (recipient_id IS NOT NULL OR recipient_permission IS NOT NULL),
    -- Một sự kiện chỉ tạo một thông báo cho mỗi người nhận (PostgreSQL ≥ 15)
    CONSTRAINT notifications_source_recipient_uq UNIQUE NULLS NOT DISTINCT (source_event_id, recipient_id, recipient_permission)
);
CREATE INDEX idx_notifications_recipient ON notifications (recipient_id, created_at DESC);
CREATE INDEX idx_notifications_permission ON notifications (recipient_permission, created_at DESC);

-- A.43 – Đã đọc (một thông báo theo quyền có nhiều người nhận nên cần bảng riêng)
CREATE TABLE notification_reads (
    notification_id UUID NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
    user_id         UUID NOT NULL,
    read_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (notification_id, user_id)
);

-- A.44 – Nhật ký email (gửi lại tối đa 3 lần). Dev: SMTP tắt ⇒ chỉ ghi log, không gửi mail thật.
CREATE TABLE email_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_event_id UUID NULL REFERENCES processed_events (event_id),
    recipient_email VARCHAR(254) NOT NULL,
    subject         VARCHAR(300) NOT NULL,
    body            TEXT NOT NULL,
    status          VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
    attempts        SMALLINT NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_error      TEXT NULL,
    sent_at         TIMESTAMPTZ NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_email_logs_pending ON email_logs (status, next_attempt_at) WHERE status = 'pending';
