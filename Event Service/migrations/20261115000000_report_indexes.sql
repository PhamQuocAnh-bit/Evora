-- T-701 · FR-30 Báo cáo tổng quan: chỉ mục cho các truy vấn đếm / cộng theo khoảng thời gian (GROUP BY)
CREATE INDEX IF NOT EXISTS idx_events_created ON events(created_at);
CREATE INDEX IF NOT EXISTS idx_events_manager_created ON events(event_manager_id, created_at);
CREATE INDEX IF NOT EXISTS idx_events_request ON events(event_request_id);
CREATE INDEX IF NOT EXISTS idx_quotations_sent ON quotations(sent_at) WHERE sent_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_quotations_request_status ON quotations(event_request_id, status);
CREATE INDEX IF NOT EXISTS idx_event_costs_event_type ON event_costs(event_id, cost_type);
