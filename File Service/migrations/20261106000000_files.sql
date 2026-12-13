-- T-300 File Service – ERD v2.0 Bảng A.39 files, A.40 file_attachments (database event-file-service)
-- Lệch ERD (ghi ở .task/reports/ERD-CHANGES.md):
--   files.status thêm 'pending' (đã cấp URL tải lên, chưa kiểm nội dung) và 'rejected' (nội dung không hợp lệ);
--   files.sha256, mime_type cho phép NULL khi chưa kiểm; thêm declared_mime, created_at, completed_at, reject_reason.
-- gen_random_uuid() có sẵn từ PostgreSQL 13 (máy dev dùng PostgreSQL 17)
CREATE TABLE IF NOT EXISTS files (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    original_name VARCHAR(255) NOT NULL,
    storage_key VARCHAR(300) NOT NULL UNIQUE,
    storage_provider VARCHAR(20) NOT NULL DEFAULT 'local' CHECK (storage_provider IN ('local', 'minio', 's3')),
    -- Kiểu MIME khách khai báo lúc xin URL (chỉ để ký URL tải lên); mime_type là kiểu xác định theo magic bytes
    declared_mime VARCHAR(100) NOT NULL,
    mime_type VARCHAR(100),
    file_kind VARCHAR(20) NOT NULL CHECK (file_kind IN ('image', 'pdf', 'excel', 'word')),
    size_bytes BIGINT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 20971520),
    sha256 CHAR(64),
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'rejected', 'deleted')),
    reject_reason VARCHAR(200),
    uploaded_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    uploaded_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    CONSTRAINT files_active_checked CHECK (status <> 'active' OR (sha256 IS NOT NULL AND mime_type IS NOT NULL AND uploaded_at IS NOT NULL)),
    CONSTRAINT files_deleted_at CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_files_sha256 ON files (sha256);
-- Job dọn tệp pending quá hạn
CREATE INDEX IF NOT EXISTS idx_files_pending ON files (created_at) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS file_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    file_id UUID NOT NULL REFERENCES files (id) ON DELETE CASCADE,
    event_id UUID NOT NULL,
    entity_type VARCHAR(30) NOT NULL CHECK (entity_type IN ('task_progress', 'event_cost', 'payment', 'event_document')),
    entity_id UUID NOT NULL,
    document_type VARCHAR(30) CHECK (document_type IN ('evidence', 'receipt', 'payment_proof', 'contract', 'invoice', 'minutes', 'script', 'guest_list', 'other')),
    title VARCHAR(200),
    is_customer_visible BOOLEAN NOT NULL DEFAULT false,
    attached_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (file_id, entity_type, entity_id)
);
CREATE INDEX IF NOT EXISTS idx_file_attachments_entity ON file_attachments (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_file_attachments_event ON file_attachments (event_id);
