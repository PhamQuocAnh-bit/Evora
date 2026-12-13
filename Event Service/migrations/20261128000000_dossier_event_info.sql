-- Hồ sơ sự kiện – mục "Thông tin sự kiện": tên sự kiện (không bắt buộc) và thời gian kéo dài dự kiến (giờ)
ALTER TABLE event_requests ADD COLUMN IF NOT EXISTS event_name VARCHAR(200);
ALTER TABLE event_requests ADD COLUMN IF NOT EXISTS expected_duration_hours INTEGER CHECK (expected_duration_hours IS NULL OR expected_duration_hours BETWEEN 1 AND 720);
