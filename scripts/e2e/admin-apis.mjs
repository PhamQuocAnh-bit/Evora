// E2E – API quản trị: danh mục (loại sự kiện, dịch vụ, trạng thái), hồ sơ khách hàng, nhật ký thao tác,
// và yêu cầu CSKH tạo thay cho khách đã có tài khoản (khách phải thấy hồ sơ lẫn sự kiện của mình – FR-21).
// Chạy trên DB test: powershell -File scripts/start-backend.ps1 -Test ; node scripts/e2e/admin-apis.mjs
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
const check = (name, actual, expected) => { const ok = String(actual) === String(expected); results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${actual}${ok ? '' : ` (mong đợi ${expected})`}`) }
const login = async (e, p = PASSWORD) => (await call(`${ID}/auth/login`, 'POST', { email: e, password: p })).data.access_token
const sub = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub
const day = (d) => new Date(Date.now() + d * 864e5).toISOString()
const tag = Date.now().toString(36)

const admin = await login('admin@evora.vn')
const cskh = await login('ha.tran@evora.vn')
const manager = await login('bao.pham@evora.vn')
const em = await login('huong.do@evora.vn')
const staff = await login('mai.bui@evora.vn')

// ---- Danh mục
const C = `${EV}/catalogs`
const list = async (token, all = '') => (await call(C + all, 'GET', null, token)).data ?? []
check('Danh mục cần đăng nhập → 401', (await call(C)).status, 401)
const base = await list(staff)
check('Nhân viên đọc được cả 3 loại danh mục', ['event_type', 'service', 'status'].every((k) => base.some((c) => c.kind === k)), true)
check('CSKH không thêm được danh mục → 403', (await call(C, 'POST', { kind: 'event_type', name: 'Thử' }, cskh)).status, 403)
const added = await call(C, 'POST', { kind: 'event_type', name: `Lễ động thổ ${tag}`, sort_order: 500 }, admin)
check('Admin thêm loại sự kiện → 201', added.status, 201)
check('Trùng tên → 409', (await call(C, 'POST', { kind: 'event_type', name: `lễ động thổ ${tag}` }, admin)).status, 409)
check('Tên trống → 422', (await call(C, 'POST', { kind: 'service', name: ' ' }, admin)).status, 422)
check('Không thêm trạng thái mới → 422', (await call(C, 'POST', { kind: 'status', name: 'Thử', tone: 'red' }, admin)).status, 422)
const hidden = await call(`${C}/${added.data.id}`, 'PUT', { name: `Lễ động thổ ${tag}`, sort_order: 500, is_active: false }, admin)
check('Ẩn loại sự kiện → 200', `${hidden.status}|${hidden.data?.is_active}`, '200|false')
check('Người dùng không thấy mục đang ẩn (kể cả ?all=true)', (await list(cskh, '?all=true')).some((c) => c.id === added.data.id), false)
check('Admin vẫn thấy mục đang ẩn', (await list(admin, '?all=true')).some((c) => c.id === added.data.id), true)
check('Xóa mục chưa dùng → 204', (await call(`${C}/${added.data.id}`, 'DELETE', null, admin)).status, 204)
const used = base.find((c) => c.name === 'Hội nghị - Hội thảo')
check('Xóa loại sự kiện đang dùng trong gói → 422', (await call(`${C}/${used.id}`, 'DELETE', null, admin)).status, 422)
const st = base.find((c) => c.kind === 'status' && c.group_code === 'task' && c.code === 'DONE')
check('Trạng thái không xóa được → 422', (await call(`${C}/${st.id}`, 'DELETE', null, admin)).status, 422)
const renamed = await call(`${C}/${st.id}`, 'PUT', { name: 'Đã xong', tone: 'teal', sort_order: st.sort_order }, admin)
check('Đổi tên và màu trạng thái, giữ nguyên mã', `${renamed.status}|${renamed.data?.name}|${renamed.data?.tone}|${renamed.data?.code}`, '200|Đã xong|teal|DONE')
check('Màu lạ → 422', (await call(`${C}/${st.id}`, 'PUT', { name: 'Đã xong', tone: 'pink' }, admin)).status, 422)
await call(`${C}/${st.id}`, 'PUT', { name: st.name, tone: st.tone, sort_order: st.sort_order }, admin)

// ---- Hồ sơ khách hàng
const email = `kh-${tag}@evora.test`
const input = { email, full_name: 'Khách CSKH tạo', phone: '0912 000 888', customer_type: 'company', company_name: `Công ty ${tag}`, address: 'Cầu Giấy, Hà Nội', note: 'Gọi buổi sáng' }
check('Nhân viên sự kiện không tạo được khách → 403', (await call(`${ID}/customers`, 'POST', input, staff)).status, 403)
check('Doanh nghiệp thiếu tên công ty → 422', (await call(`${ID}/customers`, 'POST', { ...input, company_name: '' }, cskh)).status, 422)
const created = await call(`${ID}/customers`, 'POST', input, cskh)
check('CSKH tạo khách hàng doanh nghiệp → 201', `${created.status}|${created.data?.customer_type}|${created.data?.company_name}`, `201|company|Công ty ${tag}`)
check('Không trả mật khẩu ra ngoài', JSON.stringify(created.data).includes('password_hash'), false)
check('Email đã có → 409', (await call(`${ID}/customers`, 'POST', input, cskh)).status, 409)
const cid = created.data.id
check('Tìm khách theo tên công ty', ((await call(`${ID}/customers?q=${encodeURIComponent(`Công ty ${tag}`)}&limit=5&offset=0`, 'GET', null, cskh)).data?.items ?? []).map((c) => c.id).join(), cid)
const updated = await call(`${ID}/customers/${cid}`, 'PUT', { full_name: 'Khách đã sửa', phone: '0912000889', customer_type: 'individual', address: 'Hà Nội' }, cskh)
check('Sửa thành cá nhân → bỏ tên công ty', `${updated.status}|${updated.data?.full_name}|${updated.data?.customer_type}|${updated.data?.company_name}`, '200|Khách đã sửa|individual|null')
check('Không sửa được tài khoản nhân viên qua API khách → 404', (await call(`${ID}/customers/${sub(staff)}`, 'PUT', { full_name: 'Sai', phone: '0912000889', customer_type: 'individual' }, cskh)).status, 404)
await call(`${ID}/auth/forgot-password`, 'POST', { email })
check('Khách tự đặt mật khẩu bằng mã → 204', (await call(`${ID}/auth/reset-password`, 'POST', { email, otp: devOtp(email), new_password: 'Khach-tam-123' })).status, 204)
const customer = await login(email, 'Khach-tam-123')
check('Khách đăng nhập được, không đọc được danh sách khách → 403', (await call(`${ID}/customers?limit=5&offset=0`, 'GET', null, customer)).status, 403)

// ---- CSKH tạo yêu cầu thay khách → khách thấy hồ sơ và sự kiện
const req = (await call(`${EV}/requests`, 'POST', { customer_id: cid, requester_name: 'Khách đã sửa', requester_email: email, requester_phone: '0912000889', event_type: 'Hội nghị - Hội thảo', expected_start_time: day(45), expected_location: 'Hà Nội', guest_count: 50, expected_budget: 80_000_000, source: 'phone' }, cskh)).data
const R = (p = '') => `${EV}/requests/${req.id}${p}`
check('Khách thấy yêu cầu CSKH tạo thay', ((await call(`${EV}/requests?limit=100&offset=0`, 'GET', null, customer)).data ?? []).some((r) => r.id === req.id), true)
await call(R('/receive'), 'POST', {}, cskh)
await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(R('/dossier'), 'PATCH', { request_scope: 'full', support_areas: ['concept_plan'], objective: 'Hội thảo', organization_format: 'Hội thảo', expected_location: 'Hà Nội', audience: 'Khách hàng', service_groups: ['MC'] }, cskh)
const pkg = ((await call(`${EV}/packages`, 'GET', null, cskh)).data ?? []).find((p) => p.code === 'HN-50')
await call(R('/package'), 'PUT', { package_id: pkg.id }, cskh)
await call(R('/package/accept'), 'POST', { manager_id: sub(manager) }, cskh)
check('Quản lý duyệt hồ sơ', (await call(R('/approve'), 'POST', null, manager)).data?.status, 'approved')
const q = ((await call(R('/quotations'), 'GET', null, manager)).data ?? [])[0]
const event = await call(R('/events'), 'POST', { quotation_id: q?.id, name: `Hội thảo ${tag}`, event_manager_id: sub(em), start_time: day(45), end_time: day(45.2) }, manager)
check('Tạo sự kiện → 201', event.status, 201)
check('Khách thấy sự kiện của mình (FR-21)', ((await call(`${EV}/events?limit=100&offset=0`, 'GET', null, customer)).data ?? []).some((e) => e.id === event.data?.id), true)
check('Chưa hoàn thành thì chưa đánh giá được → 409', (await call(`${EV}/events/${event.data?.id}/review`, 'POST', { rating: 5 }, customer)).status, 409)

// ---- Nhật ký thao tác
const audit = async (qs) => (await call(`${ID}/audit?limit=50&offset=0${qs}`, 'GET', null, admin)).data
check('CSKH không xem nhật ký → 403', (await call(`${ID}/audit?limit=5&offset=0`, 'GET', null, cskh)).status, 403)
await call(`${ID}/customers/${cid}/status`, 'PUT', { status: 'locked' }, admin)
await call(`${ID}/customers/${cid}/status`, 'PUT', { status: 'active' }, admin)
const logs = (await audit(`&q=${encodeURIComponent(email)}`)).items ?? []
check('Nhật ký có tạo, sửa, khóa, mở khóa khách', ['customer.created', 'customer.updated', 'user.locked', 'user.activated'].every((a) => logs.some((l) => l.action === a && l.target_id === cid)), true)
check('Nhật ký ghi đúng người tạo', logs.find((l) => l.action === 'customer.created')?.actor_id === sub(cskh), true)
const byGroup = await audit('&action=customer')
check('Lọc theo nhóm khách hàng', byGroup.items.length > 0 && byGroup.items.every((l) => l.action.startsWith('customer.')), true)

console.log(`\n${results.filter(Boolean).length}/${results.length} ca đạt`)
if (results.some((r) => !r)) process.exit(1)
