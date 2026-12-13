-- Danh sách yêu cầu: sắp xếp theo thời gian gửi / ngân sách, lọc theo khách hàng, tìm kiếm chữ
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_event_requests_created ON event_requests (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_event_requests_budget ON event_requests (expected_budget DESC NULLS LAST, id DESC);
-- Khách hàng xem yêu cầu của mình: requester_user_id OR customer_id → BitmapOr trên hai chỉ mục
CREATE INDEX IF NOT EXISTS idx_event_requests_requester ON event_requests (requester_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_event_requests_search_trgm ON event_requests
    USING gin ((lower(requester_name || ' ' || requester_email || ' ' || requester_phone || ' ' || event_type)) gin_trgm_ops);
