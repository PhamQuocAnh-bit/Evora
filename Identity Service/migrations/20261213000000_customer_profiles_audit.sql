-- Hồ sơ khách hàng do Sales/CSKH tạo, cập nhật (báo cáo 1.2.2b, 1.2.3b)
CREATE TABLE IF NOT EXISTS customer_profiles (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    customer_type VARCHAR(20) NOT NULL DEFAULT 'individual' CHECK (customer_type IN ('individual', 'company')),
    company_name VARCHAR(200),
    address VARCHAR(255),
    note VARCHAR(1000),
    updated_by UUID,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Nhật ký thao tác quản trị tài khoản, vai trò, quyền (NFR-05 khả năng truy vết)
CREATE TABLE IF NOT EXISTS account_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id UUID NOT NULL,
    action VARCHAR(40) NOT NULL,
    target_id UUID,
    target_label VARCHAR(400) NOT NULL DEFAULT '',
    detail VARCHAR(500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_account_audit_created ON account_audit_logs (created_at DESC, id DESC);

INSERT INTO authorities (code, name, description, module, sort_order) VALUES
    ('customer.manage', 'Tạo / cập nhật hồ sơ khách hàng', 'Tạo tài khoản và cập nhật thông tin liên hệ của khách hàng', 'customer', 22),
    ('catalog.manage', 'Quản lý danh mục', 'Thêm, sửa, ẩn loại sự kiện, dịch vụ; đổi tên hiển thị của trạng thái', 'system', 13)
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_authorities (role_id, authority_id)
SELECT r.id, a.id FROM roles r JOIN authorities a ON a.code = 'customer.manage' WHERE r.code IN ('admin', 'sales', 'cskh')
ON CONFLICT (role_id, authority_id) DO NOTHING;
INSERT INTO role_authorities (role_id, authority_id)
SELECT r.id, a.id FROM roles r JOIN authorities a ON a.code = 'catalog.manage' WHERE r.code = 'admin'
ON CONFLICT (role_id, authority_id) DO NOTHING;
