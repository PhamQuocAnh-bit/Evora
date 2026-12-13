-- Hồ sơ sự kiện – mục 2 "Loại hình yêu cầu" (full = Hỗ trợ trọn gói, partial = Hỗ trợ từng mảng), các phần cần hỗ trợ,
-- và mục 4 "Chi tiết sự kiện": mục con đã chọn theo từng phần ({"equipment": ["Âm thanh", "Màn LED"], ...})
ALTER TABLE event_requests ADD COLUMN IF NOT EXISTS request_scope VARCHAR(10) CHECK (request_scope IS NULL OR request_scope IN ('full', 'partial'));
ALTER TABLE event_requests ADD COLUMN IF NOT EXISTS support_areas TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE event_requests ADD COLUMN IF NOT EXISTS area_details JSONB NOT NULL DEFAULT '{}';
