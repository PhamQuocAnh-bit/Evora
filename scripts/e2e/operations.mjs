// GĐ6 – góp ý GVHD 16/11/2026 (T-801..T-806): mẫu báo giá theo loại sự kiện, giá vốn & biên lợi nhuận 20–30%, ngân sách gói
// công việc (trần 80% HĐ), chi phí thực tế theo gói, milestone, kênh yêu cầu thay đổi khách ↔ đội, ghi chú lưu vết, lịch / Gantt.
// Dữ liệu thật trên DB dev, email @evora.test (SMTP tắt). Dùng: node scripts/e2e/operations.mjs (cần Identity 8081 + Event 8083).
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backendModeNotice, serviceEnvFile } from './guard.mjs'
backendModeNotice()

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const env = (f) => Object.fromEntries(readFileSync(join(root, f), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"(.*)"$/, '$1')]))
const PASSWORD = env('Front-end/.env.local').VITE_DEV_SEED_PASSWORD
const otpFile = env(serviceEnvFile('Identity Service')).OTP_DEV_FILE
const devOtp = (email) => readFileSync(otpFile, 'utf8').split(/\r?\n/).reverse().find((l) => l.split('\t')[2] === email.toLowerCase())?.split('\t')[3]
const ID = 'http://127.0.0.1:8081', EV = 'http://127.0.0.1:8083'

