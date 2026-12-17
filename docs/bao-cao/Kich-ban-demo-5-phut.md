# Kịch bản demo 5 phút

**Ý chính:** một sự kiện đi trọn vòng trên cùng hệ thống, từ báo giá đến đóng sự kiện. Khách chỉ thấy kết quả; số liệu và cách làm giữ nội bộ.

## Chuẩn bị trước 10 phút

- Mở 3 cửa sổ, đăng nhập sẵn: khách `khachhang@evora.test`, quản lý sự kiện `qlsk@evora.test`, quản lý chung `quanly@evora.test`.
- Mở sẵn `Noi-dung-nhap-san.txt` để sao chép.
- Phóng to trình duyệt 110%, tắt thông báo của máy.

## Kịch bản

| Thời gian | Cửa sổ | Thao tác | Lời nói |
|---|---|---|---|
| 0:00–0:30 | – | Trang chủ | "Công ty sự kiện thường quản lý bằng Excel và Zalo: báo giá một nơi, công việc một nơi, hết sự kiện khó biết lãi bao nhiêu. Evora gom cả quy trình vào một hệ thống." |
| 0:30–1:10 | Khách | Gói có sẵn → mở một gói → Tải bảng giá PDF | "Khách xem giá từng hạng mục, gồm cả nhân sự, trước khi gửi yêu cầu. Chọn gói là biểu mẫu tự điền." |
| 1:10–1:55 | Quản lý chung | Mở một báo giá → đổi "Bản gửi khách hàng" sang "Bản nội bộ" | "Cùng một báo giá, hai bản. Bản nội bộ có giá vốn và lợi nhuận; lãi dưới 20% thì hệ thống không cho gửi. Dòng nào khách được xem thì đánh dấu, nên không lộ nhầm." |
| 1:55–2:50 | Quản lý sự kiện | Công việc → danh sách → Khối lượng | "Đỏ là quá hạn, vàng là còn 3 ngày. Bảng khối lượng cho biết tuần nào ai đang quá tải để chia lại việc." |
| 2:50–3:30 | Quản lý sự kiện | Mở một công việc của "Hội nghị khách hàng Sora 2026" → phần Dự toán chi phí → phần Kết quả đưa cho khách | "Hệ thống gợi ý dự toán từ các sự kiện trước, nhân viên tính lại, quản lý duyệt. Khách chỉ nhận phần kết quả này." |
| 3:30–4:30 | Quản lý sự kiện, rồi Quản lý chung | "Lễ kỷ niệm 10 năm An Khang" → Báo cáo → dán nội dung → Gửi duyệt. Sang quản lý chung → Duyệt và đóng sự kiện | "Thu, chi, việc đúng hạn, việc phải làm lại được tổng hợp tự động. Quản lý chỉ viết đánh giá. Quản lý chung duyệt thì sự kiện mới đóng và số liệu được chốt." |
| 4:30–5:00 | Khách | Sự kiện đã đóng của khách → phần báo cáo | "Khách nhận báo cáo riêng: kết quả và thanh toán, không có chi phí nội bộ. Cảm ơn thầy cô đã theo dõi." |

## Khi có sự cố

- Trang không tải: bấm F5. Vẫn lỗi thì chạy lại `scripts/start-backend.ps1 -Demo -NoBuild`.
- An Khang đã đóng khi diễn tập: dùng "Tất niên Minh Long 2026", báo cáo đã gửi sẵn và chờ quản lý chung duyệt.
- Thiếu thời gian: bỏ đoạn 2:50–3:30.

## Câu hỏi hay gặp

**Khách có xem được giá vốn bằng cách gọi API không?** Không. Máy chủ bỏ giá vốn và các dòng nội bộ trước khi trả về (`customer_view`).

**Tiến độ phần trăm lấy ở đâu?** Trung bình phần trăm của mọi công việc. Chỉ khi quản lý nghiệm thu, việc mới tính là 100%.

**Nhân viên báo xong nhưng chưa làm thì sao?** Việc cần minh chứng phải kèm tệp, và quản lý nghiệm thu thì việc mới hoàn thành. Trả lại thì có lý do và được tính vào báo cáo.

**Ai đóng được sự kiện?** Quản lý chung, sau khi duyệt báo cáo. Người gửi báo cáo không tự duyệt được.

**Vì sao tách nhiều service?** Tài khoản, tệp và thông báo thay đổi độc lập với nghiệp vụ sự kiện. Notification ngừng chạy thì sự kiện vẫn hoạt động, thông báo chờ và gửi lại sau.

**Số liệu báo cáo có đổi sau khi duyệt không?** Không, số liệu được chốt lúc duyệt. Riêng đánh giá của khách cập nhật sau vì khách chấm sau khi sự kiện đóng.
