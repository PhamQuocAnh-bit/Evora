// E2E – Khách hàng góp ý trong công việc đang thực hiện: khi nào góp ý được, ai được báo, ai trả lời, ai đọc được, tệp đính kèm.
// Chạy trên DB test: powershell -File scripts/start-backend.ps1 -Test ; node scripts/e2e/task-comments.mjs
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backendModeNotice, serviceEnvFile } from './guard.mjs'
import { NS, nfy } from './notify.mjs'
backendModeNotice()

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const env = (f) => Object.fromEntries(readFileSync(join(root, f), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"(.*)"$/, '$1')]))
const PASSWORD = env('Front-end/.env.local').VITE_DEV_SEED_PASSWORD
const otpFile = env(serviceEnvFile('Identity Service')).OTP_DEV_FILE
const devOtp = (email) => readFileSync(otpFile, 'utf8').split(/\r?\n/).reverse().find((l) => l.split('\t')[2] === email.toLowerCase())?.split('\t')[3]
const ID = 'http://127.0.0.1:8081', EV = 'http://127.0.0.1:8083', FS = 'http://127.0.0.1:8084'

const call = async (url, method = 'GET', body, token) => {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const t = await r.text(); let d = null; try { d = t ? JSON.parse(t) : null } catch { d = t }; return { status: r.status, data: d }
}
const results = []
const check = (name, actual, expected) => { const ok = String(actual) === String(expected); results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${actual}${ok ? '' : ` (mong đợi ${expected})`}`) }
const login = async (e, p = PASSWORD) => (await call(`${ID}/auth/login`, 'POST', { email: e, password: p })).data.access_token
const sub = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub
const day = (d) => new Date(Date.now() + d * 864e5).toISOString()
const direct = (url) => url.replace(/^\/api\/files/, `${FS}/files`)
const tag = Date.now().toString(36)

const admin = await login('admin@evora.vn')
const cskh = await login('ha.tran@evora.vn')
const manager = await login('bao.pham@evora.vn')
const worker = await login('huy.hoang@evora.vn') // được giao việc
const worker2 = await login('mai.bui@evora.vn') // cùng đội, việc khác
const mkStaff = async (role, n = '') => {
  const email = `${role}${n}-cmt-${tag}@evora.test`
  const r = await call(`${ID}/users/staff`, 'POST', { full_name: `${role} góp ý`, email, phone: '09' + String(Date.now()).slice(-8), date_of_birth: '1992-01-01', id_number: '1' + String(Date.now()).slice(-11), address: 'Hà Nội, Việt Nam', role_code: role, password: PASSWORD }, admin)
  if (r.status !== 201) throw new Error(`tạo ${role} lỗi ` + JSON.stringify(r.data))
  return login(email)
}
const mkCustomer = async (name) => {
  const email = `${name}-${tag}@evora.test`
  await call(`${ID}/auth/register`, 'POST', { email, password: 'Khach-tam-123', full_name: 'Khách góp ý', phone: '0912000888' })
  await call(`${ID}/auth/verify-registration`, 'POST', { email, otp: devOtp(email) })
  return { email, token: await login(email, 'Khach-tam-123') }
}
const owner = await mkStaff('event_manager')
const owner2 = await mkStaff('event_manager', '2')
const { email: cemail, token: customer } = await mkCustomer('cmt')
const { token: other } = await mkCustomer('cmt2')

const req = (await call(`${EV}/requests`, 'POST', { requester_name: 'Khách góp ý', requester_email: cemail, requester_phone: '0912000888', event_type: 'Tiệc góp ý', expected_start_time: day(40), guest_count: 80, expected_budget: 90_000_000 }, customer)).data
const R = (p = '') => `${EV}/requests/${req.id}${p}`
await call(R('/receive'), 'POST', {}, cskh)
await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(R('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Tiệc', organization_format: 'Tiệc', expected_location: 'Hà Nội', audience: 'KH', service_groups: ['MC'] }, cskh)
await call(R('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
await call(R('/evaluations'), 'POST', { priority: 'high', result: 'accept', scope_note: 'OK' }, manager)
const q = (await call(R('/quotations'), 'POST', { valid_until: day(10).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 50%', items: [{ item_name: 'Gói', unit: 'Gói', quantity: 1, unit_price: 50_000_000 }] }, manager)).data
await call(`${EV}/quotations/${q.id}/send`, 'POST', null, manager)
await call(`${EV}/quotations/${q.id}/responses`, 'POST', { response_type: 'accepted' }, customer)
await call(R('/approve'), 'POST', null, manager)
const event = (await call(R('/events'), 'POST', { quotation_id: q.id, name: 'Tiệc góp ý', event_manager_id: sub(owner), start_time: day(40), end_time: day(40.2) }, manager)).data
const E = (p = '') => `${EV}/events/${event.id}${p}`
const task = (title, who, visible) => ({ id: null, phase_key: 'p1', title, description: 'Mô tả', planned_start_at: day(2), due_date: day(30), priority: 'high', is_customer_visible: visible, requires_evidence: false, lead_id: sub(who), planned_resources: [{ type: 'personnel', name: 'Kỹ thuật', quantity: 2, unit: 'người' }] })
const plan = await call(E('/plan'), 'PUT', { summary: 'KH', team: [{ user_id: sub(worker) }, { user_id: sub(worker2) }], phases: [{ key: 'p1', name: 'Chuẩn bị', planned_start_at: day(1), planned_end_at: day(39), objective: 'Dàn dựng', note: null }], tasks: [{ ...task('Dựng sân khấu', worker, true), quotation_item_id: q.items[0].id }, task('Việc nội bộ', worker2, false), task('In thiệp', worker2, true)] }, owner)
const [stage, internal, invite] = ['Dựng sân khấu', 'Việc nội bộ', 'In thiệp'].map((title) => plan.data.tasks.find((t) => t.title === title).id)
await call(E('/plan/submit'), 'POST', null, owner)
await call(E('/plan/review'), 'POST', { decision: 'approve' }, manager)
check('Chuẩn bị: sự kiện in_progress', (await call(E('/status'), 'PUT', { status: 'in_progress' }, owner)).data?.status, 'in_progress')

const T = (id, p = '') => `${EV}/tasks/${id}${p}`
const thread = (token, id = stage) => call(T(id, '/comments'), 'GET', null, token)
const say = (token, content, file_ids = [], id = stage) => call(T(id, '/comments'), 'POST', { content, file_ids }, token)
/** Thông báo có nội dung chứa `text` trong hộp của người này */
const bell = async (token, text) => ((await nfy(call, `${NS}/notifications`, 'GET', null, token)).data ?? []).find((n) => (n.body ?? '').includes(text))
const ownerLink = `/app/events/${event.id}?tab=tasks&task=${stage}`
const customerLink = `/khach-hang/su-kien/${event.id}?task=${stage}`

// ---- 1. Công việc chưa bắt đầu: xem được, chưa góp ý được
const before = await thread(customer)
check('Chưa bắt đầu: khách mở được, chưa gửi được, có lý do', `${before.status} ${before.data?.can_post} ${before.data?.closed_reason?.includes('chưa bắt đầu')}`, '200 false true')
check('…gửi → 409', (await say(customer, 'x')).status, 409)
await call(T(stage, '/start'), 'POST', {}, worker)
await call(T(internal, '/start'), 'POST', {}, worker2)

// ---- 2. Đang thực hiện: khách góp ý, QLSK + người được giao được báo
const m1 = await say(customer, `  Phông nền tông xanh ${tag}  `)
check('Khách góp ý → 201, vai trò customer, đã bỏ khoảng trắng', `${m1.status} ${m1.data?.sender_role} ${m1.data?.content === `Phông nền tông xanh ${tag}`}`, '201 customer true')
check('…Quản lý sự kiện được báo, mở đúng công việc', (await bell(owner, `tông xanh ${tag}`))?.link, ownerLink)
check('…người được giao được báo, mở đúng công việc', (await bell(worker, `tông xanh ${tag}`))?.link, `/app/my-tasks?task=${stage}`)
check('…nhân viên việc khác, CSKH, Quản lý không bị báo', `${!!(await bell(worker2, `tông xanh ${tag}`))} ${!!(await bell(cskh, `tông xanh ${tag}`))} ${!!(await bell(manager, `tông xanh ${tag}`))}`, 'false false false')
const read = await thread(worker)
check('Người được giao đọc được, không trả lời được', `${read.status} ${read.data?.comments?.length} ${read.data?.can_post}`, '200 1 false')
check('…gửi → 409', (await say(worker, 'x')).status, 409)

// ---- 3. Trả lời
const m2 = await say(owner, `Sẽ đổi sang xanh ${tag}`)
check('Quản lý sự kiện trả lời → vai trò event_manager', `${m2.status} ${m2.data?.sender_role}`, '201 event_manager')
check('…khách được báo, mở đúng hạng mục', (await bell(customer, `đổi sang xanh ${tag}`))?.link, customerLink)
check('…không tự báo cho chính mình', !!(await bell(owner, `đổi sang xanh ${tag}`)), false)
check('Quản lý trả lời thay → vai trò manager', (await say(manager, `Xong trước thứ Sáu ${tag}`)).data?.sender_role, 'manager')
check('…khách và Quản lý sự kiện cùng được báo', `${(await bell(customer, `thứ Sáu ${tag}`))?.link === customerLink} ${(await bell(owner, `thứ Sáu ${tag}`))?.link === ownerLink}`, 'true true')

// ---- 4. Quyền
check('Khách khác xem → 404', (await thread(other)).status, 404)
check('Khách khác gửi → 404', (await say(other, 'x')).status, 404)
check('CSKH xem → 404', (await thread(cskh)).status, 404)
check('Nhân viên cùng đội, không làm việc này → 404', (await thread(worker2)).status, 404)
check('QLSK của sự kiện khác → 404', (await thread(owner2)).status, 404)
check('Chưa đăng nhập → 401', (await thread()).status, 401)
check('Công việc không tồn tại → 404', (await thread(manager, '00000000-0000-4000-8000-000000000000')).status, 404)
check('Việc không chia sẻ: khách xem → 404', (await thread(customer, internal)).status, 404)
check('Việc không chia sẻ: QLSK không nhắn khách được', (await say(owner, 'x', [], internal)).status, 409)
check('Góp ý rỗng → 422', (await say(customer, '   ')).status, 422)
check('Quá 2000 ký tự → 422', (await say(customer, 'a'.repeat(2001))).status, 422)
check('Đường dẫn trao đổi chung cũ không còn → 404', (await call(R('/messages'), 'GET', null, customer)).status, 404)

// ---- 5. Tệp đính kèm
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const upload = async (token, name, id = stage) => {
  const intent = await call(`${FS}/files/upload-intents`, 'POST', { file_name: name, size_bytes: PNG.length, entity_type: 'task_comment', entity_id: id, document_type: 'other' }, token)
  if (intent.status !== 201) return { status: intent.status }
  await fetch(direct(intent.data.upload_url), { method: 'PUT', headers: { 'content-type': 'image/png' }, body: PNG })
  const done = await call(`${FS}/files/${intent.data.file_id}/complete`, 'POST', null, token)
  return { status: done.status, id: intent.data.file_id }
}
const canOpen = async (token, id) => (await call(`${FS}/files/${id}/download-url`, 'GET', null, token)).status
const pic = await upload(customer, 'mau-san-khau.png')
check('Khách tải ảnh mẫu lên', pic.status, 200)
const m4 = await say(customer, '', [pic.id])
check('Gửi chỉ có tệp → 201', `${m4.status} ${m4.data?.file_ids?.length}`, '201 1')
check('…chuông ghi "Đã gửi 1 tệp đính kèm"', (await bell(owner, 'Đã gửi 1 tệp'))?.link, ownerLink)
check('QLSK và người được giao mở được ảnh', `${await canOpen(owner, pic.id)} ${await canOpen(worker, pic.id)}`, '200 200')
check('Khách khác, CSKH, nhân viên khác mở ảnh → 403', `${await canOpen(other, pic.id)} ${await canOpen(cskh, pic.id)} ${await canOpen(worker2, pic.id)}`, '403 403 403')
check('Người được giao không tải tệp vào góp ý được → 403', (await upload(worker, 'x.png')).status, 403)
check('Khách khác tải tệp lên → 403', (await upload(other, 'x.png')).status, 403)
const draft = await upload(owner, 'phoi-canh.png')
await say(owner, 'Bạn xem phối cảnh', [draft.id])
check('Khách mở được tệp QLSK gửi', await canOpen(customer, draft.id), 200)
check('Không xóa được tệp đã gửi → 403', (await call(`${FS}/files/${pic.id}`, 'DELETE', null, customer)).status, 403)
await call(T(invite, '/start'), 'POST', {}, worker2)
const stray = await upload(customer, 'viec-khac.png', invite)
check('Gắn tệp của công việc khác → 422', (await say(customer, 'x', [stray.id])).status, 422)

// ---- 6. Số góp ý trên danh sách, thứ tự
const all = (await thread(customer)).data.comments
check('Thứ tự theo thời gian, đủ các vai trò', `${all.every((m, i) => !i || m.created_at >= all[i - 1].created_at)} ${[...new Set(all.map((m) => m.sender_role))].sort().join()}`, 'true customer,event_manager,manager')
const listed = (await call(E('/tasks'), 'GET', null, customer)).data
check('Danh sách của khách có số góp ý, không có việc nội bộ', `${listed.find((t) => t.id === stage)?.comment_count === all.length} ${listed.some((t) => t.id === internal)}`, 'true false')

// ---- 7. Chờ xác nhận: vẫn góp ý được; xong: chỉ xem lại
await call(T(stage, '/submit-completion'), 'POST', { result: 'Đã dựng xong' }, worker)
check('Chờ xác nhận hoàn thành: khách vẫn góp ý được', (await say(customer, `Góc trái hơi tối ${tag}`)).status, 201)
check('QLSK xác nhận → done', (await call(T(stage, '/review'), 'POST', { decision: 'approve', note: 'Tốt' }, owner)).data?.status, 'done')
const done = await thread(customer)
check('Đã xong: khách xem lại đủ, không gửi được', `${done.data?.comments?.length === all.length + 1} ${done.data?.can_post} ${done.data?.closed_reason?.includes('đã hoàn thành')}`, 'true false true')
check('…khách gửi → 409, QLSK gửi → 409', `${(await say(customer, 'x')).status} ${(await say(owner, 'x')).status}`, '409 409')
check('…tải tệp lên → 403, tệp cũ vẫn mở được', `${(await upload(customer, 'x.png')).status} ${await canOpen(customer, pic.id)}`, '403 200')

// ---- 8. Sự kiện tạm dừng / hủy: công việc đang làm cũng không nhận góp ý
check('Việc khác đang làm: khách góp ý được', (await thread(customer, invite)).data?.can_post, true)
await call(E('/status'), 'PUT', { status: 'paused', note: 'Chờ hợp đồng địa điểm' }, manager)
check('Tạm dừng: không gửi được', (await say(customer, 'x', [], invite)).status, 409)
check('Hủy sự kiện', (await call(E('/status'), 'PUT', { status: 'cancelled', note: 'Khách hoãn vô thời hạn' }, manager)).status, 200)
check('Sự kiện hủy: xem lại được, không gửi được', `${(await thread(customer)).status} ${(await say(customer, 'x', [], invite)).status}`, '200 409')

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} ca đạt`)
process.exit(passed === results.length ? 0 : 1)
