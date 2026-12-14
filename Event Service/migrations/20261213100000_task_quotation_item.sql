-- Kế hoạch lập theo báo giá: mỗi công việc ghi rõ thực hiện hạng mục báo giá nào (NULL = việc nội bộ).
ALTER TABLE event_tasks ADD COLUMN IF NOT EXISTS quotation_item_id UUID REFERENCES quotation_items(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_event_tasks_quotation_item ON event_tasks(quotation_item_id) WHERE quotation_item_id IS NOT NULL;

-- Kế hoạch đã có: công việc trùng tên hạng mục trong báo giá của sự kiện thì gắn lại
UPDATE event_tasks t SET quotation_item_id = (
    SELECT q.id FROM quotation_items q JOIN events e ON e.quotation_id = q.quotation_id
    WHERE e.id = t.event_id AND left(q.item_name, 200) = t.title
    ORDER BY q.line_no, q.id LIMIT 1)
WHERE t.quotation_item_id IS NULL;
