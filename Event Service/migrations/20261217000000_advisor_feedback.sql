-- Góp ý GVHD 17/12/2026: kết quả công bố cho khách, đề xuất dự toán của nhân viên, báo cáo tổng kết chờ duyệt.

-- Khách chỉ xem KẾT QUẢ (output) quản lý đã công bố, không xem cách làm. NULL = chưa công bố.
ALTER TABLE event_tasks ADD COLUMN IF NOT EXISTS customer_output TEXT;

-- Nhân viên tính chi phí dự kiến của công việc; duyệt xong số tiền ghi vào event_tasks.budget
CREATE TABLE IF NOT EXISTS task_cost_estimates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    task_id UUID NOT NULL REFERENCES event_tasks(id) ON DELETE CASCADE,
    -- [{name, quantity, unit_price}]
    lines JSONB NOT NULL,
    amount BIGINT NOT NULL CHECK (amount > 0),
    note TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'replaced')),
    proposed_by UUID NOT NULL,
    reviewed_by UUID,
    reviewed_at TIMESTAMPTZ,
    reject_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_task_cost_estimates_event ON task_cost_estimates(event_id, created_at DESC);
-- Mỗi công việc chỉ có một đề xuất đang chờ
CREATE UNIQUE INDEX IF NOT EXISTS uq_task_cost_estimates_pending ON task_cost_estimates(task_id) WHERE status = 'pending';

-- Báo cáo tổng kết: quản lý sự kiện điền -> gửi -> quản lý chung duyệt -> đóng sự kiện
CREATE TABLE IF NOT EXISTS event_reports (
    event_id UUID PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'returned', 'approved')),
    -- Phần nội bộ
    result_summary TEXT NOT NULL DEFAULT '',
    done_well TEXT NOT NULL DEFAULT '',
    not_as_expected TEXT NOT NULL DEFAULT '',
    cost_note TEXT NOT NULL DEFAULT '',
    lessons TEXT NOT NULL DEFAULT '',
    -- Phần gửi khách hàng (chỉ hiện sau khi duyệt)
    customer_summary TEXT NOT NULL DEFAULT '',
    customer_recommendation TEXT NOT NULL DEFAULT '',
    -- Số liệu chốt tại lúc duyệt
    snapshot JSONB,
    updated_by UUID NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    submitted_by UUID,
    submitted_at TIMESTAMPTZ,
    reviewed_by UUID,
    reviewed_at TIMESTAMPTZ,
    review_note TEXT
);
CREATE INDEX IF NOT EXISTS idx_event_reports_submitted ON event_reports(submitted_at) WHERE status = 'submitted';
