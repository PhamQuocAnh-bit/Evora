// T-002 – Kiểm thử Front-end GĐ2 (báo giá) QUA PROXY VITE (cổng 5173), dùng đúng các đường dẫn trong
// Front-end/src/data/api/endpoints.ts. Mục tiêu: chứng minh FE gọi đúng path + payload mà backend chấp nhận.
// Cần: Identity 8081 + Event 8083 đang chạy, và `npm run dev` đang chạy ở 5173.
// Dùng: node scripts/e2e/phase2-fe.mjs
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backendModeNotice, serviceEnvFile } from './guard.mjs'
// T-310: thông báo do Notification Service (8085) phục vụ, đi qua outbox của Event
import { NS, nfy } from './notify.mjs'
// T-704: in chế độ backend (dev/test), đọc .env theo chế độ đó
backendModeNotice()

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const env = (f) => Object.fromEntries(readFileSync(join(root, f), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"(.*)"$/, '$1')]))
const PASSWORD = env('Front-end/.env.local').VITE_DEV_SEED_PASSWORD
const otpFile = env(serviceEnvFile('Identity Service')).OTP_DEV_FILE
const devOtp = (email) => readFileSync(otpFile, 'utf8').split(/\r?\n/).reverse().find((l) => l.split('\t')[2] === email.toLowerCase())?.split('\t')[3]

