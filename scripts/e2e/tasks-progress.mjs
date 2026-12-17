// T-304/T-305 (UC-11/UC-12) – e2e Tester code-67 (07/11), theo API đã chốt. Chạy trên DB dev (chủ đồ án 07/11); dữ liệu @evora.test, dọn ở T-707.
// 07/11: UC-11 theo API T-304, UC-12 theo API T-305 đã chốt (không còn giả định). Khi được chạy e2e trên DB dev: chuyển sang
// scripts/e2e/tasks-progress.mjs và nối vào run-all.mjs.
// UC: references/usecase-v2.0.txt dòng 622–781. Dùng: node scripts/e2e/tasks-progress.mjs (backend chế độ TEST, có File 8084).
// Phủ: chỉ người được giao thao tác (IDOR), bắt đầu/cập nhật tiến độ (8a)/báo vấn đề (8b), minh chứng qua File Service
//      (10b loại/dung lượng), gửi xác nhận thiếu kết quả (10a), QLSK xác nhận / yêu cầu làm lại bắt buộc lý do (12a),
//      nhắc nhở (7a), trễ hạn + gia hạn / phân công lại có lịch sử (7b), thông báo, khách chỉ thấy việc được chia sẻ.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backendModeNotice, serviceEnvFile } from './guard.mjs'
import { sql } from './lib-db.mjs'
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
const check = (name, actual, expected) => { const ok = String(actual) === String(expected); results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${typeof actual === 'string' && actual.length > 90 ? actual.slice(0, 90) + '…' : actual}${ok ? '' : ` (mong đợi ${expected})`}`) }
const login = async (e, p = PASSWORD) => (await call(`${ID}/auth/login`, 'POST', { email: e, password: p })).data.access_token
const sub = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub
const day = (d) => new Date(Date.now() + d * 864e5).toISOString()
// T-310 (Q-T310-4): thông báo đọc từ Notification Service 8085; đợi outbox (vòng 2 s) trước khi so số lượng
const NS = 'http://127.0.0.1:8085'
const notes = async (tok) => { await new Promise((r) => setTimeout(r, 3000)); return (await call(`${NS}/notifications?limit=100`, 'GET', null, tok)).data ?? [] }
// So theo id (không theo số lượng): người dùng nhiều thông báo thì danh sách chạm giới hạn 100, số lượng không tăng nữa
const noteIds = async (tok) => new Set((await notes(tok)).map((n) => n.id))
const hasNew = async (tok, before) => (await notes(tok)).some((n) => !before.has(n.id))
const direct = (url) => url.replace(/^\/api\/files/, `${FS}/files`)
const pdf = (n) => { const b = Buffer.alloc(n, 0x78); b.write('%PDF-1.7\n'); return b }

// ---------- Dựng dữ liệu: sự kiện in_progress, t1 → staff, t2 → staff2 (cùng khuôn staffing.mjs) ----------
const admin = await login('admin@evora.vn')
const cskh = await login('ha.tran@evora.vn')
const manager = await login('bao.pham@evora.vn')
const staff = await login('mai.bui@evora.vn')
const staff2 = await login('huy.hoang@evora.vn')
const mkStaff = async (tag, role) => {
  const d = { a: '1', b: '2' }[tag] ?? '3'
  const email = `${role}-${tag}-${Date.now().toString(36)}@evora.test`
  const r = await call(`${ID}/users/staff`, 'POST', { full_name: `${role} ${tag}`, email, phone: '09' + String(Date.now()).slice(-7) + d, date_of_birth: '1992-01-01', id_number: '1' + String(Date.now()).slice(-10) + d, address: 'Hà Nội, Việt Nam', role_code: role, password: PASSWORD }, admin)
  if (r.status !== 201) throw new Error(`tạo ${role} lỗi ` + JSON.stringify(r.data))
  return { id: r.data.user.id, email, token: await login(email) }
}
const emA = await mkStaff('a', 'event_manager') // QLSK phụ trách
const emB = await mkStaff('b', 'event_manager') // QLSK khác
const cemail = `tp-${Date.now().toString(36)}@evora.test`
await call(`${ID}/auth/register`, 'POST', { email: cemail, password: 'Khach-tam-123', full_name: 'Khách UC11', phone: '0912000666' })
await call(`${ID}/auth/verify-registration`, 'POST', { email: cemail, otp: devOtp(cemail) })
const customer = await login(cemail, 'Khach-tam-123')

const req = (await call(`${EV}/requests`, 'POST', { requester_name: 'Khách UC11', requester_email: cemail, requester_phone: '0912000666', event_type: 'Hội thảo UC11', expected_start_time: day(45), guest_count: 100, expected_budget: 150_000_000 }, customer)).data
const R = (p = '') => `${EV}/requests/${req.id}${p}`
await call(R('/receive'), 'POST', {}, cskh)
await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(R('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Hội thảo', organization_format: 'Hội thảo', expected_location: 'Hà Nội', audience: 'KH', service_groups: ['MC'] }, cskh)
await call(R('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
await call(R('/evaluations'), 'POST', { priority: 'high', result: 'accept', scope_note: 'OK' }, manager)
const q = (await call(R('/quotations'), 'POST', { valid_until: day(10).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 50%', items: [{ item_name: 'Gói', unit: 'Gói', quantity: 1, unit_price: 60_000_000 }] }, manager)).data
await call(`${EV}/quotations/${q.id}/send`, 'POST', null, manager)
await call(`${EV}/quotations/${q.id}/responses`, 'POST', { response_type: 'accepted' }, customer)
await call(R('/approve'), 'POST', null, manager) // 06/12: Quản lý duyệt hồ sơ trước khi tạo sự kiện
const event = (await call(R('/events'), 'POST', { quotation_id: q.id, name: 'Hội thảo UC11', event_manager_id: emA.id, start_time: day(45), end_time: day(45.2) }, manager)).data
const E = (p = '') => `${EV}/events/${event.id}${p}`
const resource = [{ type: 'personnel', name: 'Kỹ thuật', quantity: 2, unit: 'người' }]
const phase = { key: 'p1', name: 'Chuẩn bị', planned_start_at: day(1), planned_end_at: day(40), objective: 'Dàn dựng', note: null }
const task = (title, visible) => ({ id: null, phase_key: 'p1', title, description: 'Yêu cầu: hoàn tất trước tổng duyệt', planned_start_at: day(2), due_date: day(30), priority: 'high', is_customer_visible: visible, planned_resources: resource })
const team = [{ user_id: sub(staff) }, { user_id: sub(staff2) }]
const plan = await call(E('/plan'), 'PUT', { summary: 'KH hội thảo', team, phases: [phase], tasks: [{ ...task('Âm thanh', true), quotation_item_id: q.items[0].id, lead_id: sub(staff) }, { ...task('Hậu cần nội bộ', false), lead_id: sub(staff2), requires_evidence: false }] }, emA.token)
// Lấy theo tên: thứ tự trả về không cố định khi hai việc cùng thời hạn
const [t1, t2] = ['Âm thanh', 'Hậu cần nội bộ'].map((title) => plan.data.tasks.find((t) => t.title === title).id)
await call(E('/plan/submit'), 'POST', null, emA.token)
// Phân công nằm trong kế hoạch: Quản lý xác nhận = phân công có hiệu lực
await call(E('/plan/review'), 'POST', { decision: 'approve' }, manager)
check('Chuẩn bị: sự kiện in_progress', (await call(E('/status'), 'PUT', { status: 'in_progress' }, emA.token)).data?.status, 'in_progress')

const T = (id, p = '') => `${EV}/tasks/${id}${p}`

// ================= UC-11 (API chốt – tasks/T-304.md "Thiết kế API" + PM trả lời Q1–Q5) =================
// Ca Q1 (sự kiện `assigned` nhưng chưa hoàn tất phân công → start 422) cần một sự kiện thứ hai – dựng khi chuyển sang scripts/e2e.
// 1–2. Công việc của tôi
const mine = await call(`${EV}/tasks/mine`, 'GET', null, staff)
check('UC-11 B1-2: GET /tasks/mine → 200', mine.status, 200)
check('…có t1 (được giao)', (mine.data ?? []).some((t) => t.id === t1), true)
check('…KHÔNG có t2 (giao người khác)', (mine.data ?? []).some((t) => t.id === t2), false)
// 3–4. Chi tiết: người được giao / QLSK / Quản lý; khác ⇒ 404 (không lộ tồn tại)
check('B3-4: người được giao GET /tasks/{t1} → 200', (await call(T(t1), 'GET', null, staff)).status, 200)
check('QLSK phụ trách GET /tasks/{t1} → 200', (await call(T(t1), 'GET', null, emA.token)).status, 200)
check('Nhân viên KHÁC GET /tasks/{t1} → 404', (await call(T(t1), 'GET', null, staff2)).status, 404)
check('QLSK không phụ trách GET → 404', (await call(T(t1), 'GET', null, emB.token)).status, 404)
check('Khách GET → 404', (await call(T(t1), 'GET', null, customer)).status, 404)

// IDOR thao tác ghi ⇒ 404; chưa bắt đầu ⇒ 409
check('Nhân viên KHÁC bắt đầu t1 → 404', (await call(T(t1, '/start'), 'POST', {}, staff2)).status, 404)
check('QLSK không phụ trách bắt đầu t1 → 404', (await call(T(t1, '/start'), 'POST', {}, emB.token)).status, 404)
check('Tiến độ khi CHƯA bắt đầu (assigned) → 409', (await call(T(t1, '/progress'), 'PUT', { progress_percent: 10, note: 'x' }, staff)).status, 409)

// 5–6. Bắt đầu
// Đồng thời (T-307): 3 lần "Bắt đầu" song song → đúng 1 thành công, còn lại 409 (FOR UPDATE + WHERE status)
const startRace = await Promise.all([1, 2, 3].map(() => call(T(t1, '/start'), 'POST', { note: 'Bắt đầu khảo sát' }, staff)))
check('Đồng thời: 3 lần bắt đầu song song → 1 thành công + 2×409', startRace.map((r) => (r.status < 300 ? 'ok' : r.status)).sort().join(','), '409,409,ok')
const started = startRace.find((r) => r.status < 300) ?? startRace[0]
check('B5-6: bắt đầu → in_progress', `${started.status < 300} ${started.data?.status}`, 'true in_progress')
check('Đồng thời: chỉ 1 bản kind=start', ((await call(T(t1, '/updates'), 'GET', null, emA.token)).data ?? []).filter((u) => u.kind === 'start').length, 1)
check('B6/Q4: GET /tasks/{id} trả thời điểm bắt đầu', /start(ed)?_at"\s*:\s*"\d{4}-/.test(JSON.stringify((await call(T(t1), 'GET', null, staff)).data ?? {})), true)
check('Bắt đầu lần 2 → 409', (await call(T(t1, '/start'), 'POST', {}, staff)).status, 409)

// 7, 8a. Tiến độ 0–99, note bắt buộc, KHÔNG nhận status
for (const [body, n] of [[{ progress_percent: -1, note: 'x' }, '-1'], [{ progress_percent: 100, note: 'x' }, '100'], [{ progress_percent: 'abc', note: 'x' }, 'chữ'], [{ progress_percent: 30 }, 'thiếu note'], [{ progress_percent: 30, note: '' }, 'note rỗng']])
  check(`8a: tiến độ ${n} → 400/422`, [400, 422].includes((await call(T(t1, '/progress'), 'PUT', body, staff)).status), true)
// Q-T304-6: gửi kèm status khác in_progress → 422 kèm hướng dẫn "Dùng Bắt đầu / Gửi xác nhận hoàn thành"
for (const st of ['done', 'issue', 'pending_review']) {
  const r = await call(T(t1, '/progress'), 'PUT', { progress_percent: 40, note: 'Đã khảo sát', status: st }, staff)
  check(`Q-T304-6: progress kèm status=${st} → 422`, r.status, 422)
  // Dev 07/11: details = 'Không đổi trạng thái công việc qua cập nhật tiến độ – dùng "Bắt đầu thực hiện" hoặc "Gửi xác nhận hoàn thành"'
  check(`…VALIDATION_ERROR + hướng dẫn (${st})`, r.data?.code === 'VALIDATION_ERROR' && /Bắt đầu thực hiện/.test(r.data?.details ?? '') && /Gửi xác nhận hoàn thành/.test(r.data?.details ?? ''), true)
}
check('…công việc KHÔNG đổi trạng thái', (await call(T(t1), 'GET', null, staff)).data?.status, 'in_progress')
check('Q-T304-6: kèm status=in_progress (trùng hiện tại) → chấp nhận', (await call(T(t1, '/progress'), 'PUT', { progress_percent: 40, note: 'Đã khảo sát', status: 'in_progress' }, staff)).status < 300, true)
check('8a: cập nhật 60% + kết quả tạm', (await call(T(t1, '/progress'), 'PUT', { progress_percent: 60, note: 'Đã lắp loa', interim_result: 'Thử âm OK' }, staff)).status < 300, true)
check('8a4: vẫn in_progress', (await call(T(t1), 'GET', null, staff)).data?.status, 'in_progress')
const upd = (await call(T(t1, '/updates'), 'GET', null, emA.token)).data ?? []
check('8a5: QLSK đọc /updates có start + progress', upd.some((u) => u.kind === 'start') && upd.some((u) => u.kind === 'progress'), true)
check('Nhân viên KHÁC tiến độ t1 → 404', (await call(T(t1, '/progress'), 'PUT', { progress_percent: 90, note: 'x' }, staff2)).status, 404)
check('Nhân viên khác GET /updates → 404', (await call(T(t1, '/updates'), 'GET', null, staff2)).status, 404)

// 8b. Báo vấn đề → event_issues, giữ in_progress, outbox task.issue_reported → QLSK
const n0 = (await notes(emA.token)).length
check('8b: thiếu content → 422', (await call(T(t1, '/issues'), 'POST', { content: '' }, staff)).status, 422)
check('8b: báo vấn đề → 201', (await call(T(t1, '/issues'), 'POST', { content: 'Thiếu micro không dây', cause: 'NCC giao trễ', support_needed: 'Mượn kho' }, staff)).status, 201)
check('8b7: vẫn in_progress', (await call(T(t1), 'GET', null, staff)).data?.status, 'in_progress')
check('8b6: event_issues có bản ghi (DB)', Number(sql('event', `select count(*) from event_issues where task_id='${t1}'`)[0][0]) >= 1, true)
check('8b7: QLSK nhận thông báo vấn đề', (await notes(emA.token)).length > n0, true)
check('Nhân viên khác báo vấn đề t1 → 404', (await call(T(t1, '/issues'), 'POST', { content: 'x' }, staff2)).status, 404)

// 8. Báo cáo + minh chứng: File entity_type=task_progress, entity_id=report_id (ERD A.40)
const rep = await call(T(t1, '/reports'), 'POST', { result: 'Nháp kết quả' }, staff)
check('B8: tạo báo cáo → report_id', rep.status < 300 && !!rep.data?.report_id, true)
const reportId = rep.data?.report_id
check('Nhân viên khác tạo báo cáo t1 → 404', (await call(T(t1, '/reports'), 'POST', {}, staff2)).status, 404)
const intent = (tok, file_name, size_bytes) => call(`${FS}/files/upload-intents`, 'POST', { file_name, size_bytes, entity_type: 'task_progress', entity_id: reportId, document_type: 'evidence' }, tok)
const noFile = await call(T(t1, '/submit-completion'), 'POST', { report_id: reportId, result: 'Xong' }, staff)
check('10a/Q2: gửi khi CHƯA có minh chứng → 422', noFile.status, 422)
check('10a2: …liệt kê trường thiếu (missing)', Array.isArray(noFile.data?.missing) && noFile.data.missing.length > 0, true)
check('10a: result rỗng → 422', (await call(T(t1, '/submit-completion'), 'POST', { report_id: reportId, result: '' }, staff)).status, 422)
check('10b: nhân viên khác xin tải minh chứng cho báo cáo t1 → 403/404', [403, 404].includes((await intent(staff2, 'a.pdf', 2048)).status), true)
check('10b: đuôi .exe → 422', (await intent(staff, 'virus.exe', 2048)).status, 422)
check('10b: quá dung lượng → 413/422', [413, 422].includes((await intent(staff, 'big.pdf', 200 * 1024 * 1024)).status), true)
// Dev 07/11: chỉ document_type=evidence được tính là minh chứng; hóa đơn (invoice) không thay được minh chứng
const inv = await call(`${FS}/files/upload-intents`, 'POST', { file_name: 'Hoa don.pdf', size_bytes: 2048, entity_type: 'task_progress', entity_id: reportId, document_type: 'invoice' }, staff)
if (inv.status === 201) {
  await fetch(direct(inv.data.upload_url), { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: pdf(2048) })
  await call(`${FS}/files/${inv.data.file_id}/complete`, 'POST', null, staff)
}
check('Q2: chỉ có HÓA ĐƠN (không có evidence) → gửi xác nhận vẫn 422', (await call(T(t1, '/submit-completion'), 'POST', { report_id: reportId, result: 'Xong' }, staff)).status, 422)
const ev = await intent(staff, 'Biên bản nghiệm thu.pdf', 4096)
check('10b: xin URL minh chứng hợp lệ → 201', ev.status, 201)
await fetch(direct(ev.data.upload_url), { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: pdf(4096) })
check('…hoàn tất tải lên', (await call(`${FS}/files/${ev.data.file_id}/complete`, 'POST', null, staff)).status < 300, true)
check('…phản hồi không lộ đường dẫn ổ đĩa', /[A-Z]:\\|file-storage/i.test(JSON.stringify(ev.data)), false)
const rep2 = (await call(T(t2, '/reports'), 'POST', {}, staff2)).data?.report_id
check('report_id của công việc khác → 404/422', [404, 422].includes((await call(T(t1, '/submit-completion'), 'POST', { report_id: rep2, result: 'x' }, staff)).status), true)
check('Nhân viên khác gửi xác nhận t1 → 404', (await call(T(t1, '/submit-completion'), 'POST', { report_id: reportId, result: 'x' }, staff2)).status, 404)

// 9–13. Gửi xác nhận → pending_review, tiến độ giữ nguyên (Q5), QLSK nhận thông báo
const n1 = (await notes(emA.token)).length
const sub1 = await call(T(t1, '/submit-completion'), 'POST', { report_id: reportId, result: 'Âm thanh đã nghiệm thu' }, staff)
check('B9-12: gửi xác nhận → pending_review', `${sub1.status < 300} ${sub1.data?.status}`, 'true pending_review')
check('Q5: tiến độ giữ nguyên 60', (await call(T(t1), 'GET', null, staff)).data?.progress_percent, 60)
check('B13: QLSK nhận thông báo cần xác nhận', (await notes(emA.token)).length > n1, true)
for (const [n, p, m, b] of [['tiến độ', '/progress', 'PUT', { progress_percent: 70, note: 'x' }], ['báo vấn đề', '/issues', 'POST', { content: 'x' }], ['tạo báo cáo', '/reports', 'POST', {}], ['gửi lại xác nhận', '/submit-completion', 'POST', { report_id: reportId, result: 'x' }], ['bắt đầu', '/start', 'POST', {}]])
  check(`pending_review: ${n} → 409`, (await call(T(t1, p), m, b, staff)).status, 409)
check('Tệp gắn task_progress/report_id (DB File): 1 evidence + 1 invoice', sql('file', `select count(*) from file_attachments where entity_type='task_progress' and entity_id='${reportId}'`)[0][0], 2)
check('…đúng 1 tệp document_type=evidence', sql('file', `select count(*) from file_attachments where entity_type='task_progress' and entity_id='${reportId}' and document_type='evidence'`)[0][0], 1)
// 11a / Q2 fail-closed: File 8084 tắt khi gửi xác nhận → 503 (hẹn Dev tắt/bật File – chế độ riêng khi chuyển sang scripts/e2e)

// ================= UC-12 (API chốt – tasks/T-305.md "Thiết kế API" + PM trả lời Q1–Q7) =================
// Quyền: QLSK phụ trách hoặc Quản lý/Admin; người khác ⇒ 404. Điều kiện sự kiện như T-304 Q1.
const review = (tok, body) => call(T(t1, '/review'), 'POST', body, tok)
// 2–4, 16. Tiến độ sự kiện
const prog0 = await call(E('/progress'), 'GET', null, emA.token)
check('B2-4: GET /events/{id}/progress (QLSK) → 200', prog0.status, 200)
check('…có overall_percent, task_count, done, pending_review, in_progress, overdue, phases (domain/task_tracking.rs:124)', ['overall_percent', 'task_count', 'done', 'pending_review', 'in_progress', 'overdue', 'phases'].every((k) => k in (prog0.data ?? {})), true)
check('Quản lý GET progress → 200', (await call(E('/progress'), 'GET', null, manager)).status, 200)
for (const [n, tk] of [['QLSK không phụ trách', emB.token], ['nhân viên', staff], ['khách', customer]]) check(`${n} GET progress → 404`, (await call(E('/progress'), 'GET', null, tk)).status, 404)
check('Mọi công việc có is_overdue', (prog0.data?.phases ?? []).flatMap((p) => p.tasks).every((t) => 'is_overdue' in t), true)

// 9–15. Xác nhận / yêu cầu chỉnh sửa (t1 đang pending_review sau UC-11)
check('Nhân viên tự review → 404', (await review(staff, { decision: 'approve' })).status, 404)
check('QLSK không phụ trách review → 404', (await review(emB.token, { decision: 'approve' })).status, 404)
check('decision lạ → 4xx', (await review(emA.token, { decision: 'hack' })).status < 500 && (await review(emA.token, { decision: 'hack' })).status >= 400, true)
check('12a: request_revision KHÔNG lý do → 422', (await review(emA.token, { decision: 'request_revision', note: '' })).status, 422)
const n2 = await noteIds(staff)
const rw = await review(emA.token, { decision: 'request_revision', note: 'Thiếu ảnh sơ đồ loa', items: ['Ảnh sơ đồ loa', 'Biên bản ký'] })
check('12a6: yêu cầu chỉnh sửa → in_progress', `${rw.status < 300} ${rw.data?.status}`, 'true in_progress')
check('12a: giữ tiến độ 60', (await call(T(t1), 'GET', null, staff)).data?.progress_percent, 60)
check('12a5: /updates có kind=review kèm lý do', ((await call(T(t1, '/updates'), 'GET', null, emA.token)).data ?? []).some((u) => u.kind === 'review' && JSON.stringify(u).includes('Thiếu ảnh sơ đồ loa')), true)
check('12a7: nhân viên nhận thông báo yêu cầu chỉnh sửa', await hasNew(staff, n2), true)
check('review khi đang in_progress → 409', (await review(emA.token, { decision: 'approve' })).status, 409)
check('Gửi lại xác nhận', (await call(T(t1, '/submit-completion'), 'POST', { report_id: reportId, result: 'Bổ sung ảnh sơ đồ' }, staff)).data?.status, 'pending_review')
// 10a/13a: File tắt khi approve → 503, giữ pending_review – cần hẹn Dev tắt 8084 (chế độ riêng)
const n3 = await noteIds(staff)
// Đồng thời (T-307): QLSK + Quản lý cùng approve song song → đúng 1 thành công, 1×409; chỉ 1 bản kind=review done
const race = await Promise.all([review(emA.token, { decision: 'approve' }), review(manager, { decision: 'approve' })])
check('Đồng thời: 2 lần approve song song → 1 thành công + 1×409', race.map((r) => (r.status < 300 ? 'ok' : r.status)).sort().join(','), '409,ok')
const cf = race.find((r) => r.status < 300) ?? race[0]
check('B13-15: approve → done', `${cf.status < 300} ${cf.data?.status}`, 'true done')
check('Đồng thời: chỉ 1 bản review → done', ((await call(T(t1, '/updates'), 'GET', null, emA.token)).data ?? []).filter((u) => u.kind === 'review' && u.new_status === 'done').length, 1)
check('B15: tiến độ = 100', (await call(T(t1), 'GET', null, staff)).data?.progress_percent, 100)
const d1 = (await call(T(t1), 'GET', null, emA.token)).data
check('B14/Q3: confirmed_by = người thắng cuộc approve (QLSK hoặc Quản lý), có confirmed_at', `${[emA.id, sub(manager)].includes(d1?.confirmed_by)} ${!!d1?.confirmed_at}`, 'true true')
check('Nhân viên nhận thông báo đã xác nhận', await hasNew(staff, n3), true)
check('Approve lần 2 → 409', (await review(emA.token, { decision: 'approve' })).status, 409)
check('done: nhắc nhở → 409', (await call(T(t1, '/reminders'), 'POST', {}, emA.token)).status, 409)
check('done: gia hạn → 409', (await call(T(t1, '/due-date'), 'PUT', { due_date: day(10), reason: 'x' }, emA.token)).status, 409)
const prog1 = (await call(E('/progress'), 'GET', null, emA.token)).data
check('B16/Q2: overall_percent = trung bình progress (t1=100, t2=0) = 50', prog1?.overall_percent, 50)
check('B16: done = 1, task_count = 2', `${prog1?.done}/${prog1?.task_count}`, '1/2')

// 7a. Nhắc nhở (t2 assigned)
const n4 = await noteIds(staff2)
check('7a: nhân viên gửi nhắc nhở → 404', (await call(T(t2, '/reminders'), 'POST', { note: 'x' }, staff)).status, 404)
check('7a: QLSK không phụ trách nhắc → 404', (await call(T(t2, '/reminders'), 'POST', { note: 'x' }, emB.token)).status, 404)
check('7a5: QLSK nhắc t2 → 2xx', (await call(T(t2, '/reminders'), 'POST', { note: 'Sắp tới hạn' }, emA.token)).status < 300, true)
check('7a6: nhân viên 2 nhận thông báo nhắc nhở', await hasNew(staff2, n4), true)
check('7a6: lịch sử kind=remind', ((await call(T(t2, '/updates'), 'GET', null, emA.token)).data ?? []).some((u) => u.kind === 'remind'), true)

// 7b. Trễ hạn (tính khi đọc + job 5 phút) – đẩy hạn t2 về quá khứ trong DB
sql('event', `update event_tasks set due_date = now() - interval '1 day' where id='${t2}'`)
const t2v = (await call(T(t2), 'GET', null, emA.token)).data
check('7b2/Q1: is_overdue = true', t2v?.is_overdue, true)
check('7b2/Q1: display_status = overdue (nhãn "Trễ hạn")', t2v?.display_status, 'overdue')
check('…status gốc KHÔNG đổi (assigned)', t2v?.status, 'assigned')
check('progress: overdue ≥ 1', ((await call(E('/progress'), 'GET', null, emA.token)).data?.overdue ?? 0) >= 1, true)
// job trễ hạn: chu kỳ OVERDUE_SCAN_SECONDS trong Event Service/.env (mặc định 300, kẹp 10–3600; cần restart Event).
// Khi chạy e2e: nhờ Dev đặt 10 s → chờ ≥ 2 chu kỳ → QLSK nhận ĐÚNG 1 thông báo trễ hạn cho t2 (kind=overdue 1 dòng), rồi trả lại 300.
// 7b5. Gia hạn
check('7b5: gia hạn thiếu lý do → 422', (await call(T(t2, '/due-date'), 'PUT', { due_date: day(5) }, emA.token)).status, 422)
check('7b5: gia hạn về quá khứ → 422', (await call(T(t2, '/due-date'), 'PUT', { due_date: day(-1), reason: 'x' }, emA.token)).status, 422)
check('7b5: nhân viên tự gia hạn → 404', (await call(T(t2, '/due-date'), 'PUT', { due_date: day(5), reason: 'x' }, staff2)).status, 404)
check('7b5: gia hạn → 2xx', (await call(T(t2, '/due-date'), 'PUT', { due_date: day(5), reason: 'NCC giao trễ' }, emA.token)).status < 300, true)
check('…hết trễ hạn (is_overdue=false)', (await call(T(t2), 'GET', null, emA.token)).data?.is_overdue, false)
// 7b5. Phân công lại (Q4)
const n5 = { old: await noteIds(staff2), nw: await noteIds(staff) }
const ra = (body, tk = emA.token) => call(T(t2, '/reassign'), 'POST', body, tk)
check('Phân công lại thiếu lý do → 422', (await ra({ from_user_id: sub(staff2), to_user_id: sub(staff) })).status, 422)
check('Phân công lại cho QLSK khác (không phải event_staff) → 422', (await ra({ from_user_id: sub(staff2), to_user_id: emB.id, reason: 'x' })).status, 422)
check('Phân công lại cho khách → 422', (await ra({ from_user_id: sub(staff2), to_user_id: sub(customer), reason: 'x' })).status, 422)
check('from_user_id không phải người đang được giao → 4xx', (await ra({ from_user_id: sub(cskh), to_user_id: sub(staff), reason: 'x' })).status >= 400, true)
check('Nhân viên tự phân công lại → 404', (await ra({ from_user_id: sub(staff2), to_user_id: sub(staff), reason: 'x' }, staff2)).status, 404)
const old2 = await call(T(t2, '/checklist'), 'POST', { content: 'Việc của người cũ' }, staff2)
check('Phân công lại t2: nhân viên 2 → nhân viên 1', (await ra({ from_user_id: sub(staff2), to_user_id: sub(staff), reason: 'Phân công lại do trễ' })).status < 300, true)
check('…người mới nhận thông báo', await hasNew(staff, n5.nw), true)
check('…người cũ nhận thông báo', await hasNew(staff2, n5.old), true)
check('…người cũ không còn thấy t2 trong /tasks/mine', ((await call(`${EV}/tasks/mine`, 'GET', null, staff2)).data ?? []).some((t) => t.id === t2), false)
check('7b6: lịch sử có extend + reassign kèm lý do', ((await call(T(t2, '/updates'), 'GET', null, emA.token)).data ?? []).filter((u) => ['extend', 'reassign'].includes(u.kind)).length >= 2, true)
check('Phân công lại công việc done (t1) → 409', (await call(T(t1, '/reassign'), 'POST', { from_user_id: sub(staff), to_user_id: sub(staff2), reason: 'x' }, emA.token)).status, 409)


// Khách: chỉ thấy việc is_customer_visible – thuộc UC-17 (T-501). PM 07/11: SKIP nếu T-304/305 chưa có phần này.
// Khi chốt: bọc khối 3 ca "Khách …" bằng if (UC17) { … } else console.log('SKIP UC-17 (T-501)')
const ct =(await call(E('/tasks'), 'GET', null, customer)).data ?? []
check('Khách thấy t1 (chia sẻ)', ct.some((t) => t.id === t1), true)
check('Khách KHÔNG thấy t2 (nội bộ)', ct.some((t) => t.id === t2), false)
check('Khách tải minh chứng chưa chia sẻ → 403', (await call(`${FS}/files/${ev.data.file_id}/download-url`, 'GET', null, customer)).status, 403)
// PM 15/11 chốt: giữ luật T-300 /internal/access – nhân viên của sự kiện được xem/tải minh chứng các việc trong sự kiện (làm việc nhóm); khách chỉ thấy tệp được chia sẻ
check('Nhân viên 2 cùng sự kiện (không được giao t1) xem minh chứng t1 → 200 (luật T-300)', (await call(`${FS}/files/${ev.data.file_id}/download-url`, 'GET', null, staff2)).status, 200)
check('QLSK phụ trách tải minh chứng → 200', (await call(`${FS}/files/${ev.data.file_id}/download-url`, 'GET', null, emA.token)).status, 200)

// ================= 06/12/2026: Quản lý thêm người vào sự kiện; checklist cá nhân trong công việc =================
const staff3 = await mkStaff('c', 'event_staff')
check('Quản lý thêm nhân viên vào sự kiện → 204', (await call(E('/members'), 'POST', { user_id: staff3.id, project_role: 'Trưởng nhóm hậu cần' }, manager)).status, 204)
const roster = (await call(E('/team'), 'GET', null, manager)).data ?? []
check('Đội ngũ có người mới + vai trò', roster.find((m) => m.user_id === staff3.id)?.project_role, 'Trưởng nhóm hậu cần')
check('QLSK phụ trách xem được đội ngũ', (await call(E('/team'), 'GET', null, emA.token)).status, 200)
check('QLSK không phụ trách thêm người → 403', (await call(E('/members'), 'POST', { user_id: staff3.id }, emB.token)).status, 403)
check('Thêm người không phải nhân viên thực hiện → 422', (await call(E('/members'), 'POST', { user_id: emB.id }, manager)).status, 422)
check('Khách không xem đội ngũ nội bộ → 403', (await call(E('/team'), 'GET', null, customer)).status, 403)

const CL = (id) => `${EV}/checklist/${id}`
check('Checklist của người được giao ban đầu rỗng', ((await call(T(t2, '/checklist'), 'GET', null, staff)).data ?? []).length, 0)
check('Dòng checklist rỗng → 422', (await call(T(t2, '/checklist'), 'POST', { content: '   ' }, staff)).status, 422)
const c1 = await call(T(t2, '/checklist'), 'POST', { content: '  Gọi xác nhận đội âm thanh ' }, staff)
check('Thêm dòng checklist → 201, cắt khoảng trắng', `${c1.status}|${c1.data?.content}|${c1.data?.is_done}`, '201|Gọi xác nhận đội âm thanh|false')
check('Người KHÁC xem checklist của công việc không được giao → 404', (await call(T(t2, '/checklist'), 'GET', null, staff2)).status, 404)
check('Người KHÁC sửa dòng của mình → 404', (await call(CL(c1.data.id), 'PATCH', { is_done: true }, staff2)).status, 404)
check('Người KHÁC xóa dòng của mình → 404', (await call(CL(c1.data.id), 'DELETE', null, staff2)).status, 404)
const ticked = await call(CL(c1.data.id), 'PATCH', { is_done: true }, staff)
check('Tích hoàn thành → is_done + thời điểm', `${ticked.data?.is_done}|${!!ticked.data?.done_at}`, 'true|true')
check('Bỏ tích → xóa thời điểm', (await call(CL(c1.data.id), 'PATCH', { is_done: false }, staff)).data?.done_at, null)
check('Người đã bị giao lại t2 không tạo checklist ở t2 → 404', (await call(T(t2, '/checklist'), 'POST', { content: 'x' }, staff2)).status, 404)
check('Công việc đã hoàn thành (t1): thêm checklist → 409', (await call(T(t1, '/checklist'), 'POST', { content: 'Đặt nước uống' }, staff)).status, 409)
check('Checklist tách theo từng công việc', ((await call(T(t2, '/checklist'), 'GET', null, staff)).data ?? []).map((i) => i.content).join(','), 'Gọi xác nhận đội âm thanh')
check('Xóa dòng của mình → 204', (await call(CL(c1.data.id), 'DELETE', null, staff)).status, 204)
check('Sau khi xóa còn 0 dòng', ((await call(T(t2, '/checklist'), 'GET', null, staff)).data ?? []).length, 0)

// ================= 12/12/2026: sửa lỗi sau rà soát =================
const listed = (who) => call(`${EV}/events?limit=100`, 'GET', null, who).then((r) => (r.data ?? []).find((e) => e.id === event.id))
check('Thành viên chưa có việc vẫn nhận sự kiện kèm member_ids có mình', (await listed(staff3.token))?.member_ids?.includes(staff3.id), true)
check('Khách không nhận danh sách thành viên nội bộ', (await listed(customer))?.member_ids?.length ?? 0, 0)
const counts = async () => { const t = ((await call(E('/tasks'), 'GET', null, emA.token)).data ?? []).find((x) => x.id === t2); return `${t?.checklist_done}/${t?.checklist_total}` }
check('Dòng của người đã bị giao lại không tính vào số việc con', await counts(), '0/0')
const own = await call(T(t2, '/checklist'), 'POST', { content: 'Đặt nước uống' }, staff)
await call(CL(own.data.id), 'PATCH', { is_done: true }, staff)
check('Số việc con chỉ tính người đang được giao', await counts(), '1/1')
check('Người đã bị gỡ khỏi việc không sửa được dòng cũ → 404', (await call(CL(old2.data.id), 'PATCH', { is_done: true }, staff2)).status, 404)
sql('event', `update event_tasks set plan_note='Ghi chu noi bo' where id='${t1}'`)
const shared = ((await call(E('/tasks'), 'GET', null, customer)).data ?? []).find((t) => t.id === t1)
check('Khách không nhận ghi chú kế hoạch + nguồn lực của việc được chia sẻ', `${shared?.plan_note}|${shared?.planned_resources?.length}`, 'null|0')
const sharedBulk = ((await call(`${EV}/events/related?limit=100`, 'GET', null, customer)).data?.tasks ?? []).find((t) => t.id === t1)
check('…cả ở dữ liệu tải gom', `${sharedBulk?.plan_note}|${sharedBulk?.planned_resources?.length}`, 'null|0')
check('Nội bộ vẫn thấy ghi chú kế hoạch', ((await call(E('/tasks'), 'GET', null, emA.token)).data ?? []).find((t) => t.id === t1)?.plan_note, 'Ghi chu noi bo')
check('Tạm dừng sự kiện', (await call(E('/status'), 'PUT', { status: 'paused', note: 'Kiểm thử' }, manager)).data?.status, 'paused')
check('Sự kiện tạm dừng: sửa checklist → 422', (await call(CL(own.data.id), 'PATCH', { is_done: false }, staff)).status, 422)
check('Sự kiện tạm dừng: xóa checklist → 422', (await call(CL(own.data.id), 'DELETE', null, staff)).status, 422)
check('Tiếp tục sự kiện', (await call(E('/status'), 'PUT', { status: 'in_progress', note: 'Kiểm thử' }, manager)).data?.status, 'in_progress')

// ================= 13/12/2026: có việc cần minh chứng, có việc không =================
const flag = async (id) => (await call(T(id), 'GET', null, emA.token)).data?.requires_evidence
check('Không khai báo → mặc định cần minh chứng', await flag(t1), true)
check('QLSK chọn không cần minh chứng → lưu đúng', await flag(t2), false)
await call(T(t2, '/start'), 'POST', {}, staff)
check('Việc không cần minh chứng: thiếu kết quả vẫn → 422', (await call(T(t2, '/submit-completion'), 'POST', { result: ' ' }, staff)).status, 422)
check('Việc không cần minh chứng: gửi chỉ với kết quả → pending_review', (await call(T(t2, '/submit-completion'), 'POST', { result: 'Đã chuẩn bị xong' }, staff)).data?.status, 'pending_review')
check('…kết quả nằm trong báo cáo để quản lý xem', ((await call(T(t2, '/updates'), 'GET', null, emA.token)).data ?? []).find((u) => u.kind === 'report')?.result, 'Đã chuẩn bị xong')
check('Quản lý đánh giá CHƯA hoàn thành → in_progress', (await call(T(t2, '/review'), 'POST', { decision: 'request_revision', note: 'Thiếu nước uống' }, emA.token)).data?.status, 'in_progress')
check('Nhân viên gửi lại → pending_review', (await call(T(t2, '/submit-completion'), 'POST', { result: 'Đã bổ sung nước uống' }, staff)).data?.status, 'pending_review')
check('Nhân viên không tự đánh giá được → 404', (await call(T(t2, '/review'), 'POST', { decision: 'approve' }, staff)).status, 404)
check('Quản lý đánh giá hoàn thành (không cần tệp) → done', (await call(T(t2, '/review'), 'POST', { decision: 'approve', note: 'Tốt' }, emA.token)).data?.status, 'done')

console.log(`\n${results.filter(Boolean).length}/${results.length} ca đạt`)
if (results.some((r) => !r)) process.exit(1)
