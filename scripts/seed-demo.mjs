#!/usr/bin/env node
// Dữ liệu demo cho buổi bảo vệ (viết lại 14/12/2026). Nội dung kịch bản: scripts/demo-data.mjs.
// CHỈ chạy trên DB DEMO (start-backend.ps1 -Demo); DB đã có hồ sơ ⇒ từ chối, trừ khi có --reset.
//   node scripts/seed-demo.mjs --reset            – xóa dữ liệu sự kiện / tệp / thông báo, GIỮ tài khoản, tạo lại
//   node scripts/seed-demo.mjs --reset --accounts – xóa cả tài khoản
// Mọi thao tác đi qua API (đúng luật nghiệp vụ). Mỗi bước gắn một thời điểm trong kịch bản (hàm `at`); cuối cùng SQL dời
// các cột thời gian ghi nhận về đúng thời điểm đó. SQL không sửa trạng thái hay số liệu.
// Mỗi sự kiện: yêu cầu → tư vấn → hồ sơ → báo giá → khách đồng ý → duyệt → kế hoạch theo báo giá → từng công việc
// (bắt đầu → tiến độ → báo cáo + minh chứng → gửi xác nhận → quản lý đánh giá) → chi phí, thanh toán → hoàn tất → khách đánh giá.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEMO_DATABASES, DEMO_ENV_DIR, DEMO_OTP_FILE, DEMO_ADMIN_EMAIL, demoDataCounts, demoPassword, prepare } from './demo-db.mjs'
import { approveNote, AREA_LABEL, CHECKLISTS, COMMENTS, EVENTS, ISSUES, KINDS, outputText, PRICES, progressNote, reportText, REQUESTS, resultText, reviseNote, SHARED_FILE, SUPPLIERS } from './demo-data.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const ID = 'http://127.0.0.1:8081', EV = 'http://127.0.0.1:8083', FS = 'http://127.0.0.1:8084', NS = 'http://127.0.0.1:8085'
const RESET = process.argv.includes('--reset'), WITH_ACCOUNTS = process.argv.includes('--accounts')
const MODE_FILE = join(root, '.build', 'run', 'backend-mode.json')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ------------------------------------------------------------------ chốt an toàn
function assertDemoBackend() {
  let mode = null
  try { mode = JSON.parse(readFileSync(MODE_FILE, 'utf8').replace(/^\uFEFF/, '')) } catch { /* chưa chạy */ }
  if (mode?.mode !== 'demo') { console.error(`✗ DỪNG: backend không ở chế độ DEMO (hiện: ${mode?.mode ?? 'không rõ'}). Bật: powershell -ExecutionPolicy Bypass -File scripts\\start-backend.ps1 -Demo`); process.exit(1) }
  for (const s of mode.services ?? []) {
    if (s.database !== DEMO_DATABASES[s.name] || !String(s.database).includes('demo')) { console.error(`✗ DỪNG: ${s.name} đang trỏ DB "${s.database}" (không phải DB demo)`); process.exit(1) }
  }
}
assertDemoBackend()
if ((demoDataCounts()['Event Service'] ?? 0) > 0 && !RESET) {
  console.error('✗ DỪNG: DB demo đã có hồ sơ. Làm lại từ đầu: node scripts/seed-demo.mjs --reset')
  process.exit(1)
}
if (RESET) {
  console.log(`--reset: xóa dữ liệu sự kiện, tệp, thông báo${WITH_ACCOUNTS ? ' và tài khoản' : ' (giữ tài khoản)'}...`)
  prepare({ reset: true, keepAccounts: !WITH_ACCOUNTS })
  const r = spawnSync('powershell', ['-ExecutionPolicy', 'Bypass', '-File', join(root, 'scripts', 'start-backend.ps1'), '-Demo', '-NoBuild'], { stdio: 'ignore' })
  if (r.status !== 0) { console.error('✗ Không bật lại được backend demo'); process.exit(1) }
  assertDemoBackend()
}
for (let i = 0; ; i++) {
  if ((await Promise.all([ID, EV, FS, NS].map((u) => fetch(`${u}/health`).then((r) => r.ok, () => false)))).every(Boolean)) break
  if (i > 60) throw new Error('Backend demo chưa sẵn sàng sau 60 s')
  await sleep(1000)
}

// ------------------------------------------------------------------ SQL (chỉ DB demo)
const PSQL = existsSync('D:/PostgreSQL/bin/psql.exe') ? 'D:/PostgreSQL/bin/psql.exe' : 'psql'
function psql(service, script) {
  const line = readFileSync(join(DEMO_ENV_DIR, service, '.env'), 'utf8').split(/\r?\n/).find((l) => l.startsWith('DATABASE_URL='))
  const u = new URL(line.slice('DATABASE_URL='.length).replace(/^"(.*)"$/, '$1'))
  const db = decodeURIComponent(u.pathname.slice(1))
  if (db !== DEMO_DATABASES[service]) throw new Error(`Từ chối: ${db} không phải DB demo`)
  return execFileSync(PSQL, ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-h', u.hostname, '-p', u.port || '5432', '-U', decodeURIComponent(u.username), '-d', db, '-f', '-'],
    { input: script, maxBuffer: 64e6, env: { ...process.env, PGPASSWORD: decodeURIComponent(u.password), PGCLIENTENCODING: 'UTF8' } }).toString().trim()
}

// ------------------------------------------------------------------ thời gian của kịch bản (giờ Việt Nam)
const H = 3600_000, DAY = 24 * H, VN = 7 * H
const NOW = Date.now()
const TODAY = Math.floor((NOW + VN) / DAY)
/** 0 giờ ngày (hôm nay + d) giờ VN, cộng h giờ */
const vn = (d, h = 0) => (TODAY + d) * DAY - VN + h * H
const dayOf = (ms) => Math.floor((ms + VN) / DAY) - TODAY
const iso = (ms) => new Date(ms).toISOString()
const dateOf = (ms) => new Date(ms + VN).toISOString().slice(0, 10)
/** Đưa giờ bất kỳ trong ngày về giờ làm việc 8:00–17:30, giữ nguyên thứ tự trước sau */
const office = (ms) => { const d = dayOf(ms), tod = ms - vn(d); return vn(d, 8) + tod * (9.5 / 24) }
let seedNo = 7
const rnd = () => { seedNo = (seedNo * 16807) % 2147483647; return seedNo / 2147483647 }

/** Các đoạn [thời gian chạy thật → thời điểm trong kịch bản]; bản ghi sinh ra trong đoạn nào được dời về thời điểm đó */
const segments = []
async function at(when, fn, minutes = 4) {
  const v1 = Math.min(when + minutes * 60_000, NOW - 60_000), v0 = Math.min(when, v1 - 1000)
  await sleep(20) // đồng hồ Postgres lệch Node vài ms: chừa khoảng trống giữa hai đoạn
  const r0 = Date.now()
  const out = await fn(v0)
  segments.push([r0 - 10, Date.now() + 2, v0, v1])
  return out
}

