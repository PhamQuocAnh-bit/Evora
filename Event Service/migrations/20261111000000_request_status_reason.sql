-- Lý do hủy / từ chối Hồ sơ sự kiện – khách hàng xem được lý do
ALTER TABLE event_requests ADD COLUMN IF NOT EXISTS status_reason TEXT;
-- Dữ liệu cũ: lấy ghi chú của lần chuyển sang "Đã hủy" / "Từ chối" gần nhất
UPDATE event_requests r SET status_reason = h.note
FROM (
    SELECT DISTINCT ON (entity_id) entity_id, note FROM status_histories
    WHERE entity_type = 'event_request' AND new_status IN ('closed', 'rejected')
    ORDER BY entity_id, created_at DESC
) h
WHERE h.entity_id = r.id AND r.status IN ('closed', 'rejected') AND r.status_reason IS NULL;
