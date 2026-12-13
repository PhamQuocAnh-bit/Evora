-- Identity Service: gộp Auth Service và phần người dùng của User Service (10 bảng).
-- Hồ sơ khách hàng (customers) chuyển sang Event Service, module sales.

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name VARCHAR(160) NOT NULL,
    username VARCHAR(80) UNIQUE,
    email VARCHAR(254) NOT NULL UNIQUE,
    phone VARCHAR(32),
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'locked')),
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_users_status ON users(status);

-- Một người dùng có đúng một tài khoản đăng nhập; status luôn đổi cùng giao dịch với users.status
CREATE TABLE auth_accounts (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    email VARCHAR(254) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'locked')),
    failed_login_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
    locked_until TIMESTAMPTZ,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE refresh_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth_accounts(user_id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    -- Chuỗi xoay vòng: token đã xoay mà bị dùng lại thì thu hồi cả chuỗi
    family_id UUID NOT NULL,
    device_id VARCHAR(128),
    device_info TEXT,
    ip_address INET,
    user_agent TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    revoked_reason VARCHAR(32) CHECK (revoked_reason IN ('rotated', 'logout', 'reuse_detected', 'account_changed', 'password_reset')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_refresh_tokens_user_id ON refresh_tokens(user_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_refresh_tokens_family ON refresh_tokens(family_id);

CREATE TABLE login_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(254) NOT NULL,
    user_id UUID REFERENCES auth_accounts(user_id) ON DELETE SET NULL,
    ip_address INET,
    user_agent TEXT,
    success BOOLEAN NOT NULL,
    failure_reason VARCHAR(64),
    attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_login_attempts_email_time ON login_attempts(email, attempted_at DESC);

-- FR-04: OTP 6 số, chỉ lưu SHA-256, hết hạn sau 10 phút, tối đa 5 lần nhập sai, dùng một lần
CREATE TABLE password_reset_otps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth_accounts(user_id) ON DELETE CASCADE,
    otp_hash CHAR(64) NOT NULL,
    attempt_count SMALLINT NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    requested_ip INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_password_reset_otps_user ON password_reset_otps(user_id, created_at DESC);

CREATE TABLE roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    code VARCHAR(80) NOT NULL UNIQUE,
    description TEXT,
    is_system BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, role_id)
);
CREATE INDEX idx_user_roles_role_id ON user_roles(role_id);

CREATE TABLE authorities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(160) NOT NULL,
    code VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    parent_id UUID REFERENCES authorities(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (parent_id IS NULL OR parent_id <> id)
);

CREATE TABLE role_authorities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    authority_id UUID NOT NULL REFERENCES authorities(id) ON DELETE RESTRICT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (role_id, authority_id)
);
CREATE INDEX idx_role_authorities_authority_id ON role_authorities(authority_id);

CREATE TABLE staff_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    employee_code VARCHAR(80) NOT NULL UNIQUE,
    department VARCHAR(160),
    position VARCHAR(160),
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    joined_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8 vai trò hệ thống (thêm manager và accountant so với v1)
INSERT INTO roles (name, code, description, is_system) VALUES
    ('Administrator', 'admin', 'System administration', true),
    ('Sales', 'sales', 'Sales team member', true),
    ('Customer Care', 'cskh', 'Customer care team member', true),
    ('Manager', 'manager', 'Evaluates requests, prepares quotations and assigns event managers', true),
    ('Event Manager', 'event_manager', 'Plans and runs assigned events', true),
    ('Event Staff', 'event_staff', 'Event execution staff', true),
    ('Accountant', 'accountant', 'Confirms payment installments and receipts', true),
    ('Customer', 'customer', 'Customer account', true);

INSERT INTO authorities (name, code, description) VALUES
    ('Manage users', 'user_manage', 'Create and manage user accounts'),
    ('Manage roles', 'role_manage', 'Create roles and grant authorities'),
    ('View own profile', 'profile_read_own', 'Read own user profile'),
    ('Update own profile', 'profile_update_own', 'Update own user profile'),
    ('Manage staff profile', 'staff_manage', 'Create and view staff profile');

INSERT INTO role_authorities (role_id, authority_id)
SELECT r.id, a.id FROM roles r CROSS JOIN authorities a WHERE r.code = 'admin';

INSERT INTO role_authorities (role_id, authority_id)
SELECT r.id, a.id FROM roles r JOIN authorities a ON a.code IN ('profile_read_own', 'profile_update_own')
WHERE r.code IN ('sales', 'cskh', 'manager', 'event_manager', 'event_staff', 'accountant', 'customer');
