CREATE TABLE event_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), customer_id UUID, requester_user_id UUID, received_by UUID,
    assigned_manager_id UUID, requester_name VARCHAR(150) NOT NULL,
    requester_email VARCHAR(254) NOT NULL, requester_phone VARCHAR(32) NOT NULL,
    event_type VARCHAR(100) NOT NULL, expected_start_time TIMESTAMPTZ,
    expected_location TEXT, guest_count INTEGER CHECK (guest_count IS NULL OR guest_count > 0),
    expected_budget BIGINT CHECK (expected_budget IS NULL OR expected_budget >= 0),
    special_requirements TEXT, source VARCHAR(30) NOT NULL DEFAULT 'website',
    status VARCHAR(40) NOT NULL DEFAULT 'new', created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_event_requests_status_created ON event_requests(status, created_at DESC);
CREATE INDEX idx_event_requests_customer ON event_requests(customer_id, created_at DESC);
CREATE INDEX idx_event_requests_manager ON event_requests(assigned_manager_id, status);

CREATE TABLE consultation_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), event_request_id UUID NOT NULL REFERENCES event_requests(id) ON DELETE CASCADE,
    staff_id UUID NOT NULL, content TEXT NOT NULL, customer_feedback TEXT, next_action TEXT,
    next_follow_up_at TIMESTAMPTZ, status_after VARCHAR(40), created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE request_evaluations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), event_request_id UUID NOT NULL REFERENCES event_requests(id) ON DELETE CASCADE,
    evaluated_by UUID NOT NULL, feasibility VARCHAR(30) NOT NULL CHECK (feasibility IN ('feasible','need_more_info','not_feasible')),
    scope_note TEXT, resource_note TEXT, risk_note TEXT, estimated_cost BIGINT CHECK (estimated_cost IS NULL OR estimated_cost >= 0),
    conclusion TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE quotations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), event_request_id UUID NOT NULL REFERENCES event_requests(id) ON DELETE RESTRICT,
    customer_id UUID, created_by UUID NOT NULL, quotation_code VARCHAR(50) NOT NULL UNIQUE,
    version INTEGER NOT NULL CHECK (version > 0), total_amount BIGINT NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    valid_until DATE, payment_terms TEXT, note TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','revision_requested','rejected','expired')),
    sent_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(event_request_id, version)
);
CREATE TABLE quotation_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), quotation_id UUID NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
    item_name VARCHAR(200) NOT NULL, description TEXT, quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price BIGINT NOT NULL CHECK (unit_price >= 0), total_price BIGINT NOT NULL CHECK (total_price >= 0), note TEXT
);
CREATE TABLE quotation_responses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), quotation_id UUID NOT NULL REFERENCES quotations(id) ON DELETE RESTRICT,
    customer_id UUID, responded_by UUID NOT NULL, response_type VARCHAR(30) NOT NULL CHECK (response_type IN ('accepted','revision_requested','rejected')),
    message TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), customer_id UUID, customer_user_id UUID, event_request_id UUID NOT NULL UNIQUE REFERENCES event_requests(id) ON DELETE RESTRICT,
    quotation_id UUID NOT NULL UNIQUE REFERENCES quotations(id) ON DELETE RESTRICT, event_manager_id UUID NOT NULL,
    event_code VARCHAR(50) NOT NULL UNIQUE, name VARCHAR(200) NOT NULL, event_type VARCHAR(100) NOT NULL,
    start_time TIMESTAMPTZ, end_time TIMESTAMPTZ, location TEXT,
    guest_count INTEGER CHECK (guest_count IS NULL OR guest_count > 0), budget BIGINT CHECK (budget IS NULL OR budget >= 0),
    status VARCHAR(30) NOT NULL DEFAULT 'new' CHECK (status IN ('new','planning','assigned','in_progress','completed','cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE event_customer_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), event_id UUID NOT NULL UNIQUE REFERENCES events(id) ON DELETE CASCADE,
    customer_name VARCHAR(200) NOT NULL, contact_name VARCHAR(150), email VARCHAR(254) NOT NULL,
    phone VARCHAR(32) NOT NULL, address TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE event_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id UUID NOT NULL, role_in_event VARCHAR(50), added_by UUID NOT NULL, joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(event_id,user_id)
);
CREATE TABLE event_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL, description TEXT, phase VARCHAR(30) NOT NULL CHECK (phase IN ('before_event','during_event','after_event')),
    priority VARCHAR(20) NOT NULL CHECK (priority IN ('low','medium','high')), due_date TIMESTAMPTZ,
    progress_percent SMALLINT NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
    status VARCHAR(30) NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','assigned','in_progress','issue','done')),
    is_customer_visible BOOLEAN NOT NULL DEFAULT false, created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_event_tasks_event_status ON event_tasks(event_id,status,due_date);
CREATE TABLE task_assignees (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), task_id UUID NOT NULL REFERENCES event_tasks(id) ON DELETE CASCADE,
    user_id UUID NOT NULL, assigned_by UUID NOT NULL, note TEXT, assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(task_id,user_id)
);
CREATE INDEX idx_task_assignees_user ON task_assignees(user_id,task_id);
CREATE TABLE task_progress_updates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), task_id UUID NOT NULL REFERENCES event_tasks(id) ON DELETE CASCADE,
    updated_by UUID NOT NULL, old_status VARCHAR(30) NOT NULL, new_status VARCHAR(30) NOT NULL,
    old_progress SMALLINT NOT NULL, new_progress SMALLINT NOT NULL CHECK(new_progress BETWEEN 0 AND 100),
    note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE event_costs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    recorded_by UUID NOT NULL, cost_name VARCHAR(200) NOT NULL,
    cost_type VARCHAR(20) NOT NULL CHECK(cost_type IN ('estimated','actual','extra')),
    amount BIGINT NOT NULL CHECK(amount >= 0), note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE event_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), event_id UUID NOT NULL UNIQUE REFERENCES events(id) ON DELETE CASCADE,
    customer_user_id UUID NOT NULL, rating SMALLINT NOT NULL CHECK(rating BETWEEN 1 AND 5),
    comment TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE event_change_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    changed_by UUID NOT NULL, changes JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE status_histories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), entity_type VARCHAR(30) NOT NULL,
    entity_id UUID NOT NULL, old_status VARCHAR(40), new_status VARCHAR(40) NOT NULL,
    actor_id UUID, note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_status_histories_entity ON status_histories(entity_type,entity_id,created_at DESC);
