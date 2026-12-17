# Báo cáo kiểm thử tích hợp API

Thời điểm: 17:25:29 14/12/2026 · Kết quả: **50/50 đạt**

| Nhóm | Ca kiểm thử | Kết quả |
|---|---|---|
| Auth | Health + header bảo mật (nosniff, DENY, CSP, no-store, X-Request-Id) | ✅ Đạt |
| Auth | CORS: chỉ cho phép origin trong danh sách | ✅ Đạt |
| Auth | JSON sai định dạng → 400 dạng JSON {code,message} | ✅ Đạt |
| Auth | Body > 64KB → 413 | ✅ Đạt |
| Auth | Sai Content-Type → 415 | ✅ Đạt |
| Auth | Đăng ký gửi OTP về email; chưa nhập mã thì chưa có tài khoản | ✅ Đạt |
| Auth | Đăng nhập Google: token giả bị từ chối, không tạo tài khoản | ✅ Đạt |
| Auth | Mật khẩu yếu / email sai định dạng → 422 | ✅ Đạt |
| Auth | Sai mật khẩu và email không tồn tại trả về cùng một lỗi (chống dò tài khoản) | ✅ Đạt |
| Auth | Khóa tạm thời sau 5 lần sai mật khẩu (kể cả khi nhập đúng sau đó) | ✅ Đạt |
| Auth | Đã bỏ /auth/introspect (vai trò nằm trong token, không cần hỏi Identity) | ✅ Đạt |
| Auth | Access token mang vai trò hiện tại (manager, admin, customer) | ✅ Đạt |
| Auth | Refresh token xoay vòng; dùng lại token cũ thì thu hồi cả chuỗi phiên | ✅ Đạt |
| Auth | FR-04 Quên mật khẩu: luôn 202 (không lộ email), OTP sai → 400 INVALID_OTP | ✅ Đạt |
| Auth | Khóa tài khoản có hiệu lực ngay: không đăng nhập, không làm mới token được | ✅ Đạt |
| Auth | Đổi vai trò thu hồi phiên cũ để token mới mang vai trò mới | ✅ Đạt |
| Auth | Admin tạo nhân viên kèm tài khoản đăng nhập | ✅ Đạt |
| Auth | Đăng xuất thu hồi refresh token | ✅ Đạt |
| Auth | Đăng ký tạo hồ sơ người dùng trong cùng giao dịch (vai trò customer) | ✅ Đạt |
| API | Thiếu token → 401 JSON | ✅ Đạt |
| API | Token bị sửa chữ ký → 401 | ✅ Đạt |
| API | Token ký bằng secret khác → 401 | ✅ Đạt |
| API | Token đúng chữ ký nhưng thiếu/sai audience hoặc sai loại → 401 | ✅ Đạt |
| API | Token alg=none → 401 | ✅ Đạt |
| API | Token hết hạn → 401 | ✅ Đạt |
| API | Endpoint nội bộ /internal/* từ chối khi thiếu/sai khóa | ✅ Đạt |
| API | Token giả vai trò admin (ký bằng secret khác) không được Event chấp nhận | ✅ Đạt |
| API | Phân quyền vai trò: khách/nhân viên không xem danh sách người dùng, không gán vai trò | ✅ Đạt |
| API | Đầu vào độc hại: ID không phải UUID / chuỗi SQL không gây lỗi 500 | ✅ Đạt |
| Flow | UC-01 Khách hàng gửi yêu cầu tổ chức sự kiện | ✅ Đạt |
| Flow | IDOR: khách hàng B không xem được yêu cầu của khách A | ✅ Đạt |
| Flow | UC-02/03 CSKH tiếp nhận, tư vấn, chuyển Quản lý | ✅ Đạt |
| Flow | Chặn nhảy trạng thái sai quy trình (khách không tự duyệt yêu cầu) | ✅ Đạt |
| Flow | UC-04 Quản lý đánh giá yêu cầu | ✅ Đạt |
| Flow | UC-05 Lập báo giá có chiết khấu + VAT, tổng tiền tính đúng ở backend | ✅ Đạt |
| Flow | Khách hàng không thấy báo giá nháp | ✅ Đạt |
| Flow | Gửi báo giá; khách B không thể phản hồi báo giá của khách A (403, không lộ trạng thái) | ✅ Đạt |
| Flow | UC-06 Khách hàng A đồng ý báo giá | ✅ Đạt |
| Flow | Quản lý duyệt hồ sơ khách đã đồng ý (06/12) | ✅ Đạt |
| Flow | UC-07 Quản lý tạo sự kiện và giao cho Quản lý sự kiện | ✅ Đạt |
| Flow | Hồi quy lỗi: QLSK khác không đổi được trạng thái sự kiện không phụ trách | ✅ Đạt |
| Flow | UC-08/09/10 Lập kế hoạch, Quản lý xác nhận, phân công 2 nhân viên | ✅ Đạt |
| Flow | Hồi quy lỗi: công việc nhiều người thực hiện không bị lặp, có assignee_ids | ✅ Đạt |
| Flow | Kế hoạch được xác nhận = hoàn tất phân công; QLSK bắt đầu triển khai | ✅ Đạt |
| Flow | UC-11/UC-12 Nhân viên bắt đầu, cập nhật tiến độ, gửi xác nhận kèm minh chứng; QLSK xác nhận hoàn thành | ✅ Đạt |
| Flow | Phân quyền: nhân viên không ghi chi phí, khách không xem chi phí | ✅ Đạt |
| Flow | UC-13 QLSK ghi chi phí thực tế, xem tổng hợp lợi nhuận | ✅ Đạt |
| Flow | UC-17 Khách hàng theo dõi sự kiện của mình; khách B không xem được | ✅ Đạt |
| Flow | UC-18 Hoàn tất sự kiện | ✅ Đạt |
| Auth | Rate limit đăng nhập: vượt 60 lần/phút → 429 + Retry-After | ✅ Đạt |
