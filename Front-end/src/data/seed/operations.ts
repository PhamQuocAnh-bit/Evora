import type {
  ActivityLog, EventCost, EventIssue, EventRecord, EventTask, Notification, Payment, Priority, TaskPhase, TaskStatus,
} from '../../types/models'
import { d } from './helpers'

export const events: EventRecord[] = [
  { id: 'e_101', event_code: 'SK-2026-101', event_request_id: 'r_101', quotation_id: 'q_101_2', customer_id: 'c_techvina', name: 'TechVina Year End Party 2026 – Galaxy Night', event_type: 'Tiệc tất niên / Year End Party', location: 'Trung tâm Hội nghị Quốc gia, Hà Nội', start_time: d(24, 18), end_time: d(24, 22), guest_count: 450, budget: 640_000_000, contract_value: 860_000_000, manager_id: 'u_mgr', event_manager_id: 'u_em1', member_ids: ['u_st1', 'u_st2', 'u_st3', 'u_st4'], status: 'IN_PROGRESS', cover: '/images/gala-dinner.jpg', created_at: d(-38) },
  { id: 'e_102', event_code: 'SK-2026-102', event_request_id: 'r_102', quotation_id: 'q_102_1', customer_id: 'c_greenhome', name: 'Lễ ra mắt dự án GreenHome Riverside', event_type: 'Ra mắt sản phẩm', location: 'GEM Center, Quận 1, TP.HCM', start_time: d(38, 9), end_time: d(38, 12), guest_count: 300, budget: 420_000_000, contract_value: 570_000_000, manager_id: 'u_mgr', event_manager_id: 'u_em2', member_ids: ['u_st2', 'u_st3'], status: 'PLAN_REVIEW', cover: '/images/conference-stage.jpg', created_at: d(-26) },
  { id: 'e_103', event_code: 'SK-2026-103', event_request_id: 'r_103', quotation_id: 'q_103_1', customer_id: 'c_vietbank', name: 'Hội nghị khách hàng doanh nghiệp VietBank 2026', event_type: 'Hội nghị - Hội thảo', location: 'Khách sạn Melia, Hà Nội', start_time: d(-12, 8), end_time: d(-12, 17), guest_count: 200, budget: 260_000_000, contract_value: 362_000_000, manager_id: 'u_mgr', event_manager_id: 'u_em1', member_ids: ['u_st1', 'u_st4'], status: 'COMPLETED', cover: '/images/conference-hero.jpg', summary: { result: 'Sự kiện diễn ra đúng kịch bản, 196/200 khách tham dự, khách hàng đánh giá cao phần trình chiếu.', lessons: 'Cần chốt danh sách khách mời sớm hơn 5 ngày; bố trí thêm lễ tân giờ cao điểm check-in.', rating: 5, completed_at: d(-10) }, created_at: d(-68) },
]

let seq = 0
function task(event_id: string, title: string, phase: TaskPhase, status: TaskStatus, progress: number, due: number, assignee_ids: string[], priority: Priority = 'MEDIUM', extra: Partial<EventTask> = {}): EventTask {
  seq += 1
  return { id: `t_${seq}`, event_id, title, phase, priority, status, progress, start_date: d(due - 7), due_date: d(due, 17), assignee_ids, flagged: status === 'ISSUE', evidences: [], comments: [], updated_at: d(-1), ...extra }
}

