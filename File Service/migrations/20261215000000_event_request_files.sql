-- Tệp trong khung "Trao đổi" của hồ sơ sự kiện: entity_type = event_request, entity_id = id hồ sơ.
-- Hồ sơ có thể chưa thành sự kiện nên event_id của các dòng này là id hồ sơ (Event Service trả về khi được hỏi quyền).
ALTER TABLE file_attachments DROP CONSTRAINT IF EXISTS file_attachments_entity_type_check;
ALTER TABLE file_attachments ADD CONSTRAINT file_attachments_entity_type_check
    CHECK (entity_type IN ('task_progress', 'event_cost', 'payment', 'event_document', 'event_request'));
