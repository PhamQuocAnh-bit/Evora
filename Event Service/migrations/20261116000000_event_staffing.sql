-- T-303 · UC-10 Phân công công việc (phương án A đã duyệt – reports/ERD-CHANGES.md):
-- events.status giữ 'assigned'; 'assigned' + staffing_completed_at NULL = "Chờ phân công", có giá trị = "Đã phân công".
ALTER TABLE events ADD COLUMN IF NOT EXISTS staffing_completed_at TIMESTAMPTZ;
ALTER TABLE events ADD COLUMN IF NOT EXISTS staffing_completed_by UUID;

-- Dữ liệu cũ: sự kiện đã bắt đầu triển khai coi như đã hoàn tất phân công
UPDATE events SET staffing_completed_at = updated_at
WHERE staffing_completed_at IS NULL AND status IN ('in_progress', 'paused', 'completed');