export const tasks: EventTask[] = [
  task('e_101', 'Khảo sát & chốt layout hội trường', 'BEFORE_EVENT', 'DONE', 100, -10, ['u_st4'], 'HIGH', {
    evidences: [{ id: 'f_1', file_name: 'layout-hoi-truong-v3.pdf', file_type: 'PDF', size: '2.4 MB', uploaded_by: 'u_st4', created_at: d(-11) }],
  }),
  task('e_101', 'Thiết kế key visual "Galaxy Night"', 'BEFORE_EVENT', 'DONE', 100, -8, ['u_st3'], 'HIGH', {
    evidences: [{ id: 'f_2', file_name: 'kv-galaxy-night-final.png', file_type: 'IMAGE', size: '5.1 MB', uploaded_by: 'u_st3', created_at: d(-9) }],
  }),
  task('e_101', 'Đặt hệ thống LED 3D & âm thanh line-array', 'BEFORE_EVENT', 'IN_PROGRESS', 60, 6, ['u_st2'], 'HIGH', {
    description: 'Làm việc với đối tác kỹ thuật, chốt cấu hình LED P3.9 kích thước 24x6m.',
    comments: [{ id: 'cm_1', author_id: 'u_cus1', content: 'Bên mình muốn xem thử video mapping trước ngày tổng duyệt được không?', created_at: d(-1, 15) }],
  }),
  task('e_101', 'In ấn backdrop, standee, thiệp mời', 'BEFORE_EVENT', 'REVIEW', 100, 2, ['u_st3'], 'MEDIUM', {
    evidences: [{ id: 'f_3', file_name: 'bang-nghiem-thu-in-an.xlsx', file_type: 'EXCEL', size: '48 KB', uploaded_by: 'u_st3', created_at: d(0, 10) }],
  }),
  task('e_101', 'Chốt thực đơn buffet với nhà hàng', 'BEFORE_EVENT', 'ISSUE', 40, -1, ['u_st1'], 'HIGH', { description: 'Nhà hàng báo tăng giá hải sản 12%.' }),
  task('e_101', 'Tuyển chọn & tập luyện tiết mục văn nghệ', 'BEFORE_EVENT', 'IN_PROGRESS', 35, 14, ['u_st4', 'u_st1'], 'MEDIUM'),
  task('e_101', 'Gửi thư mời & xác nhận khách tham dự', 'BEFORE_EVENT', 'ASSIGNED', 0, 12, ['u_st1'], 'MEDIUM'),
  task('e_101', 'Tổng duyệt kỹ thuật & kịch bản', 'BEFORE_EVENT', 'TODO', 0, 23, [], 'HIGH'),
  task('e_101', 'Điều phối check-in & đón khách', 'DURING_EVENT', 'ASSIGNED', 0, 24, ['u_st1'], 'HIGH'),
  task('e_101', 'Vận hành sân khấu theo kịch bản', 'DURING_EVENT', 'ASSIGNED', 0, 24, ['u_st4', 'u_st2'], 'HIGH'),
  task('e_101', 'Thu dọn & bàn giao địa điểm', 'AFTER_EVENT', 'TODO', 0, 25, [], 'LOW'),
  task('e_101', 'Tổng hợp hình ảnh & báo cáo nghiệm thu', 'AFTER_EVENT', 'TODO', 0, 28, [], 'MEDIUM'),
  task('e_102', 'Lên concept trải nghiệm sa bàn tương tác', 'BEFORE_EVENT', 'TODO', 0, 20, [], 'HIGH'),
  task('e_102', 'Thuê địa điểm & đặt cọc GEM Center', 'BEFORE_EVENT', 'TODO', 0, 10, [], 'HIGH'),
  task('e_102', 'Kịch bản chương trình & MC', 'BEFORE_EVENT', 'TODO', 0, 25, [], 'MEDIUM'),
  task('e_102', 'Vận hành lễ ra mắt', 'DURING_EVENT', 'TODO', 0, 38, [], 'HIGH'),
  task('e_102', 'Báo cáo truyền thông sau sự kiện', 'AFTER_EVENT', 'TODO', 0, 42, [], 'LOW'),
  task('e_103', 'Chuẩn bị tài liệu hội nghị', 'BEFORE_EVENT', 'DONE', 100, -15, ['u_st1'], 'MEDIUM'),
  task('e_103', 'Setup hội trường & kỹ thuật', 'BEFORE_EVENT', 'DONE', 100, -13, ['u_st4'], 'HIGH'),
  task('e_103', 'Điều phối chương trình', 'DURING_EVENT', 'DONE', 100, -12, ['u_st4', 'u_st1'], 'HIGH'),
  task('e_103', 'Nghiệm thu & thanh lý', 'AFTER_EVENT', 'DONE', 100, -10, ['u_st1'], 'MEDIUM'),
]

