-- T-501 / UC-17, UC-18: bản tin cập nhật cho khách (ERD A.37) + thông tin hoàn tất sự kiện (ERD A.38)

CREATE TABLE IF NOT EXISTS event_updates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    content TEXT NOT NULL,
    posted_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_event_updates_event ON event_updates(event_id, created_at DESC);

CREATE TABLE IF NOT EXISTS event_closures (
    event_id UUID PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
    -- UC-18 bước 6 "kết quả / ghi chú hoàn tất (nếu có)": cho trống ⇒ chuỗi rỗng
    result_note TEXT NOT NULL DEFAULT '',
    -- Doanh thu = báo giá đã chấp nhận (gồm VAT) + phát sinh đã chấp nhận; tổng chi = thực chi + phát sinh đã duyệt (snapshot lúc hoàn tất)
    revenue BIGINT NOT NULL,
    -- Q-T501-5: biên lợi nhuận tính trên giá trị TRƯỚC VAT (cùng quy tắc finance_check T-800): HĐ trước VAT + phát sinh
    revenue_net BIGINT NOT NULL,
    total_cost BIGINT NOT NULL,
    -- Q-T501-4: các cảnh báo QLSK đã xác nhận "đã xem" lúc hoàn tất
    warnings JSONB NOT NULL DEFAULT '[]',
    completed_by UUID NOT NULL,
    completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    previous_status VARCHAR(20) NOT NULL DEFAULT 'in_progress'
);
