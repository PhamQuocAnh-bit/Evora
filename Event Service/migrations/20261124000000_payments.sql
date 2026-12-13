-- T-402 / UC-14: đợt thanh toán (ERD A.36) + các lần ghi nhận thanh toán (payment_records – PM chốt Q-T402-2).
-- Q-T402-1: tổng các đợt = tổng báo giá đã chấp nhận (gồm VAT) + tổng cost_impact yêu cầu thay đổi đã chấp nhận; đợt phát sinh gắn change_request_id.

CREATE TABLE IF NOT EXISTS payment_installments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    installment_no SMALLINT NOT NULL CHECK (installment_no > 0),
    name VARCHAR(150) NOT NULL,
    amount BIGINT NOT NULL CHECK (amount > 0),
    due_date DATE NOT NULL,
    -- pending · submitted (có khoản chờ Kế toán xác nhận) · confirmed (đã thu đủ) · rejected ("Cần kiểm tra") · overdue
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted', 'confirmed', 'rejected', 'overdue')),
    paid_amount BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
    paid_at TIMESTAMPTZ,
    confirmed_by UUID,
    reject_reason TEXT,
    change_request_id UUID REFERENCES change_requests(id) ON DELETE SET NULL,
    -- Q-T402-5: khách đã gửi chứng từ (chờ ghi nhận)
    customer_proof_at TIMESTAMPTZ,
    customer_proof_file_id UUID,
    -- Q-T402-4: báo quá hạn đúng 1 lần cho mỗi hạn
    overdue_notified_for DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- DEFERRABLE: lưu lại kế hoạch (đánh số lại) trong một giao dịch
    CONSTRAINT uq_payment_installments_no UNIQUE (event_id, installment_no) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS idx_payment_installments_due ON payment_installments(due_date) WHERE status IN ('pending', 'rejected', 'overdue');
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_installments_change ON payment_installments(change_request_id) WHERE change_request_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS payment_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    installment_id UUID NOT NULL REFERENCES payment_installments(id) ON DELETE CASCADE,
    event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    amount BIGINT NOT NULL CHECK (amount > 0),
    paid_at DATE NOT NULL,
    payment_method VARCHAR(20) NOT NULL CHECK (payment_method IN ('cash', 'bank_transfer', 'card', 'e_wallet', 'other')),
    note TEXT,
    -- Chứng từ: tệp File Service gắn với đợt (entity_type = payment, entity_id = id đợt)
    evidence_file_id UUID NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'confirmed', 'rejected')),
    -- 12b: số tiền Kế toán thực nhận (khi không khớp)
    received_amount BIGINT CHECK (received_amount IS NULL OR received_amount >= 0),
    reject_reason TEXT,
    recorded_by UUID NOT NULL,
    confirmed_by UUID,
    confirmed_at TIMESTAMPTZ,
    idempotency_key UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payment_records_installment ON payment_records(installment_id, created_at);
CREATE INDEX IF NOT EXISTS idx_payment_records_submitted ON payment_records(created_at) WHERE status = 'submitted';
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_records_idempotency ON payment_records(idempotency_key) WHERE idempotency_key IS NOT NULL;