export const costs: EventCost[] = [
  { id: 'co_1', event_id: 'e_101', category: 'Địa điểm', description: 'Thuê hội trường lớn NCC', cost_type: 'ESTIMATED', amount: 165_000_000, recorded_by: 'u_em1', created_at: d(-30) },
  { id: 'co_2', event_id: 'e_101', category: 'Âm thanh - Ánh sáng', description: 'LED 3D + line-array', cost_type: 'ESTIMATED', amount: 120_000_000, recorded_by: 'u_em1', created_at: d(-30) },
  { id: 'co_3', event_id: 'e_101', category: 'Ẩm thực', description: 'Buffet 450 suất', cost_type: 'ESTIMATED', amount: 225_000_000, recorded_by: 'u_em1', created_at: d(-30) },
  { id: 'co_4', event_id: 'e_101', category: 'Sân khấu - Trang trí', description: 'Sân khấu & photobooth', cost_type: 'ESTIMATED', amount: 90_000_000, recorded_by: 'u_em1', created_at: d(-30) },
  { id: 'co_5', event_id: 'e_101', category: 'In ấn - Quà tặng', description: 'Backdrop, standee, thiệp', cost_type: 'ESTIMATED', amount: 40_000_000, recorded_by: 'u_em1', created_at: d(-30) },
  { id: 'co_6', event_id: 'e_101', task_id: 't_1', category: 'Địa điểm', description: 'Đặt cọc 50% hội trường', cost_type: 'ACTUAL', amount: 82_500_000, receipt: 'HD-NCC-0912.pdf', recorded_by: 'u_st4', created_at: d(-9) },
  { id: 'co_7', event_id: 'e_101', task_id: 't_4', category: 'In ấn - Quà tặng', description: 'Thanh toán in ấn đợt 1', cost_type: 'ACTUAL', amount: 36_800_000, receipt: 'HD-INAN-221.pdf', recorded_by: 'u_st3', created_at: d(-1) },
  { id: 'co_8', event_id: 'e_101', task_id: 't_3', category: 'Âm thanh - Ánh sáng', description: 'Cọc thiết bị LED', cost_type: 'ACTUAL', amount: 50_000_000, recorded_by: 'u_st2', created_at: d(-3) },
  { id: 'co_9', event_id: 'e_101', task_id: 't_5', category: 'Ẩm thực', description: 'Chênh lệch giá hải sản', cost_type: 'EXTRA', amount: 27_000_000, recorded_by: 'u_st1', created_at: d(0, 9) },
  { id: 'co_10', event_id: 'e_103', category: 'Địa điểm', description: 'Phòng hội nghị Melia', cost_type: 'ESTIMATED', amount: 110_000_000, recorded_by: 'u_em1', created_at: d(-60) },
  { id: 'co_11', event_id: 'e_103', category: 'Âm thanh - Ánh sáng', description: 'Kỹ thuật hội nghị', cost_type: 'ESTIMATED', amount: 70_000_000, recorded_by: 'u_em1', created_at: d(-60) },
  { id: 'co_12', event_id: 'e_103', category: 'Địa điểm', description: 'Thanh toán Melia', cost_type: 'ACTUAL', amount: 108_000_000, recorded_by: 'u_em1', created_at: d(-11) },
  { id: 'co_13', event_id: 'e_103', category: 'Âm thanh - Ánh sáng', description: 'Thanh toán kỹ thuật', cost_type: 'ACTUAL', amount: 74_500_000, recorded_by: 'u_em1', created_at: d(-11) },
  { id: 'co_14', event_id: 'e_103', category: 'Nhân sự', description: 'Thù lao nhân sự thời vụ', cost_type: 'ACTUAL', amount: 46_000_000, recorded_by: 'u_em1', created_at: d(-11) },
  { id: 'co_15', event_id: 'e_102', category: 'Địa điểm', description: 'GEM Center sảnh chính', cost_type: 'ESTIMATED', amount: 150_000_000, recorded_by: 'u_em2', created_at: d(-20) },
]

