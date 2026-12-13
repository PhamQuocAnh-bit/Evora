// Giai đoạn 1 – UC-01..04 theo "Mô tả Use Case v2.0" (dữ liệu thật, không gửi email)
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backendModeNotice, serviceEnvFile } from './guard.mjs'
// T-310: thông báo do Notification Service (8085) phục vụ, đi qua outbox của Event
import { NS, nfy } from './notify.mjs'
// T-704: in chế độ backend (dev/test), đọc .env theo chế độ đó
backendModeNotice()

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const env = Object.fromEntries(readFileSync(join(root, 'Front-end/.env.local'), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
const PASSWORD = env.VITE_DEV_SEED_PASSWORD
const ID = 'http://127.0.0.1:8081'
const EV = 'http://127.0.0.1:8083'
const call = async (url, method = 'GET', body, token) => {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const text = await res.text()
  return { status: res.status, data: text ? JSON.parse(text) : null }
}
const results = []
const check = (name, actual, expected) => {
  const ok = actual === expected
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${typeof actual === 'string' && actual.length > 90 ? actual.slice(0, 90) + '…' : actual}${ok ? '' : ` (mong đợi ${expected})`}`)
}
const login = async (email) => (await call(`${ID}/auth/login`, 'POST', { email, password: PASSWORD })).data.access_token
const sub = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub
const future = (days) => new Date(Date.now() + days * 86_400_000).toISOString()

const manager = await login('bao.pham@evora.vn')
const cskh = await login('ha.tran@evora.vn')
const customer = await login('yen.ly@techvina.vn')
const R = (id, path = '') => `${EV}/requests/${id}${path}`

// ---- UC-01: khách đã đăng nhập gửi yêu cầu; email lấy từ tài khoản (không giả mạo được)
const sent = await call(`${EV}/requests`, 'POST', { requester_name: 'Lý Hải Yến', requester_email: 'gia-mao@evora.test', requester_phone: '0912345678', event_type: 'Hội nghị khách hàng', expected_start_time: future(50), guest_count: 120, expected_budget: 250_000_000 }, customer)
check('UC-01 Gửi yêu cầu → Chờ tiếp nhận', sent.data?.status, 'new')
check('UC-01 Email lấy từ tài khoản', sent.data?.requester_email, 'yen.ly@techvina.vn')
check('UC-01 Thời gian quá khứ bị từ chối', (await call(`${EV}/requests`, 'POST', { requester_name: 'A', requester_email: 'a@evora.test', requester_phone: '0912345678', event_type: 'X', expected_start_time: future(-1) }, customer)).status, 422)
const id = sent.data.id
const notes = await nfy(call, `${NS}/notifications`, 'GET', null, cskh)
check('UC-01 CSKH nhận thông báo yêu cầu mới', notes.data?.some((n) => n.link === `/app/requests/${id}` && !n.read), true)

// ---- UC-02: tiếp nhận; luồng 1a: CSKH tạo hồ sơ từ kênh ngoài
check('UC-02 Tiếp nhận', (await call(R(id, '/receive'), 'POST', {}, cskh)).data?.status, 'received')
const direct = await call(`${EV}/requests`, 'POST', { requester_name: 'Ông Trần Minh', requester_email: 'minh.tran@evora.test', requester_phone: '0987001122', event_type: 'Khai trương', expected_start_time: future(30), guest_count: 80, expected_budget: 90_000_000, source: 'phone' }, cskh)
check('UC-02 1a Tạo hồ sơ từ kênh ngoài → Đã tiếp nhận', direct.data?.status, 'received')
check('UC-02 1a Người tạo là người phụ trách', direct.data?.received_by, sub(cskh))

// ---- UC-03: chuyển đánh giá khi hồ sơ chưa đủ → liệt kê thiếu
const early = await call(R(id, '/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
check('UC-03 Chưa đủ thông tin → 422', early.status, 422)
check('UC-03 Liệt kê nội dung còn thiếu', early.data?.details?.includes('Mục tiêu tổ chức'), true)
check('UC-03 Kênh liên hệ sai', (await call(R(id, '/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'fax', result: 'reached' }, cskh)).status, 422)
check('UC-03 Thời gian liên hệ ở tương lai', (await call(R(id, '/contacts'), 'POST', { contacted_at: future(1), channel: 'phone', result: 'reached' }, cskh)).status, 422)
const miss = await call(R(id, '/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'unreachable', note: 'Không nghe máy' }, cskh)
check('UC-03 2a Ghi nhận "Không liên hệ được"', miss.status, 201)

// Chuyển sang tư vấn/cập nhật hồ sơ
await call(R(id, '/status'), 'PUT', { status: 'consulting' }, cskh)
check('UC-03 Hồ sơ chuyển "Đang cập nhật"', (await call(R(id), 'GET', null, cskh)).data?.status, 'consulting')

const draft = await call(R(id, '/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Tri ân khách hàng thân thiết', organization_format: 'Hội nghị + gala', expected_location: 'Khách sạn 5 sao, Hà Nội', audience: 'Đối tác, khách hàng VIP', service_groups: ['Địa điểm', 'Âm thanh ánh sáng', 'MC', 'Ẩm thực'], program_outline: 'Khai mạc, tri ân, gala', customer_company: 'TechVina' }, cskh)
check('UC-03 Lưu nháp hồ sơ', draft.data?.objective, 'Tri ân khách hàng thân thiết')
check('UC-03 Vẫn thiếu: chưa liên hệ được', (await call(R(id, '/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)).status, 422)
await call(R(id, '/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'zalo', result: 'reached', note: 'Khách xác nhận concept' }, cskh)
const otherCskh = await login('admin@evora.vn')
const submitted = await call(R(id, '/submit-evaluation'), 'POST', { manager_id: sub(manager), note: 'Khách VIP' }, cskh)
check('UC-03 Chuyển Quản lý → thẳng "Chờ lập báo giá" (không qua đánh giá)', submitted.data?.status, 'awaiting_quotation')
check('UC-03 Hồ sơ giao đúng Quản lý', submitted.data?.assigned_manager_id, sub(manager))
check('UC-03 Không sửa hồ sơ khi đã chuyển', (await call(R(id, '/dossier'), 'PATCH', { concept: 'x' }, cskh)).status, 409)
check('UC-03 Quản lý nhận thông báo', (await nfy(call, `${NS}/notifications`, 'GET', null, manager)).data?.some((n) => n.link === `/app/requests/${id}`), true)

// ---- 06/12/2026: Quản lý nhận hồ sơ – lập báo giá, hoặc trả về CSKH / từ chối
check('CSKH không trả hồ sơ được → 403', (await call(R(id, '/return'), 'POST', { note: 'x' }, cskh)).status, 403)
check('Trả về thiếu nội dung → 422', (await call(R(id, '/return'), 'POST', { note: ' ' }, manager)).status, 422)
check('Từ chối thiếu lý do → 422', (await call(R(id, '/reject'), 'POST', {}, manager)).status, 422)
check('Chưa có báo giá khách đồng ý thì chưa duyệt được → 409', (await call(R(id, '/approve'), 'POST', null, manager)).status, 409)
const back = await call(R(id, '/return'), 'POST', { note: 'Xác nhận số khách cuối cùng' }, manager)
check('Quản lý trả hồ sơ về CSKH → "Chờ khách cập nhật"', back.data?.status, 'awaiting_customer_update')
check('CSKH được thông báo cần bổ sung', (await nfy(call, `${NS}/notifications`, 'GET', null, cskh)).data?.some((n) => n.title.includes('bổ sung')), true)
// CSKH cập nhật theo yêu cầu, chuyển lại
await call(R(id, '/dossier'), 'PATCH', { guest_count: 150 }, cskh)
check('UC-03 Chuyển Quản lý lần 2', (await call(R(id, '/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)).data?.status, 'awaiting_quotation')
check('Lịch sử đủ mốc', (await call(R(id, '/history'), 'GET', null, manager)).data?.length >= 6, true)
check('Đánh dấu đã đọc thông báo', (await nfy(call, `${NS}/notifications/read`, 'POST', { ids: [] }, cskh)).status, 204)
check('Không còn thông báo chưa đọc', (await nfy(call, `${NS}/notifications`, 'GET', null, cskh)).data?.every((n) => n.read), true)
void otherCskh

console.log(`\n${results.filter(Boolean).length}/${results.length} bước đạt`)
if (results.some((r) => !r)) process.exit(1)
