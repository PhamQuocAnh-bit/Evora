-- Gói sự kiện cố định (docs/superpowers/specs/2026-11-29-goi-su-kien-design.md): chi tiết báo giá + toàn bộ công việc soạn sẵn,
-- CSKH gợi ý trong lúc tư vấn. Giá trọn gói không lưu – máy chủ tính từ hạng mục (cùng công thức báo giá).
CREATE TABLE IF NOT EXISTS event_packages (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code           VARCHAR(30) NOT NULL UNIQUE,
    name           VARCHAR(150) NOT NULL,
    event_type     VARCHAR(100) NOT NULL,
    description    TEXT,
    guest_count    INTEGER NOT NULL CHECK (guest_count > 0),
    duration_hours INTEGER NOT NULL CHECK (duration_hours BETWEEN 1 AND 720),
    vat_rate       SMALLINT NOT NULL DEFAULT 8 CHECK (vat_rate BETWEEN 0 AND 20),
    service_groups TEXT[] NOT NULL DEFAULT '{}',
    is_active      BOOLEAN NOT NULL DEFAULT true,
    sort_order     INTEGER NOT NULL DEFAULT 0,
    created_by     UUID,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS event_package_items (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    package_id  UUID NOT NULL REFERENCES event_packages(id) ON DELETE CASCADE,
    line_no     INTEGER NOT NULL,
    category    VARCHAR(100),
    item_name   VARCHAR(200) NOT NULL,
    description TEXT,
    unit        VARCHAR(30),
    quantity    INTEGER NOT NULL CHECK (quantity > 0),
    days        INTEGER NOT NULL DEFAULT 1 CHECK (days > 0),
    unit_price  BIGINT NOT NULL CHECK (unit_price >= 0),
    unit_cost   BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
    details     JSONB NOT NULL DEFAULT '[]',
    note        TEXT
);
CREATE INDEX IF NOT EXISTS idx_event_package_items_package ON event_package_items(package_id, line_no);

CREATE TABLE IF NOT EXISTS event_package_tasks (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    package_id        UUID NOT NULL REFERENCES event_packages(id) ON DELETE CASCADE,
    line_no           INTEGER NOT NULL,
    phase_name        VARCHAR(150) NOT NULL,
    title             VARCHAR(200) NOT NULL,
    description       TEXT,
    start_offset_days INTEGER NOT NULL,
    due_offset_days   INTEGER NOT NULL,
    priority          VARCHAR(10) NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
    estimated_hours   INTEGER CHECK (estimated_hours IS NULL OR estimated_hours > 0),
    deliverable       TEXT,
    planned_resources JSONB NOT NULL DEFAULT '[]',
    CHECK (due_offset_days >= start_offset_days)
);
CREATE INDEX IF NOT EXISTS idx_event_package_tasks_package ON event_package_tasks(package_id, line_no);

ALTER TABLE event_requests ADD COLUMN IF NOT EXISTS package_id UUID REFERENCES event_packages(id) ON DELETE SET NULL;

-- ---- 3 gói mẫu (demo) ----
INSERT INTO event_packages(code, name, event_type, description, guest_count, duration_hours, vat_rate, service_groups, sort_order) VALUES
 ('HN-50', 'Hội nghị nhỏ 50 khách – 2 giờ', 'Hội nghị - Hội thảo', 'Hội thảo / họp khách hàng quy mô nhỏ tại phòng hội nghị khách sạn, trọn gói kỹ thuật, MC, tea break.', 50, 2, 8, '{"Địa điểm","Âm thanh ánh sáng","MC","Ẩm thực","Truyền thông"}', 1),
 ('GALA-100', 'Gala dinner 100 khách – 4 giờ', 'Gala dinner / Tiệc cuối năm', 'Tiệc tri ân / tất niên 100 khách: sân khấu, ánh sáng, MC, ca sĩ, set menu, trang trí theo concept.', 100, 4, 8, '{"Địa điểm","Trang trí","Âm thanh ánh sáng","Sân khấu","MC","Nghệ sĩ biểu diễn","Ẩm thực"}', 2),
 ('KT-80', 'Khai trương 80 khách – 3 giờ', 'Lễ khai trương / Khánh thành', 'Lễ khai trương cửa hàng / showroom: nhà bạt, sân khấu, múa lân, MC, cắt băng, tiệc nhẹ.', 80, 3, 8, '{"Trang trí","Âm thanh ánh sáng","Sân khấu","MC","Nghệ sĩ biểu diễn","Ẩm thực","Quà tặng"}', 3)
ON CONFLICT (code) DO NOTHING;

INSERT INTO event_package_items(package_id, line_no, category, item_name, description, unit, quantity, days, unit_price, unit_cost)
SELECT p.id, v.line_no, v.category, v.item_name, v.description, v.unit, v.quantity, 1, v.unit_price, v.unit_cost
FROM event_packages p
JOIN (VALUES
 ('HN-50', 1, 'Địa điểm', 'Phòng hội nghị 60 chỗ (nửa ngày)', 'Bàn ghế kiểu lớp học, màn chiếu, wifi', 'Gói', 1, 18000000, 13500000),
 ('HN-50', 2, 'Kỹ thuật', 'Âm thanh hội nghị', '2 loa, 4 micro không dây, kỹ thuật viên', 'Gói', 1, 9000000, 6500000),
 ('HN-50', 3, 'Kỹ thuật', 'Màn LED 3x2m', 'Kèm máy chiếu dự phòng', 'Gói', 1, 12000000, 8800000),
 ('HN-50', 4, 'Nhân sự', 'MC chuyên nghiệp', '2 giờ chương trình', 'Người', 1, 5000000, 3500000),
 ('HN-50', 5, 'Ẩm thực', 'Tea break', 'Bánh ngọt, trái cây, cà phê, trà', 'Suất', 50, 150000, 105000),
 ('HN-50', 6, 'Truyền thông', 'Backdrop, standee, thư mời', 'Thiết kế + in ấn', 'Gói', 1, 7000000, 5000000),
 ('HN-50', 7, 'Nhân sự', 'Lễ tân, điều phối', '4 nhân sự', 'Người', 4, 800000, 560000),
 ('GALA-100', 1, 'Địa điểm', 'Sảnh tiệc 120 khách', '4 giờ, đã gồm phí phục vụ', 'Gói', 1, 25000000, 19000000),
 ('GALA-100', 2, 'Trang trí', 'Trang trí sân khấu, bàn tiệc theo concept', 'Hoa tươi, khăn phủ, backdrop', 'Gói', 1, 30000000, 22000000),
 ('GALA-100', 3, 'Kỹ thuật', 'Âm thanh, ánh sáng biểu diễn', 'Line array, moving head, kỹ thuật viên', 'Gói', 1, 28000000, 21000000),
 ('GALA-100', 4, 'Kỹ thuật', 'Màn LED P3 4x3m', NULL, 'Gói', 1, 18000000, 13000000),
 ('GALA-100', 5, 'Nhân sự', 'MC song ngữ', NULL, 'Người', 1, 8000000, 5600000),
 ('GALA-100', 6, 'Biểu diễn', 'Ca sĩ + ban nhạc acoustic', '3 tiết mục', 'Gói', 1, 25000000, 18000000),
 ('GALA-100', 7, 'Ẩm thực', 'Set menu tiệc', '7 món + đồ uống', 'Suất', 100, 850000, 640000),
 ('KT-80', 1, 'Địa điểm', 'Nhà bạt không gian 10x15m', 'Kèm sàn, quạt hơi nước', 'Gói', 1, 22000000, 16000000),
 ('KT-80', 2, 'Kỹ thuật', 'Sân khấu, âm thanh ngoài trời', NULL, 'Gói', 1, 20000000, 14500000),
 ('KT-80', 3, 'Trang trí', 'Cổng hoa, cột hơi, băng rôn', NULL, 'Gói', 1, 15000000, 10500000),
 ('KT-80', 4, 'Biểu diễn', 'Múa lân sư rồng', '9 lân + 1 rồng', 'Gói', 1, 18000000, 13000000),
 ('KT-80', 5, 'Nhân sự', 'MC khai trương', NULL, 'Người', 1, 5000000, 3500000),
 ('KT-80', 6, 'Nghi lễ', 'Bộ cắt băng khánh thành', 'Kéo, khay, găng tay, băng lụa', 'Bộ', 1, 3000000, 2000000),
 ('KT-80', 7, 'Ẩm thực', 'Tiệc nhẹ đứng', 'Finger food + nước', 'Suất', 80, 180000, 125000),
 ('KT-80', 8, 'Quà tặng', 'Quà tặng khách mời', 'Túi quà logo', 'Phần', 80, 120000, 85000)
) AS v(code, line_no, category, item_name, description, unit, quantity, unit_price, unit_cost) ON v.code = p.code
WHERE NOT EXISTS (SELECT 1 FROM event_package_items i WHERE i.package_id = p.id);

INSERT INTO event_package_tasks(package_id, line_no, phase_name, title, description, start_offset_days, due_offset_days, priority, estimated_hours, deliverable, planned_resources)
SELECT p.id, v.line_no, v.phase_name, v.title, v.description, v.s, v.d, v.priority, v.hours, v.deliverable, v.res::jsonb
FROM event_packages p
JOIN (VALUES
 ('HN-50', 1, 'Chuẩn bị', 'Chốt phòng hội nghị, ký hợp đồng địa điểm', NULL, -14, -10, 'high', 4, 'Hợp đồng địa điểm', '[{"type":"venue","name":"Phòng hội nghị","quantity":1,"unit":"phòng"}]'),
 ('HN-50', 2, 'Chuẩn bị', 'Thiết kế & in backdrop, standee, thư mời', NULL, -10, -4, 'medium', 16, 'File thiết kế đã duyệt + ấn phẩm', '[{"type":"vendor","name":"Xưởng in","quantity":1,"unit":"đơn vị"}]'),
 ('HN-50', 3, 'Chuẩn bị', 'Đặt âm thanh, màn LED, tea break', NULL, -7, -3, 'medium', 6, 'Xác nhận nhà cung cấp', '[{"type":"vendor","name":"Kỹ thuật âm thanh – LED","quantity":1,"unit":"đơn vị"}]'),
 ('HN-50', 4, 'Chuẩn bị', 'Chốt kịch bản, MC, danh sách khách', NULL, -5, -2, 'high', 6, 'Kịch bản chương trình', '[{"type":"personnel","name":"Điều phối","quantity":1,"unit":"người"}]'),
 ('HN-50', 5, 'Tổ chức', 'Setup hội trường, test kỹ thuật, tổng duyệt', NULL, -1, -1, 'high', 6, 'Biên bản kiểm tra kỹ thuật', '[{"type":"personnel","name":"Kỹ thuật","quantity":2,"unit":"người"}]'),
 ('HN-50', 6, 'Tổ chức', 'Đón tiếp, điều phối chương trình', NULL, 0, 0, 'high', 4, NULL, '[{"type":"personnel","name":"Lễ tân, điều phối","quantity":4,"unit":"người"}]'),
 ('HN-50', 7, 'Kết thúc', 'Thu hồi thiết bị, nghiệm thu, quyết toán', NULL, 1, 3, 'medium', 6, 'Biên bản nghiệm thu', '[{"type":"personnel","name":"Điều phối","quantity":1,"unit":"người"}]'),
 ('GALA-100', 1, 'Chuẩn bị', 'Chốt sảnh tiệc, concept, kịch bản', NULL, -30, -20, 'high', 12, 'Concept + kịch bản đã duyệt', '[{"type":"venue","name":"Sảnh tiệc","quantity":1,"unit":"sảnh"}]'),
 ('GALA-100', 2, 'Chuẩn bị', 'Đặt ca sĩ, ban nhạc, MC', NULL, -20, -12, 'high', 6, 'Hợp đồng nghệ sĩ', '[{"type":"vendor","name":"Công ty nghệ sĩ","quantity":1,"unit":"đơn vị"}]'),
 ('GALA-100', 3, 'Chuẩn bị', 'Thiết kế trang trí, sân khấu', NULL, -18, -8, 'medium', 20, 'Bản vẽ trang trí đã duyệt', '[{"type":"personnel","name":"Thiết kế","quantity":1,"unit":"người"}]'),
 ('GALA-100', 4, 'Chuẩn bị', 'Chốt số khách, sơ đồ bàn, set menu', NULL, -7, -3, 'high', 6, 'Sơ đồ bàn + menu', '[{"type":"personnel","name":"Điều phối","quantity":1,"unit":"người"}]'),
 ('GALA-100', 5, 'Tổ chức', 'Dựng sân khấu, ánh sáng, trang trí, tổng duyệt', NULL, -1, -1, 'high', 10, 'Biên bản kiểm tra kỹ thuật', '[{"type":"personnel","name":"Kỹ thuật & trang trí","quantity":6,"unit":"người"}]'),
 ('GALA-100', 6, 'Tổ chức', 'Điều phối đêm gala', NULL, 0, 0, 'high', 6, NULL, '[{"type":"personnel","name":"Điều phối, lễ tân","quantity":6,"unit":"người"}]'),
 ('GALA-100', 7, 'Kết thúc', 'Tháo dỡ, nghiệm thu, quyết toán', NULL, 1, 5, 'medium', 8, 'Biên bản nghiệm thu', '[{"type":"personnel","name":"Điều phối","quantity":1,"unit":"người"}]'),
 ('KT-80', 1, 'Chuẩn bị', 'Khảo sát mặt bằng, xin phép địa phương', NULL, -14, -8, 'high', 8, 'Giấy phép tổ chức', '[{"type":"personnel","name":"Điều phối","quantity":1,"unit":"người"}]'),
 ('KT-80', 2, 'Chuẩn bị', 'Chốt kịch bản nghi lễ, khách VIP, MC', NULL, -10, -5, 'high', 6, 'Kịch bản nghi lễ', '[{"type":"personnel","name":"Điều phối","quantity":1,"unit":"người"}]'),
 ('KT-80', 3, 'Chuẩn bị', 'Đặt lân sư rồng, cổng hoa, quà tặng', NULL, -7, -3, 'medium', 6, 'Xác nhận nhà cung cấp', '[{"type":"vendor","name":"Đoàn lân, hoa, quà","quantity":3,"unit":"đơn vị"}]'),
 ('KT-80', 4, 'Tổ chức', 'Dựng nhà bạt, sân khấu, tổng duyệt', NULL, -1, -1, 'high', 10, 'Biên bản kiểm tra', '[{"type":"equipment","name":"Nhà bạt, sân khấu","quantity":1,"unit":"bộ"}]'),
 ('KT-80', 5, 'Tổ chức', 'Điều phối lễ khai trương, cắt băng', NULL, 0, 0, 'high', 4, NULL, '[{"type":"personnel","name":"Điều phối, lễ tân","quantity":5,"unit":"người"}]'),
 ('KT-80', 6, 'Kết thúc', 'Thu hồi thiết bị, quyết toán', NULL, 1, 2, 'medium', 6, 'Biên bản nghiệm thu', '[{"type":"personnel","name":"Điều phối","quantity":1,"unit":"người"}]')
) AS v(code, line_no, phase_name, title, description, s, d, priority, hours, deliverable, res) ON v.code = p.code
WHERE NOT EXISTS (SELECT 1 FROM event_package_tasks t WHERE t.package_id = p.id);
