#!/usr/bin/env node
// T-702 – Dữ liệu demo sạch cho buổi bảo vệ (viết lại 21/11/2026 theo PM chốt Q-T702-1..6). Bản cũ: .task/.scratch/seed-demo.mjs.bak-T702-v1
// CHỈ chạy trên DB DEMO (start-backend.ps1 -Demo) – kiểm .build/run/backend-mode.json + tên DB; DB demo đã có dữ liệu ⇒ từ chối
// (trừ khi có --reset: xóa / tạo lại DB demo rồi bật lại backend demo bằng -NoBuild). Mọi thao tác đi qua API (đúng luật
// nghiệp vụ, outbox, minh chứng File Service); SQL chỉ dùng để lùi created_at theo tháng. Email @evora.test, SMTP tắt.
// Mật khẩu mọi tài khoản demo: DEMO_PASSWORD trong .build/demo-env/demo.env (không in ra, không vào repo).
//
// Kịch bản:
//   A – "Hội nghị khách hàng Sora 2026" đang thực hiện (sau ~10 ngày): báo giá từ mẫu HOI_NGHI, Kanban đủ cột, mốc, ghi chú,
//       yêu cầu thay đổi (1 đang trao đổi, 1 chấp nhận có phát sinh ⇒ hạng mục + đợt phát sinh), dự toán, chi phí duyệt / chờ /
//       từ chối, thanh toán xác nhận / chờ Kế toán / bị từ chối (12b), vấn đề, bản tin.
//   B – "Gala tri ân khách hàng Hòa Phát" đủ điều kiện hoàn tất (đã diễn ra hôm qua, mọi việc xong, còn phải thu) – bấm Hoàn tất khi bảo vệ.
//   C – "Year End Party TechVina 2025" đã hoàn tất tháng trước (event_closures, khách đánh giá 5 sao).
//   D – sự kiện tạm dừng (có lý do), E – sự kiện bị hủy (có lý do) – UC-16.
//   GĐ1–3: 1 hồ sơ chờ tiếp nhận, 1 báo giá chờ khách phản hồi, 1 kế hoạch chờ Quản lý duyệt.
//   Nền 12 tháng: ~20 sự kiện đã hoàn tất qua UC-18 (biên 20–30%), lùi created_at theo tháng.
// Dùng: node scripts/seed-demo.mjs [--reset]
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEMO_DATABASES, DEMO_ENV_DIR, DEMO_OTP_FILE, DEMO_ADMIN_EMAIL, demoDataCounts, demoPassword, prepare } from './demo-db.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const ID = 'http://127.0.0.1:8081', EV = 'http://127.0.0.1:8083', FS = 'http://127.0.0.1:8084', NS = 'http://127.0.0.1:8085'
const RESET = process.argv.includes('--reset')
const MODE_FILE = join(root, '.build', 'run', 'backend-mode.json')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ------------------------------------------------------------------ chốt an toàn (Q-T702-3)
function backendMode() {
  if (!existsSync(MODE_FILE)) return null
  try { return JSON.parse(readFileSync(MODE_FILE, 'utf8').replace(/^\uFEFF/, '')) } catch { return null }
}
function assertDemoBackend() {
  const mode = backendMode()
  if (mode?.mode !== 'demo') { console.error(`✗ DỪNG: backend không ở chế độ DEMO (hiện: ${mode?.mode ?? 'không rõ'}). Bật: powershell -ExecutionPolicy Bypass -File scripts\\start-backend.ps1 -Demo`); process.exit(1) }
  for (const s of mode.services ?? []) {
    if (s.database !== DEMO_DATABASES[s.name] || !String(s.database).includes('demo')) { console.error(`✗ DỪNG: ${s.name} đang trỏ DB "${s.database}" (không phải DB demo)`); process.exit(1) }
  }
  console.log('Backend chế độ DEMO – DB đang dùng:')
  for (const s of mode.services ?? []) console.log(`  · ${s.name.padEnd(22)} ${s.database}  (cổng ${s.port})`)
}
async function waitHealthy() {
  for (let i = 0; i < 60; i++) {
    const ok = await Promise.all([ID, EV, FS, NS].map((u) => fetch(`${u}/health`).then((r) => r.ok, () => false)))
    if (ok.every(Boolean)) return
    await sleep(1000)
  }
  throw new Error('Backend demo chưa sẵn sàng sau 60 s')
}

assertDemoBackend()
const counts = demoDataCounts()
const hasData = Object.values(counts).some((n) => (n ?? 0) > 0)
if (hasData && !RESET) {
  console.error(`✗ DỪNG: DB demo đã có dữ liệu (${Object.entries(counts).map(([s, n]) => `${s}: ${n}`).join(', ')}). Seed lại từ đầu: node scripts/seed-demo.mjs --reset`)
  process.exit(1)
}
if (RESET) {
  console.log('--reset: xóa / tạo lại DB demo, bật lại backend demo (-NoBuild)...')
  prepare({ reset: true })
  const r = spawnSync('powershell', ['-ExecutionPolicy', 'Bypass', '-File', join(root, 'scripts', 'start-backend.ps1'), '-Demo', '-NoBuild'], { stdio: 'inherit' })
  if (r.status !== 0) { console.error('✗ Không bật lại được backend demo'); process.exit(1) }
  assertDemoBackend()
}
await waitHealthy()

const PASSWORD = demoPassword()
const env = (f) => Object.fromEntries(readFileSync(f, 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"(.*)"$/, '$1')]))
const eventDbUrl = new URL(env(join(DEMO_ENV_DIR, 'Event Service', '.env')).DATABASE_URL)
if (!eventDbUrl.pathname.includes('demo')) { console.error('✗ DỪNG: .env demo của Event không trỏ DB demo'); process.exit(1) }
const PSQL = existsSync('D:/PostgreSQL/bin/psql.exe') ? 'D:/PostgreSQL/bin/psql.exe' : 'psql'
const sql = (q) => execFileSync(PSQL, ['-h', eventDbUrl.hostname, '-p', eventDbUrl.port || '5432', '-U', decodeURIComponent(eventDbUrl.username), '-d', decodeURIComponent(eventDbUrl.pathname.slice(1)), '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c', q],
  { env: { ...process.env, PGPASSWORD: decodeURIComponent(eventDbUrl.password), PGCLIENTENCODING: 'UTF8' } }).toString().trim()