// ------------------------------------------------------------------ HTTP
const PASSWORD = demoPassword()
const tokens = new Map()
async function call(method, url, body, who, retry = false) {
  await sleep(5)
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', ...(who ? { authorization: `Bearer ${tokens.get(who.email)}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await r.text()
  let data = text; try { data = text ? JSON.parse(text) : null } catch { /* chữ thường */ }
  // Phiên đăng nhập sống 15 phút, script chạy lâu hơn ⇒ đăng nhập lại một lần
  if (r.status === 401 && who && !retry) { await login(who.email); return call(method, url, body, who, true) }
  if (!r.ok) throw Object.assign(new Error(`${method} ${url.replace(/^http:\/\/[^/]+/, '')}: ${r.status} ${text.slice(0, 400)}`), { status: r.status })
  return data
}
const get = (who, url) => call('GET', url, undefined, who)
const post = (who, url, body = {}) => call('POST', url, body, who)
const put = (who, url, body) => call('PUT', url, body, who)
const patch = (who, url, body) => call('PATCH', url, body, who)

async function login(email) {
  const { access_token } = await call('POST', `${ID}/auth/login`, { email, password: PASSWORD })
  tokens.set(email, access_token)
  return JSON.parse(Buffer.from(access_token.split('.')[1], 'base64url').toString()).sub
}

// ------------------------------------------------------------------ tệp minh chứng: PDF thật, mở ra đọc được
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[–—]/g, '-').replace(/[^\x20-\x7e]/g, ' ')
const slug = (s) => plain(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
function pdf(title, rows) {
  const lines = rows.flatMap(([k, v]) => {
    const words = `${k}: ${v}`.split(' '), out = ['']
    for (const w of words) { if ((out.at(-1) + ' ' + w).length > 82) out.push('    ' + w); else out[out.length - 1] = (out.at(-1) + ' ' + w).trimStart() }
    return out
  })
  const esc = (s) => plain(s).replace(/([\\()])/g, '\\$1')
  const content = [`BT /F2 11 Tf 60 790 Td (EVORA - To chuc su kien) Tj ET`, `BT /F2 17 Tf 60 750 Td (${esc(title.toUpperCase())}) Tj ET`, `60 738 m 535 738 l S`,
    `BT /F1 11 Tf 60 712 Td 18 TL ${lines.map((l) => `(${esc(l)}) Tj T*`).join(' ')} ET`,
    `BT /F1 11 Tf 80 ${660 - lines.length * 18} Td (Nguoi thuc hien) Tj 290 0 Td (Dai dien Evora) Tj ET`].join('\n')
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>']
  let body = '%PDF-1.4\n'
  const offsets = objects.map((o, i) => { const at = body.length; body += `${i + 1} 0 obj\n${o}\nendobj\n`; return at })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(body, 'latin1')
}
async function upload(who, entity_type, entity_id, document_type, file_name, bytes) {
  const intent = await post(who, `${FS}/files/upload-intents`, { file_name, size_bytes: bytes.length, entity_type, entity_id, document_type })
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(intent.upload_url.replace(/^\/api\/files/, `${FS}/files`), { method: intent.method || 'PUT', headers: { 'content-type': intent.content_type || 'application/pdf' }, body: bytes }).catch((e) => ({ ok: false, status: e.message }))
    if (r.ok) break
    if (attempt === 4) throw new Error(`Tải ${file_name} lên kho tệp: ${r.status}`)
    await sleep(attempt * 1500)
  }
  await post(who, `${FS}/files/${intent.file_id}/complete`)
  return intent.file_id
}

// ------------------------------------------------------------------ tài khoản: có rồi thì dùng lại
const admin = { email: DEMO_ADMIN_EMAIL, name: 'Quản trị Evora' }
const otp = (email) => readFileSync(DEMO_OTP_FILE, 'utf8').split(/\r?\n/).reverse().find((l) => l.split('\t')[2] === email)?.split('\t')[3]
async function account(a, create) {
  try { a.id = await login(a.email) } catch (e) {
    if (!String(e.message).includes('/auth/login')) throw e
    await create(a)
    a.id = await login(a.email)
  }
  return a
}
const register = async (a) => {
  await call('POST', `${ID}/auth/register`, { email: a.email, password: PASSWORD, full_name: a.name, phone: a.phone ?? '0901000001' })
  await sleep(400)
  await call('POST', `${ID}/auth/verify-registration`, { email: a.email, otp: otp(a.email) })
}
let staffNo = 0
const staffMember = (email, name, role) => account({ email: `${email}@evora.test`, name }, (a) => post(admin, `${ID}/users/staff`, {
  full_name: a.name, email: a.email, phone: `0903${String(100001 + staffNo++).slice(-6)}`, date_of_birth: '1990-05-15', id_number: `0010900${String(10000 + staffNo).slice(-5)}`, address: 'Hà Nội, Việt Nam', role_code: role, password: PASSWORD,
}))
console.log('1) Tài khoản...')
await account(admin, register)
const quanly = await staffMember('quanly', 'Phạm Quốc Bảo', 'manager')
const managers = { qlsk: await staffMember('qlsk', 'Nguyễn Thị Lan', 'event_manager'), qlsk2: await staffMember('qlsk2', 'Trần Văn Minh', 'event_manager') }
const [mai, huy, chi, dung] = [await staffMember('nhanvien', 'Bùi Thị Mai', 'event_staff'), await staffMember('nhanvien2', 'Hoàng Đức Huy', 'event_staff'), await staffMember('nhanvien3', 'Lê Thu Chi', 'event_staff'), await staffMember('nhanvien4', 'Đỗ Văn Dũng', 'event_staff')]
const ketoan = await staffMember('ketoan', 'Vũ Thị Hạnh', 'accountant')
const cskh = await staffMember('cskh', 'Trần Thu Hà', 'cskh')
const NAMES = ['Lý Hải Yến', 'Trần Quốc Khánh', 'Lê Thị Hồng', 'Phạm Tuấn Vũ', 'Hoàng Thu Trang', 'Vũ Đình Nam', 'Đặng Phương Linh', 'Bùi Mạnh Hùng', 'Ngô Bảo Ngọc', 'Dương Thế Anh', 'Đỗ Khánh Chi', 'Lý Gia Bảo']
const customers = []
for (const [i, name] of NAMES.entries()) {
  customers.push(await account({ email: i ? `khachhang${String(i).padStart(2, '0')}@evora.test` : 'khachhang@evora.test', name, phone: i ? `09120002${String(i).padStart(2, '0')}` : '0912000101', no: i }, register))
}
const TEAM = [
  { user: mai, role: 'Nội dung & thiết kế' }, { user: huy, role: 'Kỹ thuật & truyền thông' }, { user: chi, role: 'Nhân sự & ẩm thực' }, { user: dung, role: 'Địa điểm & thi công' },
]
/** Giao theo chuyên môn của từng người */
function ownerOf(task, itemName = '') {
  const text = `${itemName} ${task.title}`.toLowerCase()
  if (/led|âm thanh|ánh sáng|loa|đèn|micro|quay phim|chụp ảnh|video|livestream|flycam|báo chí|phát điện|pháo|kỹ thuật/.test(text)) return huy
  if (/lễ tân|\bmc\b|ca sĩ|ban nhạc|đoàn lân|phiên dịch|phục vụ|bảo vệ|y tế|teabreak|tea break|buffet|tiệc|đồ uống|thực đơn|điều phối viên/.test(text)) return chi
  if (/địa điểm|phòng hội nghị|sân khấu|backdrop|cổng|gian hàng|nhà bạt|vận chuyển|lắp đặt|tháo dỡ|xe |khách sạn|lưu trú|pccc|mặt bằng|check-in|hoa tươi|trang trí|xin phép/.test(text)) return dung
  return mai
}
const packages = Object.fromEntries((await get(quanly, `${EV}/packages`)).map((p) => [p.code, p]))

