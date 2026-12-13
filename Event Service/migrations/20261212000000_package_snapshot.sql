-- Giá và hạng mục gói đúng như lúc khách đồng ý (12/12/2026): Quản lý sửa gói trước khi duyệt thì báo giá vẫn theo bản khách đã xem
ALTER TABLE event_requests ADD COLUMN IF NOT EXISTS package_snapshot JSONB;
