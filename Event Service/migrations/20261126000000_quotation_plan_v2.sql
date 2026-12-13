-- Tài liệu "Làm rõ lập báo giá / phân công công việc" (29/11/2026)
-- (A) Lập báo giá: chi phí tổng hợp, các khoản điều chỉnh khác, chi phí đã bao gồm / chưa bao gồm.
--     Tổng = (Tổng các nhóm + Chi phí tổng hợp − Chiết khấu) × (1 + VAT%) + Các khoản điều chỉnh (không chịu VAT)
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS extra_charges JSONB NOT NULL DEFAULT '[]';
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS charges_total BIGINT NOT NULL DEFAULT 0 CHECK (charges_total >= 0);
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS adjustments JSONB NOT NULL DEFAULT '[]';
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS adjustments_total BIGINT NOT NULL DEFAULT 0;
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS included_costs TEXT;
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS excluded_costs TEXT;

-- (B) Lập kế hoạch & phân công: team dự án, thông tin công việc đầy đủ, người phụ trách chính / phối hợp
ALTER TABLE event_members ADD COLUMN IF NOT EXISTS project_role VARCHAR(150);

ALTER TABLE event_tasks ADD COLUMN IF NOT EXISTS estimated_hours INTEGER CHECK (estimated_hours IS NULL OR estimated_hours > 0);
ALTER TABLE event_tasks ADD COLUMN IF NOT EXISTS deliverable TEXT;
ALTER TABLE event_tasks ADD COLUMN IF NOT EXISTS plan_note TEXT;
ALTER TABLE event_tasks ADD COLUMN IF NOT EXISTS predecessor_ids UUID[] NOT NULL DEFAULT '{}';

ALTER TABLE task_assignees ADD COLUMN IF NOT EXISTS assignee_role VARCHAR(10) NOT NULL DEFAULT 'lead' CHECK (assignee_role IN ('lead', 'support'));
-- Dữ liệu cũ: người được giao sớm nhất là phụ trách chính, những người còn lại là phối hợp
UPDATE task_assignees a SET assignee_role = 'support'
WHERE EXISTS (SELECT 1 FROM task_assignees b WHERE b.task_id = a.task_id AND (b.assigned_at, b.id) < (a.assigned_at, a.id));
CREATE UNIQUE INDEX IF NOT EXISTS uq_task_assignees_one_lead ON task_assignees(task_id) WHERE assignee_role = 'lead';

