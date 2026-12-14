// Giai đoạn 3 – UC-10 Phân công công việc (T-303). Kiểm thử độc lập (Tester), dữ liệu thật, email @evora.test (SMTP off).
// UC: references/usecase-v2.0.txt dòng 565–621. Dùng: node scripts/e2e/staffing.mjs (cần Identity 8081 + Event 8083 đang chạy).
// Phủ: tiền điều kiện kế hoạch đã xác nhận, luật event_staff đang hoạt động (gồm khách ngoài danh bạ + nhân viên bị khoá),
//      phân quyền/IDOR, lưu nháp không thông báo, hoàn tất → staffing_completed_at + thông báo, 409 hoàn tất lại,
//      guard triển khai trước khi hoàn tất, giao lại sau hoàn tất → thông báo ngay, lịch sử.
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
const manager = await login('bao.pham@evora.vn')       // Quản lý (giám sát) – không phải QLSK phụ trách
const staff = await login('mai.bui@evora.vn')          // event_staff seed
const staff2 = await login('huy.hoang@evora.vn')       // event_staff seed

// Tạo người dùng nhân sự qua admin (deterministic)
const mkStaff = async (tag, role) => {
  const d = tag === 'a' ? '1' : tag === 'b' ? '2' : '3' // phân biệt số ĐT/CCCD giữa các nhân sự tạo cùng mili-giây
  const email = `${role}-${tag}-${Date.now().toString(36)}@evora.test`
  const r = await call(`${ID}/users/staff`, 'POST', { full_name: `${role} ${tag}`, email, phone: '09' + String(Date.now()).slice(-7) + d, date_of_birth: '1992-01-01', id_number: '1' + String(Date.now()).slice(-10) + d, address: 'Hà Nội, Việt Nam', role_code: role, password: PASSWORD }, admin)
  if (r.status !== 201) throw new Error(`tạo ${role} lỗi ` + JSON.stringify(r.data))
  return { id: r.data.user.id, email, token: await login(email) }
}
const emA = await mkStaff('a', 'event_manager')   // QLSK phụ trách sự kiện
const emB = await mkStaff('b', 'event_manager')   // QLSK khác (không phụ trách, không phải event_staff)
const locked = await mkStaff('x', 'event_staff')  // event_staff rồi bị khoá
check('Chuẩn bị: khoá 1 nhân viên thực hiện', (await call(`${ID}/users/${locked.id}/status`, 'PUT', { status: 'locked' }, admin)).status, 200)

// Khách hàng mới (ngoài danh bạ nhân sự)
const cemail = `st-${Date.now().toString(36)}@evora.test`
await call(`${ID}/auth/register`, 'POST', { email: cemail, password: 'Khach-tam-123', full_name: 'Khách UC10', phone: '0912000444' })
await call(`${ID}/auth/verify-registration`, 'POST', { email: cemail, otp: devOtp(cemail) })
const customer = await login(cemail, 'Khach-tam-123')

