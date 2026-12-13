-- Thứ tự dòng báo giá theo đúng thứ tự người lập nhập vào.
-- Trước đây đọc theo ORDER BY id (UUID ngẫu nhiên) nên các dòng bị xáo trộn.
ALTER TABLE quotation_items ADD COLUMN IF NOT EXISTS line_no INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_quotation_items_quotation_line ON quotation_items(quotation_id, line_no);