-- Mẫu kế hoạch theo loại hình sự kiện: [{name, start_offset_days, end_offset_days, objective}] – tính theo ngày tổ chức
ALTER TABLE event_templates ADD COLUMN IF NOT EXISTS plan_phases JSONB NOT NULL DEFAULT '[]';
UPDATE event_templates SET plan_phases = '[
  {"name": "Chuẩn bị nội dung & nhà cung cấp", "start_offset_days": -21, "end_offset_days": -8, "objective": "Chốt agenda, diễn giả, địa điểm, nhà cung cấp kỹ thuật"},
  {"name": "Hoàn thiện ấn phẩm & khách mời", "start_offset_days": -7, "end_offset_days": -2, "objective": "In ấn, gửi thư mời, xác nhận khách tham dự"},
  {"name": "Setup & tổng duyệt", "start_offset_days": -1, "end_offset_days": -1, "objective": "Dựng hội trường, kiểm tra âm thanh – ánh sáng, tổng duyệt"},
  {"name": "Tổ chức hội nghị", "start_offset_days": 0, "end_offset_days": 0, "objective": "Điều phối chương trình, đón tiếp, hậu cần"},
  {"name": "Nghiệm thu & báo cáo", "start_offset_days": 1, "end_offset_days": 5, "objective": "Thu hồi thiết bị, nghiệm thu, quyết toán, báo cáo"}
]'::jsonb WHERE code = 'HOI_NGHI';
UPDATE event_templates SET plan_phases = '[
  {"name": "Concept, kịch bản & nghệ sĩ", "start_offset_days": -30, "end_offset_days": -15, "objective": "Chốt concept, kịch bản chương trình, nghệ sĩ"},
  {"name": "Thiết kế sân khấu, trang trí & thực đơn", "start_offset_days": -14, "end_offset_days": -2, "objective": "Duyệt thiết kế, chốt menu, sơ đồ bàn, số khách"},
  {"name": "Setup & tổng duyệt", "start_offset_days": -1, "end_offset_days": -1, "objective": "Dựng sân khấu, trang trí, tổng duyệt chương trình"},
  {"name": "Đêm gala", "start_offset_days": 0, "end_offset_days": 0, "objective": "Điều phối chương trình, phục vụ khách"},
  {"name": "Nghiệm thu & quyết toán", "start_offset_days": 1, "end_offset_days": 7, "objective": "Tháo dỡ, nghiệm thu, quyết toán"}
]'::jsonb WHERE code = 'GALA';
UPDATE event_templates SET plan_phases = '[
  {"name": "Xin phép & kịch bản nghi lễ", "start_offset_days": -14, "end_offset_days": -8, "objective": "Xin phép địa phương, chốt kịch bản, khách VIP"},
  {"name": "Thiết kế, hoa & lân", "start_offset_days": -7, "end_offset_days": -2, "objective": "Duyệt thiết kế, đặt hoa, đội lân, quà tặng"},
  {"name": "Dựng nhà bạt, sân khấu & tổng duyệt", "start_offset_days": -1, "end_offset_days": -1, "objective": "Thi công, kiểm tra kỹ thuật, tổng duyệt"},
  {"name": "Lễ khai trương", "start_offset_days": 0, "end_offset_days": 0, "objective": "Điều phối nghi lễ, đón tiếp khách"},
  {"name": "Thu hồi & quyết toán", "start_offset_days": 1, "end_offset_days": 3, "objective": "Thu hồi thiết bị, quyết toán"}
]'::jsonb WHERE code = 'KHAI_TRUONG';
UPDATE event_templates SET plan_phases = '[
  {"name": "Concept reveal, KOL & báo chí", "start_offset_days": -30, "end_offset_days": -11, "objective": "Chốt concept, KOL, danh sách báo chí"},
  {"name": "Sản xuất nội dung & booth demo", "start_offset_days": -10, "end_offset_days": -2, "objective": "3D mapping / video reveal, press kit, booth demo"},
  {"name": "Setup & tổng duyệt reveal", "start_offset_days": -1, "end_offset_days": -1, "objective": "Dựng sân khấu, chạy thử reveal"},
  {"name": "Lễ ra mắt", "start_offset_days": 0, "end_offset_days": 0, "objective": "Điều phối chương trình, truyền thông trực tiếp"},
  {"name": "Báo cáo truyền thông & quyết toán", "start_offset_days": 1, "end_offset_days": 7, "objective": "Tổng hợp truyền thông, quyết toán"}
]'::jsonb WHERE code = 'RA_MAT';
UPDATE event_templates SET plan_phases = '[
  {"name": "Mặt bằng & đơn vị tham gia", "start_offset_days": -45, "end_offset_days": -22, "objective": "Chốt sơ đồ gian hàng, đơn vị tham gia"},
  {"name": "Thiết kế gian & truyền thông", "start_offset_days": -21, "end_offset_days": -3, "objective": "Duyệt thiết kế gian, biển chỉ dẫn, truyền thông, phiên dịch"},
  {"name": "Lắp dựng & nghiệm thu điện", "start_offset_days": -2, "end_offset_days": -1, "objective": "Lắp dựng gian hàng, nghiệm thu điện"},
  {"name": "Khai mạc & vận hành triển lãm", "start_offset_days": 0, "end_offset_days": 0, "objective": "Khai mạc, vận hành, an ninh, hậu cần"},
  {"name": "Tháo dỡ & quyết toán", "start_offset_days": 1, "end_offset_days": 5, "objective": "Tháo dỡ, quyết toán"}
]'::jsonb WHERE code = 'TRIEN_LAM';
UPDATE event_templates SET plan_phases = '[
  {"name": "Khảo sát & kịch bản game", "start_offset_days": -21, "end_offset_days": -11, "objective": "Khảo sát địa điểm, kịch bản game, chia đội"},
  {"name": "Hậu cần: xe, khách sạn, đồng phục", "start_offset_days": -10, "end_offset_days": -1, "objective": "Đặt xe, khách sạn, đồng phục, bảo hiểm, danh sách đoàn"},
  {"name": "Tổ chức chương trình", "start_offset_days": 0, "end_offset_days": 0, "objective": "Điều phối đoàn, tổ chức game, an toàn"},
  {"name": "Quyết toán & tư liệu", "start_offset_days": 1, "end_offset_days": 5, "objective": "Quyết toán, gửi ảnh & video"}
]'::jsonb WHERE code = 'TEAM_BUILDING';
