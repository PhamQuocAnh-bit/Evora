-- T-301 · UC-08 Lập kế hoạch tổ chức sự kiện
-- ERD A.32 event_plans + điểm lệch đã duyệt (reports/ERD-CHANGES.md): event_plan_phases, event_tasks.phase_id,
-- event_tasks.planned_start_at, event_tasks.planned_resources, event_plans.snapshot.

-- Kế hoạch: mỗi lần gửi duyệt là một phiên bản; ảnh chụp giai đoạn + công việc lúc gửi lưu ở snapshot
CREATE TABLE IF NOT EXISTS event_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK (version > 0),
    status VARCHAR(30) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_approval','approved','revision_requested')),
    summary TEXT,
    resources JSONB NOT NULL DEFAULT '[]',
    snapshot JSONB,
    submitted_by UUID,
    submitted_at TIMESTAMPTZ,
    reviewed_by UUID,
    reviewed_at TIMESTAMPTZ,
    review_note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (event_id, version)
);
-- Mỗi sự kiện tối đa một kế hoạch đang soạn hoặc đang chờ duyệt
CREATE UNIQUE INDEX IF NOT EXISTS uq_event_plans_open ON event_plans(event_id) WHERE status IN ('draft','pending_approval');

-- Giai đoạn tự định nghĩa của kế hoạch đang soạn (gắn theo sự kiện)
CREATE TABLE IF NOT EXISTS event_plan_phases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    planned_start_at TIMESTAMPTZ,
    planned_end_at TIMESTAMPTZ,
    objective TEXT,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (planned_start_at IS NULL OR planned_end_at IS NULL OR planned_end_at >= planned_start_at)
);
CREATE INDEX IF NOT EXISTS idx_event_plan_phases_event ON event_plan_phases(event_id, sort_order);

ALTER TABLE event_tasks ADD COLUMN IF NOT EXISTS phase_id UUID REFERENCES event_plan_phases(id) ON DELETE RESTRICT;
ALTER TABLE event_tasks ADD COLUMN IF NOT EXISTS planned_start_at TIMESTAMPTZ;
ALTER TABLE event_tasks ADD COLUMN IF NOT EXISTS planned_resources JSONB NOT NULL DEFAULT '[]';
CREATE INDEX IF NOT EXISTS idx_event_tasks_phase ON event_tasks(phase_id);

-- Dữ liệu cũ: mỗi sự kiện đã có công việc được tạo 3 giai đoạn mặc định theo 3 pha cố định và gán phase_id
INSERT INTO event_plan_phases(event_id, name, sort_order)
SELECT e.id, p.name, p.sort_order
FROM events e
CROSS JOIN (VALUES ('Trước sự kiện', 1), ('Trong sự kiện', 2), ('Sau sự kiện', 3)) AS p(name, sort_order)
WHERE EXISTS (SELECT 1 FROM event_tasks t WHERE t.event_id = e.id)
  AND NOT EXISTS (SELECT 1 FROM event_plan_phases x WHERE x.event_id = e.id);

UPDATE event_tasks t SET phase_id = ph.id
FROM event_plan_phases ph
WHERE t.phase_id IS NULL AND ph.event_id = t.event_id
  AND ph.sort_order = CASE t.phase WHEN 'before_event' THEN 1 WHEN 'during_event' THEN 2 ELSE 3 END;
