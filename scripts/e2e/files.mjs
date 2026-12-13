// T-300 File Service – kiểm thử e2e (kho local, URL nội dung đã ký). Dữ liệu thật, email @evora.test (SMTP off).
// Dùng: node scripts/e2e/files.mjs  (cần Identity 8081 + Event 8083 + File 8084 đang chạy)
// TỰ DỌN (PM 06/11): đếm mọi bảng 3 DB trước khi chạy; finally xóa mọi thứ script tạo (user @evora.test, phiên đăng nhập
// của lần chạy, hồ sơ/báo giá/sự kiện/lịch sử/thông báo, files/file_attachments + tệp trong kho local) rồi đối chiếu số bản ghi.
// Phủ: luồng upload-intent → PUT → complete → download; 403 người ngoài; khách chỉ thấy tệp được chia sẻ;
//      đổi đuôi .exe→.pdf, quá dung lượng, tên ../../x, đuôi không cho phép; chữ ký sai / sửa hạn / sai phương thức → 403;
//      Event /internal/access không có khóa nội bộ → 404. (URL hết hạn sau 5 phút: unit test local::signature_is_bound…)
import { readFileSync, rmSync } from 'node:fs'
import { counts, diff, sql } from './lib-db.mjs'
import { settleOutbox } from './notify.mjs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backendModeNotice, serviceEnvFile } from './guard.mjs'
// T-704: in chế độ backend (dev/test), đọc .env theo chế độ đó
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
// URL nội dung trả về dạng /api/files/... (qua proxy); gọi thẳng service thì đổi sang http://127.0.0.1:8084/files/...
const direct = (url) => url.replace(/^\/api\/files/, `${FS}/files`)
const pdf = (n) => { const b = Buffer.alloc(n, 0x78); b.write('%PDF-1.7\n'); return b }

