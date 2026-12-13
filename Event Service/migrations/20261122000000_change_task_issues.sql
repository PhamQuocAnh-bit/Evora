-- T-308 (PM chọn phương án B, 21/11/2026): góp ý / yêu cầu thay đổi gắn TỪNG công việc – dùng lại kênh change_requests.
-- task_id NULL = yêu cầu theo cả sự kiện (như GĐ6). Công việc phải thuộc cùng sự kiện (kiểm ở tầng ứng dụng, 422).
ALTER TABLE change_requests ADD COLUMN IF NOT EXISTS task_id UUID NULL REFERENCES event_tasks (id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_change_requests_task ON change_requests (task_id) WHERE task_id IS NOT NULL;

-- T-403 / UC-15 (PM duyệt Q-T403-1..5, 21/11/2026)
-- Q-T403-1: nguồn thông tin của vấn đề (vấn đề nhân viên báo từ công việc – T-304 – mặc định staff_report)
ALTER TABLE event_issues ADD COLUMN IF NOT EXISTS source VARCHAR(30) NOT NULL DEFAULT 'staff_report'
    CHECK (source IN ('staff_report', 'customer', 'manager', 'supplier', 'other'));

-- ERD A.34 + Q-T403-2: các lần ghi nhận xử lý (chỉ thêm – giữ lịch sử)
CREATE TABLE IF NOT EXISTS issue_resolutions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    issue_id    UUID NOT NULL REFERENCES event_issues (id) ON DELETE CASCADE,
    solution    TEXT NOT NULL,
    result      VARCHAR(20) NOT NULL CHECK (result IN ('resolved', 'in_progress')),
    performer   VARCHAR(200) NULL,
    handled_at  TIMESTAMPTZ NOT NULL,
    note        TEXT NULL,
    recorded_by UUID NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_issue_resolutions_issue ON issue_resolutions (issue_id, created_at);

-- T-403: ghi chú công việc (vướng mắc / cần xác nhận) được QLSK chuyển thành vấn đề UC-15 – lưu liên kết
ALTER TABLE task_notes ADD COLUMN IF NOT EXISTS issue_id UUID NULL REFERENCES event_issues (id) ON DELETE SET NULL;
