-- Khung "Trao đổi" giữa khách hàng và người phụ trách: một luồng chung cho cả hồ sơ, theo suốt từ lúc gửi yêu cầu tới khi
-- sự kiện kết thúc (sự kiện luôn có event_request_id nên luồng gắn với hồ sơ). Chỉ thêm, không sửa / xóa.

CREATE TABLE IF NOT EXISTS event_request_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_request_id UUID NOT NULL REFERENCES event_requests(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL,
    -- Vai trò lúc gửi: đổi người phụ trách về sau không làm sai lịch sử
    sender_role VARCHAR(20) NOT NULL CHECK (sender_role IN ('customer', 'cskh', 'manager', 'event_manager')),
    content TEXT NOT NULL DEFAULT '',
    -- Tệp ở File Service (entity_type = event_request, entity_id = hồ sơ)
    file_ids UUID[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (content <> '' OR cardinality(file_ids) > 0)
);
CREATE INDEX IF NOT EXISTS idx_event_request_messages_request ON event_request_messages(event_request_id, created_at);
