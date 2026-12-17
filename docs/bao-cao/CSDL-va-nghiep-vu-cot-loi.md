# Dữ liệu nằm ở đâu, nghiệp vụ nằm ở đâu

Mỗi service có database riêng. Event Service chỉ giữ mã người dùng và mã tệp, không nối bảng sang database khác mà hỏi service kia qua API.

| Service | Cổng | Database demo | Giữ gì |
|---|---|---|---|
| Identity | 8081 | `evora-demo-identity` | Tài khoản, vai trò, quyền, hồ sơ khách hàng và nhân viên |
| Event | 8083 | `evora-demo-event` | Yêu cầu, báo giá, sự kiện, công việc, chi phí, thanh toán, báo cáo |
| File | 8084 | `evora-demo-file` | Thông tin tệp và tệp thuộc về đâu (nội dung tệp nằm ở kho lưu trữ) |
| Notification | 8085 | `evora-demo-notification` | Thông báo trong hệ thống, nhật ký email |

## 1. Bảng theo từng bước của quy trình (Event Service)

| Bước | Bảng | Cột cần nhớ |
|---|---|---|
| Khách gửi yêu cầu | `event_requests` | `status`, `expected_budget`, `area_details` |
| CSKH tư vấn | `consultation_logs` | `contacted_at`, `channel`, `result` |
| Quản lý đánh giá | `request_evaluations` | `result`, `conditions` |
| Gói có sẵn | `event_packages`, `event_package_items`, `event_package_tasks` | `unit_price` (giá bán), `unit_cost` (giá vốn) |
| Báo giá | `quotations`, `quotation_items` | `version`, `total_amount`, `cost_total`; dòng: `unit_price`, `unit_cost`, `details` |
| Khách phản hồi | `quotation_responses`, `quotation_revision_items` | `response_type` |
| Sự kiện | `events`, `event_members` | `status`, `event_manager_id` |
| Kế hoạch | `event_plans`, `event_plan_phases` | `status`, `version` |
| Công việc | `event_tasks`, `task_assignees` | `progress_percent`, `due_date`, `budget`, `is_customer_visible`, `customer_output` |
| Làm và nghiệm thu | `task_progress_updates`, `task_checklist_items`, `task_notes` | `kind`, `result` |
| Dự toán công việc | `task_cost_estimates` | `lines`, `amount`, `status` |
| Dự toán sự kiện | `cost_estimate_items` | `estimated_amount` |
| Khoản đã chi | `event_costs` | `amount`, `status`, `evidence_file_id` |
| Khách thanh toán | `payment_installments`, `payment_records` | `paid_amount`, `confirmed_by` |
| Yêu cầu thay đổi | `change_requests` | `cost_impact`, `status` |
| Vấn đề phát sinh | `event_issues`, `issue_resolutions` | `status` |
| Báo cáo tổng kết | `event_reports` | `status`, `snapshot` (số liệu chốt lúc duyệt) |
| Đóng sự kiện | `event_closures`, `event_reviews` | `revenue_net`, `total_cost`, `rating` |
| Lịch sử trạng thái | `status_histories` | `old_status`, `new_status`, `actor_id` |
| Thông báo chờ gửi | `outbox_events` | `status`, `attempts` |

Trong database File, `file_attachments.is_customer_visible` quyết định khách có mở được tệp hay không.

## 2. Công thức và luật nằm ở file nào

Thư mục `Event Service/src/domain` chỉ chứa công thức, không gọi database.

| Câu hỏi của thầy cô | File | Hàm |
|---|---|---|
| Tổng tiền báo giá tính thế nào? | `domain.rs` | `quotation_totals` |
| Lợi nhuận và mức lãi tối thiểu? | `domain/operations.rs` | `finance_check`, `quotation_margin_error` |
| Vì sao khách không thấy giá vốn? | `domain/models.rs` | `customer_view` |
| Gói hiển thị cho khách ra sao? | `domain/packages.rs` | `customer_view`, `package_price` |
| Tiến độ sự kiện tính thế nào? | `domain/task_tracking.rs` | `event_progress`, `percent` |
| Khi nào công việc quá hạn? | `domain/task_tracking.rs` | `task_is_overdue` |
| Kế hoạch sinh từ báo giá thế nào? | `domain/plan_suggestions.rs`, `domain/work_breakdown.rs` | `suggest_plan_from_quotation` |
| Dự toán so với thực chi? | `domain/costs.rs` | `estimate_lines`, `validate_cost` |
| Gợi ý dự toán lấy từ đâu? | `adapters/postgres/event_reports.rs` | `suggest_estimate` |
| Đợt thanh toán quá hạn khi nào? | `domain/payments.rs` | `installment_status` |
| Điều kiện đóng sự kiện? | `domain/closure.rs` | `closure_blockers`, `closure_warnings` |
| Số liệu báo cáo tổng kết? | `domain/event_reports.rs` | `ReportFacts::build`, `days_late` |
| Ai được xem, ai được sửa? | `application/operations.rs` | `event_access`, `ensure_manage` |

