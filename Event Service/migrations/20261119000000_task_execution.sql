-- T-304 – UC-11 Thực hiện và cập nhật công việc (PM duyệt Q-T304-3, Q-T304-4 ngày 07/11/2026).

-- (a) ERD A.25: mô tả cột status đã liệt kê pending_review ("Chờ xác nhận hoàn thành") nhưng CHECK thiếu – bổ sung
ALTER TABLE event_tasks DROP CONSTRAINT IF EXISTS event_tasks_status_check;
ALTER TABLE event_tasks ADD CONSTRAINT event_tasks_status_check
    CHECK (status IN ('todo', 'assigned', 'in_progress', 'pending_review', 'issue', 'done'));

-- (b) ERD A.27 chỉ có note – thêm loại bản cập nhật, kết quả tạm thời (UC-11 bước 7) và kết quả công việc (bước 8)
ALTER TABLE task_progress_updates ADD COLUMN IF NOT EXISTS kind VARCHAR(20) NOT NULL DEFAULT 'progress';
ALTER TABLE task_progress_updates ADD CONSTRAINT task_progress_updates_kind_check
    CHECK (kind IN ('start', 'progress', 'report', 'submit', 'issue', 'review'));
ALTER TABLE task_progress_updates ADD COLUMN IF NOT EXISTS interim_result TEXT;
ALTER TABLE task_progress_updates ADD COLUMN IF NOT EXISTS result TEXT;
-- Lịch sử theo công việc (mới nhất trước) + thời điểm bắt đầu (kind = 'start')
CREATE INDEX IF NOT EXISTS idx_task_progress_updates_task ON task_progress_updates (task_id, created_at DESC);

-- (c) ERD A.33 – Vấn đề / rủi ro (UC-11 8b tạo; xử lý vấn đề ở T-403 / UC-15)
CREATE TABLE IF NOT EXISTS event_issues (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id    UUID NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    task_id     UUID NULL REFERENCES event_tasks (id),
    title       VARCHAR(200) NOT NULL,
    description TEXT NULL,
    severity    VARCHAR(20) NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    status      VARCHAR(20) NOT NULL DEFAULT 'unresolved' CHECK (status IN ('unresolved', 'resolved')),
    reported_by UUID NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_event_issues_event ON event_issues (event_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_event_issues_task ON event_issues (task_id) WHERE task_id IS NOT NULL;