const call = async (url, method = 'GET', body, token) => {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const t = await r.text(); let d = null; try { d = t ? JSON.parse(t) : null } catch { d = t }; return { status: r.status, data: d }
}
const results = []
const check = (name, actual, expected) => { const ok = String(actual) === String(expected); results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${typeof actual === 'string' && actual.length > 90 ? actual.slice(0, 90) + '…' : actual}${ok ? '' : ` (mong đợi ${expected})`}`) }
const login = async (e, p = PASSWORD) => (await call(`${ID}/auth/login`, 'POST', { email: e, password: p })).data.access_token
const sub = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub
const day = (d) => new Date(Date.now() + d * 864e5).toISOString()

const admin = await login('admin@evora.vn')
const cskh = await login('ha.tran@evora.vn')
const manager = await login('bao.pham@evora.vn')     // Quản lý (giám sát)
const staff = await login('mai.bui@evora.vn')        // event_staff – sẽ được giao việc
const outsider = await login('huy.hoang@evora.vn')   // event_staff – không thuộc sự kiện

const mkStaff = async (role) => {
  const email = `${role}-op-${Date.now().toString(36)}@evora.test`
  const r = await call(`${ID}/users/staff`, 'POST', { full_name: `${role} GĐ6`, email, phone: '09' + String(Date.now()).slice(-8), date_of_birth: '1992-01-01', id_number: '2' + String(Date.now()).slice(-11), address: 'Hà Nội, Việt Nam', role_code: role, password: PASSWORD }, admin)
  if (r.status !== 201) throw new Error(`tạo ${role} lỗi ` + JSON.stringify(r.data))
  return { id: r.data.user.id, email, token: await login(email) }
}
const em = await mkStaff('event_manager')
await new Promise((r) => setTimeout(r, 5))
const emOther = await mkStaff('event_manager')

const cemail = `op-${Date.now().toString(36)}@evora.test`
await call(`${ID}/auth/register`, 'POST', { email: cemail, password: 'Khach-tam-123', full_name: 'Khách GĐ6', phone: '0912000666' })
await call(`${ID}/auth/verify-registration`, 'POST', { email: cemail, otp: devOtp(cemail) })
const customer = await login(cemail, 'Khach-tam-123')

// ===== T-801: mẫu báo giá theo loại sự kiện =====
const templates = await call(`${EV}/templates`, 'GET', null, manager)
check('Quản lý xem mẫu báo giá → 200', templates.status, 200)
check('…6 loại sự kiện', templates.data.length, 6)
const hoiNghi = templates.data.find((t) => t.code === 'HOI_NGHI')
check('…mẫu Hội nghị có hạng mục kèm chi tiết setup / nhân sự / vật tư', hoiNghi.items.some((i) => i.details.some((d) => d.kind === 'staff')), true)
check('…mẫu Hội nghị có 7 mốc kiểm soát', hoiNghi.milestones.length, 7)
check('Khách hàng xem mẫu (giá vốn nội bộ) → 403', (await call(`${EV}/templates`, 'GET', null, customer)).status, 403)

// Hồ sơ → đánh giá
const req = (await call(`${EV}/requests`, 'POST', { requester_name: 'Khách GĐ6', requester_email: cemail, requester_phone: '0912000666', event_type: 'Hội nghị - Hội thảo', expected_start_time: day(40), guest_count: 100, expected_budget: 300_000_000 }, customer)).data
const R = (p = '') => `${EV}/requests/${req.id}${p}`
await call(R('/receive'), 'POST', {}, cskh)
await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(R('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Tri ân khách hàng; Chia sẻ chuyên môn', organization_format: 'Trực tiếp – trong nhà (hội trường, khách sạn)', expected_location: 'Hà Nội', audience: 'Khách hàng; Đối tác', service_groups: ['MC', 'Âm thanh ánh sáng'] }, cskh)
await call(R('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
await call(R('/evaluations'), 'POST', { priority: 'high', result: 'accept', scope_note: 'Địa điểm; MC' }, manager)

// ===== T-802: giá vốn, số ngày, chi tiết, biên lợi nhuận =====
const detail = [{ kind: 'staff', name: 'Kỹ thuật viên âm thanh', quantity: 1, unit: 'người', customer_visible: true }, { kind: 'equipment', name: 'Micro không dây', quantity: 4, unit: 'chiếc' }]
const lowMargin = { valid_until: day(10).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 40%', template_code: 'HOI_NGHI', vat_rate: 8,
  items: [{ item_name: 'Âm thanh hội nghị', category: 'Kỹ thuật', unit: 'Gói', quantity: 1, days: 2, unit_price: 50_000_000, unit_cost: 45_000_000, details: detail }] }
const q = await call(R('/quotations'), 'POST', lowMargin, manager)
check('Lập báo giá có giá vốn + số ngày + chi tiết → 201', q.status, 201)
check('…thành tiền = SL × ngày × đơn giá (100tr + VAT 8%)', q.data.total_amount, 108_000_000)
check('…tổng giá vốn server tự tính', q.data.cost_total, 90_000_000)
check('…lưu chi tiết hạng mục', q.data.items[0].details.length, 2)
check('…lưu mẫu đã dùng', q.data.template_code, 'HOI_NGHI')
const lowSend = await call(`${EV}/quotations/${q.data.id}/send`, 'POST', null, manager)
check('Gửi báo giá biên 10% (< 20%) → 422', lowSend.status, 422)
check('…thông báo quy tắc biên lợi nhuận', (lowSend.data?.details || '').includes('Biên lợi nhuận'), true)
check('Mã mẫu không tồn tại → 422', (await call(`${EV}/quotations/${q.data.id}`, 'PUT', { ...lowMargin, template_code: 'KHONG_CO' }, manager)).status, 422)
// T-800 review: lập từ mẫu ⇒ mọi hạng mục phải có giá vốn (biên tổng 45% vẫn bị chặn vì 1 dòng bỏ trống giá vốn)
await call(`${EV}/quotations/${q.data.id}`, 'PUT', { ...lowMargin, items: [{ ...lowMargin.items[0], unit_cost: 30_000_000 }, { item_name: 'MC dẫn chương trình', unit: 'Người', quantity: 1, days: 1, unit_price: 10_000_000, unit_cost: 0 }] }, manager)
const partialSend = await call(`${EV}/quotations/${q.data.id}/send`, 'POST', null, manager)
check('Báo giá từ mẫu có hạng mục thiếu giá vốn → gửi 422', partialSend.status, 422)
check('…nêu tên hạng mục thiếu giá vốn', (partialSend.data?.details || partialSend.data?.message || '').includes('MC dẫn chương trình'), true)
const fixed = await call(`${EV}/quotations/${q.data.id}`, 'PUT', { ...lowMargin, items: [{ ...lowMargin.items[0], unit_cost: 37_500_000 }] }, manager)
check('Sửa giá vốn (biên 25%) → 200', fixed.status, 200)
check('Gửi báo giá biên 25% → 200', (await call(`${EV}/quotations/${q.data.id}/send`, 'POST', null, manager)).status, 200)
const customerView = (await call(R('/quotations'), 'GET', null, customer)).data[0]
check('Khách KHÔNG thấy tổng giá vốn', 'cost_total' in customerView, false)
check('Khách KHÔNG thấy đơn giá vốn hạng mục', 'unit_cost' in customerView.items[0], false)
check('Khách chỉ thấy chi tiết được đánh dấu "Khách xem"', customerView.items[0].details.map((d) => d.customer_visible), 'true')
const related = (await call(`${EV}/requests/related?limit=100&offset=0`, 'GET', null, customer)).data.quotations.find((x) => x.id === q.data.id)
check('…cả ở API gom /requests/related', related && !('cost_total' in related) && !('unit_cost' in related.items[0]), true)
check('Nhân sự thấy giá vốn', (await call(R('/quotations'), 'GET', null, manager)).data[0].cost_total, 75_000_000)
await call(`${EV}/quotations/${q.data.id}/responses`, 'POST', { response_type: 'accepted' }, customer)
await call(R('/approve'), 'POST', null, manager) // 06/12: Quản lý duyệt hồ sơ trước khi tạo sự kiện
const event = (await call(R('/events'), 'POST', { quotation_id: q.data.id, name: 'Hội nghị GĐ6', event_manager_id: em.id, start_time: day(40), end_time: day(40.4) }, manager)).data
const E = (p = '') => `${EV}/events/${event.id}${p}`
check('Chuẩn bị: sự kiện đã tạo', event.status, 'new')

// ===== T-803: milestone =====
check('Nhân viên ngoài sự kiện tạo mốc → 403', (await call(E('/milestones/defaults'), 'POST', null, outsider)).status, 403)
const ms = await call(E('/milestones/defaults'), 'POST', null, em.token)
check('QLSK tạo mốc theo mẫu (Hội nghị - Hội thảo → HOI_NGHI) → 201', ms.status, 201)
check('…7 mốc, mốc "Ngày tổ chức" đúng ngày sự kiện', ms.data.length === 7 && ms.data.some((m) => m.title === 'Ngày tổ chức' && m.due_at.slice(0, 10) === event.start_time.slice(0, 10)), true)
check('Tạo mốc theo mẫu lần 2 → 422', (await call(E('/milestones/defaults'), 'POST', null, em.token)).status, 422)
check('Khách xem mốc của sự kiện mình → 200', (await call(E('/milestones'), 'GET', null, customer)).status, 200)
check('Nhân viên ngoài sự kiện xem mốc → 403 (IDOR)', (await call(E('/milestones'), 'GET', null, outsider)).status, 403)
const m0 = ms.data[0]
check('Khách sửa mốc → 403', (await call(`${EV}/milestones/${m0.id}`, 'PATCH', { status: 'achieved' }, customer)).status, 403)
const achieved = await call(`${EV}/milestones/${m0.id}`, 'PATCH', { status: 'achieved', note: 'Đã ký' }, em.token)
check('QLSK đánh dấu đạt mốc → 200, có người/thời điểm kiểm', achieved.status === 200 && achieved.data.status === 'achieved' && !!achieved.data.checked_by, true)
const customerMs = (await call(E('/milestones'), 'GET', null, customer)).data.find((m) => m.id === m0.id)
check('Khách KHÔNG thấy ghi chú nội bộ của mốc', customerMs?.note ?? null, null)
check('Trạng thái mốc sai → 422', (await call(`${EV}/milestones/${m0.id}`, 'PATCH', { status: 'xong' }, em.token)).status, 422)
const extra = await call(E('/milestones'), 'POST', { title: 'Chốt danh sách khách', due_at: day(30) }, em.token)
check('Thêm mốc tay → 201', extra.status, 201)
const extraId = extra.data.find((m) => m.title === 'Chốt danh sách khách').id
check('Xóa mốc → 204', (await call(`${EV}/milestones/${extraId}`, 'DELETE', null, em.token)).status, 204)

// Kế hoạch 2 gói, duyệt, giao việc
const phase = { key: 'p1', name: 'Chuẩn bị', planned_start_at: day(10), planned_end_at: day(38), objective: 'Chuẩn bị', note: null }
const task = (title, visible = false) => ({ id: null, phase_key: 'p1', title, description: null, planned_start_at: day(11), due_date: day(35), priority: 'high', is_customer_visible: visible, planned_resources: [{ type: 'personnel', name: 'Kỹ thuật', quantity: 2, unit: 'người' }] })
const plan = await call(E('/plan'), 'PUT', { summary: 'KH', team: [{ user_id: sub(staff) }], phases: [phase], tasks: [{ ...task('Âm thanh'), quotation_item_id: fixed.data.items[0].id, lead_id: sub(staff) }, { ...task('Đón khách', true), lead_id: sub(staff) }] }, em.token)
const [t1, t2] = ['Âm thanh', 'Đón khách'].map((title) => plan.data.tasks.find((t) => t.title === title).id)
await call(E('/plan/submit'), 'POST', null, em.token)
// Phân công nằm trong kế hoạch: Quản lý xác nhận = phân công có hiệu lực
await call(E('/plan/review'), 'POST', { decision: 'approve' }, manager)

// ===== T-804: ngân sách gói (trần 80% giá trị trước VAT = 80tr) + chi phí thực tế =====
check('Nhân viên xem ngân sách → 403', (await call(E('/budget'), 'GET', null, staff)).status, 403)
const over = await call(E('/budget'), 'PUT', { items: [{ task_id: t1, budget: 50_000_000 }, { task_id: t2, budget: 35_000_000 }] }, em.token)
check('Dự toán 85tr > trần 80tr → 422', over.status, 422)
check('…không lưu một phần (giao dịch)', (await call(E('/budget'), 'GET', null, em.token)).data.package_budget_total, 0)
const okBudget = await call(E('/budget'), 'PUT', { items: [{ task_id: t1, budget: 45_000_000 }, { task_id: t2, budget: 30_000_000 }] }, em.token)
check('Dự toán 75tr (biên 25%) → 200', okBudget.status, 200)
check('…giá trị hợp đồng trước VAT 100tr', okBudget.data.contract_net, 100_000_000)
check('…mức biên theo dự toán: target', okBudget.data.planned.level, 'target')
check('Công việc của sự kiện khác → 422', (await call(E('/budget'), 'PUT', { items: [{ task_id: '00000000-0000-0000-0000-000000000000', budget: 1 }] }, em.token)).status, 422)
// T-401 (PM Q-T401-1..3): khoản chi bắt buộc ngày chi, phương thức TT, minh chứng từ báo cáo công việc; luồng đầy đủ ở costs.mjs
check('Người được giao ghi chi phí gói chưa có báo cáo / minh chứng → 422', (await call(`${EV}/tasks/${t1}/costs`, 'POST', { cost_name: 'Thuê micro', amount: 12_000_000, paid_at: new Date().toISOString().slice(0, 10), payment_method: 'cash' }, staff)).status, 422)
check('Người ngoài ghi chi phí → 403', (await call(`${EV}/tasks/${t1}/costs`, 'POST', { cost_name: 'X', amount: 1 }, outsider)).status, 403)
check('Số tiền ≤ 0 → 422', (await call(`${EV}/tasks/${t1}/costs`, 'POST', { cost_name: 'X', amount: 0 }, staff)).status, 422)
const tc = (await call(`${EV}/tasks/${t1}/costs`, 'GET', null, staff)).data
check('Chi phí gói: dự toán 45tr, thực chi 0', `${tc.budget}/${tc.actual}/${tc.pending}`, '45000000/0/0')
check('Ngân sách sự kiện: thực chi 0', (await call(E('/budget'), 'GET', null, manager)).data.actual_total, 0)

// ===== T-805: yêu cầu thay đổi khách ↔ đội =====
const cr = await call(E('/change-requests'), 'POST', { category: 'guest_count', title: 'Tăng số khách', content: 'Tăng từ 100 lên 130 khách', priority: 'high' }, customer)
check('Khách gửi yêu cầu thay đổi → 201', cr.status, 201)
check('…đánh dấu từ khách, mã TD-', `${cr.data.from_customer}/${cr.data.code.startsWith('TD-')}`, 'true/true')
check('Nhóm không hợp lệ → 422', (await call(E('/change-requests'), 'POST', { category: 'x', title: 'a', content: 'b' }, customer)).status, 422)
check('Nhân viên ngoài sự kiện xem → 403', (await call(E('/change-requests'), 'GET', null, outsider)).status, 403)
const C = (p) => `${EV}/change-requests/${cr.data.id}${p}`
check('Thành viên đội trao đổi → 201', (await call(C('/messages'), 'POST', { content: 'Đã nhận, đang kiểm tra địa điểm' }, staff)).status, 201)
check('Khách trao đổi → 201', (await call(C('/messages'), 'POST', { content: 'Cảm ơn' }, customer)).status, 201)
check('Nhân viên (không quản lý) quyết định → 403', (await call(C('/decision'), 'POST', { status: 'accepted' }, staff)).status, 403)
check('Từ chối không lý do → 422', (await call(C('/decision'), 'POST', { status: 'rejected' }, em.token)).status, 422)
const accepted = await call(C('/decision'), 'POST', { status: 'accepted', cost_impact: 9_000_000, schedule_impact: 'Không ảnh hưởng', note: 'Thêm 3 bàn' }, em.token)
check('QLSK chấp nhận kèm chi phí phát sinh → 200', `${accepted.status}/${accepted.data.cost_impact}`, '200/9000000')
check('Khách hủy yêu cầu đã chấp nhận → 422', (await call(C('/decision'), 'POST', { status: 'cancelled' }, customer)).status, 422)
check('Nhảy trạng thái sai (accepted → in_review) → 422', (await call(C('/decision'), 'POST', { status: 'in_review' }, em.token)).status, 422)
const thread = (await call(C('/messages'), 'GET', null, customer)).data
check('Luồng trao đổi lưu vết đổi trạng thái', thread.some((m) => m.kind === 'status' && m.content.includes('Đã chấp nhận')), true)
check('…2 tin nhắn + 1 dòng trạng thái', thread.length, 3)
check('QLSK đánh dấu đã thực hiện → 200', (await call(C('/decision'), 'POST', { status: 'done' }, em.token)).data.status, 'done')
check('Trao đổi trên yêu cầu đã đóng → 422', (await call(C('/messages'), 'POST', { content: 'Thêm nữa' }, customer)).status, 422)
const own = await call(E('/change-requests'), 'POST', { category: 'program', title: 'Thêm tiết mục', content: 'Thêm múa mở màn' }, customer)
check('Người gửi tự hủy khi chưa quyết định → 200', (await call(`${EV}/change-requests/${own.data.id}/decision`, 'POST', { status: 'cancelled' }, customer)).data.status, 'cancelled')

// ===== T-308 (B): góp ý / yêu cầu thay đổi gắn từng công việc =====
const fb = await call(E('/change-requests'), 'POST', { category: 'staffing', title: 'Thêm lễ tân', content: 'Cần thêm 2 lễ tân ở sảnh', task_id: t2 }, customer)
check('Khách góp ý trên công việc được chia sẻ → 201, có tên công việc', `${fb.status}/${fb.data?.task_title}`, '201/Đón khách')
check('Khách gắn công việc KHÔNG chia sẻ → 422 (không lộ việc nội bộ)', (await call(E('/change-requests'), 'POST', { category: 'other', title: 'a', content: 'b', task_id: t1 }, customer)).status, 422)
check('Công việc không thuộc sự kiện → 422', (await call(E('/change-requests'), 'POST', { category: 'other', title: 'a', content: 'b', task_id: '00000000-0000-0000-0000-000000000000' }, em.token)).status, 422)
const internalCr = await call(E('/change-requests'), 'POST', { category: 'technical', title: 'Đổi loa', content: 'Đề xuất loa công suất lớn hơn', task_id: t1 }, em.token)
check('QLSK đề xuất gắn công việc nội bộ → 201', `${internalCr.status}/${internalCr.data?.task_title}`, '201/Âm thanh')
const custList = (await call(E('/change-requests'), 'GET', null, customer)).data
check('Khách thấy đề xuất nhưng KHÔNG thấy tên công việc nội bộ', JSON.stringify(custList.filter((c) => c.id === internalCr.data.id).map((c) => [c.task_id, c.task_title])), '[[null,null]]')
check('…vẫn thấy công việc được chia sẻ của góp ý mình', custList.find((c) => c.id === fb.data.id)?.task_title, 'Đón khách')
check('Đội thấy công việc của mọi yêu cầu', (await call(E('/change-requests'), 'GET', null, staff)).data.find((c) => c.id === internalCr.data.id)?.task_id, t1)

// ===== T-806: ghi chú lưu vết trên công việc =====
const note = await call(`${EV}/tasks/${t1}/notes`, 'POST', { kind: 'need_confirm', content: 'Cần QLSK duyệt thuê thêm 2 micro' }, staff)
check('Người được giao ghi "cần xác nhận" → 201, mở', `${note.status}/${note.data.status}`, '201/open')
const info = await call(`${EV}/tasks/${t1}/notes`, 'POST', { kind: 'change', content: 'Nhà cung cấp đổi lịch giao' }, staff)
check('Ghi chú "thay đổi" chỉ lưu vết (đóng sẵn)', info.data.status, 'resolved')
check('Loại ghi chú sai → 422', (await call(`${EV}/tasks/${t1}/notes`, 'POST', { kind: 'x', content: 'a' }, staff)).status, 422)
check('Khách xem ghi chú nội bộ → 403', (await call(`${EV}/tasks/${t1}/notes`, 'GET', null, customer)).status, 403)
check('Nhân viên ngoài sự kiện xem → 403', (await call(`${EV}/tasks/${t1}/notes`, 'GET', null, outsider)).status, 403)
check('QLSK xác nhận / đóng → 200', (await call(`${EV}/task-notes/${note.data.id}/resolve`, 'POST', { resolution: 'Đồng ý, trong dự toán' }, em.token)).status, 200)
check('Đóng lại lần 2 → 409', (await call(`${EV}/task-notes/${note.data.id}/resolve`, 'POST', { resolution: 'x' }, em.token)).status, 409)
check('Thành viên đội xem ghi chú (2 dòng) → 200', (await call(`${EV}/tasks/${t2}/notes`, 'GET', null, staff)).status, 200)

// ===== T-403 / UC-15: sổ vấn đề + chuyển ghi chú thành vấn đề =====
const I = (p = '') => E(`/issues${p}`)
check('Khách xem sổ vấn đề → 403', (await call(I(), 'GET', null, customer)).status, 403)
check('Nhân viên ngoài sự kiện → 403', (await call(I(), 'GET', null, outsider)).status, 403)
check('Thành viên đội ghi nhận vấn đề trực tiếp → 403', (await call(I(), 'POST', { title: 'x' }, staff)).status, 403)
check('Mức độ sai → 422', (await call(I(), 'POST', { title: 'x', severity: 'urgent' }, em.token)).status, 422)
check('Công việc không thuộc sự kiện → 422', (await call(I(), 'POST', { title: 'x', task_id: '00000000-0000-0000-0000-000000000000' }, em.token)).status, 422)
const iss = await call(I(), 'POST', { title: 'Nhà cung cấp loa báo trễ', description: 'Trễ 1 ngày', severity: 'high', source: 'supplier', task_id: t1 }, em.token)
check('QLSK ghi nhận vấn đề → 201, chưa giải quyết, nguồn nhà cung cấp', `${iss.status}/${iss.data?.status}/${iss.data?.source}/${iss.data?.task_title}`, '201/unresolved/supplier/Âm thanh')
const IS = (p = '') => `${EV}/issues/${iss.data.id}${p}`
check('Đổi mức độ → nghiêm trọng', (await call(IS(), 'PATCH', { severity: 'critical' }, em.token)).data?.severity, 'critical')
const miss = await call(IS('/resolutions'), 'POST', {}, em.token)
check('Ghi xử lý thiếu trường → 422 liệt kê (10a)', `${miss.status}/${(miss.data?.details || '').includes('Phương án') && (miss.data?.details || '').includes('Thời điểm')}`, '422/true')
check('Thời điểm xử lý ở tương lai → 422 (10b)', (await call(IS('/resolutions'), 'POST', { solution: 'Đổi NCC', result: 'resolved', handled_at: day(1) }, em.token)).status, 422)
check('Thành viên đội (không phải người báo) ghi xử lý → 404', (await call(IS('/resolutions'), 'POST', { solution: 'x', result: 'resolved', handled_at: day(0) }, staff)).status, 404)
const r1 = await call(IS('/resolutions'), 'POST', { solution: 'Liên hệ NCC dự phòng', result: 'in_progress', performer: 'Tổ kỹ thuật', handled_at: day(0) }, em.token)
check('Kết quả "Đang xử lý" → vẫn chưa giải quyết (12a)', `${r1.status}/${r1.data?.status}`, '201/unresolved')
const r2 = await call(IS('/resolutions'), 'POST', { solution: 'Đã thuê NCC dự phòng', result: 'resolved', handled_at: day(0), note: 'Chi thêm 3tr' }, em.token)
check('Kết quả "Đã xử lý" → đã xử lý', r2.data?.status, 'resolved')
const r3 = await call(IS('/resolutions'), 'POST', { solution: 'NCC dự phòng cũng báo lỗi', result: 'in_progress', handled_at: day(0) }, manager)
check('Quản lý ghi "Đang xử lý" sau khi đã xử lý → mở lại (Q-T403-3)', `${r3.data?.status}/${r3.data?.resolution_count}`, 'unresolved/3')
const det = (await call(IS(), 'GET', null, em.token)).data
check('Chi tiết: 3 lần xử lý cũ → mới, lịch sử ≥ 5 dòng', `${det.resolutions.length}/${det.resolutions[0].solution}/${det.history.length >= 5}`, '3/Liên hệ NCC dự phòng/true')
check('Nhân viên xem vấn đề không phải mình báo → 404', (await call(IS(), 'GET', null, staff)).status, 404)
check('Nhân viên chỉ thấy vấn đề mình báo (chưa có)', (await call(I(), 'GET', null, staff)).data.length, 0)

const blocker = await call(`${EV}/tasks/${t1}/notes`, 'POST', { kind: 'issue', content: 'Thiếu 2 micro không dây cho phiên thảo luận' }, staff)
check('Nhân viên tự chuyển ghi chú thành vấn đề → 403', (await call(`${EV}/task-notes/${blocker.data.id}/promote`, 'POST', {}, staff)).status, 403)
check('Chuyển ghi chú "thay đổi" → 422', (await call(`${EV}/task-notes/${info.data.id}/promote`, 'POST', {}, em.token)).status, 422)
const promoted = await call(`${EV}/task-notes/${blocker.data.id}/promote`, 'POST', { severity: 'medium' }, em.token)
check('QLSK chuyển vướng mắc thành vấn đề → 201, nguồn nhân viên báo, người báo = người ghi', `${promoted.status}/${promoted.data?.issue?.source}/${promoted.data?.issue?.reported_by === sub(staff)}`, '201/staff_report/true')
check('…ghi chú lưu liên kết + đóng', `${promoted.data?.note?.issue_id === promoted.data?.issue?.id}/${promoted.data?.note?.status}`, 'true/resolved')
check('Chuyển lần 2 → 409', (await call(`${EV}/task-notes/${blocker.data.id}/promote`, 'POST', {}, em.token)).status, 409)
check('Nhân viên thấy vấn đề mình báo (1) và xem chi tiết', `${(await call(I(), 'GET', null, staff)).data.length}/${(await call(`${EV}/issues/${promoted.data.issue.id}`, 'GET', null, staff)).status}`, '1/200')
check('Lọc chưa giải quyết (QLSK) → 2', (await call(I('?status=unresolved'), 'GET', null, em.token)).data.length, 2)

// ===== T-807: lịch / Gantt =====
const sched = await call(`${EV}/schedule?from=${encodeURIComponent(day(-5))}&to=${encodeURIComponent(day(60))}`, 'GET', null, manager)
const row = sched.data.events?.find((e) => e.id === event.id)
check('Quản lý xem lịch → 200, có sự kiện', `${sched.status}/${!!row}`, '200/true')
check('…kèm giai đoạn kế hoạch + mốc (Gantt)', `${row?.phases.length}/${row?.milestones.length}`, '1/7')
check('QLSK khác không thấy sự kiện không phụ trách', (await call(`${EV}/schedule`, 'GET', null, emOther.token)).data.events.some((e) => e.id === event.id), false)
check('Nhân viên thực hiện xem lịch quản lý → 403', (await call(`${EV}/schedule`, 'GET', null, staff)).status, 403)
check('Khoảng thời gian > 13 tháng → 422', (await call(`${EV}/schedule?from=${encodeURIComponent(day(0))}&to=${encodeURIComponent(day(500))}`, 'GET', null, manager)).status, 422)

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} PASS`)
process.exit(passed === results.length ? 0 : 1)