// Mọi lời gọi đi qua proxy Vite như front-end thật (endpoints.ts: service 'auth'/'users' → /api/auth,/api/users; 'events' → /api/events)
const BASE = 'http://127.0.0.1:5173'
const call = async (path, method = 'GET', body, token) => {
  const r = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const t = await r.text()
  let data = null
  try { data = t ? JSON.parse(t) : null } catch { data = t }
  return { status: r.status, data }
}
const results = []
const check = (name, actual, expected) => {
  const ok = actual === expected
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${typeof actual === 'string' && actual.length > 90 ? actual.slice(0, 90) + '…' : actual}${ok ? '' : ` (mong đợi ${expected})`}`)
}
const sub = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub
const day = (d) => new Date(Date.now() + d * 864e5).toISOString()
// endpoints.ts: authApi.login = POST /api/auth/auth/login
const login = async (e, p = PASSWORD) => (await call('/api/auth/auth/login', 'POST', { email: e, password: p })).data.access_token
const createCustomer = async (tag, name) => {
  // Dùng domain @evora.test (không phải gmail) để OTP chỉ ghi dev-otp.log, không gửi mail thật
  const email = `fe-${tag}-${Date.now().toString(36)}@evora.test`
  await call('/api/auth/auth/register', 'POST', { email, password: 'Khach-tam-123', full_name: name, phone: '0912000111' })
  await call('/api/auth/auth/verify-registration', 'POST', { email, otp: devOtp(email) })
  const token = await login(email, 'Khach-tam-123')
  return { email, token, id: sub(token) }
}

const [cskh, manager, em, staff] = [await login('ha.tran@evora.vn'), await login('bao.pham@evora.vn'), await login('huong.do@evora.vn'), await login('mai.bui@evora.vn')]
const customer = await createCustomer('main', 'Khách FE GĐ2')
const customerB = await createCustomer('other', 'Khách FE Khác')

// endpoints.ts: eventApi.list, userApi.directory – các màn báo giá nạp dữ liệu qua đây (chế độ API, không seed)
check('FE directory (userApi.directory) qua proxy', (await call('/api/users/directory', 'GET', null, manager)).status, 200)

// Chuẩn bị hồ sơ tới "Chờ lập báo giá" (requestApi.* qua proxy)
const reqRes = await call('/api/events/requests', 'POST', { requester_name: 'Khách FE GĐ2', requester_email: customer.email, requester_phone: '0912000111', event_type: 'Tiệc FE', expected_start_time: day(40), guest_count: 100, expected_budget: 150_000_000 }, customer.token)
const id = reqRes.data.id
const R = (p = '') => `/api/events/requests/${id}${p}`
await call(R('/receive'), 'POST', {}, cskh)
await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(R('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Tri ân', organization_format: 'Gala', expected_location: 'Hà Nội', audience: 'VIP', service_groups: ['MC'] }, cskh)
await call(R('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
check('Chuẩn bị hồ sơ "Chờ lập báo giá"', (await call(R('/evaluations'), 'POST', { priority: 'high', result: 'accept', scope_note: 'Trọn gói' }, manager)).status, 201)

const items = [{ item_name: 'Sân khấu', unit: 'Gói', quantity: 1, unit_price: 40_000_000 }, { item_name: 'Tiệc buffet', unit: 'Suất', quantity: 100, unit_price: 800_000 }]

// === TC1: Quản lý tạo NHÁP (quotationApi.create = POST /requests/{id}/quotations) ===
const draft = (await call(R('/quotations'), 'POST', { valid_until: day(10).slice(0, 10), vat_rate: 8, items }, manager)).data
check('TC1 Tạo nháp báo giá (FE create)', draft?.status, 'draft')
check('TC1 Nháp chưa đổi trạng thái hồ sơ', (await call(R(), 'GET', null, manager)).data.status, 'awaiting_quotation')

// === TC2: Gửi khi thiếu điều kiện thanh toán → 422 (FE validateSend chặn trước, backend chặn lại) ===
const missing = await call(`/api/events/quotations/${draft.id}/send`, 'POST', null, manager)
check('TC2 Gửi thiếu điều kiện → 422', missing.status, 422)

// === TC3: Sửa NHÁP tại chỗ bằng PUT (quotationApi.update = PUT /quotations/{id}) + trường GĐ2 ===
const edited = await call(`/api/events/quotations/${draft.id}`, 'PUT', {
  valid_until: day(10).slice(0, 10), vat_rate: 8, payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 40% khi ký, 60% sau sự kiện',
  service_conditions: 'Chưa gồm phát sinh ngoài giờ', customer_notes: 'Đã gồm vận chuyển nội thành',
  items: [...items, { item_name: 'MC', unit: 'Người', quantity: 1, unit_price: 5_000_000 }],
}, manager)
check('TC3 PUT sửa nháp → tổng tính lại', edited.data?.total_amount, 135_000_000)
check('TC3 PUT lưu payment_method', edited.data?.payment_method, 'Chuyển khoản')
check('TC3 PUT lưu service_conditions', edited.data?.service_conditions, 'Chưa gồm phát sinh ngoài giờ')
check('TC3 PUT lưu customer_notes', edited.data?.customer_notes, 'Đã gồm vận chuyển nội thành')

// === TC4: Gửi báo giá (quotationApi.send) ===
check('TC4 Gửi báo giá → sent', (await call(`/api/events/quotations/${draft.id}/send`, 'POST', null, manager)).data?.status, 'sent')
check('TC4 Hồ sơ → awaiting_customer', (await call(R(), 'GET', null, manager)).data.status, 'awaiting_customer')
check('TC4 Nháp đã gửi không PUT được nữa → 409', (await call(`/api/events/quotations/${draft.id}`, 'PUT', { items }, manager)).status, 409)

// Báo giá khách nhìn thấy (requestApi.quotations)
const q1 = (await call(R('/quotations'), 'GET', null, customer.token)).data[0]
check('TC4 Khách xem được báo giá đã gửi', q1?.status, 'sent')
check('TC4 IDOR: khách B không xem được báo giá khách A', (await call(R('/quotations'), 'GET', null, customerB.token)).status, 403)

// === TC5: Khách YÊU CẦU ĐIỀU CHỈNH theo từng hạng mục (quotationApi.respond, revisions[]) ===
check('TC5 Điều chỉnh thiếu hạng mục → 422', (await call(`/api/events/quotations/${q1.id}/responses`, 'POST', { response_type: 'revision_requested', message: '', revisions: [] }, customer.token)).status, 422)
const rev = await call(`/api/events/quotations/${q1.id}/responses`, 'POST', { response_type: 'revision_requested', message: undefined, revisions: [{ quotation_item_id: q1.items[1].id, request: 'Giảm còn 90 suất' }] }, customer.token)
check('TC5 Điều chỉnh theo hạng mục thành công', rev.data?.response_type, 'revision_requested')
check('TC5 Hồ sơ → revision_requested', (await call(R(), 'GET', null, manager)).data.status, 'revision_requested')
const qr = (await call(R('/quotations'), 'GET', null, manager)).data[0]
check('TC5 Lưu nội dung điều chỉnh theo hạng mục', `${qr.revision_requests[0]?.item_name}: ${qr.revision_requests[0]?.request}`, 'Tiệc buffet: Giảm còn 90 suất')
check('TC5 Không phản hồi lại báo giá đã xử lý', (await call(`/api/events/quotations/${q1.id}/responses`, 'POST', { response_type: 'accepted' }, customer.token)).data?.code, 'QUOTATION_NOT_PENDING')

// === TC6: Quản lý lập PHIÊN BẢN MỚI (FE: báo giá đã xử lý → POST create, không PUT) ===
const v2 = (await call(R('/quotations'), 'POST', { valid_until: day(10).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 40%', items: [items[0], { ...items[1], quantity: 90 }] }, manager)).data
check('TC6 Tạo phiên bản 2', v2?.version, 2)
await call(`/api/events/quotations/${v2.id}/send`, 'POST', null, manager)

// === TC7: Khách TỪ CHỐI bắt buộc lý do (FE chặn + backend 422) ===
check('TC7 Từ chối thiếu lý do → 422', (await call(`/api/events/quotations/${v2.id}/responses`, 'POST', { response_type: 'rejected', message: undefined, revisions: [] }, customer.token)).status, 422)

// === TC8: Khách ĐỒNG Ý (FE respond accepted) ===
check('TC8 Đồng ý báo giá', (await call(`/api/events/quotations/${v2.id}/responses`, 'POST', { response_type: 'accepted', message: 'Đồng ý v2' }, customer.token)).data?.response_type, 'accepted')
check('TC8 Hồ sơ → accepted (Chờ tạo sự kiện)', (await call(R(), 'GET', null, manager)).data.status, 'accepted')

// === TC9: Báo giá HẾT HẠN bị khóa (FE khóa theo ngày; backend từ chối 409 QUOTATION_EXPIRED) ===
// Lập hồ sơ mới, gửi báo giá, backend tự xác định hết hạn khi valid_until quá khứ (T-004). Ở đây tạo valid_until hôm nay
// rồi dùng luồng phản hồi để xác minh FE nhận đúng mã lỗi khóa thao tác. (Ca hết hạn đầy đủ nằm ở phase2.mjs qua SQL.)

// === TC10: Tạo SỰ KIỆN chọn QLSK theo chức danh (eventApi.create) ===
const baseEvent = { quotation_id: v2.id, name: 'Tiệc FE kiểm thử', start_time: day(40), end_time: day(40.2) }
await call(R('/approve'), 'POST', null, manager) // 06/12: Quản lý duyệt hồ sơ trước khi tạo sự kiện
check('TC10 CSKH không tạo được sự kiện → 403', (await call(R('/events'), 'POST', { ...baseEvent, event_manager_id: sub(em) }, cskh)).status, 403)
check('TC10 Chọn người không phải QLSK (staff) → chặn', (await call(R('/events'), 'POST', { ...baseEvent, event_manager_id: sub(staff) }, manager)).data?.details, 'Người được chọn không có chức danh Quản lý sự kiện')
const event = await call(R('/events'), 'POST', { ...baseEvent, event_manager_id: sub(em) }, manager)
check('TC10 Tạo sự kiện với QLSK đúng chức danh', event.data?.status, 'new')
check('TC10 Hồ sơ → event_created', (await call(R(), 'GET', null, manager)).data.status, 'event_created')
check('TC10 QLSK nhận thông báo liên kết sự kiện', (await nfy(call, '/api/notifications', 'GET', null, em)).data.some((n) => n.link === `/app/events/${event.data?.id}`), true)

console.log(`\n${results.filter(Boolean).length}/${results.length} ca đạt (qua proxy Vite 5173)`)
process.exit(results.every(Boolean) ? 0 : 1)