const devOtp = (email) => readFileSync(DEMO_OTP_FILE, 'utf8').split(/\r?\n/).reverse().find((l) => l.split('\t')[2] === email.toLowerCase())?.split('\t')[3]

// ------------------------------------------------------------------ HTTP (giãn nhịp < 300 req/phút/IP)
let lastCall = 0
const renewed = new Map() // token gốc → token mới
const emailOf = new Map() // token gốc → email
async function relogin(email) {
  const r = await fetch(`${ID}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) })
  return (await r.json()).access_token
}
async function call(url, method = 'GET', body, token, retry = false) {
  const wait = 230 - (Date.now() - lastCall)
  if (wait > 0) await sleep(wait)
  lastCall = Date.now()
  // Access token chỉ sống 15 phút, seed chạy lâu hơn ⇒ dùng token mới nhất của cùng tài khoản; gặp 401 thì đăng nhập lại 1 lần
  const tok = token && (renewed.get(token) ?? token)
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  if (r.status === 401 && token && emailOf.has(token) && !retry) {
    const fresh = await relogin(emailOf.get(token))
    renewed.set(token, fresh)
    return call(url, method, body, token, true)
  }
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null } catch { data = t }
  return { status: r.status, data }
}
const must = (r, what) => { if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data }
const sub = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub
const day = (d) => new Date(Date.now() + d * 864e5).toISOString()
const vnDate = (d = 0) => new Date(Date.now() + 7 * 3600_000 + d * 864e5).toISOString().slice(0, 10)
const pick = (a, i) => a[i % a.length]
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n% Chung tu demo Evora\n'), Buffer.alloc(2048, 0x20), Buffer.from('\n%%EOF\n')])

async function upload(token, entity_type, entity_id, document_type, file_name) {
  const intent = must(await call(`${FS}/files/upload-intents`, 'POST', { file_name, size_bytes: PDF.length, entity_type, entity_id, document_type }, token), `upload-intent ${file_name}`)
  const put = await fetch(intent.upload_url.replace(/^\/api\/files/, `${FS}/files`), { method: intent.method || 'PUT', headers: { 'content-type': intent.content_type || 'application/pdf' }, body: PDF })
  if (!put.ok) throw new Error(`PUT ${file_name}: ${put.status}`)
  must(await call(`${FS}/files/${intent.file_id}/complete`, 'POST', null, token), `complete ${file_name}`)
  return intent.file_id
}

// ------------------------------------------------------------------ tài khoản (tên dễ nhớ theo vai – Q-T702-6)
const login = async (email) => {
  const token = must(await call(`${ID}/auth/login`, 'POST', { email, password: PASSWORD }), `login ${email}`).access_token
  emailOf.set(token, email)
  return token
}
async function registerCustomer(email, full_name, phone) {
  must(await call(`${ID}/auth/register`, 'POST', { email, password: PASSWORD, full_name, phone }), `register ${email}`)
  await sleep(300)
  must(await call(`${ID}/auth/verify-registration`, 'POST', { email, otp: devOtp(email) }), `verify ${email}`)
  return { email, full_name, phone, token: await login(email) }
}
let seq = 0
async function staff(admin, role, email, full_name) {
  seq++
  must(await call(`${ID}/users/staff`, 'POST', { full_name, email, phone: `0903${String(100000 + seq).slice(-6)}`, date_of_birth: '1990-05-15', id_number: `0010900${String(10000 + seq).slice(-5)}`, address: 'Hà Nội, Việt Nam', role_code: role, password: PASSWORD }, admin), `tạo ${email}`)
  const token = await login(email)
  return { email, full_name, token, id: sub(token) }
}

console.log('\n1) Tài khoản demo...')
await registerCustomer(DEMO_ADMIN_EMAIL, 'Quản trị Evora', '0901000001')
const admin = await login(DEMO_ADMIN_EMAIL)
const quanly = await staff(admin, 'manager', 'quanly@evora.test', 'Phạm Quốc Bảo')
const qlsk = await staff(admin, 'event_manager', 'qlsk@evora.test', 'Nguyễn Thị Lan')
const qlsk2 = await staff(admin, 'event_manager', 'qlsk2@evora.test', 'Trần Văn Minh')
const nhanvien = [
  await staff(admin, 'event_staff', 'nhanvien@evora.test', 'Bùi Thị Mai'),
  await staff(admin, 'event_staff', 'nhanvien2@evora.test', 'Hoàng Đức Huy'),
  await staff(admin, 'event_staff', 'nhanvien3@evora.test', 'Lê Thu Chi'),
  await staff(admin, 'event_staff', 'nhanvien4@evora.test', 'Đỗ Văn Dũng'),
]
const ketoan = await staff(admin, 'accountant', 'ketoan@evora.test', 'Vũ Thị Hạnh')
const cskh = await staff(admin, 'cskh', 'cskh@evora.test', 'Trần Thu Hà')
const COMPANIES = ['Công ty CP Sora Việt Nam', 'Tập đoàn Hòa Phát', 'Công ty TNHH TechVina', 'Công ty CP Sữa Việt Nam', 'Tập đoàn FPT', 'Ngân hàng TMCP Kỹ Thương', 'Tổng công ty Viettel', 'Công ty CP Vàng bạc PNJ', 'Công ty CP Thế Giới Di Động', 'Công ty CP Dược Hậu Giang', 'Công ty CP Hàng không Vietjet', 'Tập đoàn Masan']
const NAMES = ['Lý Hải Yến', 'Trần Quốc Khánh', 'Lê Thị Hồng', 'Phạm Tuấn Vũ', 'Hoàng Thu Trang', 'Vũ Đình Nam', 'Đặng Phương Linh', 'Bùi Mạnh Hùng', 'Ngô Bảo Ngọc', 'Dương Thế Anh', 'Đỗ Khánh Chi', 'Lý Gia Bảo']
const khachhang = await registerCustomer('khachhang@evora.test', 'Lý Hải Yến', '0912000101')
khachhang.company = COMPANIES[0]
const customers = [khachhang]
for (let i = 1; i <= 16; i++) {
  const c = await registerCustomer(`khachhang${String(i).padStart(2, '0')}@evora.test`, pick(NAMES, i), `09120002${String(i).padStart(2, '0')}`)
  c.company = pick(COMPANIES, i)
  customers.push(c)
}
console.log(`  ${8 + customers.length} tài khoản (admin, quanly, qlsk, qlsk2, nhanvien..nhanvien4, ketoan, cskh, khachhang + khachhang01..16)`)

const templates = must(await call(`${EV}/templates`, 'GET', null, quanly.token), 'templates')
const tpl = (code) => templates.find((t) => t.code === code) ?? (() => { throw new Error(`thiếu mẫu ${code}`) })()
const qty = (mode, q, g) => mode === 'per_guest' ? q * g : mode === 'per_10_guests' ? q * Math.ceil(g / 10) : mode === 'per_50_guests' ? q * Math.ceil(g / 50) : q
/** Hạng mục báo giá sinh từ event_templates (số khớp file Excel mẫu) – giống itemsFromTemplate ở FE */
const itemsFrom = (t, guests) => t.items.map((i) => ({ item_name: i.item_name, description: i.description ?? undefined, category: i.category, unit: i.unit, quantity: qty(i.quantity_mode, i.quantity, guests), days: i.days, unit_price: i.unit_price, unit_cost: i.unit_cost, details: i.details, note: i.note ?? undefined }))

// ------------------------------------------------------------------ các bước nghiệp vụ dùng lại
// 06/12/2026: hồ sơ ↔ báo giá ↔ kế hoạch khớp nhau – mỗi mục của mẫu thuộc một phần "Hỗ trợ trọn gói" của hồ sơ;
// báo giá dùng tên phần làm mục, hồ sơ chọn đúng các hạng mục đó ⇒ Phần = Mục báo giá = Giai đoạn, Hạng mục = Công việc
const FULL_PARTS = [
  ['concept_plan', 'Lên ý tưởng và kế hoạch', ['Chương trình', 'Trải nghiệm', 'Truyền thông']],
  ['sourcing_booking', 'Tìm kiếm và đặt chỗ', ['Địa điểm', 'Ẩm thực', 'Tiệc', 'Pháp lý', 'Vận chuyển']],
  ['production', 'Sản xuất và thi công', ['Sân khấu & trang trí', 'Kỹ thuật', 'Ấn phẩm', 'Gian hàng', 'Quà tặng', 'Vật tư']],
  ['staffing', 'Cung cấp nhân sự', ['Nhân sự', 'Biểu diễn']],
  ['onsite_ops', 'Vận hành hiện trường', ['Hậu cần', 'Media', 'Nghi lễ']],
]
const partOfCategory = (c) => FULL_PARTS.find(([, , cats]) => cats.includes(c)) ?? FULL_PARTS[4]
/** Hạng mục báo giá theo hồ sơ: mục = phần của hồ sơ, giữ thứ tự 5 phần */
const dossierItems = (t, guests) => itemsFrom(t, guests)
  .map((i) => ({ ...i, category: partOfCategory(i.category)[1] }))
  .sort((a, b) => FULL_PARTS.findIndex((p) => p[1] === a.category) - FULL_PARTS.findIndex((p) => p[1] === b.category))
const dossierScope = (items) => {
  const used = FULL_PARTS.filter(([, label]) => items.some((i) => i.category === label))
  return {
    request_scope: 'full',
    support_areas: used.map(([key]) => key),
    area_details: Object.fromEntries(used.map(([key, label]) => [key, items.filter((i) => i.category === label).map((i) => i.item_name)])),
    service_groups: items.map((i) => i.item_name),
  }
}

const SCHEDULE = 'Đặt cọc 40% khi ký hợp đồng, 60% sau khi nghiệm thu sự kiện'
async function requestToQuotation({ customer, eventType, code, guests, startDays, location, send = true, accept = true }) {
  const t = tpl(code)
  const req = must(await call(`${EV}/requests`, 'POST', { requester_name: customer.full_name, requester_email: customer.email, requester_phone: customer.phone, event_type: eventType, expected_start_time: day(startDays), expected_location: location, guest_count: guests, expected_budget: 500_000_000 }, customer.token), 'gửi yêu cầu')
  const R = (p = '') => `${EV}/requests/${req.id}${p}`
  must(await call(R('/receive'), 'POST', {}, cskh.token), 'tiếp nhận')
  must(await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh.token), 'liên hệ')
  const qItems = dossierItems(t, guests)
  must(await call(R('/dossier'), 'PATCH', { ...dossierScope(qItems), objective: `Tổ chức ${eventType.toLowerCase()}`, organization_format: 'Trực tiếp – trong nhà (hội trường, khách sạn)', expected_location: location, audience: 'Khách hàng; Đối tác' }, cskh.token), 'hồ sơ')
  // 06/12/2026: chuyển Quản lý ⇒ thẳng "Chờ lập báo giá" (bỏ bước đánh giá)
  must(await call(R('/submit-evaluation'), 'POST', { manager_id: quanly.id }, cskh.token), 'chuyển Quản lý lập báo giá')
  const q = must(await call(R('/quotations'), 'POST', { valid_until: vnDate(20), payment_method: 'Chuyển khoản ngân hàng', payment_schedule: SCHEDULE, vat_rate: 8, template_code: t.code, items: qItems }, quanly.token), 'lập báo giá')
  if (send) must(await call(`${EV}/quotations/${q.id}/send`, 'POST', null, quanly.token), 'gửi báo giá')
  if (send && accept) must(await call(`${EV}/quotations/${q.id}/responses`, 'POST', { response_type: 'accepted', message: 'Đồng ý triển khai' }, customer.token), 'khách chấp nhận')
  return { req, q, R }
}

async function createEvent({ R, q, name, em, startDays, hours = 5, location, guests }) {
  must(await call(R('/approve'), 'POST', null, quanly.token), 'Quản lý duyệt hồ sơ') // 06/12: duyệt hồ sơ trước khi tạo sự kiện
  const ev = must(await call(R('/events'), 'POST', { quotation_id: q.id, name, event_manager_id: em.id, start_time: day(startDays), end_time: day(startDays + hours / 24), location, guest_count: guests }, quanly.token), 'tạo sự kiện')
  const E = (p = '') => `${EV}/events/${ev.id}${p}`
  return { ev, E }
}

const PHASES = (s) => [
  { key: 'p1', name: 'Chuẩn bị', planned_start_at: day(s - 25), planned_end_at: day(s - 2), objective: 'Chốt nội dung, nhà cung cấp, truyền thông', note: null },
  { key: 'p2', name: 'Tổ chức', planned_start_at: day(s - 1), planned_end_at: day(s + 0.3), objective: 'Setup, vận hành chương trình', note: null },
  { key: 'p3', name: 'Hậu sự kiện', planned_start_at: day(s + 1), planned_end_at: day(s + 5), objective: 'Nghiệm thu, báo cáo, quyết toán', note: null },
]
const task = (phase_key, title, start, due, visible = true, priority = 'high') => ({ id: null, phase_key, title, description: null, planned_start_at: day(start), due_date: day(due), priority, is_customer_visible: visible, planned_resources: [{ type: 'personnel', name: 'Nhân sự thực hiện', quantity: 2, unit: 'người' }] })

/** Lập kế hoạch (Team dự án + người phụ trách chính giao ngay trong kế hoạch) → gửi → Quản lý duyệt (= phân công có
 *  hiệu lực, nhân viên được thông báo) → (tùy chọn) bắt đầu triển khai */
async function planAndStaff({ E, em, assign, start = true, approve = true }) {
  // 06/12/2026: giai đoạn = các mục trong chi tiết báo giá, công việc = từng hạng mục (theo gợi ý của máy chủ)
  const sug = must(await call(E('/plan/suggestions'), 'GET', null, em.token), 'gợi ý kế hoạch')
  const phases = sug.phases.map((p, i) => ({ key: `p${i}`, name: p.name, planned_start_at: p.planned_start_at, planned_end_at: p.planned_end_at, objective: p.objective, note: null }))
  const tasks = sug.tasks.map((t) => ({ id: null, phase_key: `p${t.phase_index}`, title: t.title, description: t.description, planned_start_at: t.planned_start_at, due_date: t.due_date, priority: t.priority, is_customer_visible: true, planned_resources: t.planned_resources, deliverable: t.deliverable }))
  const people = tasks.map((_, i) => assign(i) ?? nhanvien[i % nhanvien.length])
  const team = [...new Map(people.map((u) => [u.id, { user_id: u.id, project_role: 'Nhân sự thực hiện' }])).values()]
  const withLead = tasks.map((t, i) => ({ ...t, lead_id: people[i].id }))
  const plan = must(await call(E('/plan'), 'PUT', { summary: 'Kế hoạch theo chi tiết báo giá', team, phases, tasks: withLead }, em.token), 'lập kế hoạch')
  // Lấy id theo tên: thứ tự máy chủ trả về không cố định khi nhiều việc cùng thời hạn
  const ids = tasks.map((t) => plan.tasks.find((x) => x.title === t.title).id)
  must(await call(E('/plan/submit'), 'POST', null, em.token), 'gửi kế hoạch')
  if (!approve) return ids
  must(await call(E('/plan/review'), 'POST', { decision: 'approve' }, quanly.token), 'duyệt kế hoạch')
  if (start) must(await call(E('/status'), 'PUT', { status: 'in_progress' }, em.token), 'bắt đầu triển khai')
  return ids
}

/** UC-11/12: bắt đầu, báo cáo + minh chứng, gửi xác nhận, (tùy chọn) QLSK xác nhận. Trả về minh chứng (cho khoản chi T-401). */
async function workTask(taskId, worker, em, { progress, submit = false, approve = false } = {}) {
  must(await call(`${EV}/tasks/${taskId}/start`, 'POST', {}, worker.token), 'bắt đầu việc')
  if (progress) must(await call(`${EV}/tasks/${taskId}/progress`, 'PUT', { progress_percent: progress, note: 'Đang triển khai theo kế hoạch' }, worker.token), 'cập nhật tiến độ')
  if (!submit) return null
  const { report_id } = must(await call(`${EV}/tasks/${taskId}/reports`, 'POST', { result: 'Đã hoàn thành, kèm biên bản và hóa đơn' }, worker.token), 'báo cáo')
  const evidence = await upload(worker.token, 'task_progress', report_id, 'evidence', 'bien-ban-nghiem-thu.pdf')
  const invoice = await upload(worker.token, 'task_progress', report_id, 'invoice', 'hoa-don-nha-cung-cap.pdf')
  must(await call(`${EV}/tasks/${taskId}/submit-completion`, 'POST', { report_id, result: 'Hoàn thành đúng kế hoạch, kèm biên bản nghiệm thu' }, worker.token), 'gửi xác nhận')
  if (approve) must(await call(`${EV}/tasks/${taskId}/review`, 'POST', { decision: 'approve' }, em.token), 'QLSK xác nhận')
  return { task_id: taskId, evidence_report_id: report_id, evidence_file_id: invoice, evidence_only: evidence }
}

const costBody = (proof, cost_name, amount, extra = {}) => ({ cost_name, amount, paid_at: vnDate(-1), payment_method: 'bank_transfer', payee: 'Nhà cung cấp', evidence_report_id: proof.evidence_report_id, evidence_file_id: proof.evidence_file_id, ...extra })

/** UC-14: lập kế hoạch theo gợi ý từ điều kiện thanh toán (+ đợt phát sinh), trả về các đợt */
async function paymentPlan(E, em, extra = []) {
  const view = must(await call(E('/payments'), 'GET', null, em.token), 'xem thanh toán')
  const base = view.suggestion.length ? view.suggestion : [{ name: 'Thanh toán 100%', amount: view.quotation_total }]
  const lines = base.map((s, i) => ({ name: s.name.slice(0, 150), amount: s.amount, due_date: vnDate(i === 0 ? -3 : 25) }))
  return must(await call(E('/payment-plan'), 'PUT', { installments: [...lines, ...extra] }, em.token), 'kế hoạch thanh toán').installments
}
async function recordPayment(em, inst, amount, { confirm = false, reject = null } = {}) {
  const file = await upload(em.token, 'payment', inst.id, 'payment_proof', 'uy-nhiem-chi.pdf')
  const rec = must(await call(`${EV}/installments/${inst.id}/payments`, 'POST', { amount, paid_at: vnDate(-1), payment_method: 'bank_transfer', note: 'Chuyển khoản theo hợp đồng', evidence_file_id: file, idempotency_key: randomUUID() }, em.token), 'ghi nhận thanh toán')
  if (confirm) must(await call(`${EV}/payments/${rec.id}/confirm`, 'POST', null, ketoan.token), 'Kế toán xác nhận')
  if (reject) must(await call(`${EV}/payments/${rec.id}/reject`, 'POST', reject, ketoan.token), 'Kế toán từ chối')
  return rec
}

const summary = { requests: 0, events: 0, completed: 0, in_progress: 0 }
const backdate = []

// ================================================================== A – sự kiện trình diễn đang thực hiện
console.log('\n2) Sự kiện A – Hội nghị khách hàng Sora 2026 (đang thực hiện)...')
{
  const guests = tpl('HOI_NGHI').base_guests, startDays = 10
  const { R, q } = await requestToQuotation({ customer: khachhang, eventType: 'Hội nghị - Hội thảo', code: 'HOI_NGHI', guests, startDays, location: 'Khách sạn Melia, 44 Lý Thường Kiệt, Hà Nội' })
  const { ev, E } = await createEvent({ R, q, name: 'Hội nghị khách hàng Sora 2026', em: qlsk, startDays, location: 'Khách sạn Melia Hà Nội', guests })
  must(await call(E('/milestones/defaults'), 'POST', null, qlsk.token), 'mốc theo mẫu')
  const s = startDays
  // Ngày tính từ hôm nay (thời hạn luôn sau thời gian bắt đầu); sự kiện diễn ra ngày s
  const tasks = [
    task('p1', 'Chốt địa điểm & ký hợp đồng khách sạn', -20, -12), task('p1', 'Thiết kế key visual & in ấn', -12, -4), task('p1', 'Gửi thư mời & xác nhận khách', -8, 3),
    task('p1', 'Âm thanh – ánh sáng – màn LED', -3, 8), task('p1', 'Thuê MC & phiên dịch', -5, 6), task('p2', 'Setup sân khấu & tổng duyệt', s - 2, s - 0.5),
    task('p2', 'Đón tiếp & check-in khách', s - 0.2, s + 0.2), task('p3', 'Nghiệm thu & báo cáo sau sự kiện', s + 1, s + 4, false),
  ]
  const ids = await planAndStaff({ E, em: qlsk, tasks, startDays, assign: (i) => nhanvien[i % 4] })
  const [t1, t2, t3, t4, t5, t6] = ids
  const p1 = await workTask(t1, nhanvien[0], qlsk, { submit: true, approve: true })
  const p2 = await workTask(t2, nhanvien[1], qlsk, { submit: true, approve: true })
  await workTask(t3, nhanvien[2], qlsk, { submit: true })                         // chờ QLSK xác nhận
  await workTask(t4, nhanvien[3], qlsk, { progress: 60 })                         // đang làm 60%
  await workTask(t5, nhanvien[0], qlsk, { progress: 30 })
  // Việc con (checklist cá nhân) – cột "x/y việc con xong" ở tab Tiến độ công việc
  const todo = async (taskId, who, items) => { for (const [content, done] of items) { const c = must(await call(`${EV}/tasks/${taskId}/checklist`, 'POST', { content }, who.token), 'việc con'); if (done) must(await call(`${EV}/checklist/${c.id}`, 'PATCH', { is_done: true }, who.token), 'tích việc con') } }
  await todo(t1, nhanvien[0], [['Liên hệ nhà cung cấp', true], ['Chốt báo giá nhà cung cấp', true], ['Ký hợp đồng', true]])
  await todo(t3, nhanvien[2], [['Lên danh sách hạng mục', true], ['Kiểm tra mẫu thực tế', true], ['Gửi ảnh nghiệm thu', false]])
  await todo(t4, nhanvien[3], [['Khảo sát hội trường', true], ['Lên sơ đồ bố trí', true], ['Thuê thiết bị', false], ['Chạy thử', false]])
  await todo(t5, nhanvien[0], [['Liên hệ đơn vị thay thế', false], ['Gửi QLSK duyệt', false]])
  must(await call(`${EV}/tasks/${t5}/issues`, 'POST', { content: 'Phiên dịch viên báo bận ngày tổ chức', cause: 'Trùng lịch', support_needed: 'Cần QLSK duyệt đổi đơn vị phiên dịch' }, nhanvien[0].token), 'báo vướng mắc')
  must(await call(`${EV}/tasks/${t4}/notes`, 'POST', { kind: 'change', content: 'Khách đổi màn LED 4x3m thay vì 3x2m' }, nhanvien[3].token), 'ghi chú')
  must(await call(`${EV}/tasks/${t6}/notes`, 'POST', { kind: 'need_confirm', content: 'Cần QLSK chốt giờ tổng duyệt với khách sạn' }, nhanvien[1].token), 'ghi chú')
  const ms = must(await call(E('/milestones'), 'GET', null, qlsk.token), 'mốc')
  if (ms[0]) must(await call(`${EV}/milestones/${ms[0].id}`, 'PATCH', { status: 'achieved', note: 'Đã ký hợp đồng ngày 02/11' }, qlsk.token), 'đạt mốc')
  if (ms[1]) must(await call(`${EV}/milestones/${ms[1].id}`, 'PATCH', { status: 'missed', note: 'Diễn giả xác nhận trễ 2 ngày' }, qlsk.token), 'trễ mốc')
  // Yêu cầu thay đổi: 1 đang trao đổi, 1 chấp nhận có phát sinh
  const cr1 = must(await call(E('/change-requests'), 'POST', { category: 'guest_count', title: 'Tăng thêm 20 khách mời', content: 'Bổ sung 20 khách từ đại lý miền Trung', priority: 'medium' }, khachhang.token), 'yêu cầu thay đổi')
  must(await call(`${EV}/change-requests/${cr1.id}/messages`, 'POST', { content: 'Đã nhận, đang kiểm tra sức chứa hội trường' }, qlsk.token), 'trao đổi')
  const cr2 = must(await call(E('/change-requests'), 'POST', { category: 'technical', title: 'Thêm livestream Facebook', content: 'Livestream toàn bộ phiên khai mạc lên fanpage', priority: 'high' }, khachhang.token), 'yêu cầu thay đổi')
  must(await call(`${EV}/change-requests/${cr2.id}/decision`, 'POST', { status: 'accepted', cost_impact: 12_000_000, schedule_impact: 'Không ảnh hưởng', note: 'Thêm 1 tổ livestream' }, qlsk.token), 'chấp nhận yêu cầu')
  // Dự toán + chi phí (T-401)
  must(await call(E('/cost-estimate/generate'), 'POST', null, qlsk.token), 'sinh dự toán')
  must(await call(`${EV}/change-requests/${cr2.id}/cost-item`, 'POST', null, qlsk.token), 'hạng mục phát sinh')
  must(await call(`${EV}/tasks/${t1}/costs`, 'POST', costBody(p1, 'Đặt cọc khách sạn Melia', 45_000_000, { payee: 'Khách sạn Melia Hà Nội' }), qlsk.token), 'chi phí QLSK')
  must(await call(`${EV}/tasks/${t2}/costs`, 'POST', costBody(p2, 'In backdrop, standee, thư mời', 18_500_000, { payee: 'Công ty In Sao Mai' }), nhanvien[1].token), 'chi phí nhân viên (chờ duyệt)')
  const bad = must(await call(`${EV}/tasks/${t1}/costs`, 'POST', costBody(p1, 'Taxi đi khảo sát', 850_000, { payment_method: 'cash', payee: 'Taxi Mai Linh' }), nhanvien[0].token), 'chi phí nhân viên')
  must(await call(`${EV}/costs/${bad.id}/review`, 'POST', { decision: 'reject', reason: 'Hóa đơn không ghi đúng ngày đi khảo sát' }, qlsk.token), 'từ chối chi phí')
  // Thanh toán (T-402): cọc đã xác nhận, đợt cuối khách gửi chứng từ + chờ Kế toán, đợt phát sinh bị từ chối (12b)
  const insts = await paymentPlan(E, qlsk, [{ name: 'Phát sinh: livestream Facebook', amount: 12_000_000, due_date: vnDate(12), change_request_id: cr2.id }])
  await recordPayment(qlsk, insts[0], insts[0].amount, { confirm: true })
  const custFile = await upload(khachhang.token, 'payment', insts[1].id, 'payment_proof', 'unc-dot-2.pdf')
  must(await call(`${EV}/installments/${insts[1].id}/customer-proof`, 'POST', { file_id: custFile }, khachhang.token), 'khách gửi chứng từ')
  await recordPayment(qlsk, insts[1], 30_000_000)
  await recordPayment(qlsk, insts[2], 12_000_000, { reject: { reason: 'Sao kê chỉ nhận 10.000.000 ₫', received_amount: 10_000_000 } })
  must(await call(`${EV}/installments/${insts[1].id}/notes`, 'POST', { note: 'Khách hẹn chuyển phần còn lại sau nghiệm thu' }, qlsk.token), 'ghi chú trao đổi')
  // Vấn đề / rủi ro (T-403) + bản tin (T-501)
  const iss1 = must(await call(E('/issues'), 'POST', { title: 'Nhà cung cấp LED báo giao trễ 1 ngày', description: 'Xe chở màn LED hỏng', severity: 'high', source: 'supplier', task_id: t4 }, qlsk.token), 'vấn đề')
  must(await call(`${EV}/issues/${iss1.id}/resolutions`, 'POST', { solution: 'Thuê nhà cung cấp dự phòng tại Hà Nội', result: 'resolved', performer: 'Tổ kỹ thuật', handled_at: new Date().toISOString() }, qlsk.token), 'xử lý vấn đề')
  must(await call(E('/issues'), 'POST', { title: 'Dự báo mưa lớn ngày tổ chức', severity: 'medium', source: 'manager' }, qlsk.token), 'vấn đề')
  must(await call(E('/updates'), 'POST', { title: 'Đã chốt địa điểm và key visual', content: 'Hội nghị tổ chức tại Melia Hà Nội. Key visual đã được duyệt, thư mời gửi trước 7 ngày.' }, qlsk.token), 'bản tin')
  must(await call(E('/updates'), 'POST', { title: 'Lịch tổng duyệt', content: 'Tổng duyệt kỹ thuật 15h ngày trước sự kiện, mời đại diện quý công ty tham dự.' }, qlsk.token), 'bản tin')
  summary.requests++; summary.events++; summary.in_progress++
  console.log(`  ✓ ${ev.event_code} – Kanban đủ cột, 2 yêu cầu thay đổi, chi phí duyệt/chờ/từ chối, thanh toán 3 trạng thái`)
}

// ================================================================== B – đủ điều kiện hoàn tất (bấm khi bảo vệ)
console.log('\n3) Sự kiện B – Gala tri ân khách hàng Hòa Phát (đủ điều kiện hoàn tất)...')
{
  const c = customers[2], guests = tpl('GALA').base_guests
  const { R, q } = await requestToQuotation({ customer: c, eventType: 'Gala dinner tri ân', code: 'GALA', guests, startDays: 20, location: 'Trung tâm Hội nghị Quốc gia' })
  const { ev, E } = await createEvent({ R, q, name: 'Gala tri ân khách hàng Hòa Phát', em: qlsk, startDays: 20, location: 'Trung tâm Hội nghị Quốc gia', guests })
  const ids = await planAndStaff({ E, em: qlsk, tasks: [task('p1', 'Concept & kịch bản gala', -5, 15), task('p2', 'Sân khấu, ánh sáng, nghệ sĩ', -5, 19), task('p3', 'Nghiệm thu & quyết toán', -5, 21)], startDays: 20, assign: (i) => nhanvien[i % 4] })
  const proofs = []
  for (let i = 0; i < ids.length; i++) proofs.push(await workTask(ids[i], nhanvien[i % 4], qlsk, { submit: true, approve: true }))
  must(await call(E('/cost-estimate/generate'), 'POST', null, qlsk.token), 'sinh dự toán')
  const est = must(await call(E('/cost-estimate'), 'GET', null, qlsk.token), 'dự toán')
  must(await call(`${EV}/tasks/${ids[1]}/costs`, 'POST', costBody(proofs[1], 'Chi phí sân khấu, ánh sáng, nghệ sĩ', Math.round(est.estimate_total * 0.95)), qlsk.token), 'chi phí')
  const insts = await paymentPlan(E, qlsk)
  await recordPayment(qlsk, insts[0], insts[0].amount, { confirm: true })
  must(await call(E(), 'PATCH', { start_time: day(-1.2), end_time: day(-1) }, qlsk.token), 'đã diễn ra hôm qua')
  summary.requests++; summary.events++; summary.in_progress++
  console.log(`  ✓ ${ev.event_code} – mọi việc xong, đã qua giờ kết thúc, còn cảnh báo "khách còn phải thanh toán"`)
}

/** Sự kiện hoàn tất trọn vẹn (UC-18) – dùng cho C và nền 12 tháng */
async function completedEvent({ customer, eventType, code, name, em, location, costRatio, review = 5, monthsAgo = 0 }) {
  const guests = tpl(code).base_guests
  const { req, R, q } = await requestToQuotation({ customer, eventType, code, guests, startDays: 15, location })
  const { ev, E } = await createEvent({ R, q, name, em, startDays: 15, location, guests })
  const ids = await planAndStaff({ E, em, tasks: [task('p1', 'Chuẩn bị & hậu cần', -5, 12), task('p2', 'Vận hành chương trình', -5, 15)], startDays: 15, assign: (i) => nhanvien[(i + seq) % 4] })
  const proofs = []
  for (let i = 0; i < ids.length; i++) proofs.push(await workTask(ids[i], nhanvien[(i + seq) % 4], em, { submit: true, approve: true }))
  must(await call(E('/cost-estimate/generate'), 'POST', null, em.token), 'sinh dự toán')
  const est = must(await call(E('/cost-estimate'), 'GET', null, em.token), 'dự toán')
  const total = Math.round(est.estimate_total * costRatio)
  must(await call(`${EV}/tasks/${ids[0]}/costs`, 'POST', costBody(proofs[0], 'Địa điểm, hậu cần, ẩm thực', Math.round(total * 0.7)), em.token), 'chi phí')
  must(await call(`${EV}/tasks/${ids[1]}/costs`, 'POST', costBody(proofs[1], 'Âm thanh, sân khấu, nhân sự', total - Math.round(total * 0.7)), em.token), 'chi phí')
  const insts = await paymentPlan(E, em)
  for (const inst of insts) await recordPayment(em, inst, inst.amount, { confirm: true })
  must(await call(E(), 'PATCH', { start_time: day(-2), end_time: day(-1.8) }, em.token), 'dời giờ tổ chức')
  must(await call(E('/complete'), 'POST', { note: 'Sự kiện diễn ra thành công, khách hài lòng', acknowledge_warnings: true }, em.token), 'hoàn tất sự kiện')
  if (review) must(await call(E('/review'), 'POST', { rating: review, comment: 'Đội ngũ chuyên nghiệp, chương trình đúng kịch bản' }, customer.token), 'khách đánh giá')
  summary.requests++; summary.events++; summary.completed++
  backdate.push({ req: req.id, quotation: q.id, event: ev.id, monthsAgo })
  return ev
}

// ================================================================== C – đã hoàn tất tháng trước
console.log('\n4) Sự kiện C – Year End Party TechVina 2025 (đã hoàn tất)...')
{
  const ev = await completedEvent({ customer: customers[3], eventType: 'Year End Party', code: 'GALA', name: 'Year End Party TechVina 2025', em: qlsk, location: 'Khách sạn JW Marriott Hà Nội', costRatio: 0.97, monthsAgo: 1 })
  console.log(`  ✓ ${ev.event_code} – có biên bản tổng kết, khách đánh giá 5 sao`)
}

// ================================================================== D (tạm dừng), E (bị hủy) – UC-16
console.log('\n5) Sự kiện tạm dừng / bị hủy...')
{
  const c = customers[4], guests = tpl('RA_MAT').base_guests
  const { R, q } = await requestToQuotation({ customer: c, eventType: 'Ra mắt sản phẩm', code: 'RA_MAT', guests, startDays: 30, location: 'GEM Center, TP.HCM' })
  const { ev, E } = await createEvent({ R, q, name: 'Ra mắt điện thoại X-Pro', em: qlsk2, startDays: 30, location: 'GEM Center, TP.HCM', guests })
  await planAndStaff({ E, em: qlsk2, tasks: [task('p1', 'Concept reveal & 3D mapping', -5, 25), task('p2', 'Vận hành lễ ra mắt', -5, 30)], startDays: 30, assign: (i) => nhanvien[(i + 2) % 4] })
  must(await call(E('/status'), 'PUT', { status: 'paused', note: 'Khách hàng lùi ngày ra mắt sản phẩm, chờ xác nhận lịch mới từ hãng' }, quanly.token), 'tạm dừng')
  console.log(`  ✓ ${ev.event_code} tạm dừng (có lý do)`)
  const c2 = customers[5], g2 = tpl('KHAI_TRUONG').base_guests
  const x = await requestToQuotation({ customer: c2, eventType: 'Lễ khai trương', code: 'KHAI_TRUONG', guests: g2, startDays: 25, location: 'Showroom Cầu Giấy, Hà Nội' })
  const y = await createEvent({ ...x, name: 'Khai trương showroom PNJ Cầu Giấy', em: qlsk2, startDays: 25, location: 'Showroom Cầu Giấy, Hà Nội', guests: g2 })
  must(await call(y.E('/status'), 'PUT', { status: 'cancelled', note: 'Khách hàng không được cấp phép tổ chức ngoài trời tại địa điểm' }, quanly.token), 'hủy')
  summary.requests += 2; summary.events += 2
  console.log(`  ✓ ${y.ev.event_code} bị hủy (có lý do)`)
}

// ================================================================== GĐ1–3: hồ sơ / báo giá / kế hoạch đang chờ
console.log('\n6) Hồ sơ, báo giá, kế hoạch đang chờ (GĐ1–3)...')
{
  must(await call(`${EV}/requests`, 'POST', { requester_name: customers[6].full_name, requester_email: customers[6].email, requester_phone: customers[6].phone, event_type: 'Team building', expected_start_time: day(45), expected_location: 'Hạ Long', guest_count: 100, expected_budget: 250_000_000 }, customers[6].token), 'hồ sơ chờ tiếp nhận')
  await requestToQuotation({ customer: customers[7], eventType: 'Triển lãm', code: 'TRIEN_LAM', guests: tpl('TRIEN_LAM').base_guests, startDays: 60, location: 'SECC, TP.HCM', accept: false })
  const z = await requestToQuotation({ customer: customers[8], eventType: 'Hội thảo chuyên đề', code: 'HOI_NGHI', guests: 120, startDays: 35, location: 'Khách sạn Lotte Hà Nội' })
  const w = await createEvent({ ...z, name: 'Hội thảo chuyển đổi số ngành dược', em: qlsk2, startDays: 35, location: 'Khách sạn Lotte Hà Nội', guests: 120 })
  await planAndStaff({ E: w.E, em: qlsk2, tasks: [task('p1', 'Mời diễn giả', 1, 25), task('p2', 'Vận hành hội thảo', 30, 35)], startDays: 35, assign: () => nhanvien[0], approve: false })
  summary.requests += 3; summary.events++
  console.log('  ✓ 1 hồ sơ chờ tiếp nhận, 1 báo giá chờ khách phản hồi, 1 kế hoạch chờ Quản lý duyệt')
}

// ================================================================== Nền 12 tháng
console.log('\n7) Nền 12 tháng (sự kiện đã hoàn tất qua UC-18)...')
const BG = [
  ['Hội nghị khách hàng thường niên', 'HOI_NGHI', 'Hội nghị khách hàng'], ['Gala Dinner tri ân đối tác', 'GALA', 'Gala dinner'], ['Lễ ra mắt sản phẩm mới', 'RA_MAT', 'Ra mắt sản phẩm'],
  ['Team Building mùa hè', 'TEAM_BUILDING', 'Team building'], ['Lễ khai trương chi nhánh', 'KHAI_TRUONG', 'Lễ khai trương'], ['Triển lãm công nghệ', 'TRIEN_LAM', 'Triển lãm'],
]
for (let m = 2; m <= 12; m++) {
  for (let k = 0; k < 2; k++) {
    const i = m * 2 + k
    const [title, code, type] = pick(BG, i)
    const c = customers[1 + (i % (customers.length - 1))]
    const ev = await completedEvent({ customer: c, eventType: type, code, name: `${title} – ${c.company}`, em: i % 2 ? qlsk : qlsk2, location: pick(['Hà Nội', 'TP.HCM', 'Đà Nẵng'], i), costRatio: 0.9 + (i % 5) * 0.03, review: 4 + (i % 2), monthsAgo: m - 1 })
    process.stdout.write(`  tháng -${m - 1}: ${ev.event_code}\r`)
  }
}

// ================================================================== lùi created_at theo tháng (SQL – chỉ thời điểm)
console.log('\n\n8) Lùi created_at theo tháng (SQL)...')
for (const b of backdate.filter((x) => x.monthsAgo > 0)) {
  const base = `(now() - interval '${b.monthsAgo} month' - interval '20 day')`
  sql(`UPDATE event_requests SET created_at=${base}, updated_at=${base} WHERE id='${b.req}'`)
  sql(`UPDATE quotations SET created_at=${base}+interval '2 day', sent_at=${base}+interval '2 day', updated_at=${base}+interval '2 day' WHERE id='${b.quotation}'`)
  sql(`UPDATE events SET created_at=${base}+interval '4 day', updated_at=${base}+interval '18 day', start_time=${base}+interval '16 day', end_time=${base}+interval '16 day 5 hour' WHERE id='${b.event}'`)
  sql(`UPDATE event_closures SET completed_at=${base}+interval '17 day' WHERE event_id='${b.event}'`)
  sql(`UPDATE event_costs SET created_at=${base}+interval '15 day' WHERE event_id='${b.event}'`)
  sql(`UPDATE status_histories SET created_at=${base}+interval '17 day' WHERE entity_type='event' AND entity_id='${b.event}' AND new_status='completed'`)
}

// ================================================================== tổng kết
const ov = must(await call(`${EV}/reports/overview`, 'GET', null, quanly.token), 'báo cáo tổng quan')
console.log('\n✓ XONG – dữ liệu demo:')
console.table({ 'Hồ sơ': summary.requests, 'Sự kiện': summary.events, 'Đang thực hiện / chờ hoàn tất': summary.in_progress, 'Đã hoàn tất': summary.completed })
console.log(`Doanh thu ${ov.revenue ?? '-'} · chi thực tế ${ov.actual_cost ?? '-'} · lợi nhuận ${ov.profit ?? '-'}`)
console.log(`Tài khoản: admin / quanly / qlsk / qlsk2 / nhanvien..nhanvien4 / ketoan / cskh / khachhang (+ khachhang01..16) @evora.test`)
console.log(`Mật khẩu: DEMO_PASSWORD trong .build/demo-env/demo.env. Về dev: powershell -ExecutionPolicy Bypass -File scripts\\start-backend.ps1 -NoBuild`)
