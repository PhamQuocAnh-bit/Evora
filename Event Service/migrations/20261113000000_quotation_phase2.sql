-- Giai đoạn 2 (UC-05..07): điều kiện báo giá, điều chỉnh theo từng hạng mục, thời điểm gửi / phản hồi

-- UC-05 bước 11: điều kiện áp dụng cho báo giá
ALTER TABLE quotations
    ADD COLUMN IF NOT EXISTS payment_method TEXT,
    ADD COLUMN IF NOT EXISTS payment_schedule TEXT,
    ADD COLUMN IF NOT EXISTS service_conditions TEXT,
    ADD COLUMN IF NOT EXISTS customer_notes TEXT,
    ADD COLUMN IF NOT EXISTS sent_by UUID,
    ADD COLUMN IF NOT EXISTS responded_at TIMESTAMPTZ;

-- Mỗi hồ sơ chỉ có tối đa 1 bản nháp báo giá (Quản lý sửa bản nháp đó thay vì tạo nhiều bản)
CREATE UNIQUE INDEX IF NOT EXISTS uq_quotations_one_draft ON quotations(event_request_id) WHERE status = 'draft';

-- UC-06 11a: khách yêu cầu điều chỉnh theo từng hạng mục (giữ nguyên phiên bản báo giá để đối chiếu)
CREATE TABLE IF NOT EXISTS quotation_revision_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quotation_id UUID NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
    quotation_item_id UUID REFERENCES quotation_items(id) ON DELETE SET NULL,
    item_name VARCHAR(200) NOT NULL,
    request TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_quotation_revision_items_quotation ON quotation_revision_items(quotation_id);