// ---- Dựng 1 sự kiện (QLSK = emA) tới trạng thái new ----
const req = (await call(`${EV}/requests`, 'POST', { requester_name: 'Khách UC10', requester_email: cemail, requester_phone: '0912000444', event_type: 'Gala UC10', expected_start_time: day(45), guest_count: 120, expected_budget: 180_000_000 }, customer)).data
const R = (p = '') => `${EV}/requests/${req.id}${p}`
await call(R('/receive'), 'POST', {}, cskh)
await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(R('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Gala tri ân', organization_format: 'Gala', expected_location: 'Hà Nội', audience: 'KH', service_groups: ['MC'] }, cskh)
await call(R('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
await call(R('/evaluations'), 'POST', { priority: 'high', result: 'accept', scope_note: 'OK' }, manager)
const q = (await call(R('/quotations'), 'POST', { valid_until: day(10).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 50%', items: [{ item_name: 'Gói', unit: 'Gói', quantity: 1, unit_price: 60_000_000 }] }, manager)).data
await call(`${EV}/quotations/${q.id}/send`, 'POST', null, manager)
await call(`${EV}/quotations/${q.id}/responses`, 'POST', { response_type: 'accepted' }, customer)
await call(R('/approve'), 'POST', null, manager) // 06/12: Quản lý duyệt hồ sơ trước khi tạo sự kiện
const event = (await call(R('/events'), 'POST', { quotation_id: q.id, name: 'Gala UC10', event_manager_id: emA.id, start_time: day(45), end_time: day(45.2) }, manager)).data
const E = (p = '') => `${EV}/events/${event.id}${p}`
check('Chuẩn bị: sự kiện đã tạo (status new)', event.status, 'new')

/// "Làm rõ phân công công việc": Team dự án + người phụ trách chính / phối hợp được giao NGAY TRONG KẾ HOẠCH,
// Quản lý xác nhận kế hoạch = phân công có hiệu lực (không còn bước "Hoàn tất phân công" riêng)
const resource = [{ type: 'personnel', name: 'Kỹ thuật', quantity: 4, unit: 'người' }]
const phase = { key: 'p1', name: 'Chuẩn bị', planned_start_at: day(30), planned_end_at: day(40), objective: 'Dàn dựng', note: null }
const [s1, s2] = [sub(staff), sub(staff2)]
const team = [{ user_id: s1, project_role: 'Âm thanh' }, { user_id: s2, project_role: 'Lễ tân' }]
const task = (title, lead, collaborators = []) => ({ id: null, phase_key: 'p1', title, description: null, planned_start_at: day(31), due_date: day(39), priority: 'high', is_customer_visible: true, planned_resources: resource, quotation_item_id: q.items[0].id, lead_id: lead, collaborator_ids: collaborators })
const planBody = (tasks, members = team) => ({ summary: 'Kế hoạch gala', team: members, phases: [phase], tasks })

// ===== Bước 5: thành viên Team dự án phải là Nhân viên thực hiện đang hoạt động =====
check('Team có QLSK khác (không phải event_staff) → 422', (await call(E('/plan'), 'PUT', planBody([], [...team, { user_id: emB.id }]), emA.token)).status, 422)
check('Team có CSKH → 422', (await call(E('/plan'), 'PUT', planBody([], [...team, { user_id: sub(cskh) }]), emA.token)).status, 422)
check('Team có KHÁCH (ngoài danh bạ nhân sự) → 422', (await call(E('/plan'), 'PUT', planBody([], [...team, { user_id: sub(customer) }]), emA.token)).status, 422)
check('Team có nhân viên BỊ KHOÁ → 422', (await call(E('/plan'), 'PUT', planBody([], [...team, { user_id: locked.id }]), emA.token)).status, 422)

// ===== Phân quyền / IDOR =====
check('QLSK khác lập Team / phân công sự kiện không phụ trách → 403', (await call(E('/plan'), 'PUT', planBody([]), emB.token)).status, 403)
check('Nhân viên tự phân công → 403', (await call(E('/plan'), 'PUT', planBody([]), staff)).status, 403)
check('Khách CHỦ sự kiện xem công việc (customer-visible) → 200', (await call(E('/tasks'), 'GET', null, customer)).status, 200)

// ===== Bước 10: phân công nháp trong kế hoạch – chưa thông báo =====
const before1 = (await nfy(call, `${NS}/notifications`, 'GET', null, staff)).data.length
const plan = await call(E('/plan'), 'PUT', planBody([task('Âm thanh', s1), task('Đón khách', null)]), emA.token)
check('Lưu nháp Team + phân công → 200', plan.status, 200)
const [t1, t2] = plan.data.tasks.map((t) => t.id)
check('Team dự án lưu vai trò / bộ phận', plan.data.team.map((m) => m.project_role).sort().join(','), 'Lễ tân,Âm thanh')
check('Việc 1: người phụ trách chính = nhân viên 1', plan.data.tasks.find((t) => t.id === t1)?.lead_id, s1)
check('Lưu nháp: chưa thông báo nhân viên 1', (await nfy(call, `${NS}/notifications`, 'GET', null, staff)).data.length, before1)
check('Giao lẻ ngoài kế hoạch khi đang lập → 422 (giao trong kế hoạch)', (await call(`${EV}/tasks/${t1}/assignees`, 'POST', { user_id: s1 }, emA.token)).status, 422)

// ===== Bước 14: còn việc chưa có người phụ trách chính → 422 kèm tên =====
const incomplete = await call(E('/plan/submit'), 'POST', null, emA.token)
check('Gửi kế hoạch khi còn việc chưa giao → 422', incomplete.status, 422)
check('…kèm tên công việc chưa có người phụ trách', JSON.stringify(incomplete.data).includes('Đón khách') && JSON.stringify(incomplete.data).includes('người chịu trách nhiệm chính'), true)

// Giao đủ: việc 2 – nhân viên 2 phụ trách, nhân viên 1 phối hợp
const tasksFull = () => [{ ...task('Âm thanh', s1), id: t1 }, { ...task('Đón khách', s2, [s1]), id: t2 }]
const full = await call(E('/plan'), 'PUT', planBody(tasksFull()), emA.token)
const t2view = full.data.tasks.find((t) => t.id === t2)
check('Việc 2: phụ trách = nhân viên 2, phối hợp = nhân viên 1', `${t2view?.lead_id === s2}|${t2view?.assignee_ids.includes(s1)}`, 'true|true')
check('Bỏ nhân viên khỏi Team khi còn được giao việc → 422', (await call(E('/plan'), 'PUT', planBody(tasksFull(), [team[0]]), emA.token)).status, 422)
check('Gửi kế hoạch đủ phân công → 200', (await call(E('/plan/submit'), 'POST', null, emA.token)).status, 200)
check('Hoàn tất phân công riêng khi kế hoạch chờ duyệt → 422', (await call(E('/assignments/complete'), 'POST', null, emA.token)).status, 422)

// ===== Quản lý xác nhận = phân công có hiệu lực =====
check('Quản lý xác nhận kế hoạch → 200', (await call(E('/plan/review'), 'POST', { decision: 'approve' }, manager)).status, 200)
const afterApprove = (await call(E(), 'GET', null, emA.token)).data
check('Sau xác nhận: status=assigned', afterApprove.status, 'assigned')
check('…đã hoàn tất phân công (staffing_completed_at)', !!afterApprove.staffing_completed_at, true)
check('…người hoàn tất = Quản lý xác nhận', afterApprove.staffing_completed_by, sub(manager))
check('Hoàn tất phân công lần nữa → 409', (await call(E('/assignments/complete'), 'POST', null, emA.token)).status, 409)
check('Nhân viên 1 nhận thông báo phân công (2 công việc)', (await nfy(call, `${NS}/notifications`, 'GET', null, staff)).data.some((n) => n.title === 'Bạn được phân công công việc' && (n.body || '').includes('Gala UC10 – 2 công việc')), true)
check('Nhân viên 2 nhận thông báo phân công', (await nfy(call, `${NS}/notifications`, 'GET', null, staff2)).data.some((n) => n.title === 'Bạn được phân công công việc' && (n.body || '').includes('Gala UC10')), true)
check('Mọi công việc ở trạng thái assigned', (await call(E('/tasks'), 'GET', null, emA.token)).data.every((t) => t.status === 'assigned'), true)

// ===== Sau xác nhận: giao lại giữ vai trò =====
const re = await call(`${EV}/tasks/${t1}/reassign`, 'POST', { from_user_id: s1, to_user_id: s2, reason: 'Nhân viên 1 bận lịch khác' }, emA.token)
check('Giao lại người phụ trách chính việc 1 → 200', re.status, 200)
check('…người mới giữ vai trò phụ trách chính', (await call(E('/plan'), 'GET', null, emA.token)).data.tasks.find((t) => t.id === t1)?.lead_id, s2)
check('Giao lại cho người đã thực hiện việc → 422', (await call(`${EV}/tasks/${t2}/reassign`, 'POST', { from_user_id: s2, to_user_id: s1, reason: 'x' }, emA.token)).status, 422)

// ===== Triển khai + lịch sử =====
check('Bắt đầu triển khai → in_progress', (await call(E('/status'), 'PUT', { status: 'in_progress' }, emA.token)).data?.status, 'in_progress')
check('Lịch sử có bước planning → assigned', (await call(E('/history'), 'GET', null, manager)).data.some((h) => h.old_status === 'planning' && h.new_status === 'assigned'), true)

console.log(`\n${results.filter(Boolean).length}/${results.length} ca đạt`)
if (results.some((r) => !r)) process.exit(1)
