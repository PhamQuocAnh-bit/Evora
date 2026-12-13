-- T-401 / UC-13: dự toán theo hạng mục (ERD A.35) + khoản chi thực tế đủ thông tin, minh chứng, duyệt (PM chốt Q-T401-1..4)
-- Một mô hình chi phí: khoản chi vẫn là event_costs (đã có task_id từ T-800); dự toán gói event_tasks.budget giữ nguyên.

CREATE TABLE IF NOT EXISTS cost_estimate_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    quotation_item_id UUID REFERENCES quotation_items(id) ON DELETE SET NULL,
    -- 7a4: hạng mục phát sinh thêm vào một hạng mục đã có (con) hoặc độc lập (NULL)
    parent_id UUID REFERENCES cost_estimate_items(id) ON DELETE SET NULL,
    name VARCHAR(200) NOT NULL,
    category VARCHAR(100),
    estimated_amount BIGINT NOT NULL DEFAULT 0 CHECK (estimated_amount >= 0),
    is_extra BOOLEAN NOT NULL DEFAULT false,
    -- Q-T401-4: hạng mục phát sinh tạo từ yêu cầu thay đổi đã chấp nhận (mỗi yêu cầu 1 lần)
    change_request_id UUID REFERENCES change_requests(id) ON DELETE SET NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cost_estimate_items_event ON cost_estimate_items(event_id, sort_order);
-- Sinh lại từ báo giá chỉ thêm dòng còn thiếu
CREATE UNIQUE INDEX IF NOT EXISTS uq_cost_estimate_items_quotation_item ON cost_estimate_items(event_id, quotation_item_id) WHERE quotation_item_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_cost_estimate_items_change ON cost_estimate_items(change_request_id) WHERE change_request_id IS NOT NULL;

ALTER TABLE event_costs ADD COLUMN IF NOT EXISTS cost_estimate_item_id UUID REFERENCES cost_estimate_items(id) ON DELETE SET NULL;
ALTER TABLE event_costs ADD COLUMN IF NOT EXISTS paid_at DATE;
ALTER TABLE event_costs ADD COLUMN IF NOT EXISTS payment_method VARCHAR(20)
    CHECK (payment_method IS NULL OR payment_method IN ('cash', 'bank_transfer', 'card', 'e_wallet', 'other'));
ALTER TABLE event_costs ADD COLUMN IF NOT EXISTS payee VARCHAR(200);
-- Minh chứng: tệp (File Service) gắn với báo cáo công việc (task_progress_updates) của đúng công việc của khoản chi
ALTER TABLE event_costs ADD COLUMN IF NOT EXISTS evidence_report_id UUID REFERENCES task_progress_updates(id) ON DELETE SET NULL;
ALTER TABLE event_costs ADD COLUMN IF NOT EXISTS evidence_file_id UUID;
-- 17a3: lưu lại (thử lại) không tạo bản ghi trùng
ALTER TABLE event_costs ADD COLUMN IF NOT EXISTS idempotency_key UUID;
CREATE UNIQUE INDEX IF NOT EXISTS uq_event_costs_idempotency ON event_costs(idempotency_key) WHERE idempotency_key IS NOT NULL;
-- Q-T401-3: nhân viên ghi ⇒ pending, QLSK / Quản lý ghi ⇒ approved; chỉ approved tính vào thực chi. Dữ liệu cũ: approved.
ALTER TABLE event_costs ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'approved'
    CHECK (status IN ('pending', 'approved', 'rejected'));
ALTER TABLE event_costs ADD COLUMN IF NOT EXISTS reviewed_by UUID;
ALTER TABLE event_costs ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE event_costs ADD COLUMN IF NOT EXISTS reject_reason TEXT;
ALTER TABLE event_costs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS idx_event_costs_item ON event_costs(cost_estimate_item_id) WHERE cost_estimate_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_event_costs_pending ON event_costs(event_id) WHERE status = 'pending';
