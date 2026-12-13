-- T-801..T-806 · Góp ý GVHD 16/11/2026: mẫu báo giá theo loại sự kiện, giá vốn / biên lợi nhuận, ngân sách gói công việc,
-- milestone, kênh yêu cầu thay đổi khách ↔ đội, ghi chú lưu vết trên công việc. Ghi lại ở .task/reports/ERD-CHANGES.md.

-- (1) Mẫu báo giá theo loại sự kiện (dữ liệu sinh từ scripts/templates/event_templates.py – migration kế tiếp)
CREATE TABLE IF NOT EXISTS event_templates (
    code                 VARCHAR(50) PRIMARY KEY,
    name                 VARCHAR(150) NOT NULL,
    event_type           VARCHAR(100) NOT NULL,
    description          TEXT,
    base_guests          INTEGER NOT NULL CHECK (base_guests > 0),
    min_prep_days        INTEGER NOT NULL CHECK (min_prep_days >= 0),
    staff_per_100_guests INTEGER NOT NULL CHECK (staff_per_100_guests > 0),
    -- [{offset_days, title}] – mốc kiểm soát mặc định, tính theo ngày tổ chức
    milestones           JSONB NOT NULL DEFAULT '[]',
    sort_order           INTEGER NOT NULL DEFAULT 0,
    is_active            BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS event_template_items (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    template_code VARCHAR(50) NOT NULL REFERENCES event_templates(code) ON DELETE CASCADE,
    line_no       INTEGER NOT NULL,
    category      VARCHAR(100) NOT NULL,
    item_name     VARCHAR(200) NOT NULL,
    description   TEXT,
    unit          VARCHAR(30) NOT NULL,
    quantity_mode VARCHAR(20) NOT NULL CHECK (quantity_mode IN ('fixed', 'per_guest', 'per_10_guests', 'per_50_guests')),
    quantity      INTEGER NOT NULL CHECK (quantity > 0),
    days          INTEGER NOT NULL DEFAULT 1 CHECK (days > 0),
    unit_price    BIGINT NOT NULL CHECK (unit_price >= 0),
    unit_cost     BIGINT NOT NULL CHECK (unit_cost >= 0),
    -- [{kind: setup|staff|material|equipment, name, quantity, unit}]
    details       JSONB NOT NULL DEFAULT '[]',
    note          TEXT,
    UNIQUE (template_code, line_no)
);

-- (2) Hạng mục báo giá: nhóm, số ngày (đơn giá × SL × số ngày như báo giá thực tế), giá vốn NỘI BỘ, chi tiết setup / nhân sự / vật tư
ALTER TABLE quotation_items ADD COLUMN IF NOT EXISTS category VARCHAR(100);
ALTER TABLE quotation_items ADD COLUMN IF NOT EXISTS days INTEGER NOT NULL DEFAULT 1 CHECK (days > 0);
ALTER TABLE quotation_items ADD COLUMN IF NOT EXISTS unit_cost BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost >= 0);
ALTER TABLE quotation_items ADD COLUMN IF NOT EXISTS details JSONB NOT NULL DEFAULT '[]';
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS template_code VARCHAR(50) REFERENCES event_templates(code) ON DELETE SET NULL;
-- Tổng giá vốn (server tự tính, không gửi cho khách)
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS cost_total BIGINT NOT NULL DEFAULT 0 CHECK (cost_total >= 0);

-- (3) Gói công việc: dự toán chi phí; chi phí thực tế ghi vào event_costs gắn task_id
ALTER TABLE event_tasks ADD COLUMN IF NOT EXISTS budget BIGINT CHECK (budget IS NULL OR budget >= 0);
ALTER TABLE event_costs ADD COLUMN IF NOT EXISTS task_id UUID REFERENCES event_tasks(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_event_costs_task ON event_costs(task_id) WHERE task_id IS NOT NULL;

-- (4) Mốc kiểm soát (milestone)
CREATE TABLE IF NOT EXISTS event_milestones (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id    UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    title       VARCHAR(200) NOT NULL,
    due_at      TIMESTAMPTZ NOT NULL,
    status      VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'achieved', 'missed')),
    note        TEXT,
    created_by  UUID NOT NULL,
    checked_by  UUID,
    checked_at  TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_event_milestones_event ON event_milestones(event_id, due_at);

-- (5) Kênh yêu cầu thay đổi khách hàng ↔ đội thực hiện
CREATE TABLE IF NOT EXISTS change_requests (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id        UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    code            VARCHAR(30) NOT NULL UNIQUE,
    category        VARCHAR(30) NOT NULL CHECK (category IN ('program', 'time', 'venue', 'guest_count', 'decor', 'catering', 'technical', 'staffing', 'other')),
    title           VARCHAR(200) NOT NULL,
    content         TEXT NOT NULL,
    priority        VARCHAR(10) NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
    status          VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_review', 'accepted', 'rejected', 'done', 'cancelled')),
    from_customer   BOOLEAN NOT NULL,
    created_by      UUID NOT NULL,
    cost_impact     BIGINT,
    schedule_impact VARCHAR(200),
    decision_note   TEXT,
    decided_by      UUID,
    decided_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_change_requests_event ON change_requests(event_id, created_at DESC);
CREATE TABLE IF NOT EXISTS change_request_messages (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    change_request_id UUID NOT NULL REFERENCES change_requests(id) ON DELETE CASCADE,
    author_id         UUID,
    from_customer     BOOLEAN NOT NULL,
    -- 'message' | 'status' (dòng hệ thống ghi đổi trạng thái để lưu vết)
    kind              VARCHAR(10) NOT NULL DEFAULT 'message' CHECK (kind IN ('message', 'status')),
    content           TEXT NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_change_request_messages ON change_request_messages(change_request_id, created_at);

-- (6) Ghi chú lưu vết của nhân viên trên công việc (thay đổi, vấn đề, cần xác nhận)
CREATE TABLE IF NOT EXISTS task_notes (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id     UUID NOT NULL REFERENCES event_tasks(id) ON DELETE CASCADE,
    author_id   UUID NOT NULL,
    kind        VARCHAR(20) NOT NULL CHECK (kind IN ('info', 'change', 'issue', 'need_confirm')),
    content     TEXT NOT NULL,
    status      VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
    resolution  TEXT,
    resolved_by UUID,
    resolved_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_task_notes_task ON task_notes(task_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_task_notes_open ON task_notes(task_id) WHERE status = 'open';
