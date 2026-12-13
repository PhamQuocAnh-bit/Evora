-- Chuyển dữ liệu từ Auth Service (event-auth-service) và User Service (event-user-service) sang Identity.
-- Chạy SAU khi Identity Service khởi động một lần (đã tạo bảng), trên database event-identity-service:
--   psql -U postgres -d event-identity-service -v ON_ERROR_STOP=1 ^
--        -v auth_conn="dbname=event-auth-service user=postgres password=..." ^
--        -v user_conn="dbname=event-user-service user=postgres password=..." ^
--        -f "Identity Service/scripts/migrate-from-v1.sql"
-- Database cũ KHÔNG bị sửa; giữ lại đến khi nghiệm thu xong (kế hoạch rủi ro, mục 14).
-- Refresh token không chuyển: người dùng đăng nhập lại một lần để nhận token có vai trò.
-- Hồ sơ khách hàng (customers) chuyển ở giai đoạn Event Service.

CREATE EXTENSION IF NOT EXISTS dblink;
-- Biến psql không được thay vào trong khối DO $$...$$, nên đưa chuỗi kết nối vào setting của phiên
SELECT set_config('migrate.auth_conn', :'auth_conn', false), set_config('migrate.user_conn', :'user_conn', false);

BEGIN;

-- 1. Hồ sơ người dùng (giữ nguyên id để Event vẫn tham chiếu đúng)
INSERT INTO users (id, full_name, username, email, phone, status, created_at, updated_at)
SELECT id, full_name, username, email, phone, status, created_at, updated_at
FROM dblink(:'user_conn', 'SELECT id, full_name, username, email, phone, status, created_at, updated_at FROM users')
     AS t(id uuid, full_name varchar, username varchar, email varchar, phone varchar, status varchar, created_at timestamptz, updated_at timestamptz)
ON CONFLICT (id) DO NOTHING;

-- 2. Tài khoản Auth không có hồ sơ (do bù trừ lỗi ở bản 5 service): tạo hồ sơ tối thiểu từ email
INSERT INTO users (id, full_name, email, status, created_at, updated_at)
SELECT a.user_id, split_part(a.email, '@', 1), a.email, a.status, a.created_at, a.updated_at
FROM dblink(:'auth_conn', 'SELECT user_id, email, status, created_at, updated_at FROM auth_accounts')
     AS a(user_id uuid, email varchar, status varchar, created_at timestamptz, updated_at timestamptz)
WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = a.user_id)
ON CONFLICT DO NOTHING;

-- 3. Tài khoản đăng nhập; trạng thái lấy theo hồ sơ (bản cũ không đồng bộ khóa giữa hai service)
INSERT INTO auth_accounts (user_id, email, password_hash, status, failed_login_count, locked_until, last_login_at, created_at, updated_at)
SELECT a.user_id, a.email, a.password_hash, u.status, a.failed_login_count, a.locked_until, a.last_login_at, a.created_at, a.updated_at
FROM dblink(:'auth_conn', 'SELECT user_id, email, password_hash, failed_login_count, locked_until, last_login_at, created_at, updated_at FROM auth_accounts')
     AS a(user_id uuid, email varchar, password_hash text, failed_login_count int, locked_until timestamptz, last_login_at timestamptz, created_at timestamptz, updated_at timestamptz)
JOIN users u ON u.id = a.user_id
ON CONFLICT (user_id) DO NOTHING;

-- 4. Nhật ký đăng nhập
INSERT INTO login_attempts (id, email, user_id, ip_address, user_agent, success, failure_reason, attempted_at)
SELECT l.id, l.email, CASE WHEN EXISTS (SELECT 1 FROM auth_accounts x WHERE x.user_id = l.user_id) THEN l.user_id END,
       l.ip_address, l.user_agent, l.success, l.failure_reason, l.attempted_at
FROM dblink(:'auth_conn', 'SELECT id, email, user_id, ip_address, user_agent, success, failure_reason, attempted_at FROM login_attempts')
     AS l(id uuid, email varchar, user_id uuid, ip_address inet, user_agent text, success boolean, failure_reason varchar, attempted_at timestamptz)
ON CONFLICT (id) DO NOTHING;

-- 5. Vai trò: ánh xạ theo mã (id vai trò mới khác id cũ)
INSERT INTO user_roles (user_id, role_id, created_at)
SELECT o.user_id, r.id, o.created_at
FROM dblink(:'user_conn', 'SELECT ur.user_id, r.code, ur.created_at FROM user_roles ur JOIN roles r ON r.id = ur.role_id')
     AS o(user_id uuid, code varchar, created_at timestamptz)
JOIN roles r ON r.code = o.code
JOIN users u ON u.id = o.user_id
ON CONFLICT (user_id, role_id) DO NOTHING;

-- Mọi tài khoản đăng nhập phải có ít nhất một vai trò; không có thì là khách hàng
INSERT INTO user_roles (user_id, role_id)
SELECT a.user_id, r.id FROM auth_accounts a JOIN roles r ON r.code = 'customer'
WHERE NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = a.user_id);

-- 6. Hồ sơ nhân viên
INSERT INTO staff_profiles (id, user_id, employee_code, department, position, status, joined_at, created_at, updated_at)
SELECT s.id, s.user_id, s.employee_code, s.department, s.position, s.status, s.joined_at, s.created_at, s.updated_at
FROM dblink(:'user_conn', 'SELECT id, user_id, employee_code, department, position, status, joined_at, created_at, updated_at FROM staff_profiles')
     AS s(id uuid, user_id uuid, employee_code varchar, department varchar, position varchar, status varchar, joined_at timestamptz, created_at timestamptz, updated_at timestamptz)
JOIN users u ON u.id = s.user_id
ON CONFLICT DO NOTHING;

-- 7. Đối soát: số dòng nguồn và đích phải khớp, nếu không thì hủy toàn bộ giao dịch
DO $$
DECLARE
    src_accounts bigint;
    dst_accounts bigint;
    src_users bigint;
    dst_users bigint;
BEGIN
    SELECT n INTO src_accounts FROM dblink(current_setting('migrate.auth_conn'), 'SELECT count(*) FROM auth_accounts') AS t(n bigint);
    SELECT n INTO src_users FROM dblink(current_setting('migrate.user_conn'), 'SELECT count(*) FROM users') AS t(n bigint);
    SELECT count(*) INTO dst_accounts FROM auth_accounts;
    SELECT count(*) INTO dst_users FROM users;
    RAISE NOTICE 'auth_accounts: nguồn %, đích %', src_accounts, dst_accounts;
    RAISE NOTICE 'users: nguồn %, đích % (gồm hồ sơ tạo bù cho tài khoản thiếu hồ sơ)', src_users, dst_users;
    IF dst_accounts < src_accounts OR dst_users < src_users THEN
        RAISE EXCEPTION 'Đối soát thất bại: thiếu dữ liệu sau khi chuyển';
    END IF;
END $$;

COMMIT;
