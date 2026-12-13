-- Checklist cá nhân trong công việc (06/12/2026): người được giao tự tạo danh sách việc nhỏ của riêng mình
CREATE TABLE IF NOT EXISTS task_checklist_items (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id     UUID NOT NULL REFERENCES event_tasks(id) ON DELETE CASCADE,
    owner_id    UUID NOT NULL,
    content     VARCHAR(300) NOT NULL,
    is_done     BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    done_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_task_checklist_owner ON task_checklist_items(task_id, owner_id, created_at);
