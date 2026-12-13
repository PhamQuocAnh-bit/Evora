-- Sự kiện có thể tạm dừng khi đang triển khai
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_status_check;
ALTER TABLE events ADD CONSTRAINT events_status_check
    CHECK (status IN ('new','planning','assigned','in_progress','paused','completed','cancelled'));
