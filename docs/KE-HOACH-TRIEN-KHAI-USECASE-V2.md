# Kế hoạch triển khai theo "4.. Mô tả Use Case.v2.0"

Nguyên tắc: mọi dữ liệu lưu thật trong PostgreSQL; máy chủ (Event / Identity Service) kiểm tra quyền, điều kiện,
chuyển trạng thái trong giao dịch (khóa theo trạng thái) và ghi lịch sử; giao diện chỉ hiển thị và gọi API.

## Trạng thái Hồ sơ sự kiện (mã ở Event Service)

| Tài liệu | Mã | Ghi chú |
|---|---|---|
| Chờ tiếp nhận | `new` | |
| Đã tiếp nhận | `received` | |
| Đang cập nhật | `consulting` | CSKH ghi nhận liên hệ / lưu nháp hồ sơ |
| Chờ đánh giá | `assigned_to_manager` | CSKH "Chuyển đánh giá" (đủ thông tin bắt buộc) |
| Đang đánh giá | `evaluating` | Quản lý lưu nháp đánh giá |
| Chờ KH xác nhận/cập nhật | `awaiting_customer_update` | Kết quả đánh giá "cần KH xác nhận" |
| Từ chối | `rejected` | Kết quả đánh giá "Từ chối" (bắt buộc lý do) |
| Chờ lập báo giá | `awaiting_quotation` | Kết quả đánh giá "Đồng ý tiếp nhận" |
| Chờ phản hồi báo giá | `awaiting_customer` | Đã gửi báo giá |
| Chờ điều chỉnh báo giá | `revision_requested` | |
| Đã từ chối báo giá | `quotation_rejected` | |
| Đã xác nhận báo giá / Chờ tạo sự kiện | `accepted` | |
| Đã tạo sự kiện → trạng thái theo sự kiện | `event_created` | Chờ lập kế hoạch… Hoàn thành |
| Đã hủy | `closed` | bắt buộc lý do |

## Tiến độ

- [x] **Giai đoạn 1 (UC-01..04 + thông báo)** – kiểm thử toàn luồng `.build/tmp/e2e-phase1.mjs`: 36/36 bước đạt.
- [ ] Giai đoạn 2 (UC-05..07) · [ ] Giai đoạn 3 (UC-08..12) · [ ] Giai đoạn 4 (UC-13..15) · [ ] Giai đoạn 5 (UC-16..18)

## Đối chiếu & giai đoạn

| UC | Hiện có | Cần làm | Giai đoạn |
|---|---|---|---|
| 01 Gửi yêu cầu | Có form, lưu "Chờ tiếp nhận" | Điền sẵn khi đã đăng nhập; thông báo Sales/CSKH | 1 |
| 02 Tiếp nhận | Xong (khóa tranh chấp, phụ trách) | 1a: CSKH tạo hồ sơ từ kênh ngoài → "Đã tiếp nhận" | 1 |
| 03 Hoàn thiện hồ sơ | Nhật ký tư vấn đơn giản | Ghi nhận liên hệ (thời gian, kênh, kết quả); hồ sơ chi tiết 10 trường; lưu nháp; Chuyển đánh giá có kiểm tra đủ; CSKH hủy | 1 |
| 04 Đánh giá | Bản đánh giá đơn giản | Ưu tiên, kết quả 3 lựa chọn, phạm vi, điều kiện, lưu ý, rủi ro; lưu nháp; trạng thái theo kết quả | 1 |
| 05 Lập & gửi báo giá | Tạo + gửi | Sửa bản nháp, điều kiện thanh toán/cung cấp, gửi qua tài khoản + email, trạng thái hồ sơ | 2 |
| 06 Phản hồi báo giá | 3 lựa chọn | Hết hiệu lực; điều chỉnh theo từng hạng mục; lý do từ chối bắt buộc; thông báo Quản lý | 2 |
| 07 Tạo sự kiện | Có | Bắt buộc phân công QLSK có quyền; liên kết hồ sơ/khách/báo giá | 2 |
| 08 Lập kế hoạch | Công việc theo 3 pha cố định | Giai đoạn tự định nghĩa, nguồn lực dự kiến, lưu nháp, trạng thái kế hoạch | 3 |
| 09 Xác nhận kế hoạch | Duyệt/trả lại | Lưu người/thời điểm, trạng thái kế hoạch "Yêu cầu chỉnh sửa" | 3 |
| 10 Phân công | Giao từng việc | "Hoàn tất phân công" kiểm tra đủ → "Đã phân công", nhân viên hợp lệ, thông báo | 3 |
| 11 Thực hiện công việc | Cập nhật % | Bắt đầu, báo cáo kết quả + minh chứng (tải tệp), báo vấn đề, gửi xác nhận hoàn thành | 3 |
| 12 Theo dõi & xác nhận | — | Xác nhận / yêu cầu làm lại, nhắc nhở, trễ hạn tự động, gia hạn/phân công lại | 3 |
| 13 Chi phí thực tế | Ghi chi phí đơn giản | Dự toán theo hạng mục, khoản chi có minh chứng bắt buộc, phát sinh, chênh lệch | 4 |
| 14 Thanh toán | Chưa có (API) | Các đợt thanh toán, ghi nhận + chứng từ, Kế toán xác nhận/từ chối, quá hạn | 4 |
| 15 Vấn đề/rủi ro | Chưa có (API) | Sổ vấn đề, ghi nhận phương án xử lý, lịch sử | 4 |
| 16 Trạng thái sự kiện | Xong | Thông báo người liên quan | 5 |
| 17 Khách theo dõi | Có cổng khách | Bản tin cập nhật từ QLSK, chỉ dữ liệu khách được xem | 5 |
| 18 Hoàn tất sự kiện | Kiểm tra việc xong | Đã qua thời điểm kết thúc, tổng quan trước khi hoàn tất, ghi chú hoàn tất | 5 |

Nền tảng dùng chung (giai đoạn 1): **thông báo trong hệ thống** (bảng `notifications`, chuông thông báo).

Quyết định khi tài liệu mâu thuẫn: UC-08 (11a) yêu cầu công việc đã phân công khi gửi kế hoạch, nhưng UC-10 phân công
sau khi kế hoạch được xác nhận → theo UC-10: khi gửi kế hoạch chỉ bắt buộc thời gian, ưu tiên và nguồn lực dự kiến.
