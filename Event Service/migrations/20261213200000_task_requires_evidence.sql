-- Có công việc cần tệp minh chứng mới được gửi / xác nhận hoàn thành, có công việc không (QLSK chọn khi lập kế hoạch).
-- Công việc đã có: giữ nguyên luật cũ (cần minh chứng).
ALTER TABLE event_tasks ADD COLUMN IF NOT EXISTS requires_evidence BOOLEAN NOT NULL DEFAULT true;
