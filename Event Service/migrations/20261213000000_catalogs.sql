-- Danh mục do Admin quản lý (báo cáo 1.2.3a): loại sự kiện, dịch vụ, trạng thái dùng trong hệ thống.
-- `status`: mã cố định theo quy trình (máy chủ chuyển trạng thái theo mã), Admin chỉ đổi tên hiển thị, màu, mô tả.
CREATE TABLE IF NOT EXISTS catalog_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind VARCHAR(20) NOT NULL CHECK (kind IN ('event_type', 'service', 'status')),
    -- Chỉ dùng cho trạng thái: nhóm đối tượng (request, quotation, event, task, payment, issue)
    group_code VARCHAR(20) NOT NULL DEFAULT '',
    code VARCHAR(60) NOT NULL DEFAULT '',
    name VARCHAR(100) NOT NULL,
    description VARCHAR(500),
    tone VARCHAR(10) CHECK (tone IN ('gray','blue','indigo','violet','amber','orange','green','red','teal')),
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    updated_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_catalog_name ON catalog_items (kind, lower(name)) WHERE kind <> 'status';
CREATE UNIQUE INDEX IF NOT EXISTS uq_catalog_status ON catalog_items (group_code, code) WHERE kind = 'status';

INSERT INTO catalog_items (kind, name, sort_order)
SELECT 'event_type', name, n * 10 FROM unnest(ARRAY[
    'Hội nghị - Hội thảo', 'Tiệc tất niên / Year End Party', 'Gala dinner / Tiệc tri ân', 'Lễ khai trương / Khánh thành',
    'Ra mắt sản phẩm', 'Triển lãm - Hội chợ', 'Team building', 'Lễ kỷ niệm thành lập', 'Tiệc cưới', 'Sự kiện âm nhạc'
]) WITH ORDINALITY AS t(name, n);

INSERT INTO catalog_items (kind, name, sort_order)
SELECT 'service', name, n * 10 FROM unnest(ARRAY[
    'Địa điểm', 'Trang trí', 'Âm thanh ánh sáng', 'Sân khấu', 'MC', 'Nghệ sĩ biểu diễn', 'Ẩm thực', 'Truyền thông', 'Quà tặng', 'Hậu cần'
]) WITH ORDINALITY AS t(name, n);

INSERT INTO catalog_items (kind, group_code, code, name, tone, sort_order) VALUES
    ('status', 'request', 'NEW', 'Chờ tiếp nhận', 'blue', 10),
    ('status', 'request', 'RECEIVED', 'Đang liên hệ', 'indigo', 20),
    ('status', 'request', 'CONSULTING', 'Đang lập hồ sơ', 'violet', 30),
    ('status', 'request', 'QUALIFIED', 'Chờ đánh giá', 'amber', 40),
    ('status', 'request', 'EVALUATING', 'Đang đánh giá', 'amber', 50),
    ('status', 'request', 'AWAITING_CUSTOMER_UPDATE', 'Chờ KH xác nhận/cập nhật', 'orange', 60),
    ('status', 'request', 'EVALUATED', 'Chờ lập báo giá', 'orange', 70),
    ('status', 'request', 'QUOTED', 'Chờ phản hồi báo giá', 'teal', 80),
    ('status', 'request', 'AWAITING_APPROVAL', 'Chờ duyệt hồ sơ', 'amber', 90),
    ('status', 'request', 'APPROVED', 'Đã duyệt – chờ tạo sự kiện', 'green', 100),
    ('status', 'request', 'EVENT_CREATED', 'Đã tạo sự kiện', 'green', 110),
    ('status', 'request', 'REJECTED', 'Từ chối', 'red', 120),
    ('status', 'request', 'CANCELLED', 'Đã hủy', 'gray', 130),
    ('status', 'quotation', 'DRAFT', 'Nháp', 'gray', 10),
    ('status', 'quotation', 'SENT', 'Chờ phản hồi', 'blue', 20),
    ('status', 'quotation', 'ACCEPTED', 'Đã đồng ý', 'green', 30),
    ('status', 'quotation', 'REVISION_REQUESTED', 'Yêu cầu điều chỉnh', 'amber', 40),
    ('status', 'quotation', 'REJECTED', 'Từ chối', 'red', 50),
    ('status', 'quotation', 'EXPIRED', 'Hết hiệu lực', 'gray', 60),
    ('status', 'event', 'WAITING_PLAN', 'Chờ lập kế hoạch', 'gray', 10),
    ('status', 'event', 'PLANNING', 'Đang lập kế hoạch', 'violet', 20),
    ('status', 'event', 'PLAN_REVIEW', 'Chờ xác nhận kế hoạch', 'amber', 30),
    ('status', 'event', 'ASSIGNED', 'Chờ phân công', 'violet', 40),
    ('status', 'event', 'STAFFED', 'Đã phân công', 'indigo', 50),
    ('status', 'event', 'IN_PROGRESS', 'Đang thực hiện', 'blue', 60),
    ('status', 'event', 'PAUSED', 'Tạm dừng', 'orange', 70),
    ('status', 'event', 'COMPLETED', 'Hoàn thành', 'green', 80),
    ('status', 'event', 'CANCELLED', 'Đã hủy', 'red', 90),
    ('status', 'task', 'TODO', 'Chưa phân công', 'gray', 10),
    ('status', 'task', 'ASSIGNED', 'Chưa thực hiện', 'indigo', 20),
    ('status', 'task', 'IN_PROGRESS', 'Đang thực hiện', 'blue', 30),
    ('status', 'task', 'REVIEW', 'Chờ xác nhận', 'amber', 40),
    ('status', 'task', 'ISSUE', 'Gặp vấn đề', 'red', 50),
    ('status', 'task', 'DONE', 'Hoàn thành', 'green', 60);
