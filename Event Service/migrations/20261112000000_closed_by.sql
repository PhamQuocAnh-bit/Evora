-- Ai đã hủy / từ chối Hồ sơ sự kiện; ai đã hủy sự kiện và vì sao (hiển thị cho khách hàng và dashboard)
ALTER TABLE event_requests ADD COLUMN IF NOT EXISTS closed_by UUID;
ALTER TABLE events ADD COLUMN IF NOT EXISTS status_reason TEXT, ADD COLUMN IF NOT EXISTS closed_by UUID;

UPDATE event_requests r SET closed_by = h.actor_id
FROM (SELECT DISTINCT ON (entity_id) entity_id, actor_id FROM status_histories
      WHERE entity_type = 'event_request' AND new_status IN ('closed', 'rejected') ORDER BY entity_id, created_at DESC) h
WHERE h.entity_id = r.id AND r.status IN ('closed', 'rejected') AND r.closed_by IS NULL;

UPDATE events e SET status_reason = h.note, closed_by = h.actor_id
FROM (SELECT DISTINCT ON (entity_id) entity_id, actor_id, note FROM status_histories
      WHERE entity_type = 'event' AND new_status IN ('cancelled', 'paused') ORDER BY entity_id, created_at DESC) h
WHERE h.entity_id = e.id AND e.status IN ('cancelled', 'paused') AND e.status_reason IS NULL;
