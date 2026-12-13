-- T-402 / UC-14 (PM chốt Q-T402-6, 21/11/2026): Kế toán xác nhận / từ chối khoản thanh toán của khách.
-- Vai trò accountant trước đây chưa có quyền nào. Quản lý chỉ xem (qua event.supervise), không xác nhận.
INSERT INTO authorities (code, name, description, module, sort_order) VALUES
    ('payment.confirm', 'Xác nhận thanh toán', 'Kế toán kiểm tra chứng từ, xác nhận hoặc từ chối khoản thanh toán của khách; xem lịch thanh toán và tổng hợp tài chính của sự kiện', 'payment', 60)
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_authorities (role_id, authority_id)
SELECT r.id, a.id FROM roles r JOIN authorities a ON a.code = 'payment.confirm' WHERE r.code IN ('accountant', 'admin')
ON CONFLICT (role_id, authority_id) DO NOTHING;
