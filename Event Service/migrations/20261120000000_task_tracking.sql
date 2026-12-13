-- T-305 – UC-12 Theo dõi tiến độ & xác nhận hoàn thành (PM duyệt Q-T305-1..7 ngày 07/11/2026).
-- Lịch sử theo dõi của QLSK ghi vào task_progress_updates (kèm lý do – 7b6): nhắc nhở (7a), gia hạn / phân công lại (7b5),
-- đã báo trễ hạn (7b3 – 1 lần cho mỗi hạn, note = hạn đã quá dạng ISO), xác nhận / yêu cầu làm lại (bước 14, 12a – kind review).
ALTER TABLE task_progress_updates DROP CONSTRAINT IF EXISTS task_progress_updates_kind_check;
ALTER TABLE task_progress_updates ADD CONSTRAINT task_progress_updates_kind_check
    CHECK (kind IN ('start', 'progress', 'report', 'submit', 'issue', 'review', 'remind', 'extend', 'reassign', 'overdue'));
-- Job trễ hạn quét công việc có hạn, chưa xong
CREATE INDEX IF NOT EXISTS idx_event_tasks_due_open ON event_tasks (due_date) WHERE status <> 'done' AND due_date IS NOT NULL;
