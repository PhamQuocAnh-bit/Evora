import type { EventRecord, EventRequest, QuotationRecord, TaskRecord } from './types'

const dateFromNow = (days: number) => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString()
}

export const demoRequests: EventRequest[] = [
  { id: 'RQ-2401', requester_name: 'Nguyễn Minh Anh', requester_email: 'minhanh@example.com', requester_phone: '0901234567', event_type: 'Hội nghị khách hàng', expected_start_time: dateFromNow(18), expected_location: 'Hà Nội', guest_count: 250, expected_budget: 300000000, special_requirements: 'Sân khấu, livestream và tiệc nhẹ.', status: 'new', created_at: dateFromNow(-1) },
  { id: 'RQ-2402', requester_name: 'Công ty An Phát', requester_email: 'contact@anphat.vn', requester_phone: '0912345678', event_type: 'Gala dinner', expected_start_time: dateFromNow(30), expected_location: 'Đà Nẵng', guest_count: 400, expected_budget: 450000000, special_requirements: 'Chủ đề kết nối đội ngũ.', status: 'event_created', created_at: dateFromNow(-42) },
  { id: 'RQ-2403', requester_name: 'Trần Hoàng Nam', requester_email: 'hoangnam@example.com', requester_phone: '0987654321', event_type: 'Lễ khai trương', expected_start_time: dateFromNow(12), expected_location: 'TP. Hồ Chí Minh', guest_count: 180, expected_budget: 180000000, special_requirements: null, status: 'assigned_to_manager', created_at: dateFromNow(-5) },
  { id: 'RQ-2404', requester_name: 'Công ty Sora', requester_email: 'hello@sora.vn', requester_phone: '0934567890', event_type: 'Ra mắt sản phẩm', expected_start_time: dateFromNow(42), expected_location: 'Hà Nội', guest_count: 300, expected_budget: 650000000, special_requirements: 'Không gian trải nghiệm sản phẩm.', status: 'awaiting_customer', created_at: dateFromNow(-7) },
  { id: 'RQ-2405', requester_name: 'Lê Thu Hà', requester_email: 'thuha@example.com', requester_phone: '0976543210', event_type: 'Tiệc tri ân', expected_start_time: dateFromNow(26), expected_location: 'Hải Phòng', guest_count: 150, expected_budget: 160000000, special_requirements: null, status: 'received', created_at: dateFromNow(-2) },
  { id: 'RQ-2406', requester_name: 'Công ty Sora', requester_email: 'hello@sora.vn', requester_phone: '0934567890', event_type: 'Ra mắt sản phẩm', expected_start_time: dateFromNow(22), expected_location: 'TP. Hồ Chí Minh', guest_count: 280, expected_budget: 640000000, special_requirements: 'Ra mắt dòng sản phẩm Sora One.', status: 'event_created', created_at: dateFromNow(-38) },
]

export const demoEvents: EventRecord[] = [
  { id: 'EV-1021', event_code: 'EV-1021', name: 'Hội nghị Đối tác 2026', event_type: 'Hội nghị', location: 'Trung tâm Hội nghị Quốc gia, Hà Nội', start_time: dateFromNow(4), guest_count: 420, budget: 720000000, event_manager_id: 'mgr-1', status: 'in_progress', progress: 72, image: '/images/conference-stage.jpg' },
  { id: 'EV-1022', event_request_id: 'RQ-2402', event_code: 'EV-1022', name: 'Gala Kết nối An Phát', event_type: 'Gala dinner', location: 'InterContinental, Đà Nẵng', start_time: dateFromNow(11), guest_count: 320, budget: 510000000, event_manager_id: 'mgr-1', status: 'planning', progress: 46, image: '/images/gala-dinner.jpg' },
  { id: 'EV-1023', event_request_id: 'RQ-2406', event_code: 'EV-1023', name: 'Lễ ra mắt Sora One', event_type: 'Ra mắt sản phẩm', location: 'Thiskyhall Sala, TP. Hồ Chí Minh', start_time: dateFromNow(22), guest_count: 280, budget: 640000000, event_manager_id: 'mgr-2', status: 'assigned', progress: 58, image: '/images/celebration.jpg' },
  { id: 'EV-1017', event_code: 'EV-1017', name: 'Diễn đàn Đổi mới Sáng tạo', event_type: 'Hội nghị', location: 'TP. Hồ Chí Minh', start_time: dateFromNow(-14), guest_count: 560, budget: 880000000, event_manager_id: 'mgr-2', status: 'completed', progress: 100, image: '/images/venue-hero.jpg' },
]

export const demoTasks: TaskRecord[] = [
  { id: 'TK-01', event_id: 'EV-1021', title: 'Chốt kịch bản chương trình', phase: 'Trước sự kiện', priority: 'high', due_date: dateFromNow(1), progress_percent: 80, status: 'in_progress', assignee: 'Đức Khánh' },
  { id: 'TK-02', event_id: 'EV-1021', title: 'Xác nhận thiết bị âm thanh, ánh sáng', phase: 'Trước sự kiện', priority: 'high', due_date: dateFromNow(2), progress_percent: 45, status: 'in_progress', assignee: 'Quốc Anh' },
  { id: 'TK-03', event_id: 'EV-1022', title: 'Duyệt thiết kế sân khấu', phase: 'Trước sự kiện', priority: 'medium', due_date: dateFromNow(4), progress_percent: 100, status: 'done', assignee: 'Nguyễn Ly' },
  { id: 'TK-04', event_id: 'EV-1023', title: 'Lên danh sách khách mời', phase: 'Trước sự kiện', priority: 'medium', due_date: dateFromNow(6), progress_percent: 20, status: 'in_progress', assignee: 'Đức Khánh' },
  { id: 'TK-05', event_id: 'EV-1021', title: 'Kiểm tra luồng đón tiếp', phase: 'Trong sự kiện', priority: 'low', due_date: dateFromNow(4), progress_percent: 0, status: 'assigned', assignee: 'Nguyễn Ly' },
]

export const demoQuotations: QuotationRecord[] = [
  { id: 'QT-301', quotation_code: 'BG-2026-031', event_request_id: 'RQ-2404', customer: 'Công ty Sora', event_type: 'Ra mắt sản phẩm', version: 2, total_amount: 628000000, valid_until: dateFromNow(7), status: 'sent' },
  { id: 'QT-302', quotation_code: 'BG-2026-032', event_request_id: 'RQ-2403', customer: 'Trần Hoàng Nam', event_type: 'Lễ khai trương', version: 1, total_amount: 172000000, valid_until: dateFromNow(10), status: 'draft' },
  { id: 'QT-299', quotation_code: 'BG-2026-029', event_request_id: 'RQ-2402', customer: 'Công ty An Phát', event_type: 'Gala dinner', version: 3, total_amount: 485000000, valid_until: dateFromNow(15), status: 'accepted' },
  { id: 'QT-300', quotation_code: 'BG-2026-030', event_request_id: 'RQ-2406', customer: 'Công ty Sora', event_type: 'Ra mắt sản phẩm', version: 1, total_amount: 640000000, valid_until: dateFromNow(18), status: 'accepted' },
]