### Công thức

- Tổng báo giá = (tổng các nhóm + chi phí tổng hợp − chiết khấu) × (1 + VAT) + điều chỉnh.
- Biên lợi nhuận = (giá trị trước VAT − giá vốn) / giá trị trước VAT. Dưới 20% thì không gửi được báo giá; mục tiêu 20–30%; dự phòng rủi ro 10%.
- Tiến độ sự kiện = trung bình phần trăm của mọi công việc. Việc đã nghiệm thu tính 100%.
- Quá hạn = qua hạn mà chưa xong và chưa gửi nghiệm thu. Sắp đến hạn (màu vàng trên giao diện) = còn 3 ngày trở xuống.
- Gợi ý dự toán công việc = trung bình thực chi của việc cùng tên ở các sự kiện đã xong. Chưa có lịch sử thì lấy giá vốn của hạng mục chia đều cho các việc thuộc hạng mục đó.
- Lợi nhuận sự kiện = doanh thu trước VAT (gồm phát sinh) − khoản chi đã duyệt.
- Số ngày trễ = ngày nhân viên gửi kết quả được duyệt − ngày hạn. Thời gian chờ quản lý duyệt không tính là trễ.

## 3. Một yêu cầu đi qua code thế nào

Ví dụ nhân viên cập nhật tiến độ:

1. Giao diện gọi `Front-end/src/data/api/`.
2. `Event Service/src/adapters/http/` nhận yêu cầu, đọc mã đăng nhập.
3. `application/` kiểm tra quyền và thứ tự các bước.
4. `domain/` tính toán, kiểm tra luật.
5. `adapters/postgres/` ghi dữ liệu. Thông báo ghi vào `outbox_events` trong cùng giao dịch.
6. Event Service gửi thông báo từ `outbox_events` sang Notification Service; gửi lỗi thì thử lại.

## 4. Phần nào khách thấy, phần nào không

| Nội dung | Khách thấy | Nội bộ thấy |
|---|---|---|
| Hạng mục, số lượng, đơn giá bán | Có | Có |
| Chi phí nhân sự trong báo giá | Có, là các dòng riêng | Có |
| Chi tiết kỹ thuật của hạng mục | Chỉ dòng bật "Khách xem" | Có, kèm nhãn "Chỉ nội bộ" |
| Giá vốn, lợi nhuận, dự toán, khoản chi | Không | Có |
| Công việc | Chỉ việc được bật chia sẻ: tên, tiến độ, kết quả | Đầy đủ |
| Cách làm, người làm, ghi chú | Không | Có |
| Tệp minh chứng | Chỉ tệp được bật chia sẻ | Có |
| Báo cáo tổng kết | Bản khách hàng; lời tổng kết hiện sau khi duyệt | Bản nội bộ đầy đủ |

Máy chủ lọc dữ liệu trước khi trả về, không phải chỉ ẩn trên giao diện.

## 5. Truy vấn để mở khi được hỏi

```sql
-- Tiến độ và số việc của từng sự kiện
SELECT e.name, e.status, count(*) AS viec,
       round(avg(CASE WHEN t.status = 'done' THEN 100 ELSE t.progress_percent END)) AS tien_do
FROM events e JOIN event_tasks t ON t.event_id = e.id GROUP BY e.id ORDER BY e.start_time;

-- Dự toán và thực chi theo sự kiện
SELECT e.name,
       (SELECT sum(estimated_amount) FROM cost_estimate_items i WHERE i.event_id = e.id) AS du_toan,
       (SELECT sum(amount) FROM event_costs c WHERE c.event_id = e.id AND c.status = 'approved' AND c.cost_type IN ('actual', 'extra')) AS thuc_chi
FROM events e ORDER BY e.start_time;

-- Công việc đang quá hạn
SELECT e.name, t.title, t.due_date FROM event_tasks t JOIN events e ON e.id = t.event_id
WHERE t.due_date < now() AND t.status NOT IN ('done', 'pending_review') ORDER BY t.due_date;

-- Báo cáo tổng kết và người duyệt
SELECT e.name, r.status, r.submitted_at, r.reviewed_at FROM event_reports r JOIN events e ON e.id = r.event_id;
```