// ------------------------------------------------------------------ hồ sơ và báo giá
const value = (v, g) => (typeof v === 'function' ? v(g) : v)
const quoteItems = (e, changes = {}) => Object.entries(e.areas).flatMap(([area, items]) => items.map((name) => {
  const [unit, quantity, price, ratio, details = []] = PRICES[name]
  const unit_price = name === 'Thuê địa điểm tổ chức' && e.venue ? e.venue : price
  return {
    item_name: name, category: AREA_LABEL[area], unit, quantity: changes[name] ?? value(quantity, e.guests), days: 1, unit_price, unit_cost: Math.round((unit_price * ratio) / 1000) * 1000,
    // Chi tiết đánh dấu `true` mới hiện trên báo giá của khách
    details: details.map(([kind, dName, dUnit, n, shown = false]) => ({ kind, name: dName, unit: dUnit, quantity: n, customer_visible: shown })),
  }
})).filter((i) => i.quantity > 0)
const budgetOf = (e) => e.budget ?? (e.package ? packages[e.package].price_total : Math.ceil((quoteItems(e).reduce((s, i) => s + i.quantity * i.unit_price, 0) * 1.08) / 50e6) * 50e6)
const PAY_2 = 'Đặt cọc 40% khi ký hợp đồng, 60% sau khi nghiệm thu sự kiện'
const PAY_3 = 'Đặt cọc 40% khi ký hợp đồng, 30% trước sự kiện 7 ngày, 30% sau khi nghiệm thu'
const FULL_PARTS_OF_PACKAGE = ['sourcing_booking', 'production', 'staffing']

/** Thứ tự các bước và vị trí tương đối trên trục thời gian từ lúc khách gửi yêu cầu đến lúc bắt đầu triển khai */
const FLOW = { request: 0, receive: 0.02, contact1: 0.03, contact2: 0.07, dossier: 0.14, submit: 0.18, quote: 0.28, send: 0.31, revise: 0.37, requote: 0.42, accept: 0.5, approve: 0.55, event: 0.58, payments: 0.62, plan: 0.75, planSubmit: 0.82, planReview: 0.9, start: 0.98 }

/** Chạy hồ sơ tới bước `last`; T0 = lúc khách gửi, T1 = lúc xong bước cuối */
async function runRequest(e, { T0, T1, last, reviseBeforeAccept = false }) {
  const k = KINDS[e.kind], customer = customers[e.customer]
  const time = (step) => { const t = T0 + (T1 - T0) * (FLOW[step] / (FLOW[last] || 1)); return step === 'request' && last !== 'start' ? t : Math.max(office(t), T0 + 60_000) }
  const reached = (step) => FLOW[step] <= FLOW[last]
  const expected = vn(Math.max(e.D, 45), k.hour)
  const req = await at(time('request'), () => post(customer, `${EV}/requests`, {
    requester_name: customer.name, requester_email: customer.email, requester_phone: customer.phone, event_type: k.type, expected_start_time: iso(expected), expected_location: e.location, guest_count: e.guests, expected_budget: budgetOf(e),
    special_requirements: e.special,
  }))
  const out = { req, customer, time, R: (p = '') => `${EV}/requests/${req.id}${p}`, expected: vn(e.D, k.hour) }
  const { R } = out
  expectedTimes.push([req.id, out.expected])
  if (!reached('receive')) return out
  await at(time('receive'), () => post(cskh, R('/receive')))
  if (!reached('contact1')) return out
  if (customer.no % 3 === 0 && reached('contact2')) await at(time('contact1'), (v) => post(cskh, R('/contacts'), { contacted_at: iso(Date.now()), channel: 'phone', result: 'unreachable', note: 'Khách không nghe máy, hẹn gọi lại trong ngày' }))
  await at(time('contact2'), () => post(cskh, R('/contacts'), { contacted_at: iso(Date.now()), channel: ['phone', 'zalo', 'meeting'][customer.no % 3], result: 'reached', note: `Đã trao đổi nhu cầu: ${e.guests} khách, dự kiến ngày ${dateOf(out.expected).split('-').reverse().join('/')} tại ${e.location}` }))
  if (!e.name) return out
  const pack = e.package && packages[e.package]
  if (pack) await at(time('contact2') + 5 * 60_000, () => put(cskh, R('/package'), { package_id: pack.id }))
  const items = pack ? pack.items : quoteItems(e)
  await at(time('dossier'), () => patch(cskh, R('/dossier'), {
    requester_name: customer.name, requester_email: customer.email, requester_phone: customer.phone, customer_company: e.company, customer_address: e.location.split(', ').at(-1), customer_id_number: `0010880${String(12300 + customer.no)}`,
    customer_birth_date: `19${80 + (customer.no % 12)}-0${1 + (customer.no % 9)}-15`, customer_occupation: ['Trưởng phòng Hành chính', 'Giám đốc Marketing', 'Trưởng phòng Nhân sự'][customer.no % 3],
    event_name: e.name, event_type: k.type, expected_duration_hours: k.hours, expected_location: e.location, guest_count: e.guests, expected_budget: budgetOf(e), objective: e.objective, concept: k.concept, organization_format: k.format,
    audience: e.audience, program_outline: k.program, request_scope: e.scope, support_areas: pack ? FULL_PARTS_OF_PACKAGE : Object.keys(e.areas), area_details: pack ? {} : e.areas, service_groups: items.map((i) => i.item_name),
    setup_requirements: 'Setup trước 1 ngày; Tổng duyệt trước 1 ngày', special_requirements: e.special ?? 'Khu vực riêng cho khách VIP', constraints_note: 'Ngày tổ chức không đổi được',
  }))
  if (!reached('submit')) return out
  if (pack) {
    await at(time('submit'), () => post(cskh, R('/package/accept'), { manager_id: quanly.id }))
    if (!reached('approve')) return out
  } else {
    await at(time('submit'), () => post(cskh, R('/submit-evaluation'), { manager_id: quanly.id }))
    if (!reached('quote')) return out
    const quote = (when, changes, note) => at(when, () => post(quanly, R('/quotations'), {
      valid_until: dateOf(NOW + 20 * DAY), payment_method: 'Chuyển khoản ngân hàng', payment_schedule: e.main ? PAY_3 : PAY_2, vat_rate: 8, items: quoteItems(e, changes), note,
      service_conditions: 'Báo giá áp dụng cho số khách và ngày tổ chức nêu trong hồ sơ. Thay đổi được báo trước ít nhất 7 ngày.', customer_notes: 'Quý khách vui lòng chốt số khách trước sự kiện 7 ngày.',
      included_costs: 'Vận chuyển trong nội thành, nhân sự vận hành, thuế GTGT', excluded_costs: 'Chi phí phát sinh theo yêu cầu thêm của khách hàng',
    }))
    out.q = await quote(time('quote'))
    if (!reached('send')) return out
    await at(time('send'), () => post(quanly, `${EV}/quotations/${out.q.id}/send`))
    if (last === 'send') return out
    const asks = e.revisions ?? (reviseBeforeAccept ? [['Màn hình LED', 'Giảm diện tích màn hình xuống 18 m² cho vừa sân khấu.']] : [])
    if (asks.length) {
      await at(time('revise'), () => post(customer, `${EV}/quotations/${out.q.id}/responses`, {
        response_type: 'revision_requested', message: 'Nhờ Evora điều chỉnh giúp các mục sau rồi gửi lại báo giá.', revisions: asks.map(([name, request]) => ({ quotation_item_id: out.q.items.find((i) => i.item_name === name).id, request })),
      }))
      if (last === 'revise') return out
      out.q = await quote(time('requote'), { 'Màn hình LED': 18 }, 'Bản điều chỉnh theo yêu cầu của khách')
      await at(time('requote') + 20 * 60_000, () => post(quanly, `${EV}/quotations/${out.q.id}/send`))
    }
    await at(time('accept'), () => post(customer, `${EV}/quotations/${out.q.id}/responses`, { response_type: 'accepted', message: 'Chúng tôi đồng ý với báo giá, nhờ Evora triển khai.' }))
  }
  await at(time('approve'), () => post(quanly, R('/approve')))
  return out
}

