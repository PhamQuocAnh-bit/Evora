-- Khách hàng góp ý ngay trong công việc đang thực hiện (thay khung "Trao đổi" chung theo hồ sơ: trước khi có sự kiện thì
-- liên hệ trực tiếp, ghi ở nhật ký liên hệ). Chỉ thêm, không sửa / xóa.
DROP TABLE IF EXISTS event_request_messages;

CREATE TABLE IF NOT EXISTS task_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id UUID NOT NULL REFERENCES event_tasks(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL,
    -- Vai trò lúc gửi: đổi người phụ trách về sau không làm sai lịch sử
    sender_role VARCHAR(20) NOT NULL CHECK (sender_role IN ('customer', 'manager', 'event_manager')),
    content TEXT NOT NULL DEFAULT '',
    -- Tệp ở File Service (entity_type = task_comment, entity_id = công việc)
    file_ids UUID[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (content <> '' OR cardinality(file_ids) > 0)
);
CREATE INDEX IF NOT EXISTS idx_task_comments_task ON task_comments(task_id, created_at);
