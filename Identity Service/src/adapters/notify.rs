//! T-311 (21/11/2026): đã bỏ endpoint `/internal/notifications/email`. Email nghiệp vụ đi qua outbox của Event →
//! Notification Service (T-310, bảng `email_logs`); OTP vẫn gửi từ Identity. Tệp này không còn được biên dịch
//! (đã gỡ `pub mod notify;`) – chờ chủ đồ án xóa (môi trường agent chặn xóa tệp). Bản cũ: `.task/.scratch/T-311/notify.rs`.