// ------------------------------------------------------------------ sự kiện
const expectedTimes = []
const eventTimes = []
const stats = []
const NEED = 45 // lập kế hoạch gợi ý khi còn đủ ngày để các việc giãn đều, rồi dời cả cụm về ngày thật

async function runEvent(e) {
  const k = KINDS[e.kind], em = managers[e.em]
  const S = vn(e.D, k.hour), END = S + k.hours * H
  // Chốt xong kế hoạch trước ngày tổ chức 30 ngày; sự kiện còn xa thì chốt tới hiện tại
  const until = { staffed: -1.2, plan_review: -0.4, new: -0.6, cancelled: -12 }[e.stage]
  const T1 = until !== undefined ? NOW + until * DAY : S - 30 * DAY
  const last = { plan_review: 'planSubmit', new: 'event', cancelled: 'event', staffed: 'planReview' }[e.stage] ?? 'start'
  const { req, customer, time, R, q: quoted } = await runRequest(e, { T0: T1 - (e.stage === 'new' ? 9 : 15) * DAY, T1, last, reviseBeforeAccept: e.main || e.kind === 'ra_mat' && e.stage === 'completed' })
  const q = quoted ?? (await get(quanly, R('/quotations'))).find((x) => x.status === 'accepted')
  const far = vn(NEED, k.hour)
  const ev = await at(time('event'), () => post(quanly, R('/events'), { quotation_id: q.id, name: e.name, event_manager_id: em.id, start_time: iso(far), end_time: iso(far + k.hours * H), location: e.location, guest_count: e.guests }))
  const E = (p = '') => `${EV}/events/${ev.id}${p}`
  const done = (extra = {}) => { stats.push({ 'Sự kiện': e.name, 'Ngày': dateOf(S), 'Giai đoạn': e.stage, ...extra }); console.log(`  ✓ ${e.name} – ${e.stage}${extra['Công việc'] ? `, ${extra['Công việc']} việc, ${extra['Đã đánh giá']} đã đánh giá` : ''}`) }
  if (e.stage === 'new' || e.stage === 'cancelled') {
    await patch(em, E(), { start_time: iso(S), end_time: iso(END) })
    if (e.stage === 'cancelled') await at(NOW - 5 * DAY, () => put(quanly, E('/status'), { status: 'cancelled', note: e.reason }))
    return done()
  }
  const sug = await get(em, E('/plan/suggestions'))
  await patch(em, E(), { start_time: iso(S), end_time: iso(END) })
  const begin = last === 'start' ? time('start') : T1

  // Thanh toán: kế hoạch và tiền đặt cọc
  const view = await get(em, E('/payments'))
  const due = e.main ? [time('payments') + 3 * DAY, S - 7 * DAY, S + 10 * DAY] : [time('payments') + 3 * DAY, S + 10 * DAY]
  const base = view.suggestion.length ? view.suggestion : [{ name: 'Đặt cọc 40% khi ký hợp đồng', amount: Math.floor(view.quotation_total * 0.4) }, { name: '60% sau khi nghiệm thu sự kiện', amount: view.quotation_total - Math.floor(view.quotation_total * 0.4) }]
  const installments = (await at(time('payments'), () => put(em, E('/payment-plan'), { installments: base.map((s, i) => ({ name: s.name, amount: s.amount, due_date: dateOf(due[i]) })) }))).installments
  const pay = async (inst, when, { confirm = true, amount = inst.amount } = {}) => {
    const bytes = pdf('Uy nhiem chi', [['Su kien', e.name], ['Don vi tra tien', e.company], ['Noi dung', inst.name], ['So tien', `${amount.toLocaleString('vi-VN')} VND`], ['Ngay', dateOf(when)]])
    const rec = await at(when, async (v) => {
      const file = await upload(em, 'payment', inst.id, 'payment_proof', `uy-nhiem-chi-${slug(inst.name).slice(0, 24)}.pdf`, bytes)
      return post(em, `${EV}/installments/${inst.id}/payments`, { amount, paid_at: dateOf(v), payment_method: 'bank_transfer', note: 'Khách chuyển khoản theo hợp đồng', evidence_file_id: file, idempotency_key: randomUUID() })
    })
    if (confirm) await at(office(when + 18 * H), () => post(ketoan, `${EV}/payments/${rec.id}/confirm`))
  }
  if (e.stage !== 'plan_review') await pay(installments[0], time('payments') + 8 * H)

  // Kế hoạch theo báo giá: giữ gợi ý của máy chủ, dời theo ngày tổ chức thật, đưa về giờ làm việc
  const D = e.D, itemName = (id) => q.items.find((i) => i.id === id)?.item_name ?? ''
  const firstDay = dayOf(begin) + (last === 'start' ? 0 : 1)
  const tasks = sug.tasks.map((t, n) => {
    let s = S + (Date.parse(t.planned_start_at) - far), d = S + (Date.parse(t.due_date) - far)
    const onDay = dayOf(s) === D && s < END
    if (onDay) d = Math.max(d, s + H)
    else if (s >= END) { s = vn(Math.max(dayOf(s), D + 1), 8.5); d = vn(Math.max(dayOf(d), D + 1), 17) }
    else {
      s = vn(Math.max(dayOf(s), firstDay), 8)
      d = dayOf(d) >= D ? vn(D - 1, 18) : vn(Math.max(dayOf(d), dayOf(s)), 17)
    }
    const owner = ownerOf(t, itemName(t.quotation_item_id))
    const helper = n % 5 === 2 ? TEAM.map((m) => m.user).find((u) => u !== owner && u !== mai) : null
    return { ...t, n, key: `t${n}`, s, d, onDay, owner, helper, item: itemName(t.quotation_item_id), evidence: !!t.deliverable }
  })
  // Khách chỉ thấy việc có kết quả bàn giao (việc cuối của mỗi hạng mục) và vài việc khách góp ý; các bước làm là nội bộ
  const lastOf = new Map()
  for (const t of tasks) if (t.quotation_item_id && t.evidence && !(lastOf.get(t.quotation_item_id)?.d > t.d)) lastOf.set(t.quotation_item_id, t)
  for (const t of lastOf.values()) t.shown = t.output = true
  for (const [re] of COMMENTS) { const t = tasks.find((x) => x.quotation_item_id && !x.onDay && x.d - x.s > 1.5 * DAY && re.test(`${x.item} ${x.title}`)); if (t) t.shown = true }
  const phases = sug.phases.map((p, i) => {
    const own = tasks.filter((t) => t.phase_index === i)
    return { key: `p${i}`, name: p.name, planned_start_at: iso(Math.min(...own.map((t) => t.s))), planned_end_at: iso(Math.max(...own.map((t) => t.d))), objective: p.objective ?? `Hoàn thành các hạng mục ${p.name.toLowerCase()} đúng báo giá`, note: null }
  })
  const payload = {
    summary: `Kế hoạch lập theo chi tiết báo giá: ${phases.length} giai đoạn, ${tasks.length} công việc.`, team: TEAM.map((m) => ({ user_id: m.user.id, project_role: m.role })), phases,
    tasks: tasks.map((t) => ({
      id: null, key: t.key, phase_key: `p${t.phase_index}`, title: t.title, description: t.description, planned_start_at: iso(t.s), due_date: iso(t.d), priority: t.priority, is_customer_visible: !!t.shown, planned_resources: t.planned_resources,
      estimated_hours: t.estimated_hours ?? undefined, deliverable: t.deliverable, predecessor_keys: [], lead_id: t.owner.id, collaborator_ids: t.helper ? [t.helper.id] : [], quotation_item_id: t.quotation_item_id ?? undefined, requires_evidence: t.evidence,
    })),
  }
  const plan = await at(time('plan'), () => put(em, E('/plan'), payload), 20)
  const free = [...plan.tasks]
  for (const t of tasks) {
    const at = free.findIndex((x) => x.title === t.title && (x.quotation_item_id ?? null) === (t.quotation_item_id ?? null))
    if (at < 0) throw new Error(`Không thấy công việc "${t.title}" trong kế hoạch`)
    t.id = free.splice(at, 1)[0].id
  }
  await at(time('planSubmit'), () => post(em, E('/plan/submit')))
  const summary = { 'Công việc': tasks.length, 'Đã đánh giá': 0 }
  if (e.stage === 'plan_review') return done(summary)
  if (e.kind === 'trien_lam') { // một kế hoạch bị trả lại để bổ sung rồi mới duyệt
    await at(time('planReview') - 6 * H, () => post(quanly, E('/plan/review'), { decision: 'request_revision', note: 'Bổ sung thêm người phối hợp cho ngày dựng gian hàng.' }))
    await at(time('planReview') - 4 * H, () => put(em, E('/plan'), { ...payload, tasks: payload.tasks.map((t, i) => ({ ...t, id: tasks[i].id, collaborator_ids: /gian hàng/i.test(tasks[i].item) && tasks[i].owner !== chi ? [chi.id] : t.collaborator_ids })) }))
    await at(time('planReview') - 3 * H, () => post(em, E('/plan/submit')))
  }
  await at(time('planReview'), () => post(quanly, E('/plan/review'), { decision: 'approve', note: 'Kế hoạch đủ việc theo báo giá, thời hạn hợp lý. Đồng ý triển khai.' }))
  await at(Math.min(time('planReview') + 2 * H, NOW), () => post(em, E('/milestones/defaults')))
  if (e.stage === 'staffed') return done(summary)

  await at(time('start'), () => put(em, E('/status'), { status: 'in_progress' }))
  const estimate = await at(time('start') + H / 2, async () => { await post(em, E('/cost-estimate/generate')); return get(em, E('/cost-estimate')) })
  const estimateOf = new Map(estimate.items.map((i) => [i.quotation_item_id, i]))

  // "Hiện tại" của sự kiện: bước nào sau mốc này thì chưa xảy ra
  const cut = e.stage === 'paused' ? office(NOW - 2 * DAY) : NOW - 20 * 60_000
  const finished = e.stage === 'completed' || e.stage === 'ended'
  const limit = e.stage === 'ended' ? NOW - 20 * H : Infinity
  const carriers = new Map() // hạng mục báo giá → công việc ghi khoản chi
  for (const t of tasks) if (t.evidence && estimateOf.has(t.quotation_item_id) && !t.onDay) { const c = carriers.get(t.quotation_item_id); if (!c || (t.d > c.d && t.d < S)) carriers.set(t.quotation_item_id, t) }
  const used = { comments: new Set(), issues: new Set() }
  const flags = { late: null, returned: null, rejected: false }
  const redone = [], behind = [] // việc phải làm lại, việc trễ hạn: ghi vào báo cáo tổng kết
  let reviewed = 0, lastReview = 0
  const T = (t, p = '') => `${EV}/tasks/${t.id}${p}`

  for (const t of tasks) {
    const { n, owner, title } = t
    // Thời điểm thực tế: bắt đầu trong buổi sáng ngày dự kiến; nộp sớm / đúng hạn, số ít trễ; quản lý đánh giá trong vòng 1 ngày
    let start = t.onDay ? t.s : vn(dayOf(t.s), 8.2 + rnd() * 1.4)
    const luck = rnd(), long = t.d - t.s > 1.5 * DAY
    let submit = t.onDay ? t.d + 20 * 60_000 : luck < 0.62 && long ? office(t.s + (t.d - t.s) * (0.55 + rnd() * 0.25)) : luck > 0.95 && t.d < S - 4 * DAY ? office(t.d + 20 * H) : t.d - (0.5 + rnd() * 2) * H
    if (finished && submit > limit) { submit = office(limit - rnd() * 20 * H); start = Math.min(start, submit - 5 * H) }
    submit = Math.max(submit, start + 1.5 * H)
    let review = t.onDay ? vn(D + 1, 9 + rnd() * 3) : office(submit + (3 + rnd() * 17) * H)
    review = Math.min(Math.max(review, submit + 0.6 * H), finished ? NOW - 2 * H : Infinity)
    const early = submit < t.d - DAY
    const span = submit - start
    const wantsRevision = t.evidence && long && n % 9 === 4
    const carrier = carriers.get(t.quotation_item_id) === t
    if (wantsRevision) redone.push(title)
    if (dayOf(submit) > dayOf(t.d)) behind.push(title)
    const steps = []
    const step = (v, run) => steps.push({ v, run })
    step(start, () => post(owner, T(t, '/start')))
    if (n % 3 === 0 && !t.onDay) {
      const list = CHECKLISTS[n % CHECKLISTS.length]
      let ids = []
      step(start + 10 * 60_000, async () => { for (const content of list) ids.push((await post(owner, T(t, '/checklist'), { content })).id) })
      list.forEach((_, i) => step(start + span * (0.3 + 0.28 * i), () => patch(owner, `${EV}/checklist/${ids[i]}`, { is_done: true })))
    }
    if (!t.onDay) {
      step(start + span * 0.28, () => put(owner, T(t, '/progress'), { progress_percent: 30 + (n % 3) * 5, note: progressNote(title, 0) }))
      if (long) step(start + span * 0.66, () => put(owner, T(t, '/progress'), { progress_percent: 70 + (n % 3) * 5, note: progressNote(title, 1) }))
    }
    // Nhân viên tính dự toán việc cần chi tiền; quản lý sự kiện duyệt (sự kiện trình diễn để lại vài đề xuất chờ duyệt)
    if (carrier) {
      const money = (v) => Math.round(v / 10_000) * 10_000, total = estimateOf.get(t.quotation_item_id).estimated_amount
      const lines = (k) => [{ name: t.item, quantity: 1, unit_price: money(total * 0.9 * k) }, { name: 'Vận chuyển, dự phòng', quantity: 1, unit_price: money(total * 0.1 * k) }]
      let estimate
      const refuse = e.main && !flags.rejected
      if (refuse) {
        flags.rejected = true
        step(start + 6 * 60_000, async () => { estimate = await post(owner, T(t, '/estimates'), { lines: lines(1.25), note: 'Theo báo giá đầu của nhà cung cấp' }) })
        step(start + 50 * 60_000, () => post(em, `${EV}/task-estimates/${estimate.id}/review`, { decision: 'reject', reason: 'Cao hơn giá vốn trong báo giá. Nhờ hỏi thêm một nhà cung cấp.' }))
      }
      step(start + (refuse ? 2 * H : 15 * 60_000), async () => { estimate = await post(owner, T(t, '/estimates'), { lines: lines(0.96 + rnd() * 0.04), note: 'Đã so giá 2 nhà cung cấp' }) })
      if (!(e.main && start > cut - 4 * DAY)) step(start + 2.6 * H, () => post(em, `${EV}/task-estimates/${estimate.id}/review`, { decision: 'approve' }))
    }
    let proof = null, handed = null
    const hand = (when, round) => step(when, async () => {
      const result = resultText(title, t.deliverable, n)
      if (!t.evidence) return post(owner, T(t, '/submit-completion'), { result })
      const { report_id } = await post(owner, T(t, '/reports'), { result })
      const day = dateOf(when).split('-').reverse().join('/')
      const rows = [['Su kien', e.name], ['Cong viec', title], ['Hang muc', t.item || 'Dieu phoi chung'], ['Nguoi thuc hien', owner.name], ['Ngay', day], ['Ket qua', result], ...(round > 1 ? [['Ghi chu', 'Ban bo sung theo nhan xet cua quan ly']] : [])]
      handed = await upload(owner, 'task_progress', report_id, 'evidence', `${slug(t.deliverable)}${round > 1 ? '-ban-2' : ''}.pdf`, pdf(t.deliverable, rows))
      if (carrier) {
        const line = estimateOf.get(t.quotation_item_id), supplier = SUPPLIERS.find(([re]) => re.test(t.item))[1]
        const amount = Math.round((line.estimated_amount * ((e.overrun ? 1 : 0.93) + rnd() * 0.09)) / 10_000) * 10_000
        const file = await upload(owner, 'task_progress', report_id, 'invoice', `hoa-don-${slug(t.item)}.pdf`, pdf('Hoa don', [['Nha cung cap', supplier], ['Su kien', e.name], ['Hang muc', t.item], ['So tien', `${amount.toLocaleString('vi-VN')} VND`], ['Ngay', day]]))
        proof = { line, supplier, amount, report_id, file }
      }
      return post(owner, T(t, '/submit-completion'), { report_id, result })
    })
    const judge = (when, decision) => step(when, async () => {
      if (decision === 'request_revision') return post(em, T(t, '/review'), { decision, note: 'Cần bổ sung trước khi xác nhận.', items: [reviseNote(title, n)] })
      await post(em, T(t, '/review'), { decision, note: approveNote(title, n, early) })
      reviewed++; lastReview = Math.max(lastReview, when)
      if (!t.output) return
      const line = q.items.find((i) => i.id === t.quotation_item_id)
      await put(em, T(t, '/output'), { visible: true, output: outputText(t.item, line) })
      if (handed && SHARED_FILE.test(t.item)) await put(em, `${FS}/files/${handed}/sharing`, { customer_visible: true })
    })
    if (wantsRevision) { const r1 = start + span * 0.72; hand(r1, 1); judge(r1 + span * 0.1, 'request_revision'); hand(submit, 2) } else hand(submit, 1)
    judge(review, 'approve')

    // Khách góp ý – quản lý sự kiện trả lời (chỉ khi việc đang làm)
    const talk = t.shown && !t.onDay && long ? COMMENTS.findIndex(([re], i) => !used.comments.has(i) && re.test(`${t.item} ${title}`)) : -1
    if (talk >= 0 && used.comments.size < 3 && start + span * 0.4 < cut) {
      used.comments.add(talk)
      step(start + span * 0.36, () => post(customer, T(t, '/comments'), { content: COMMENTS[talk][1] }))
      step(start + span * 0.44, () => post(em, T(t, '/comments'), { content: COMMENTS[talk][2] }))
    }
    // Vướng mắc khi làm: nhân viên báo – quản lý ghi cách xử lý
    const trouble = !t.onDay && long ? ISSUES.findIndex(([re], i) => !used.issues.has(i) && re.test(` ${t.item} ${title}`)) : -1
    if (trouble >= 0 && used.issues.size < 2 && start + span * 0.6 < cut) {
      used.issues.add(trouble)
      const [, content, cause, solution] = ISSUES[trouble]
      let issue
      step(start + span * 0.47, async () => { issue = await post(owner, T(t, '/issues'), { content, cause, support_needed: 'Nhờ quản lý sự kiện xác nhận phương án' }) })
      step(start + span * 0.58, () => post(em, `${EV}/issues/${issue.id}/resolutions`, { solution, result: 'resolved', performer: owner.name, handled_at: iso(Date.now()) }))
    }

    // Trạng thái riêng của sự kiện trình diễn: một việc quá hạn đang vướng, một việc bị trả lại chờ làm tiếp
    let plan2 = steps
    if (e.main && !flags.late && t.evidence && long && t.d < cut && t.d > cut - 3 * DAY && t.quotation_item_id) {
      flags.late = t
      plan2 = [...steps.filter((x) => x.v <= start + span * 0.3), {
        v: t.d - 3 * H, run: () => post(owner, T(t, '/issues'), { content: 'Nhà cung cấp chưa gửi lại bản xác nhận', cause: 'Người phụ trách bên nhà cung cấp đang đi công tác', support_needed: 'Nhờ quản lý sự kiện gọi trực tiếp để chốt trong ngày' }),
      }]
    } else if (e.main && !flags.returned && t.evidence && long && start < cut - 1.5 * DAY && submit > cut) {
      flags.returned = t
      plan2 = steps.filter((x) => x.v <= start + span * 0.3 && x.v < cut - 23 * H)
      steps.length = 0
      hand(cut - 22 * H, 1); judge(cut - 5 * H, 'request_revision')
      plan2 = [...plan2, ...steps]
    } else if (!finished && submit < cut && review > cut - (e.main ? 1.3 : 0.6) * DAY) plan2 = steps.filter((x) => x.v < review) // vừa nộp, chờ đánh giá

    const before = reviewed
    for (const x of plan2.sort((a, b) => a.v - b.v)) if (x.v <= cut) await at(x.v, x.run)
    if (reviewed > before && proof) await recordCost(t, proof, review)
  }

  async function recordCost(t, { line, supplier, amount, report_id, file }, after) {
    const body = { cost_name: `Chi phí ${t.item.charAt(0).toLowerCase()}${t.item.slice(1)}`.slice(0, 200), amount, payment_method: 'bank_transfer', payee: supplier, evidence_report_id: report_id, evidence_file_id: file, cost_estimate_item_id: line.id }
    const byStaff = t.n % 2 === 0, when = Math.min(after + 40 * 60_000, cut)
    const cost = await at(when, (v) => post(byStaff ? t.owner : em, T(t, '/costs'), { ...body, paid_at: dateOf(v) }))
    if (byStaff && cost.status === 'pending' && !(e.main && when > cut - 3 * DAY)) await at(Math.min(when + 2 * H, cut), () => post(em, `${EV}/costs/${cost.id}/review`, { decision: 'approve' }))
  }

  // Mốc kiểm soát đã qua
  for (const m of await get(em, E('/milestones'))) {
    const dueAt = Math.max(Date.parse(m.due_at), time('planReview') + 3 * H)
    if (dueAt > Date.parse(m.due_at)) await patch(em, `${EV}/milestones/${m.id}`, { due_at: iso(dueAt) })
    if (dueAt < cut) await at(Math.max(office(dueAt), time('planReview') + 4 * H), () => patch(em, `${EV}/milestones/${m.id}`, { status: 'achieved', note: 'Đạt đúng hạn' }))
  }
  // Bản tin cho khách
  const news = [[S - 20 * DAY, 'Đã bắt đầu chuẩn bị', `Đội dự án đã chốt kế hoạch ${tasks.length} công việc cho ${e.name}. Quý khách xem tiến độ từng việc trong mục Công việc.`], [S - 2 * DAY, 'Lịch tổng duyệt', `Tổng duyệt lúc 15h ngày ${dateOf(S - DAY).split('-').reverse().join('/')} tại ${e.location}. Mời đại diện quý công ty tham dự.`]]
  for (const [when, title, content] of news) if (office(when) < cut) await at(office(when), () => post(em, E('/updates'), { title, content }))

  if (e.main) await extras()
  async function extras() {
    const ask = (when, body) => at(when, () => post(customer, E('/change-requests'), body))
    const live = await ask(cut - 6 * DAY, { category: 'technical', title: 'Thêm một máy quay cho phiên khai mạc', content: 'Nhờ bổ sung một máy quay cận cảnh sân khấu để phát lên màn hình LED.', priority: 'medium' })
    await at(cut - 5.6 * DAY, () => post(em, `${EV}/change-requests/${live.id}/messages`, { content: 'Dạ, bên em bổ sung được. Chi phí thêm 6.000.000 đ gồm máy quay và một kỹ thuật viên ạ.' }))
    await at(cut - 5 * DAY, () => post(em, `${EV}/change-requests/${live.id}/decision`, { status: 'accepted', cost_impact: 6_000_000, schedule_impact: 'Không ảnh hưởng', note: 'Khách đã đồng ý chi phí thêm' }))
    await at(cut - 4.9 * DAY, () => post(em, `${EV}/change-requests/${live.id}/cost-item`))
    const now = await get(em, E('/payments'))
    await at(cut - 4.8 * DAY, () => put(em, E('/payment-plan'), { installments: [...now.installments.map((i) => ({ id: i.id, name: i.name, amount: i.amount, due_date: i.due_date })), { name: 'Phát sinh: thêm máy quay', amount: 6_000_000, due_date: dateOf(S + 10 * DAY), change_request_id: live.id }] }))
    const seats = await ask(office(cut - DAY), { category: 'guest_count', title: 'Tăng thêm 15 khách mời', content: 'Bổ sung 15 khách từ chi nhánh Đà Nẵng, nhờ kiểm tra sức chứa và suất ăn.', priority: 'high' })
    await at(office(cut - DAY) + 2 * H, () => post(em, `${EV}/change-requests/${seats.id}/messages`, { content: 'Đã nhận yêu cầu, bên em đang kiểm tra với khách sạn và báo lại trong hôm nay ạ.' }))
    // Đợt 2: khách gửi chứng từ, quản lý đã ghi nhận, chờ Kế toán xác nhận
    const bytes = pdf('Uy nhiem chi', [['Su kien', e.name], ['Don vi tra tien', e.company], ['Noi dung', installments[1].name], ['So tien', `${installments[1].amount.toLocaleString('vi-VN')} VND`]])
    await at(cut - 8 * H, async () => { const f = await upload(customer, 'payment', installments[1].id, 'payment_proof', 'uy-nhiem-chi-dot-2.pdf', bytes); await post(customer, `${EV}/installments/${installments[1].id}/customer-proof`, { file_id: f }) })
    await pay(installments[1], cut - 6 * H, { confirm: false })
    // Góp ý mới của khách chưa được trả lời
    const open = []
    for (const t of tasks) { if (t.shown && t !== flags.late && (await get(em, E('/tasks'))).find((x) => x.id === t.id)?.status === 'in_progress') { open.push(t); break } }
    if (open[0]) await at(cut - 1.5 * H, () => post(customer, T(open[0], '/comments'), { content: 'Phần này dự kiến khi nào xong để tôi báo lại ban giám đốc?' }))
  }

  summary['Đã đánh giá'] = reviewed
  if (e.stage === 'paused') await at(cut + 2 * H, () => put(quanly, E('/status'), { status: 'paused', note: e.reason }))
  if (e.stage === 'completed') {
    if (reviewed !== tasks.length) throw new Error(`${e.name}: mới đánh giá ${reviewed}/${tasks.length} việc`)
    const settle = Math.max(lastReview, office(S + 3 * DAY))
    await pay(installments[1], office(settle + 10 * H))
    const close = office(settle + 2.4 * DAY)
    await report(close - DAY, e.redo)
    await at(close, () => post(quanly, E('/report/review'), { decision: 'approve', note: 'Số liệu khớp, đồng ý đóng sự kiện.' }))
    await at(close + 22 * H, () => post(customer, E('/review'), { rating: e.rating, comment: e.review }))
  }
  if (e.stage === 'ended' && e.reported) await report(NOW - 5 * H)
  done(summary)

  /** Quản lý sự kiện viết báo cáo tổng kết rồi gửi quản lý chung; `redo` = bị trả lại một lần */
  async function report(when, redo) {
    const { facts } = await get(em, E('/report'))
    const content = reportText(e, { redone, behind, estimate: facts.estimate_total, actual: facts.actual_cost, lines: facts.cost_lines })
    const send = async (body) => { await put(em, E('/report'), body); await post(em, E('/report/submit'), { acknowledge_warnings: true }) }
    if (redo) {
      await at(when - 20 * H, () => send({ ...content, lessons: '' }))
      await at(when - 16 * H, () => post(quanly, E('/report/review'), { decision: 'return', note: redo }))
    }
    await at(when, () => send(content))
  }
}