export const payments: Payment[] = [
  { id: 'p_1', event_id: 'e_101', name: 'Đợt 1 – Đặt cọc 40%', amount: 344_000_000, due_date: d(-35), paid_at: d(-36), method: 'Chuyển khoản', status: 'PAID' },
  { id: 'p_2', event_id: 'e_101', name: 'Đợt 2 – 50% trước sự kiện', amount: 430_000_000, due_date: d(17), status: 'PENDING' },
  { id: 'p_3', event_id: 'e_101', name: 'Đợt 3 – 10% sau nghiệm thu', amount: 86_000_000, due_date: d(35), status: 'PENDING' },
  { id: 'p_4', event_id: 'e_102', name: 'Đợt 1 – Đặt cọc 50%', amount: 285_000_000, due_date: d(-2), status: 'OVERDUE' },
  { id: 'p_5', event_id: 'e_102', name: 'Đợt 2 – 50% sau sự kiện', amount: 285_000_000, due_date: d(45), status: 'PENDING' },
  { id: 'p_6', event_id: 'e_103', name: 'Thanh toán 100% sau nghiệm thu', amount: 362_000_000, due_date: d(3), paid_at: d(-4), method: 'Chuyển khoản', status: 'PAID' },
]

export const issues: EventIssue[] = [
  { id: 'is_1', event_id: 'e_101', task_id: 't_5', title: 'Nhà hàng tăng giá hải sản 12%', description: 'Đối tác ẩm thực thông báo điều chỉnh giá do biến động nguồn cung, chi phí tăng khoảng 27 triệu.', severity: 'HIGH', solution: 'Đàm phán thay 2 món hải sản bằng món bò Úc, giữ nguyên số lượng món.', status: 'IN_PROGRESS', reported_by: 'u_st1', created_at: d(0, 9) },
  { id: 'is_2', event_id: 'e_101', task_id: 't_3', title: 'Đối tác LED chậm gửi bản test', description: 'Bản test mapping trễ 2 ngày so với cam kết.', severity: 'MEDIUM', solution: 'Yêu cầu đối tác cam kết bằng văn bản, chuẩn bị đơn vị dự phòng.', result: 'Đã nhận bản test ngày hôm qua.', status: 'RESOLVED', reported_by: 'u_st2', created_at: d(-4) },
  { id: 'is_3', event_id: 'e_103', title: 'Máy chiếu phòng phụ lỗi', description: 'Máy chiếu phòng breakout số 2 không nhận tín hiệu HDMI.', severity: 'LOW', solution: 'Thay bằng TV 75 inch dự phòng.', result: 'Xử lý trong 10 phút, không ảnh hưởng chương trình.', status: 'RESOLVED', reported_by: 'u_st4', created_at: d(-12, 10) },
]

