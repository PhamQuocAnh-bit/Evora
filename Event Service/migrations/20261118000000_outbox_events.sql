-- T-310 – Outbox (ERD v2.0 A.31): sự kiện nghiệp vụ ghi trong CÙNG giao dịch với thay đổi dữ liệu; tiến trình nền đọc
-- theo lô và gửi sang Notification Service (POST /internal/events), lỗi thì thử lại theo backoff 1, 2, 4… phút.
-- Thay cho việc ghi thẳng bảng notifications. Bảng notifications / notification_reads cũ GIỮ tới T-707 (PM duyệt xóa);
-- dữ liệu cũ được sao chép sang event-notification-service bằng scripts/migrate-notifications.mjs.
CREATE TABLE outbox_events (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type      VARCHAR(60)  NOT NULL,
    aggregate_type  VARCHAR(30)  NOT NULL,
    aggregate_id    UUID         NOT NULL,
    payload         JSONB        NOT NULL,
    status          VARCHAR(20)  NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
    attempts        SMALLINT     NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    last_error      TEXT         NULL,
    sent_at         TIMESTAMPTZ  NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_outbox_pending ON outbox_events (status, next_attempt_at) WHERE status = 'pending';