// ------------------------------------------------------------------ chạy kịch bản
console.log('2) Sự kiện...')
// Sự kiện đang chạy trước, đã hoàn tất sau: kịch bản phức tạp nhất lỗi thì biết sớm
const failed = []
const guard = async (name, run) => { try { await run() } catch (e) { failed.push(`${name}: ${e.message}`); console.log(`  ✗ ${name}: ${e.message}`) } }
for (const e of [...EVENTS.filter((x) => x.stage !== 'completed'), ...EVENTS.filter((x) => x.stage === 'completed')].sort((a, b) => !!b.main - !!a.main)) await guard(e.name, () => runEvent(e))
console.log('3) Hồ sơ chưa thành sự kiện...')
for (const e of REQUESTS) await guard(e.name ?? e.stage, async () => {
  const last = { new: 'request', received: 'receive', consulting: 'dossier', awaiting_quotation: 'submit', awaiting_customer: 'send', revision: 'revise', accepted: 'submit', approved: 'approve', rejected: 'submit', closed: 'contact2' }[e.stage]
  const { R, customer } = await runRequest(e, { T0: NOW - e.ago * DAY, T1: e.stage === 'rejected' || e.stage === 'closed' ? NOW - (e.ago - 2) * DAY : NOW - Math.min(0.3, e.ago / 3) * DAY, last })
  if (e.stage === 'rejected') await at(office(NOW - (e.ago - 3) * DAY), () => post(quanly, R('/reject'), { note: e.reason }))
  if (e.stage === 'closed') await at(office(NOW - (e.ago - 3) * DAY), () => put(customer, R('/status'), { status: 'closed', note: e.reason }))
  console.log(`  ✓ ${e.name ?? `${KINDS[e.kind].type} – ${customer.name}`} – ${e.stage}`)
})