export const activities: ActivityLog[] = [
  { id: 'a_1', entity_type: 'EVENT_REQUEST', entity_id: 'r_109', actor_id: 'u_cus3', action: 'Gửi yêu cầu tổ chức sự kiện', to_status: 'NEW', created_at: d(0, 8, 15) },
  { id: 'a_2', entity_type: 'TASK', entity_id: 't_5', actor_id: 'u_st1', action: 'Báo cáo vấn đề phát sinh', from_status: 'IN_PROGRESS', to_status: 'ISSUE', created_at: d(0, 9) },
  { id: 'a_3', entity_type: 'TASK', entity_id: 't_4', actor_id: 'u_st3', action: 'Gửi minh chứng hoàn thành', from_status: 'IN_PROGRESS', to_status: 'REVIEW', created_at: d(0, 10) },
  { id: 'a_4', entity_type: 'EVENT', entity_id: 'e_102', actor_id: 'u_em2', action: 'Gửi kế hoạch chờ xác nhận', from_status: 'PLANNING', to_status: 'PLAN_REVIEW', created_at: d(-1, 17) },
  { id: 'a_5', entity_type: 'QUOTATION', entity_id: 'q_104_1', actor_id: 'u_mgr', action: 'Gửi báo giá cho khách hàng', from_status: 'DRAFT', to_status: 'SENT', created_at: d(-3) },
  { id: 'a_6', entity_type: 'EVENT_REQUEST', entity_id: 'r_107', actor_id: 'u_cskh2', action: 'Ghi nhận tư vấn', from_status: 'RECEIVED', to_status: 'CONSULTING', created_at: d(-3, 14) },
  { id: 'a_7', entity_type: 'EVENT', entity_id: 'e_103', actor_id: 'u_em1', action: 'Hoàn tất sự kiện', from_status: 'IN_PROGRESS', to_status: 'COMPLETED', created_at: d(-10) },
  { id: 'a_8', entity_type: 'EVENT', entity_id: 'e_101', actor_id: 'u_mgr', action: 'Xác nhận kế hoạch tổ chức', from_status: 'PLAN_REVIEW', to_status: 'ASSIGNED', created_at: d(-25) },
  { id: 'a_9', entity_type: 'EVENT', entity_id: 'e_101', actor_id: 'u_em1', action: 'Bắt đầu triển khai sự kiện', from_status: 'ASSIGNED', to_status: 'IN_PROGRESS', created_at: d(-20) },
  { id: 'a_10', entity_type: 'USER', entity_id: 'u_st5', actor_id: 'u_admin', action: 'Khóa tài khoản', from_status: 'ACTIVE', to_status: 'LOCKED', created_at: d(-6) },
]

export const notifications: Notification[] = [
  { id: 'n_1', user_role: 'CSKH', title: 'Yêu cầu mới từ website', body: 'Mạc Thùy Dung gửi yêu cầu "Lễ kỷ niệm thành lập".', link: '/app/requests/r_109', read: false, created_at: d(0, 8, 15) },
  { id: 'n_2', user_role: 'EVENT_MANAGER', title: 'Công việc gặp vấn đề', body: 'Chốt thực đơn buffet – nhà hàng tăng giá 12%.', link: '/app/events/e_101?tab=issues', read: false, created_at: d(0, 9) },
  { id: 'n_3', user_role: 'EVENT_MANAGER', title: 'Chờ xác nhận hoàn thành', body: 'In ấn backdrop, standee, thiệp mời đã gửi minh chứng.', link: '/app/events/e_101?tab=tasks', read: false, created_at: d(0, 10) },
  { id: 'n_4', user_role: 'MANAGER', title: 'Kế hoạch chờ xác nhận', body: 'Lễ ra mắt dự án GreenHome Riverside.', link: '/app/events/e_102', read: false, created_at: d(-1, 17) },
  { id: 'n_5', user_role: 'MANAGER', title: 'Yêu cầu chờ đánh giá', body: 'Team building TechVina – 180 khách.', link: '/app/requests/r_106', read: true, created_at: d(-5) },
  { id: 'n_6', user_role: 'CUSTOMER', title: 'Sự kiện có cập nhật mới', body: 'Key visual "Galaxy Night" đã hoàn thành – xem tiến độ sự kiện.', link: '/khach-hang/su-kien/e_101', read: false, created_at: d(-3) },
  { id: 'n_7', user_role: 'STAFF', title: 'Bạn được giao việc mới', body: 'Gửi thư mời & xác nhận khách tham dự.', link: '/app/my-tasks', read: false, created_at: d(-2) },
  { id: 'n_8', user_role: 'ADMIN', title: 'Tài khoản mới chờ kích hoạt', body: 'dung.mac@gmail.com vừa đăng ký.', link: '/app/admin/users', read: false, created_at: d(-5) },
]
