-- Công việc của gói chi tiết theo đúng hạng mục báo giá: mỗi công việc ghi rõ làm cho hạng mục nào của gói
-- (item_line_no = event_package_items.line_no; NULL = việc chung, ngoài báo giá). Giai đoạn = mục của hạng mục đó.
ALTER TABLE event_package_tasks ADD COLUMN IF NOT EXISTS item_line_no INTEGER CHECK (item_line_no IS NULL OR item_line_no > 0);

-- 3 gói mẫu: thay danh sách việc ghi gộp bằng việc chi tiết. Gói đã được Quản lý sửa (updated_at khác created_at) thì giữ nguyên.
CREATE TEMP TABLE sample_tasks ON COMMIT DROP AS
SELECT * FROM (VALUES
 ('HN-50', 1, 'Phòng hội nghị 60 chỗ (nửa ngày)', 'Khảo sát và chốt phòng hội nghị', -14, -11, 'high', 4, 'Biên bản khảo sát, phòng đã giữ chỗ', '[{"type": "personnel", "name": "Điều phối", "quantity": 1, "unit": "người"}]'),
 ('HN-50', 2, 'Phòng hội nghị 60 chỗ (nửa ngày)', 'Ký hợp đồng thuê phòng, đặt cọc', -11, -9, 'high', 3, 'Hợp đồng địa điểm', '[{"type": "venue", "name": "Phòng hội nghị 60 chỗ", "quantity": 1, "unit": "phòng"}]'),
 ('HN-50', 3, 'Phòng hội nghị 60 chỗ (nửa ngày)', 'Nhận phòng, kê bàn ghế kiểu lớp học, kiểm tra wifi', -1, -1, 'medium', 4, 'Ảnh hiện trạng phòng đã sẵn sàng', '[{"type": "personnel", "name": "Hậu cần", "quantity": 2, "unit": "người"}]'),
 ('HN-50', 4, 'Âm thanh hội nghị', 'Đặt 2 loa, 4 micro không dây và kỹ thuật viên', -8, -5, 'medium', 2, 'Xác nhận của nhà cung cấp', '[{"type": "vendor", "name": "Đơn vị âm thanh", "quantity": 1, "unit": "đơn vị"}]'),
 ('HN-50', 5, 'Âm thanh hội nghị', 'Lắp đặt, thử âm thanh tại phòng', -1, -1, 'high', 3, 'Biên bản kiểm tra âm thanh', '[{"type": "equipment", "name": "Bộ âm thanh hội nghị", "quantity": 1, "unit": "bộ"}]'),
 ('HN-50', 6, 'Âm thanh hội nghị', 'Trực âm thanh trong chương trình', 0, 0, 'high', 2, NULL, '[{"type": "personnel", "name": "Kỹ thuật âm thanh", "quantity": 1, "unit": "người"}]'),
 ('HN-50', 7, 'Màn LED 3x2m', 'Đặt màn LED 3x2m và máy chiếu dự phòng', -8, -5, 'medium', 2, 'Xác nhận của nhà cung cấp', '[{"type": "vendor", "name": "Đơn vị màn LED", "quantity": 1, "unit": "đơn vị"}]'),
 ('HN-50', 8, 'Màn LED 3x2m', 'Lắp màn LED, chạy thử nội dung trình chiếu', -1, -1, 'high', 4, 'Nội dung hiển thị đúng trên màn', '[{"type": "equipment", "name": "Màn LED 3x2m", "quantity": 1, "unit": "bộ"}]'),
 ('HN-50', 9, 'MC chuyên nghiệp', 'Chọn và ký hợp đồng MC', -10, -7, 'medium', 3, 'Hợp đồng MC', '[{"type": "vendor", "name": "MC", "quantity": 1, "unit": "người"}]'),
 ('HN-50', 10, 'MC chuyên nghiệp', 'Gửi kịch bản dẫn, duyệt lời dẫn với MC', -4, -2, 'medium', 3, 'Lời dẫn đã duyệt', '[{"type": "personnel", "name": "Điều phối nội dung", "quantity": 1, "unit": "người"}]'),
 ('HN-50', 11, 'Tea break', 'Chốt thực đơn tea break và số suất', -6, -3, 'medium', 2, 'Thực đơn và số suất đã chốt', '[{"type": "vendor", "name": "Đơn vị tiệc", "quantity": 1, "unit": "đơn vị"}]'),
 ('HN-50', 12, 'Tea break', 'Bày bàn và phục vụ tea break', 0, 0, 'medium', 2, NULL, '[{"type": "personnel", "name": "Phục vụ", "quantity": 2, "unit": "người"}]'),
 ('HN-50', 13, 'Backdrop, standee, thư mời', 'Thiết kế backdrop, standee, thư mời', -12, -8, 'medium', 12, 'Bản thiết kế khách đã duyệt', '[{"type": "personnel", "name": "Thiết kế", "quantity": 1, "unit": "người"}]'),
 ('HN-50', 14, 'Backdrop, standee, thư mời', 'In ấn và gửi thư mời', -8, -5, 'medium', 6, 'Thư mời đã gửi', '[{"type": "vendor", "name": "Xưởng in", "quantity": 1, "unit": "đơn vị"}]'),
 ('HN-50', 15, 'Backdrop, standee, thư mời', 'Lắp backdrop, đặt standee tại phòng', -1, -1, 'medium', 3, 'Ảnh backdrop và standee đã lắp', '[{"type": "personnel", "name": "Thi công", "quantity": 2, "unit": "người"}]'),
 ('HN-50', 16, 'Lễ tân, điều phối', 'Bố trí 4 lễ tân, điều phối và phân ca', -5, -3, 'medium', 2, 'Bảng phân ca', '[{"type": "personnel", "name": "Lễ tân, điều phối", "quantity": 4, "unit": "người"}]'),
 ('HN-50', 17, 'Lễ tân, điều phối', 'Đón khách, phát tài liệu, hướng dẫn chỗ ngồi', 0, 0, 'high', 3, 'Danh sách khách đến dự', '[{"type": "personnel", "name": "Lễ tân, điều phối", "quantity": 4, "unit": "người"}]'),
 ('HN-50', 18, NULL, 'Chốt kịch bản chương trình và danh sách khách', -7, -3, 'high', 6, 'Kịch bản chương trình', '[{"type": "personnel", "name": "Điều phối", "quantity": 1, "unit": "người"}]'),
 ('HN-50', 19, NULL, 'Tổng duyệt chương trình', -1, -1, 'high', 3, 'Biên bản tổng duyệt', '[{"type": "personnel", "name": "Điều phối", "quantity": 2, "unit": "người"}]'),
 ('HN-50', 20, NULL, 'Thu hồi thiết bị, nghiệm thu, quyết toán', 1, 3, 'medium', 6, 'Biên bản nghiệm thu', '[{"type": "personnel", "name": "Điều phối", "quantity": 1, "unit": "người"}]'),
 ('GALA-100', 1, 'Sảnh tiệc 120 khách', 'Khảo sát và chốt sảnh tiệc', -30, -24, 'high', 6, 'Biên bản khảo sát sảnh', '[{"type": "personnel", "name": "Điều phối", "quantity": 1, "unit": "người"}]'),
 ('GALA-100', 2, 'Sảnh tiệc 120 khách', 'Ký hợp đồng thuê sảnh, đặt cọc', -24, -20, 'high', 4, 'Hợp đồng thuê sảnh', '[{"type": "venue", "name": "Sảnh tiệc 120 khách", "quantity": 1, "unit": "sảnh"}]'),
 ('GALA-100', 3, 'Sảnh tiệc 120 khách', 'Lập sơ đồ bàn, nhận sảnh và kê bàn', -2, -1, 'medium', 5, 'Sơ đồ bàn tiệc', '[{"type": "personnel", "name": "Hậu cần", "quantity": 3, "unit": "người"}]'),
 ('GALA-100', 4, 'Trang trí sân khấu, bàn tiệc theo concept', 'Lên concept, bản vẽ trang trí', -25, -18, 'medium', 20, 'Bản vẽ trang trí khách đã duyệt', '[{"type": "personnel", "name": "Thiết kế", "quantity": 1, "unit": "người"}]'),
 ('GALA-100', 5, 'Trang trí sân khấu, bàn tiệc theo concept', 'Đặt hoa tươi, khăn phủ, in backdrop', -14, -5, 'medium', 6, 'Xác nhận của nhà cung cấp', '[{"type": "vendor", "name": "Đơn vị trang trí", "quantity": 1, "unit": "đơn vị"}]'),
 ('GALA-100', 6, 'Trang trí sân khấu, bàn tiệc theo concept', 'Thi công trang trí sân khấu và bàn tiệc', -1, -1, 'high', 10, 'Ảnh nghiệm thu trang trí', '[{"type": "personnel", "name": "Thi công trang trí", "quantity": 4, "unit": "người"}]'),
 ('GALA-100', 7, 'Âm thanh, ánh sáng biểu diễn', 'Đặt line array, moving head và kỹ thuật viên', -15, -10, 'medium', 3, 'Xác nhận của nhà cung cấp', '[{"type": "vendor", "name": "Đơn vị âm thanh, ánh sáng", "quantity": 1, "unit": "đơn vị"}]'),
 ('GALA-100', 8, 'Âm thanh, ánh sáng biểu diễn', 'Lắp đặt, thử âm thanh và ánh sáng', -1, -1, 'high', 8, 'Biên bản kiểm tra kỹ thuật', '[{"type": "equipment", "name": "Hệ thống âm thanh, ánh sáng", "quantity": 1, "unit": "bộ"}]'),
 ('GALA-100', 9, 'Âm thanh, ánh sáng biểu diễn', 'Vận hành âm thanh, ánh sáng trong đêm gala', 0, 0, 'high', 4, NULL, '[{"type": "personnel", "name": "Kỹ thuật viên", "quantity": 3, "unit": "người"}]'),
 ('GALA-100', 10, 'Màn LED P3 4x3m', 'Đặt màn LED P3 4x3m', -15, -10, 'medium', 2, 'Xác nhận của nhà cung cấp', '[{"type": "vendor", "name": "Đơn vị màn LED", "quantity": 1, "unit": "đơn vị"}]'),
 ('GALA-100', 11, 'Màn LED P3 4x3m', 'Dựng hình nền, video trình chiếu', -10, -3, 'medium', 12, 'Tệp trình chiếu đã duyệt', '[{"type": "personnel", "name": "Thiết kế", "quantity": 1, "unit": "người"}]'),
 ('GALA-100', 12, 'Màn LED P3 4x3m', 'Lắp màn LED, chạy thử nội dung', -1, -1, 'high', 5, 'Nội dung hiển thị đúng trên màn', '[{"type": "equipment", "name": "Màn LED P3 4x3m", "quantity": 1, "unit": "bộ"}]'),
 ('GALA-100', 13, 'MC song ngữ', 'Chọn và ký hợp đồng MC song ngữ', -20, -14, 'medium', 3, 'Hợp đồng MC', '[{"type": "vendor", "name": "MC song ngữ", "quantity": 1, "unit": "người"}]'),
 ('GALA-100', 14, 'MC song ngữ', 'Duyệt lời dẫn song ngữ với MC', -5, -2, 'medium', 4, 'Lời dẫn đã duyệt', '[{"type": "personnel", "name": "Điều phối nội dung", "quantity": 1, "unit": "người"}]'),
 ('GALA-100', 15, 'Ca sĩ + ban nhạc acoustic', 'Ký hợp đồng ca sĩ và ban nhạc', -20, -12, 'high', 6, 'Hợp đồng nghệ sĩ', '[{"type": "vendor", "name": "Công ty nghệ sĩ", "quantity": 1, "unit": "đơn vị"}]'),
 ('GALA-100', 16, 'Ca sĩ + ban nhạc acoustic', 'Chốt 3 tiết mục, yêu cầu kỹ thuật và lịch tập', -10, -5, 'medium', 4, 'Danh sách tiết mục', '[{"type": "personnel", "name": "Điều phối nghệ sĩ", "quantity": 1, "unit": "người"}]'),
 ('GALA-100', 17, 'Ca sĩ + ban nhạc acoustic', 'Đón nghệ sĩ, sắp xếp lượt diễn', 0, 0, 'high', 4, NULL, '[{"type": "personnel", "name": "Điều phối nghệ sĩ", "quantity": 1, "unit": "người"}]'),
 ('GALA-100', 18, 'Set menu tiệc', 'Chốt thực đơn 7 món và thử món', -14, -8, 'medium', 4, 'Thực đơn đã chốt', '[{"type": "vendor", "name": "Bếp tiệc", "quantity": 1, "unit": "đơn vị"}]'),
 ('GALA-100', 19, 'Set menu tiệc', 'Chốt số suất theo danh sách khách', -4, -2, 'high', 2, 'Số suất đã xác nhận với nhà hàng', '[{"type": "personnel", "name": "Điều phối", "quantity": 1, "unit": "người"}]'),
 ('GALA-100', 20, 'Set menu tiệc', 'Giám sát lên món và đồ uống', 0, 0, 'medium', 4, NULL, '[{"type": "personnel", "name": "Giám sát tiệc", "quantity": 2, "unit": "người"}]'),
 ('GALA-100', 21, NULL, 'Chốt kịch bản đêm gala và danh sách khách', -18, -7, 'high', 12, 'Kịch bản khách đã duyệt', '[{"type": "personnel", "name": "Điều phối", "quantity": 1, "unit": "người"}]'),
 ('GALA-100', 22, NULL, 'Tổng duyệt chương trình', -1, -1, 'high', 5, 'Biên bản tổng duyệt', '[{"type": "personnel", "name": "Điều phối", "quantity": 3, "unit": "người"}]'),
 ('GALA-100', 23, NULL, 'Đón khách, điều phối đêm gala', 0, 0, 'high', 6, NULL, '[{"type": "personnel", "name": "Điều phối, lễ tân", "quantity": 6, "unit": "người"}]'),
 ('GALA-100', 24, NULL, 'Tháo dỡ, nghiệm thu, quyết toán', 1, 5, 'medium', 8, 'Biên bản nghiệm thu', '[{"type": "personnel", "name": "Điều phối", "quantity": 1, "unit": "người"}]'),
 ('KT-80', 1, 'Nhà bạt không gian 10x15m', 'Khảo sát mặt bằng, đo vị trí dựng nhà bạt', -14, -11, 'high', 4, 'Sơ đồ mặt bằng', '[{"type": "personnel", "name": "Điều phối", "quantity": 1, "unit": "người"}]'),
 ('KT-80', 2, 'Nhà bạt không gian 10x15m', 'Đặt nhà bạt, sàn và quạt hơi nước', -10, -6, 'medium', 3, 'Xác nhận của nhà cung cấp', '[{"type": "vendor", "name": "Đơn vị nhà bạt", "quantity": 1, "unit": "đơn vị"}]'),
 ('KT-80', 3, 'Nhà bạt không gian 10x15m', 'Dựng nhà bạt, kiểm tra an toàn', -1, -1, 'high', 8, 'Biên bản kiểm tra an toàn', '[{"type": "equipment", "name": "Nhà bạt 10x15m", "quantity": 1, "unit": "bộ"}]'),
 ('KT-80', 4, 'Sân khấu, âm thanh ngoài trời', 'Đặt sân khấu và âm thanh ngoài trời', -10, -6, 'medium', 3, 'Xác nhận của nhà cung cấp', '[{"type": "vendor", "name": "Đơn vị sân khấu, âm thanh", "quantity": 1, "unit": "đơn vị"}]'),
 ('KT-80', 5, 'Sân khấu, âm thanh ngoài trời', 'Dựng sân khấu, thử âm thanh', -1, -1, 'high', 6, 'Biên bản kiểm tra kỹ thuật', '[{"type": "equipment", "name": "Sân khấu, âm thanh", "quantity": 1, "unit": "bộ"}]'),
 ('KT-80', 6, 'Sân khấu, âm thanh ngoài trời', 'Trực kỹ thuật trong buổi lễ', 0, 0, 'high', 3, NULL, '[{"type": "personnel", "name": "Kỹ thuật viên", "quantity": 2, "unit": "người"}]'),
 ('KT-80', 7, 'Cổng hoa, cột hơi, băng rôn', 'Thiết kế, in băng rôn', -12, -7, 'medium', 8, 'Bản thiết kế khách đã duyệt', '[{"type": "personnel", "name": "Thiết kế", "quantity": 1, "unit": "người"}]'),
 ('KT-80', 8, 'Cổng hoa, cột hơi, băng rôn', 'Đặt cổng hoa, cột hơi', -7, -4, 'medium', 2, 'Xác nhận của nhà cung cấp', '[{"type": "vendor", "name": "Đơn vị trang trí", "quantity": 1, "unit": "đơn vị"}]'),
 ('KT-80', 9, 'Cổng hoa, cột hơi, băng rôn', 'Lắp cổng hoa, cột hơi, băng rôn', -1, -1, 'medium', 5, 'Ảnh trang trí đã lắp', '[{"type": "personnel", "name": "Thi công", "quantity": 3, "unit": "người"}]'),
 ('KT-80', 10, 'Múa lân sư rồng', 'Đặt đoàn lân, chốt bài diễn', -10, -5, 'medium', 3, 'Hợp đồng đoàn lân', '[{"type": "vendor", "name": "Đoàn lân sư rồng", "quantity": 1, "unit": "đoàn"}]'),
 ('KT-80', 11, 'Múa lân sư rồng', 'Đón đoàn lân, điều phối giờ diễn', 0, 0, 'medium', 2, NULL, '[{"type": "personnel", "name": "Điều phối", "quantity": 1, "unit": "người"}]'),
 ('KT-80', 12, 'MC khai trương', 'Chọn và ký hợp đồng MC', -10, -7, 'medium', 3, 'Hợp đồng MC', '[{"type": "vendor", "name": "MC", "quantity": 1, "unit": "người"}]'),
 ('KT-80', 13, 'MC khai trương', 'Duyệt lời dẫn nghi lễ với MC', -4, -2, 'medium', 3, 'Lời dẫn đã duyệt', '[{"type": "personnel", "name": "Điều phối nội dung", "quantity": 1, "unit": "người"}]'),
 ('KT-80', 14, 'Bộ cắt băng khánh thành', 'Chuẩn bị kéo, khay, găng tay, băng lụa', -6, -2, 'medium', 2, 'Bộ cắt băng đủ số lượng', '[{"type": "equipment", "name": "Bộ cắt băng", "quantity": 1, "unit": "bộ"}]'),
 ('KT-80', 15, 'Bộ cắt băng khánh thành', 'Điều phối nghi thức cắt băng', 0, 0, 'high', 1, NULL, '[{"type": "personnel", "name": "Lễ tân", "quantity": 2, "unit": "người"}]'),
 ('KT-80', 16, 'Tiệc nhẹ đứng', 'Chốt thực đơn tiệc nhẹ và số suất', -7, -3, 'medium', 2, 'Thực đơn và số suất đã chốt', '[{"type": "vendor", "name": "Đơn vị tiệc", "quantity": 1, "unit": "đơn vị"}]'),
 ('KT-80', 17, 'Tiệc nhẹ đứng', 'Bày tiệc và phục vụ khách', 0, 0, 'medium', 3, NULL, '[{"type": "personnel", "name": "Phục vụ", "quantity": 3, "unit": "người"}]'),
 ('KT-80', 18, 'Quà tặng khách mời', 'Đặt túi quà in logo', -12, -5, 'medium', 4, 'Mẫu quà khách đã duyệt', '[{"type": "vendor", "name": "Đơn vị quà tặng", "quantity": 1, "unit": "đơn vị"}]'),
 ('KT-80', 19, 'Quà tặng khách mời', 'Nhận hàng, đóng gói và trao quà', -2, 0, 'medium', 4, '80 phần quà đã sẵn sàng', '[{"type": "personnel", "name": "Hậu cần", "quantity": 2, "unit": "người"}]'),
 ('KT-80', 20, NULL, 'Xin phép địa phương', -14, -8, 'high', 6, 'Giấy phép tổ chức', '[{"type": "personnel", "name": "Điều phối", "quantity": 1, "unit": "người"}]'),
 ('KT-80', 21, NULL, 'Chốt kịch bản nghi lễ và khách VIP', -10, -5, 'high', 6, 'Kịch bản nghi lễ', '[{"type": "personnel", "name": "Điều phối", "quantity": 1, "unit": "người"}]'),
 ('KT-80', 22, NULL, 'Tổng duyệt buổi lễ', -1, -1, 'high', 3, 'Biên bản tổng duyệt', '[{"type": "personnel", "name": "Điều phối", "quantity": 2, "unit": "người"}]'),
 ('KT-80', 23, NULL, 'Đón khách, điều phối lễ khai trương', 0, 0, 'high', 4, NULL, '[{"type": "personnel", "name": "Điều phối, lễ tân", "quantity": 5, "unit": "người"}]'),
 ('KT-80', 24, NULL, 'Thu hồi thiết bị, quyết toán', 1, 2, 'medium', 6, 'Biên bản nghiệm thu', '[{"type": "personnel", "name": "Điều phối", "quantity": 1, "unit": "người"}]')
) AS v(code, line_no, item_name, title, s, d, priority, hours, deliverable, res);

DELETE FROM event_package_tasks t USING event_packages p
WHERE p.id = t.package_id AND p.updated_at = p.created_at AND p.code IN (SELECT code FROM sample_tasks);

INSERT INTO event_package_tasks(package_id, line_no, item_line_no, phase_name, title, start_offset_days, due_offset_days, priority, estimated_hours, deliverable, planned_resources)
SELECT p.id, v.line_no, i.line_no, COALESCE(i.category, 'Điều phối chung'), v.title, v.s, v.d, v.priority, v.hours, v.deliverable, v.res::jsonb
FROM sample_tasks v
JOIN event_packages p ON p.code = v.code AND p.updated_at = p.created_at
LEFT JOIN event_package_items i ON i.package_id = p.id AND i.item_name = v.item_name;
