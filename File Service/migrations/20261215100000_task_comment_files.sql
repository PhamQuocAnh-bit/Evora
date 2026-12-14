-- Tệp khách gửi khi góp ý công việc: entity_type = task_comment, entity_id = id công việc (thay event_request của khung trao đổi cũ).
DELETE FROM file_attachments WHERE entity_type = 'event_request';
ALTER TABLE file_attachments DROP CONSTRAINT IF EXISTS file_attachments_entity_type_check;
ALTER TABLE file_attachments ADD CONSTRAINT file_attachments_entity_type_check
    CHECK (entity_type IN ('task_progress', 'event_cost', 'payment', 'event_document', 'task_comment'));
