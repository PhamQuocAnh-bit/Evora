// Giai đoạn 2 – UC-05 Lập & gửi báo giá, UC-06 Phản hồi báo giá, UC-07 Tạo sự kiện (dữ liệu thật, tự dọn)
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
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
const ID = 'http://127.0.0.1:8081', EV = 'http://127.0.0.1:8083'

const call = async (url, method = 'GET', body, token) => {
  const r = await fetch(url, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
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

const login = async (e, p = PASSWORD) => (await call(`${ID}/auth/login`, 'POST', { email: e, password: p })).data.access_token
const sub = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub
const day = (d) => new Date(Date.now() + d * 864e5).toISOString()

// Đăng ký tài khoản khách hàng mới cho e2e
const createCustomer = async (tag, name) => {
  const email = `e2e-${tag}-${Date.now().toString(36)}@evora.test`
  await call(`${ID}/auth/register`, 'POST', { email, password: 'Khach-tam-123', full_name: name, phone: '0912000111' })
  await call(`${ID}/auth/verify-registration`, 'POST', { email, otp: devOtp(email) })
  const token = await login(email, 'Khach-tam-123')
  return { email, token, id: sub(token) }
}

const [cskh, manager, em, staff] = [
  await login('ha.tran@evora.vn'),
  await login('bao.pham@evora.vn'),
  await login('huong.do@evora.vn'),
  await login('mai.bui@evora.vn')
]

const customer = await createCustomer('main', 'Khách Kiểm Thử GĐ2')
const customerB = await createCustomer('other', 'Khách Hàng Khác')
writeFileSync(join(root, '.build/tmp/e2e-phase2-email.txt'), customer.email)

// ---- Chuẩn bị hồ sơ chính tới "Chờ lập báo giá"
const reqRes = await call(`${EV}/requests`, 'POST', {
  requester_name: 'Khách Kiểm Thử GĐ2',
  requester_email: customer.email,
  requester_phone: '0912000111',
  event_type: 'Tiệc tri ân',
  expected_start_time: day(40),
  guest_count: 100,
  expected_budget: 150_000_000
}, customer.token)
const id = reqRes.data.id
const R = (p = '') => `${EV}/requests/${id}${p}`

await call(R('/receive'), 'POST', {}, cskh)
await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(R('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Tri ân', organization_format: 'Gala', expected_location: 'Hà Nội', audience: 'Khách VIP', service_groups: ['MC', 'Ẩm thực'] }, cskh)
// 06/12/2026: chuyển Quản lý ⇒ thẳng "Chờ lập báo giá" (bỏ bước đánh giá)
check('Chuẩn bị: hồ sơ "Chờ lập báo giá"', (await call(R('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)).data?.status, 'awaiting_quotation')

// ==========================================
// UC-05: Lập và gửi báo giá
// ==========================================
const items = [
  { item_name: 'Sân khấu', unit: 'Gói', quantity: 1, unit_price: 40_000_000 },
  { item_name: 'Tiệc buffet', unit: 'Suất', quantity: 100, unit_price: 800_000 }
]

// 1. Phân quyền: CSKH / Staff không lập được báo giá
check('UC-05 CSKH không lập báo giá', (await call(R('/quotations'), 'POST', { items }, cskh)).status, 403)
check('UC-05 Staff không lập báo giá', (await call(R('/quotations'), 'POST', { items }, staff)).status, 403)

// 2. Kiểm tra dữ liệu: thời hạn quá khứ bị từ chối
check('UC-05 Thời hạn hiệu lực ở quá khứ', (await call(R('/quotations'), 'POST', { valid_until: day(-1).slice(0, 10), items }, manager)).status, 422)

// 3. Quản lý lưu nháp báo giá: tính đúng tổng tiền kèm VAT
const draft = (await call(R('/quotations'), 'POST', { valid_until: day(10).slice(0, 10), vat_rate: 8, items }, manager)).data
check('UC-05 Lưu nháp: tổng = (40tr + 80tr) × 1,08', draft?.total_amount, 129_600_000)
check('UC-05 Lưu nháp không đổi trạng thái hồ sơ', (await call(R(), 'GET', null, manager)).data.status, 'awaiting_quotation')

// 4. Mỗi hồ sơ tối đa 1 bản nháp
check('UC-05 Không tạo bản nháp thứ hai', (await call(R('/quotations'), 'POST', { items }, manager)).status, 422)

// 5. Khách không thấy bản nháp (chống lộ chi phí nội bộ)
check('UC-05 Khách không thấy bản nháp', (await call(R('/quotations'), 'GET', null, customer.token)).data.length, 0)

// 6. IDOR: khách B không xem được danh sách báo giá của hồ sơ khách A
check('UC-05 IDOR: khách B không xem được báo giá của khách A', (await call(R('/quotations'), 'GET', null, customerB.token)).status, 403)

// 7. Gửi khi thiếu điều kiện thanh toán → 422 có details
const missing = await call(`${EV}/quotations/${draft.id}/send`, 'POST', null, manager)
check('UC-05 Gửi khi thiếu điều kiện → liệt kê thiếu', missing.data?.details?.includes('Phương thức thanh toán'), true)

// 8. UC-05 8a: sửa bản nháp, bổ sung điều kiện, tổng tiền tính lại
const edited = await call(`${EV}/quotations/${draft.id}`, 'PUT', {
  valid_until: day(10).slice(0, 10),
  vat_rate: 8,
  payment_method: 'Chuyển khoản',
  payment_schedule: 'Cọc 40% khi ký, 60% sau sự kiện',
  service_conditions: 'Giá chưa gồm phát sinh ngoài giờ',
  items: [...items, { item_name: 'MC', unit: 'Người', quantity: 1, unit_price: 5_000_000 }]
}, manager)
check('UC-05 8a Sửa nháp, tổng tính lại', edited.data?.total_amount, 135_000_000)

// 9. Gửi báo giá thành công
const sent = await call(`${EV}/quotations/${draft.id}/send`, 'POST', null, manager)
check('UC-05 Gửi báo giá → "Chờ xác nhận"', sent.data?.status, 'sent')
check('UC-05 Hồ sơ "Chờ phản hồi báo giá"', (await call(R(), 'GET', null, manager)).data.status, 'awaiting_customer')
check('UC-05 Không sửa được báo giá đã gửi', (await call(`${EV}/quotations/${draft.id}`, 'PUT', { items }, manager)).status, 409)

// 10. Khách nhận thông báo kèm link đến báo giá
check('UC-05 Khách nhận thông báo', (await nfy(call, `${NS}/notifications`, 'GET', null, customer.token)).data.some((n) => n.link === `/khach-hang/bao-gia/${draft.id}`), true)

// ==========================================
// UC-06: Phản hồi báo giá
// ==========================================
const q1 = (await call(R('/quotations'), 'GET', null, customer.token)).data[0]

// 1. IDOR: khách B không phản hồi được báo giá của khách A
check('UC-06 IDOR: khách B không phản hồi được', (await call(`${EV}/quotations/${q1.id}/responses`, 'POST', { response_type: 'accepted' }, customerB.token)).status, 403)

// 2. Yêu cầu điều chỉnh: thiếu danh sách hạng mục → 422
check('UC-06 Yêu cầu điều chỉnh thiếu hạng mục', (await call(`${EV}/quotations/${q1.id}/responses`, 'POST', { response_type: 'revision_requested' }, customer.token)).status, 422)

// 3. UC-06 11a: Yêu cầu điều chỉnh theo từng hạng mục
const rev = await call(`${EV}/quotations/${q1.id}/responses`, 'POST', {
  response_type: 'revision_requested',
  revisions: [{ quotation_item_id: q1.items[1].id, request: 'Giảm còn 90 suất' }]
}, customer.token)
check('UC-06 11a Yêu cầu điều chỉnh thành công', rev.data?.response_type, 'revision_requested')
check('UC-06 Hồ sơ "Chờ điều chỉnh báo giá"', (await call(R(), 'GET', null, manager)).data.status, 'revision_requested')

// 4. Lưu nội dung điều chỉnh theo từng hạng mục vào bảng quotation_revision_items
const qr = (await call(R('/quotations'), 'GET', null, manager)).data[0]
check('UC-06 Lưu nội dung điều chỉnh theo hạng mục', `${qr.revision_requests[0]?.item_name}: ${qr.revision_requests[0]?.request}`, 'Tiệc buffet: Giảm còn 90 suất')

// 5. Quản lý nhận thông báo yêu cầu điều chỉnh
check('UC-06 Quản lý nhận thông báo điều chỉnh', (await nfy(call, `${NS}/notifications`, 'GET', null, manager)).data.some((n) => n.title.includes('điều chỉnh')), true)

// 6. UC-06 7b: Không phản hồi lại báo giá đã xử lý
check('UC-06 7b Phản hồi lại báo giá đã xử lý', (await call(`${EV}/quotations/${q1.id}/responses`, 'POST', { response_type: 'accepted' }, customer.token)).data?.code, 'QUOTATION_NOT_PENDING')

// ==========================================
// UC-06 7a: Báo giá hết hiệu lực không chấp nhận được
// ==========================================
// Tạo hồ sơ và báo giá riêng để kiểm tra ca hết hiệu lực
const reqExp = (await call(`${EV}/requests`, 'POST', {
  requester_name: 'Khách Hết Hạn',
  requester_email: customer.email,
  requester_phone: '0912000111',
  event_type: 'Tiệc hết hạn',
  expected_start_time: day(25),
  guest_count: 50,
  expected_budget: 60_000_000
}, customer.token)).data
const idExp = reqExp.id
const Rexp = (p = '') => `${EV}/requests/${idExp}${p}`
await call(Rexp('/receive'), 'POST', {}, cskh)
await call(Rexp('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(Rexp('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Thử hết hạn', organization_format: 'Tiệc', expected_location: 'Hà Nội', audience: 'Khách', service_groups: ['MC'] }, cskh)
await call(Rexp('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
await call(Rexp('/evaluations'), 'POST', { priority: 'medium', result: 'accept', scope_note: 'Duyệt' }, manager)
const qExp = (await call(Rexp('/quotations'), 'POST', {
  valid_until: day(5).slice(0, 10),
  payment_method: 'Chuyển khoản',
  payment_schedule: 'Cọc 50%',
  items: [{ item_name: 'Gói dịch vụ', unit: 'Gói', quantity: 1, unit_price: 15_000_000 }]
}, manager)).data
await call(`${EV}/quotations/${qExp.id}/send`, 'POST', null, manager)

// Chạy SQL trên database của Event Service (đọc DATABASE_URL trong Event Service/.env, mật khẩu qua PGPASSWORD – không in ra)
const dbUrl = new URL(env(serviceEnvFile('Event Service')).DATABASE_URL)
const sql = (query) => execFileSync('D:\\PostgreSQL\\bin\\psql.exe', [
  '-h', dbUrl.hostname, '-p', dbUrl.port || '5432', '-U', decodeURIComponent(dbUrl.username), '-d', decodeURIComponent(dbUrl.pathname.slice(1)), '-t', '-A', '-c', query
], { env: { ...process.env, PGPASSWORD: decodeURIComponent(dbUrl.password) } }).toString().trim()
const historyCount = (entity, entityId, status) => Number(sql(`SELECT count(*) FROM status_histories WHERE entity_type='${entity}' AND entity_id='${entityId}' AND new_status='${status}' AND actor_id IS NULL`))

// Chỉnh hạn hiệu lực về quá khứ trong database
sql(`UPDATE quotations SET valid_until = CURRENT_DATE - 1 WHERE id = '${qExp.id}'`)

// Khách chấp nhận báo giá đã hết hạn
const expResp = await call(`${EV}/quotations/${qExp.id}/responses`, 'POST', { response_type: 'accepted' }, customer.token)
check('UC-06 7a Báo giá hết hiệu lực bị từ chối (409)', expResp.status, 409)
check('UC-06 7a Mã lỗi QUOTATION_EXPIRED', expResp.data?.code, 'QUOTATION_EXPIRED')
check('UC-06 7a Báo giá chuyển trạng thái expired', (await call(Rexp('/quotations'), 'GET', null, manager)).data.find((q) => q.id === qExp.id)?.status, 'expired')
// T-004: hồ sơ về "Chờ lập báo giá", lịch sử do hệ thống ghi (actor NULL)
check('UC-06 7a Hồ sơ chuyển về awaiting_quotation', (await call(Rexp(), 'GET', null, manager)).data.status, 'awaiting_quotation')
const expHistory = (await call(Rexp('/history'), 'GET', null, manager)).data.find((h) => h.new_status === 'awaiting_quotation')
check('T-004 Lịch sử hồ sơ: actor hệ thống + lý do', `${expHistory?.actor_id}|${expHistory?.note}`, 'null|Báo giá hết hiệu lực')
check('T-004 Khách phản hồi lại vẫn nhận QUOTATION_EXPIRED', (await call(`${EV}/quotations/${qExp.id}/responses`, 'POST', { response_type: 'accepted' }, customer.token)).data?.code, 'QUOTATION_EXPIRED')
check('T-004 Quản lý nhận thông báo hết hiệu lực', (await nfy(call, `${NS}/notifications`, 'GET', null, manager)).data.some((n) => n.link === `/app/quotations/${qExp.id}` && n.title.includes('hết hiệu lực')), true)
check('T-004 CSKH phụ trách nhận thông báo hết hiệu lực', (await nfy(call, `${NS}/notifications`, 'GET', null, cskh)).data.some((n) => n.link === `/app/quotations/${qExp.id}`), true)
const qExpV2 = await call(Rexp('/quotations'), 'POST', {
  valid_until: day(7).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 50%',
  items: [{ item_name: 'Gói dịch vụ', unit: 'Gói', quantity: 1, unit_price: 14_000_000 }]
}, manager)
check('T-004 Quản lý lập được phiên bản mới sau khi hết hạn', `${qExpV2.status}|${qExpV2.data?.version}`, '201|2')
check('T-004 Gửi lại phiên bản mới', (await call(`${EV}/quotations/${qExpV2.data?.id}/send`, 'POST', null, manager)).data?.status, 'sent')

// T-004: khách im lặng – không ai bấm phản hồi; hai lượt quét chạy song song (2 lời gọi đọc báo giá cùng lúc)
const reqSilent = (await call(`${EV}/requests`, 'POST', {
  requester_name: 'Khách Im Lặng', requester_email: customer.email, requester_phone: '0912000111',
  event_type: 'Tiệc im lặng', expected_start_time: day(30), guest_count: 40, expected_budget: 50_000_000
}, customer.token)).data
const Rsil = (p = '') => `${EV}/requests/${reqSilent.id}${p}`
await call(Rsil('/receive'), 'POST', {}, cskh)
await call(Rsil('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(Rsil('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Thử im lặng', organization_format: 'Tiệc', expected_location: 'Hà Nội', audience: 'Khách', service_groups: ['MC'] }, cskh)
await call(Rsil('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
await call(Rsil('/evaluations'), 'POST', { priority: 'medium', result: 'accept', scope_note: 'Duyệt' }, manager)
const qSil = (await call(Rsil('/quotations'), 'POST', {
  valid_until: day(5).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 50%',
  items: [{ item_name: 'Gói im lặng', unit: 'Gói', quantity: 1, unit_price: 10_000_000 }]
}, manager)).data
await call(`${EV}/quotations/${qSil.id}/send`, 'POST', null, manager)
sql(`UPDATE quotations SET valid_until = CURRENT_DATE - 1 WHERE id = '${qSil.id}'`)
await Promise.all([call(Rsil('/quotations'), 'GET', null, manager), call(Rsil('/quotations'), 'GET', null, customer.token)])
check('T-004 Khách im lặng: báo giá tự hết hiệu lực', (await call(Rsil('/quotations'), 'GET', null, manager)).data.find((q) => q.id === qSil.id)?.status, 'expired')
check('T-004 Khách im lặng: hồ sơ về awaiting_quotation', (await call(Rsil(), 'GET', null, manager)).data.status, 'awaiting_quotation')
await call(Rsil('/quotations'), 'GET', null, manager)
check('T-004 Quét song song + quét lại: lịch sử báo giá chỉ 1 dòng', historyCount('quotation', qSil.id, 'expired'), 1)
check('T-004 Quét song song + quét lại: lịch sử hồ sơ chỉ 1 dòng', historyCount('event_request', reqSilent.id, 'awaiting_quotation'), 1)

// ==========================================
// UC-05 v2 & UC-06 Phản hồi Từ chối & Đồng ý
// ==========================================
// Quản lý lập báo giá phiên bản 2 theo yêu cầu điều chỉnh của hồ sơ chính
const v2 = (await call(R('/quotations'), 'POST', {
  valid_until: day(10).slice(0, 10),
  payment_method: 'Chuyển khoản',
  payment_schedule: 'Cọc 40%',
  items: [items[0], { ...items[1], quantity: 90 }]
}, manager)).data
check('UC-05 Phiên bản 2 được tạo', v2?.version, 2)
await call(`${EV}/quotations/${v2.id}/send`, 'POST', null, manager)

// UC-06 11b: Từ chối thiếu lý do → 422
check('UC-06 11b Từ chối thiếu lý do → 422', (await call(`${EV}/quotations/${v2.id}/responses`, 'POST', { response_type: 'rejected' }, customer.token)).status, 422)

// Khách hàng đồng ý báo giá v2
const acceptedResp = await call(`${EV}/quotations/${v2.id}/responses`, 'POST', { response_type: 'accepted', message: 'Đồng ý phương án v2' }, customer.token)
check('UC-06 Đồng ý báo giá', acceptedResp.data?.response_type, 'accepted')
check('UC-06 Hồ sơ "Chờ tạo sự kiện"', (await call(R(), 'GET', null, manager)).data.status, 'accepted')

// Quản lý nhận thông báo khi khách đồng ý
check('UC-06 Quản lý nhận thông báo khách xác nhận', (await nfy(call, `${NS}/notifications`, 'GET', null, manager)).data.some((n) => n.title.includes('xác nhận')), true)

// ==========================================
// UC-07: Tạo sự kiện
// ==========================================
const baseEvent = { quotation_id: v2.id, name: 'Tiệc tri ân kiểm thử GĐ2', start_time: day(40), end_time: day(40.2) }

// 1. Phân quyền: CSKH không tạo được sự kiện
await call(R('/approve'), 'POST', null, manager) // 06/12: Quản lý duyệt hồ sơ trước khi tạo sự kiện
check('UC-07 CSKH không có quyền tạo sự kiện', (await call(R('/events'), 'POST', { ...baseEvent, event_manager_id: sub(em) }, cskh)).status, 403)

// 2. UC-07 10a: Chưa phân công QLSK → 422
check('UC-07 10a Chưa phân công QLSK', (await call(R('/events'), 'POST', baseEvent, manager)).data?.details, 'Vui lòng phân công Quản lý sự kiện trước khi tạo sự kiện')

// 3. Phân công người không phải QLSK (chọn CSKH / nhân viên) → 422
check('UC-07 Phân công người không phải QLSK', (await call(R('/events'), 'POST', { ...baseEvent, event_manager_id: sub(cskh) }, manager)).data?.details, 'Người được chọn không có chức danh Quản lý sự kiện')
check('UC-07 Phân công Staff làm QLSK', (await call(R('/events'), 'POST', { ...baseEvent, event_manager_id: sub(staff) }, manager)).data?.details, 'Người được chọn không có chức danh Quản lý sự kiện')

// 4. Tạo sự kiện hợp lệ: phân công đúng QLSK
const event = await call(R('/events'), 'POST', { ...baseEvent, event_manager_id: sub(em) }, manager)
check('UC-07 Tạo sự kiện → "Chờ lập kế hoạch"', event.data?.status, 'new')
check('UC-07 Hồ sơ "Đã tạo sự kiện"', (await call(R(), 'GET', null, manager)).data.status, 'event_created')

// 5. QLSK nhận thông báo phân công kèm liên kết đến sự kiện
check('UC-07 QLSK nhận thông báo phân công', (await nfy(call, `${NS}/notifications`, 'GET', null, em)).data.some((n) => n.link === `/app/events/${event.data?.id}`), true)

// 6. Không tạo sự kiện lần 2 trên cùng hồ sơ
check('UC-07 Không tạo sự kiện lần 2', (await call(R('/events'), 'POST', { ...baseEvent, event_manager_id: sub(em) }, manager)).status, 409)

// 7. Đồng thời: 2 request tạo sự kiện cùng lúc → đúng 1 thành công
// Chuẩn bị 1 hồ sơ phụ để thử concurrency tạo sự kiện
const reqConc = (await call(`${EV}/requests`, 'POST', {
  requester_name: 'Khách Concurrency',
  requester_email: customer.email,
  requester_phone: '0912000111',
  event_type: 'Tiệc đồng thời',
  expected_start_time: day(50),
  guest_count: 80,
  expected_budget: 100_000_000
}, customer.token)).data
const idConc = reqConc.id
const Rconc = (p = '') => `${EV}/requests/${idConc}${p}`
await call(Rconc('/receive'), 'POST', {}, cskh)
await call(Rconc('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(Rconc('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Test concurrent', organization_format: 'Tiệc', expected_location: 'Hà Nội', audience: 'Khách', service_groups: ['MC'] }, cskh)
await call(Rconc('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
await call(Rconc('/evaluations'), 'POST', { priority: 'medium', result: 'accept', scope_note: 'Duyệt' }, manager)
const qConc = (await call(Rconc('/quotations'), 'POST', {
  valid_until: day(10).slice(0, 10),
  payment_method: 'Chuyển khoản',
  payment_schedule: 'Cọc 50%',
  items: [{ item_name: 'Gói tiệc', unit: 'Gói', quantity: 1, unit_price: 30_000_000 }]
}, manager)).data
await call(`${EV}/quotations/${qConc.id}/send`, 'POST', null, manager)
await call(`${EV}/quotations/${qConc.id}/responses`, 'POST', { response_type: 'accepted' }, customer.token)

await call(Rconc('/approve'), 'POST', null, manager) // 06/12: Quản lý duyệt hồ sơ trước khi tạo sự kiện
const [c1, c2] = await Promise.all([
  call(Rconc('/events'), 'POST', { quotation_id: qConc.id, name: 'Sự kiện song song 1', event_manager_id: sub(em), start_time: day(50), end_time: day(50.2) }, manager),
  call(Rconc('/events'), 'POST', { quotation_id: qConc.id, name: 'Sự kiện song song 2', event_manager_id: sub(em), start_time: day(50), end_time: day(50.2) }, manager)
])
check('UC-07 Đồng thời tạo sự kiện: đúng 1 thành công', [c1.status, c2.status].sort().join(','), '201,409')

console.log(`\n${results.filter(Boolean).length}/${results.length} bước đạt`)
if (results.some((r) => !r)) process.exit(1)