// ------------------------------------------------------------------ dời thời gian ghi nhận về đúng kịch bản
console.log('4) Dời thời gian ghi nhận...')
await sleep(6000) // chờ thông báo gửi hết
writeFileSync(join(root, '.build', 'demo-segments.json'), JSON.stringify(segments))
const ts = (ms) => `'${iso(ms)}'::timestamptz`
const MAP = `
CREATE TEMP TABLE seg(r0 timestamptz PRIMARY KEY, r1 timestamptz, v0 timestamptz, v1 timestamptz);
INSERT INTO seg VALUES ${segments.map(([a, b, c, d]) => `(${ts(a)},${ts(b)},${ts(c)},${ts(d)})`).join(',\n')} ON CONFLICT DO NOTHING;
ANALYZE seg;
CREATE FUNCTION pg_temp.v(t timestamptz) RETURNS timestamptz LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT v0 + (v1 - v0) * (extract(epoch FROM least(t, r1) - r0) / greatest(extract(epoch FROM r1 - r0), 0.001))::float8 FROM seg WHERE r0 <= t ORDER BY r0 DESC LIMIT 1), t) $$;`
/** Mọi cột timestamptz GHI NHẬN (không đụng cột dự kiến / hạn) của các bảng dữ liệu */
const shift = (skipTables, skipColumns) => `
DO $do$ DECLARE r record; BEGIN
  FOR r IN SELECT c.table_name, string_agg(format('%I = pg_temp.v(%I)', c.column_name, c.column_name), ', ') AS sets
    FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
    WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.data_type = 'timestamp with time zone' AND c.table_name NOT LIKE '\\_sqlx%'
      AND c.table_name <> ALL('{${skipTables}}') AND c.column_name <> ALL('{${skipColumns}}') GROUP BY 1
  LOOP EXECUTE format('UPDATE %I SET %s', r.table_name, r.sets); END LOOP;
END $do$;`
const outbox = psql('Event Service', `BEGIN;${MAP}
${shift('catalog_items,event_packages,event_package_items,event_package_tasks,event_templates,event_template_items', 'planned_start_at,planned_end_at,due_at,due_date,start_time,end_time,expected_start_time,next_follow_up_at,next_attempt_at')}
${expectedTimes.map(([id, t]) => `UPDATE event_requests SET expected_start_time=${ts(t)} WHERE id='${id}';`).join('\n')}
UPDATE quotations SET valid_until = (coalesce(sent_at, created_at) + interval '15 day')::date;
DELETE FROM event_change_logs; -- dấu vết kỹ thuật khi dời ngày tổ chức
-- Script chạy sau hạn thật của sự kiện cũ nên bộ nhắc hạn báo nhầm việc đã xong, đợt đã thu: bỏ các nhắc đó
CREATE TEMP TABLE wrong AS SELECT o.id FROM outbox_events o WHERE (o.event_type = 'task.overdue' AND EXISTS (SELECT 1 FROM event_tasks t WHERE t.id = o.aggregate_id AND t.status = 'done'))
  OR (o.event_type LIKE 'payment.overdue%' AND EXISTS (SELECT 1 FROM payment_installments i WHERE i.id = o.aggregate_id AND i.status NOT IN ('pending', 'rejected', 'overdue')));
DELETE FROM task_progress_updates u USING event_tasks t WHERE u.task_id = t.id AND u.kind = 'overdue' AND t.status = 'done';
SELECT 'XOA ' || id FROM wrong;
DELETE FROM outbox_events WHERE id IN (SELECT id FROM wrong);
-- Báo cáo đã duyệt chốt số liệu theo giờ chạy script: tính lại ngày xong và số ngày trễ theo giờ của kịch bản
WITH task AS (
  SELECT r.event_id, x.ord, x.t, pg_temp.v((x.t->>'finished_at')::timestamptz) AS finished, e.due_date AS due
  FROM event_reports r, jsonb_array_elements(r.snapshot->'tasks') WITH ORDINALITY x(t, ord) JOIN event_tasks e ON e.id = (x.t->>'id')::uuid),
fixed AS (SELECT event_id, ord, greatest(0, (finished AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - (due AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS late, finished, t FROM task),
total AS (SELECT event_id, count(*) FILTER (WHERE late > 0) AS late, count(*) AS n, jsonb_agg(t || jsonb_build_object('finished_at', finished, 'days_late', coalesce(late, 0)) ORDER BY ord) AS tasks FROM fixed GROUP BY 1)
UPDATE event_reports r SET snapshot = r.snapshot || jsonb_build_object('tasks', total.tasks, 'tasks_late', total.late, 'tasks_on_time', total.n - total.late, 'as_of', r.reviewed_at) FROM total WHERE total.event_id = r.event_id;
COMMIT;
SELECT id || ' ' || to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM outbox_events;`)
psql('File Service', `BEGIN;${MAP}${shift('', '')}COMMIT;`)
// Thông báo: theo thời điểm của việc sinh ra nó; cũ hơn 1 ngày coi như đã xem
const wrong = outbox.split(/\r?\n/).filter((l) => l.startsWith('XOA ')).map((l) => l.slice(4).trim())
const rows = outbox.split(/\r?\n/).filter((l) => l && !l.startsWith('XOA ')).map((l) => l.trim().split(' '))
const staffIds = [admin, quanly, ...Object.values(managers), ...TEAM.map((m) => m.user), ketoan, cskh].map((u) => u.id)
psql('Notification Service', `BEGIN;
DELETE FROM notification_reads WHERE notification_id IN (SELECT id FROM notifications WHERE source_event_id::text = ANY('{${wrong}}'));
DELETE FROM notifications WHERE source_event_id::text = ANY('{${wrong}}');
DELETE FROM email_logs WHERE source_event_id::text = ANY('{${wrong}}');
CREATE TEMP TABLE src(id text PRIMARY KEY, t timestamptz);
INSERT INTO src VALUES ${rows.map(([id, t]) => `('${id}','${t}')`).join(',')};
UPDATE notifications n SET created_at = src.t FROM src WHERE n.source_event_id::text = src.id;
UPDATE email_logs n SET created_at = src.t, sent_at = CASE WHEN sent_at IS NULL THEN NULL ELSE src.t END FROM src WHERE n.source_event_id::text = src.id;
INSERT INTO notification_reads(notification_id, user_id, read_at)
  SELECT n.id, u.id, n.created_at + interval '2 hour' FROM notifications n JOIN LATERAL (
    SELECT n.recipient_id AS id WHERE n.recipient_id IS NOT NULL UNION SELECT unnest('{${staffIds}}'::uuid[]) WHERE n.recipient_permission IS NOT NULL) u ON true
  WHERE n.created_at < now() - interval '1 day' ON CONFLICT DO NOTHING;
COMMIT;`)

console.log(failed.length ? `\n✗ XONG, có ${failed.length} mục lỗi:\n${failed.join('\n')}` : '\n✓ XONG')
console.table(stats)
console.log(`Hồ sơ chưa thành sự kiện: ${REQUESTS.length}. Thời gian chạy: ${Math.round((Date.now() - NOW) / 60_000)} phút`)
console.log('Mật khẩu mọi tài khoản: DEMO_PASSWORD trong .build/demo-env/demo.env')
