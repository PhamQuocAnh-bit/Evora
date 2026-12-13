-- Phân quyền theo chức danh: mỗi chức năng của hệ thống là một quyền (authority).
-- Admin tick quyền cho từng chức danh (role); access token mang danh sách quyền và các service kiểm tra theo đó.

ALTER TABLE authorities ADD COLUMN IF NOT EXISTS module VARCHAR(40) NOT NULL DEFAULT 'system';
ALTER TABLE authorities ADD COLUMN IF NOT EXISTS sort_order SMALLINT NOT NULL DEFAULT 0;

-- Tên tiếng Việt cho quyền sẵn có
UPDATE authorities SET name = 'Quản lý tài khoản người dùng', description = 'Xem danh sách, tạo, sửa, khóa/vô hiệu tài khoản nhân viên', module = 'system', sort_order = 10 WHERE code = 'user_manage';
UPDATE authorities SET name = 'Quản lý chức danh và phân quyền', description = 'Thêm chức danh, bật/tắt quyền của chức danh, gán chức danh cho người dùng', module = 'system', sort_order = 11 WHERE code = 'role_manage';
UPDATE authorities SET name = 'Quản lý hồ sơ nhân viên', description = 'Xem và cập nhật hồ sơ nhân viên (CCCD, ngày sinh, địa chỉ…)', module = 'system', sort_order = 12 WHERE code = 'staff_manage';
UPDATE authorities SET name = 'Xem hồ sơ của mình', module = 'account', sort_order = 90 WHERE code = 'profile_read_own';
UPDATE authorities SET name = 'Sửa hồ sơ của mình', module = 'account', sort_order = 91 WHERE code = 'profile_update_own';

INSERT INTO authorities (code, name, description, module, sort_order) VALUES
    ('customer.view', 'Xem thông tin khách hàng', 'Xem danh sách và hồ sơ khách hàng', 'customer', 20),
    ('customer.lock', 'Khóa / mở tài khoản khách hàng', 'Khóa hoặc mở lại tài khoản đăng nhập của khách hàng', 'customer', 21),
    ('request.view_all', 'Xem mọi yêu cầu sự kiện', 'Xem danh sách, chi tiết, lịch sử tư vấn và đánh giá của mọi yêu cầu', 'request', 30),
    ('request.create', 'Gửi / tạo yêu cầu sự kiện', 'Khách hàng gửi yêu cầu; nhân viên tạo yêu cầu hộ khách', 'request', 31),
    ('request.process', 'Tiếp nhận và tư vấn yêu cầu', 'Tiếp nhận, ghi nhật ký tư vấn, chuyển Quản lý, từ chối, đóng yêu cầu', 'request', 32),
    ('request.evaluate', 'Đánh giá yêu cầu', 'Đánh giá tính khả thi của yêu cầu được giao', 'request', 33),
    ('quotation.manage', 'Lập và gửi báo giá', 'Tạo báo giá, gửi báo giá cho khách hàng', 'quotation', 40),
    ('quotation.respond', 'Phản hồi báo giá', 'Khách hàng đồng ý / yêu cầu sửa / từ chối báo giá của mình', 'quotation', 41),
    ('event.create', 'Tạo sự kiện', 'Tạo sự kiện từ báo giá đã được chấp nhận', 'event', 50),
    ('event.manage', 'Quản lý sự kiện phụ trách', 'Cập nhật sự kiện, thành viên, công việc, chi phí của sự kiện mình phụ trách', 'event', 51),
    ('event.supervise', 'Giám sát mọi sự kiện', 'Xem và điều hành mọi sự kiện, duyệt kế hoạch, giao người phụ trách', 'event', 52),
    ('event.review', 'Đánh giá sự kiện', 'Khách hàng đánh giá sự kiện đã hoàn tất của mình', 'event', 53),
    ('task.update', 'Cập nhật tiến độ công việc', 'Cập nhật tiến độ công việc được giao', 'event', 54)
ON CONFLICT (code) DO NOTHING;

-- Quyền mặc định của 8 chức danh hệ thống (giữ đúng hành vi trước khi chuyển sang phân quyền động)
WITH grants(role_code, authority_code) AS (VALUES
    ('manager', 'customer.view'), ('manager', 'request.view_all'), ('manager', 'request.evaluate'),
    ('manager', 'quotation.manage'), ('manager', 'event.create'), ('manager', 'event.supervise'),
    ('sales', 'customer.view'), ('sales', 'request.view_all'), ('sales', 'request.create'), ('sales', 'request.process'),
    ('cskh', 'customer.view'), ('cskh', 'request.view_all'), ('cskh', 'request.create'), ('cskh', 'request.process'),
    ('event_manager', 'request.view_all'), ('event_manager', 'request.evaluate'), ('event_manager', 'quotation.manage'),
    ('event_manager', 'event.create'), ('event_manager', 'event.manage'),
    ('event_staff', 'task.update'),
    ('customer', 'request.create'), ('customer', 'quotation.respond'), ('customer', 'event.review')
)
INSERT INTO role_authorities (role_id, authority_id)
SELECT r.id, a.id FROM grants g JOIN roles r ON r.code = g.role_code JOIN authorities a ON a.code = g.authority_code
ON CONFLICT (role_id, authority_id) DO NOTHING;

-- Admin luôn có mọi quyền
INSERT INTO role_authorities (role_id, authority_id)
SELECT r.id, a.id FROM roles r CROSS JOIN authorities a WHERE r.code = 'admin'
ON CONFLICT (role_id, authority_id) DO NOTHING;

-- Tên chức danh tiếng Việt
UPDATE roles SET name = 'Quản trị viên' WHERE code = 'admin';
UPDATE roles SET name = 'Nhân viên kinh doanh' WHERE code = 'sales';
UPDATE roles SET name = 'Chăm sóc khách hàng' WHERE code = 'cskh';
UPDATE roles SET name = 'Quản lý' WHERE code = 'manager';
UPDATE roles SET name = 'Quản lý sự kiện' WHERE code = 'event_manager';
UPDATE roles SET name = 'Nhân viên sự kiện' WHERE code = 'event_staff';
UPDATE roles SET name = 'Kế toán' WHERE code = 'accountant';
UPDATE roles SET name = 'Khách hàng' WHERE code = 'customer';
