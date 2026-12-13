# Gói sự kiện cố định – thiết kế

## Mục đích
Công ty có sẵn các **gói sự kiện cố định** (vd. "Hội nghị 50 khách – 2 giờ – ~100 triệu"), mỗi gói đã soạn sẵn **chi tiết báo giá**
và **toàn bộ công việc cần làm**. Trong lúc tư vấn, CSKH thấy khách phù hợp thì **gợi ý gói**; khách đồng ý thì hồ sơ, báo giá và
kế hoạch lấy từ gói thay vì soạn lại. Gói chỉ dùng nội bộ (không cho khách tự chọn trên web – có thể làm sau).

## Cách làm đã chọn
**Bảng "Gói sự kiện" riêng** (không mở rộng 6 mẫu theo loại sự kiện). Lý do: gói có giá và số lượng cố định, nhiều gói cho cùng
một loại sự kiện (50 / 100 / 200 khách); mẫu theo loại sự kiện tự tính số lượng theo số khách – trộn hai thứ dễ gây nhầm.
Đã cân nhắc và loại: mở rộng `event_templates` (mỗi loại chỉ một mẫu, lẫn logic tính theo số khách).

## Dữ liệu (Event Service, migration mới)
- `event_packages`: mã, tên, loại sự kiện, mô tả, số khách, thời lượng (giờ), VAT %, nhóm dịch vụ (text[]), đang bán (bool),
  thứ tự, người tạo, thời điểm. **Giá trọn gói = tổng hạng mục** (cùng công thức báo giá: SL × ngày × đơn giá, + VAT) – không lưu tay.
- `event_package_items`: hạng mục báo giá – cùng cột như hạng mục báo giá (nhóm, tên, mô tả, ĐVT, SL, số ngày, đơn giá,
  đơn giá vốn nội bộ, chi tiết setup / nhân sự / vật tư, ghi chú).
- `event_package_tasks`: công việc – giai đoạn (tên), tên việc, mô tả, **bắt đầu / hạn tính theo số ngày so với ngày tổ chức**,
  ưu tiên, thời lượng ước tính, kết quả bàn giao, nguồn lực dự kiến.
- `event_requests.package_id` (có thể trống): hồ sơ đang dùng gói nào.

## Quyền
- Soạn / sửa / ngừng bán gói: **Quản lý và admin** (quyền `quotation.manage` + `event.supervise`; admin có mọi quyền).
- Xem gói đang bán và áp dụng gói vào hồ sơ: **CSKH phụ trách hồ sơ** (và Quản lý).

## Luồng sử dụng
1. **Trang "Gói sự kiện"** (menu Nghiệp vụ): danh sách gói + soạn gói (thông tin chung, bảng hạng mục dùng lại bảng nhập của
   màn báo giá, bảng công việc). Ngừng bán = ẩn khỏi gợi ý, không xóa (hồ sơ cũ vẫn tham chiếu được).
2. **Tab Hồ sơ sự kiện** có khung **"Gói phù hợp"**: lọc gói đang bán theo loại sự kiện, số khách (±30%) và ngân sách khách nêu;
   mỗi gói hiện số khách, thời lượng, giá, nhóm dịch vụ. CSKH bấm **"Áp dụng gói"** ⇒ hồ sơ ghi `package_id` và điền
   số khách, ngân sách (= giá gói), thời lượng, nhóm dịch vụ, loại sự kiện (nếu trống). Có **"Bỏ gói"**.
3. **Lập báo giá**: hồ sơ có gói ⇒ báo giá mới tự điền đúng hạng mục + VAT của gói (thay cho mẫu theo loại sự kiện), hiện nhãn
   "Theo gói …"; Quản lý vẫn chỉnh được trước khi gửi.
4. **Lập kế hoạch**: nút "Gợi ý" ⇒ nếu hồ sơ của sự kiện có gói thì giai đoạn + công việc lấy **đúng danh sách công việc của gói**,
   ngày tính theo ngày tổ chức; không có gói thì như hiện tại (mẫu theo loại sự kiện + hạng mục báo giá).

## Quyết định do tôi đặt (có thể sửa)
- Có sẵn **3 gói mẫu** để demo (vd. Hội nghị 50 khách / 2 giờ; Gala 100 khách / 4 giờ; Khai trương 80 khách / 3 giờ) – soạn bằng
  migration giống 6 mẫu loại sự kiện.
- Áp dụng gói không tự chuyển đánh giá / không bỏ bước nào của quy trình – chỉ điền sẵn dữ liệu.
- Mức lọc "phù hợp": cùng loại sự kiện, số khách trong ±30%, giá ≤ 120% ngân sách khách nêu; không có gói khớp ⇒ hiện mọi gói
  đang bán cùng loại.

## Ngoài phạm vi
- Khách tự xem / chọn gói trên web hoặc cổng khách hàng.
- Giá theo mùa / theo số khách vượt mức; nhiều phiên bản giá cho một gói.

## Kiểm thử
- Unit test: tính giá gói, lọc gói phù hợp, quy đổi công việc gói → ngày theo ngày tổ chức.
- E2E (DB test): Quản lý tạo gói → CSKH áp dụng vào hồ sơ → báo giá lấy đúng hạng mục → kế hoạch gợi ý đúng công việc của gói.