// ---- Mốc trước khi chạy ----
// T-310: có Notification Service thì đối chiếu cả DB của nó
const hasNotification = (() => { try { counts('notification'); return true } catch { return false } })()
const DB_LIST = ['identity', 'event', 'file', ...(hasNotification ? ['notification'] : [])]
const before = Object.fromEntries(DB_LIST.map((db) => [db, counts(db)]))
const startedAt = sql('identity', 'select now()')[0][0]
const created = { users: [], emails: [], request: null, quotation: null, event: null }
console.log(`Mốc: users=${before.identity.users}, hồ sơ=${before.event.event_requests}, sự kiện=${before.event.events}, files=${before.file.files ?? 0}`)
let failedEarly = null
try {
const admin = await login('admin@evora.vn')
const cskh = await login('ha.tran@evora.vn')
const manager = await login('bao.pham@evora.vn')
const outsider = await login('huy.hoang@evora.vn') // event_staff không thuộc sự kiện

const emEmail = `event_manager-f-${Date.now().toString(36)}@evora.test`
const em = await call(`${ID}/users/staff`, 'POST', { full_name: 'QLSK tệp', email: emEmail, phone: '09' + String(Date.now()).slice(-8), date_of_birth: '1992-01-01', id_number: '1' + String(Date.now()).slice(-11), address: 'Hà Nội, Việt Nam', role_code: 'event_manager', password: PASSWORD }, admin)
if (em.status !== 201) throw new Error('tạo QLSK lỗi ' + JSON.stringify(em.data))
created.users.push(em.data.user.id); created.emails.push(emEmail)
const emToken = await login(emEmail)

const cemail = `fs-${Date.now().toString(36)}@evora.test`
created.emails.push(cemail)
await call(`${ID}/auth/register`, 'POST', { email: cemail, password: 'Khach-tam-123', full_name: 'Khách tệp', phone: '0912000555' })
await call(`${ID}/auth/verify-registration`, 'POST', { email: cemail, otp: devOtp(cemail) })
const customer = await login(cemail, 'Khach-tam-123')
created.users.push(sub(customer))

// Dựng 1 sự kiện (QLSK = em) – event_document gắn thẳng vào sự kiện
const req = (await call(`${EV}/requests`, 'POST', { requester_name: 'Khách tệp', requester_email: cemail, requester_phone: '0912000555', event_type: 'Hội nghị T300', expected_start_time: day(40), guest_count: 80, expected_budget: 90_000_000 }, customer)).data
created.request = req.id
const R = (p = '') => `${EV}/requests/${req.id}${p}`
await call(R('/receive'), 'POST', {}, cskh)
await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(R('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Hội nghị', organization_format: 'Hội nghị', expected_location: 'Hà Nội', audience: 'KH', service_groups: ['MC'] }, cskh)
await call(R('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
await call(R('/evaluations'), 'POST', { priority: 'high', result: 'accept', scope_note: 'OK' }, manager)
const q = (await call(R('/quotations'), 'POST', { valid_until: day(10).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 50%', items: [{ item_name: 'Gói', unit: 'Gói', quantity: 1, unit_price: 50_000_000 }] }, manager)).data
created.quotation = q.id
await call(`${EV}/quotations/${q.id}/send`, 'POST', null, manager)
await call(`${EV}/quotations/${q.id}/responses`, 'POST', { response_type: 'accepted' }, customer)
await call(R('/approve'), 'POST', null, manager) // 06/12: Quản lý duyệt hồ sơ trước khi tạo sự kiện
const event = (await call(R('/events'), 'POST', { quotation_id: q.id, name: 'Hội nghị T300', event_manager_id: em.data.user.id, start_time: day(40), end_time: day(40.2) }, manager)).data
created.event = event.id
check('Chuẩn bị: sự kiện đã tạo', event.status, 'new')

const intent = (token, file_name, size_bytes, extra = {}) => call(`${FS}/files/upload-intents`, 'POST', { file_name, size_bytes, entity_type: 'event_document', entity_id: event.id, document_type: 'contract', ...extra }, token)
const put = (url, body, type = 'application/pdf') => fetch(direct(url), { method: 'PUT', headers: { 'content-type': type }, body })

// 1) Luồng chuẩn
const ok = await intent(emToken, 'Hợp đồng.pdf', 2048, { customer_visible: true })
check('Xin URL tải lên (QLSK) → 201', ok.status, 201)
check('…URL nội dung đã ký, hạn 300 s', `${ok.data.upload_url.includes('/content?exp=')} ${ok.data.expires_in}`, 'true 300')
check('PUT nội dung → 200', (await put(ok.data.upload_url, pdf(2048))).status, 200)
const done = await call(`${FS}/files/${ok.data.file_id}/complete`, 'POST', null, emToken)
check('Hoàn tất → active', `${done.status} ${done.data?.status}`, '200 active')
const dl = await call(`${FS}/files/${ok.data.file_id}/download-url`, 'GET', null, customer)
check('Khách lấy URL tải tệp được chia sẻ → 200', dl.status, 200)
const got = await fetch(direct(dl.data.url))
const bytes = Buffer.from(await got.arrayBuffer())
check('Tải xuống đúng nội dung', `${got.status} ${bytes.equals(pdf(2048))}`, '200 true')
check('…Content-Disposition attachment', (got.headers.get('content-disposition') || '').startsWith('attachment;'), true)

// 2) Phân quyền
check('Người ngoài xin URL tải lên → 403', (await intent(outsider, 'a.pdf', 10)).status, 403)
check('Người ngoài lấy URL tải xuống → 403', (await call(`${FS}/files/${ok.data.file_id}/download-url`, 'GET', null, outsider)).status, 403)
check('Khách tải tài liệu sự kiện lên → 403', (await intent(customer, 'a.pdf', 10)).status, 403)
check('Không đăng nhập → 401', (await call(`${FS}/files/upload-intents`, 'POST', { file_name: 'a.pdf', size_bytes: 1, entity_type: 'event_document', entity_id: event.id })).status, 401)
const hidden = await intent(emToken, 'Nội bộ.pdf', 100)
await put(hidden.data.upload_url, pdf(100))
await call(`${FS}/files/${hidden.data.file_id}/complete`, 'POST', null, emToken)
check('Khách lấy URL tệp nội bộ → 403', (await call(`${FS}/files/${hidden.data.file_id}/download-url`, 'GET', null, customer)).status, 403)
const listStaff = await call(`${FS}/files?entity_type=event_document&entity_id=${event.id}`, 'GET', null, emToken)
const listCustomer = await call(`${FS}/files?entity_type=event_document&entity_id=${event.id}`, 'GET', null, customer)
check('Danh sách: QLSK thấy 2, khách thấy 1', `${listStaff.data?.length} ${listCustomer.data?.length}`, '2 1')

// 3) Tệp xấu
const exe = await intent(emToken, 'bao-gia.pdf', 64)
const mz = Buffer.alloc(64, 0x41); mz.write('MZ')
await put(exe.data.upload_url, mz)
const rejected = await call(`${FS}/files/${exe.data.file_id}/complete`, 'POST', null, emToken)
check('Đổi đuôi .exe → .pdf bị từ chối (422 FILE_REJECTED)', `${rejected.status} ${rejected.data?.code}`, '422 FILE_REJECTED')
check('Quá 20 MB → 413', (await intent(emToken, 'lon.pdf', 20 * 1024 * 1024 + 1)).status, 413)
check('Tên ../../x.pdf → 400', (await intent(emToken, '../../x.pdf', 10)).status, 400)
check('Đuôi .exe → 422', (await intent(emToken, 'setup.exe', 10)).status, 422)
const mismatch = await intent(emToken, 'c.pdf', 10)
check('PUT sai Content-Type → 400', (await put(mismatch.data.upload_url, pdf(10), 'image/png')).status, 400)
check('PUT sai kích thước → 400', (await put(mismatch.data.upload_url, pdf(11))).status, 400)

// 4) Chữ ký URL
const u = new URL(direct(mismatch.data.upload_url))
const tampered = new URL(u); tampered.searchParams.set('sig', u.searchParams.get('sig').replace(/.$/, (c) => (c === '0' ? '1' : '0')))
check('Chữ ký bị sửa → 403', (await fetch(tampered, { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: pdf(10) })).status, 403)
const longer = new URL(u); longer.searchParams.set('exp', String(Number(u.searchParams.get('exp')) + 3600))
check('Tự kéo dài hạn → 403', (await fetch(longer, { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: pdf(10) })).status, 403)
check('Dùng URL tải lên để GET → 403', (await fetch(u)).status, 403)

// 5a) CORS preflight (T-300 Q6b): origin giao diện được phép, origin lạ không; qua proxy Vite nếu đang chạy
const preflight = async (base, origin) => (await fetch(`${base}/files/upload-intents`.replace('/api/files/files', '/api/files'), { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' } })).headers.get('access-control-allow-origin')
check('CORS preflight File Service – origin giao diện', await preflight(FS, 'http://localhost:5173'), 'http://localhost:5173')
check('CORS preflight File Service – origin lạ bị chặn', await preflight(FS, 'http://evil.example'), null)
const viteUp = await fetch('http://127.0.0.1:5173/', { signal: AbortSignal.timeout(2000) }).then(() => true, () => false)
// Preflight hợp lệ trả 200 hoặc 204 (Tester code-d8 15/11: File Service trả 204 qua proxy Vite)
if (viteUp) check('Proxy Vite /api/files → File Service (OPTIONS 200/204)', [200, 204].includes((await fetch('http://127.0.0.1:5173/api/files/upload-intents', { method: 'OPTIONS', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST' } })).status), true)
else console.log('SKIP  Proxy Vite: Vite không chạy (kiểm lại ở T-304 khi làm giao diện)')

// 5) Endpoint nội bộ của Event không mở cho người dùng
check('Event /internal/access không có khóa nội bộ → 404', (await call(`${EV}/internal/access?entity_type=event_document&entity_id=${event.id}&action=view`, 'GET', null, emToken)).status, 404)

// 6) Xóa mềm
check('Người ngoài xóa → 403', (await call(`${FS}/files/${ok.data.file_id}`, 'DELETE', null, outsider)).status, 403)
check('QLSK xóa (mềm) → 204', (await call(`${FS}/files/${ok.data.file_id}`, 'DELETE', null, emToken)).status, 204)
check('Tệp đã xóa không tải được → 404', (await call(`${FS}/files/${ok.data.file_id}/download-url`, 'GET', null, emToken)).status, 404)

} catch (error) {
  failedEarly = error
  console.log('LỖI giữa chừng:', error.message)
} finally {
  await cleanup()
}

async function cleanup() {
  console.log('\n---- Dọn dữ liệu đã tạo ----')
  const uuids = (list) => list.filter(Boolean).map((id) => `'${id}'`).join(',') || 'NULL'
  const users = uuids(created.users)
  const emails = created.emails.map((e) => `'${e}'`).join(',') || 'NULL'
  // File Service: bản ghi + tệp trong kho local
  const fileEnv = env(serviceEnvFile('File Service'))
  const store = fileEnv.FILE_STORAGE_ROOT, tag = fileEnv.FILE_STORAGE_ENV || 'dev'
  const files = sql('file', `select id, storage_key from files where uploaded_by in (${users})`)
  for (const [id, key] of files) for (const k of [key, `incoming/${tag}/${id}`]) rmSync(join(store, k), { force: true })
  sql('file', `delete from files where uploaded_by in (${users})`) // file_attachments xóa theo (CASCADE)
  // Event: thông báo + lịch sử theo đối tượng, rồi sự kiện → báo giá → hồ sơ (bảng con xóa theo CASCADE)
  const ids = [created.request, created.quotation, created.event].filter(Boolean)
  const linkMatch = ids.map((id) => `position('${id}' in coalesce(link,'')) > 0`).join(' or ') || 'false'
  sql('event', `delete from notifications where recipient_id in (${users}) or ${linkMatch}`)
  // T-310: sự kiện outbox do lần chạy sinh ra (theo đối tượng hoặc người nhận) + bản ghi tương ứng bên Notification
  await settleOutbox()
  const userMatch = created.users.filter(Boolean).map((u) => `position('${u}' in payload::text) > 0`).join(' or ') || 'false'
  const outboxIds = sql('event', `select id from outbox_events where aggregate_id in (${uuids(ids)}) or ${userMatch}`).map(([id]) => id)
  if (hasNotification) {
    sql('notification', `delete from notifications where source_event_id in (${uuids(outboxIds)}) or recipient_id in (${users})`)
    sql('notification', `delete from email_logs where source_event_id in (${uuids(outboxIds)})`)
    sql('notification', `delete from processed_events where event_id in (${uuids(outboxIds)})`)
  }
  sql('event', `delete from outbox_events where id in (${uuids(outboxIds)})`)
  sql('event', `delete from status_histories where entity_id in (${uuids(ids)}) or actor_id in (${users})`)
  sql('event', `delete from events where id in (${uuids([created.event])})`)
  sql('event', `delete from quotation_responses where quotation_id in (${uuids([created.quotation])})`)
  sql('event', `delete from quotations where id in (${uuids([created.quotation])})`)
  sql('event', `delete from event_requests where id in (${uuids([created.request])})`)
  // Identity: phiên/đăng nhập của lần chạy (kể cả của tài khoản thật đã dùng để kiểm thử – user agent của Node), user test
  const ours = `(user_agent is null or user_agent ilike 'node%' or user_agent ilike 'undici%')`
  sql('identity', `delete from refresh_tokens where created_at >= '${startedAt}' and ${ours}`)
  sql('identity', `delete from login_attempts where (attempted_at >= '${startedAt}' and ${ours}) or user_id in (${users}) or email in (${emails})`)
  sql('identity', `delete from pending_registrations where email in (${emails})`)
  sql('identity', `delete from account_audit_logs where target_id in (select id from users where id in (${users}) or email in (${emails}))`)
  sql('identity', `delete from users where id in (${users}) or email in (${emails})`)
  // Đối chiếu
  let clean = true
  for (const db of DB_LIST) {
    const changed = diff(before[db], counts(db))
    for (const d of changed) console.log(`  ✗ ${db}.${d.table}: trước ${d.before}, sau ${d.after}`)
    if (changed.length) clean = false
  }
  const total = (db, c) => Object.values(c).reduce((a, b) => a + b, 0)
  for (const db of DB_LIST) console.log(`  ${db}: trước ${total(db, before[db])} bản ghi, sau ${total(db, counts(db))} bản ghi`)
  console.log(clean ? '✓ Số bản ghi mọi bảng (Identity, Event, File) bằng trước khi chạy' : '✗ Còn chênh lệch – xem các dòng trên')
  results.push(clean)
}

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} ca đạt`)
process.exit(passed === results.length && !failedEarly ? 0 : 1)
