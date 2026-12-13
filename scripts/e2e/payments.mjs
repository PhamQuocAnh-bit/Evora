// T-402 / UC-14 – Theo dõi và ghi nhận thanh toán (PM chốt Q-T402-1..6, 21/11/2026):
// kế hoạch đợt (tổng = báo giá gồm VAT + phát sinh đã chấp nhận, đợt phát sinh gắn yêu cầu thay đổi), gợi ý từ điều kiện thanh toán,
// QLSK ghi nhận kèm chứng từ của đợt (File Service) ⇒ chờ Kế toán; Kế toán xác nhận / từ chối (lý do, 12b số thực nhận) ⇒ "Cần kiểm tra";
// thu từng phần, quá hạn, chứng từ của khách (Q5), ghi chú trao đổi (3a5), khách không thấy thông tin nội bộ, IDOR vai trò Kế toán (Q6).
// Dữ liệu ghi ở DB dev (T-707), email @evora.test, SMTP tắt. Cần Identity 8081 + Event 8083 + File 8084. Dùng: node scripts/e2e/payments.mjs
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backendModeNotice, serviceEnvFile } from './guard.mjs'
backendModeNotice()

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const env = (f) => Object.fromEntries(readFileSync(join(root, f), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"(.*)"$/, '$1')]))
const PASSWORD = env('Front-end/.env.local').VITE_DEV_SEED_PASSWORD
const otpFile = env(serviceEnvFile('Identity Service')).OTP_DEV_FILE
const devOtp = (email) => readFileSync(otpFile, 'utf8').split(/\r?\n/).reverse().find((l) => l.split('\t')[2] === email.toLowerCase())?.split('\t')[3]
const ID = 'http://127.0.0.1:8081', EV = 'http://127.0.0.1:8083', FS = 'http://127.0.0.1:8084'

if (!(await fetch(`${FS}/health`).then((r) => r.ok, () => false))) {
  console.log('File Service 8084 không chạy – bộ payments cần File Service (chứng từ bắt buộc)')
  process.exit(1)
}

const call = async (url, method = 'GET', body, token) => {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const t = await r.text(); let d = null; try { d = t ? JSON.parse(t) : null } catch { d = t }; return { status: r.status, data: d }
}
const results = []
const check = (name, actual, expected) => { const ok = String(actual) === String(expected); results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${typeof actual === 'string' && actual.length > 90 ? actual.slice(0, 90) + '…' : actual}${ok ? '' : ` (mong đợi ${expected})`}`) }
const login = async (e, p = PASSWORD) => (await call(`${ID}/auth/login`, 'POST', { email: e, password: p })).data.access_token
const sub = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub
const day = (d) => new Date(Date.now() + d * 864e5).toISOString()
const vnDate = (d = 0) => new Date(Date.now() + 7 * 3600_000 + d * 864e5).toISOString().slice(0, 10)

const admin = await login('admin@evora.vn')
const cskh = await login('ha.tran@evora.vn')
const manager = await login('bao.pham@evora.vn')     // Quản lý (giám sát) – chỉ xem
const staff = await login('mai.bui@evora.vn')        // event_staff – không thuộc sự kiện

const mkStaff = async (role) => {
  const email = `${role}-pay-${Date.now().toString(36)}@evora.test`
  const r = await call(`${ID}/users/staff`, 'POST', { full_name: `${role} T-402`, email, phone: '09' + String(Date.now()).slice(-8), date_of_birth: '1990-01-01', id_number: '4' + String(Date.now()).slice(-11), address: 'Hà Nội, Việt Nam', role_code: role, password: PASSWORD }, admin)
  if (r.status !== 201) throw new Error(`tạo ${role} lỗi ` + JSON.stringify(r.data))
  return { id: r.data.user.id, token: await login(email) }
}
const em = await mkStaff('event_manager')
await new Promise((r) => setTimeout(r, 5))
const acc = await mkStaff('accountant')
check('Kế toán có quyền payment.confirm trong access token', JSON.parse(Buffer.from(acc.token.split('.')[1], 'base64url').toString()).perms?.includes('payment.confirm'), true)

const cemail = `pay-${Date.now().toString(36)}@evora.test`
await call(`${ID}/auth/register`, 'POST', { email: cemail, password: 'Khach-tam-123', full_name: 'Khách T-402', phone: '0912000402' })
await call(`${ID}/auth/verify-registration`, 'POST', { email: cemail, otp: devOtp(cemail) })
const customer = await login(cemail, 'Khach-tam-123')

// ---- Chuẩn bị: báo giá 100tr + VAT 8% = 108tr, điều kiện "Cọc 40% khi ký, 60% sau sự kiện" → sự kiện
const req = (await call(`${EV}/requests`, 'POST', { requester_name: 'Khách T-402', requester_email: cemail, requester_phone: '0912000402', event_type: 'Tiệc tất niên', expected_start_time: day(40), guest_count: 80, expected_budget: 150_000_000 }, customer)).data
const R = (p = '') => `${EV}/requests/${req.id}${p}`
await call(R('/receive'), 'POST', {}, cskh)
await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(R('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Tất niên', organization_format: 'Trực tiếp – trong nhà (hội trường, khách sạn)', expected_location: 'Hà Nội', audience: 'Nhân viên', service_groups: ['MC'] }, cskh)
await call(R('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
await call(R('/evaluations'), 'POST', { priority: 'medium', result: 'accept', scope_note: 'Trọn gói' }, manager)
const q = await call(R('/quotations'), 'POST', { valid_until: day(10).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 40% khi ký, 60% sau sự kiện', vat_rate: 8,
  items: [{ item_name: 'Trọn gói tiệc', category: 'Tổng hợp', unit: 'Gói', quantity: 1, days: 1, unit_price: 100_000_000, unit_cost: 70_000_000 }] }, manager)
await call(`${EV}/quotations/${q.data.id}/send`, 'POST', null, manager)
await call(`${EV}/quotations/${q.data.id}/responses`, 'POST', { response_type: 'accepted' }, customer)
await call(R('/approve'), 'POST', null, manager) // 06/12: Quản lý duyệt hồ sơ trước khi tạo sự kiện
const event = (await call(R('/events'), 'POST', { quotation_id: q.data.id, name: 'Tất niên T-402', event_manager_id: em.id, start_time: day(40), end_time: day(40.3) }, manager)).data
const E = (p = '') => `${EV}/events/${event.id}${p}`
check('Chuẩn bị: sự kiện đã tạo', event.status, 'new')

// ---- Bước 3: xem thông tin thanh toán
check('Nhân viên ngoài sự kiện xem thanh toán → 403', (await call(E('/payments'), 'GET', null, staff)).status, 403)
let view = await call(E('/payments'), 'GET', null, em.token)
check('QLSK xem: phải thu 108tr (báo giá gồm VAT), chưa có đợt', `${view.status}/${view.data?.required_total}/${view.data?.installments?.length}`, '200/108000000/0')
check('…gợi ý chia đợt từ "Cọc 40% …, 60% …"', JSON.stringify(view.data.suggestion.map((s) => [s.percent, s.amount])), '[[40,43200000],[60,64800000]]')
check('Kế toán xem → 200', (await call(E('/payments'), 'GET', null, acc.token)).status, 200)
check('Quản lý xem → 200', (await call(E('/payments'), 'GET', null, manager)).status, 200)
check('Khách của sự kiện xem → 200', (await call(E('/payments'), 'GET', null, customer)).status, 200)

// ---- Kế hoạch đợt (Q-T402-1)
const plan = (lines) => call(E('/payment-plan'), 'PUT', { installments: lines }, em.token)
const deposit = { name: 'Đặt cọc 40%', amount: 43_200_000, due_date: vnDate(-2) }, final = { name: 'Thanh toán 60%', amount: 64_800_000, due_date: vnDate(30) }
check('Kế toán lập kế hoạch → 403', (await call(E('/payment-plan'), 'PUT', { installments: [deposit, final] }, acc.token)).status, 403)
check('Quản lý lập kế hoạch → 403 (chỉ xem)', (await call(E('/payment-plan'), 'PUT', { installments: [deposit, final] }, manager)).status, 403)
const wrong = await plan([deposit, { ...final, amount: 60_000_000 }])
check('Tổng các đợt ≠ phải thu → 422 kèm chênh lệch', `${wrong.status}/${(wrong.data?.details || '').includes('chênh lệch -4.800.000 ₫')}`, '422/true')
view = await plan([deposit, final])
check('Lưu kế hoạch 2 đợt → 200', `${view.status}/${view.data?.installments?.map((i) => i.installment_no).join(',')}`, '200/1,2')
check('Đợt quá hạn (hạn đã qua, chưa thu) → "overdue"; đợt sau → "pending"', view.data.installments.map((i) => i.status).join(','), 'overdue,pending')
let [i1, i2] = view.data.installments

// Phát sinh: yêu cầu thay đổi đã chấp nhận có cost_impact 5tr ⇒ phải thu 113tr
const cr = (await call(E('/change-requests'), 'POST', { category: 'guest_count', title: 'Thêm 2 bàn', content: 'Thêm 2 bàn tiệc', priority: 'medium' }, customer)).data
const pendingCr = (await call(E('/change-requests'), 'POST', { category: 'other', title: 'Đổi màu khăn', content: 'Khăn đỏ', priority: 'low' }, customer)).data
await call(`${EV}/change-requests/${cr.id}/decision`, 'POST', { status: 'accepted', cost_impact: 5_000_000, note: 'Thêm 2 bàn' }, em.token)
check('Phải thu = 108tr + phát sinh 5tr', (await call(E('/payments'), 'GET', null, em.token)).data.required_total, 113_000_000)
const keep = [{ ...deposit, id: i1.id }, { ...final, id: i2.id }]
check('Kế hoạch cũ (108tr) sau phát sinh → 422', (await plan(keep)).status, 422)
check('Đợt phát sinh gắn yêu cầu chưa chấp nhận → 422', (await plan([...keep, { name: 'Phát sinh', amount: 5_000_000, due_date: vnDate(35), change_request_id: pendingCr.id }])).status, 422)
view = await plan([...keep, { name: 'Phát sinh: thêm 2 bàn', amount: 5_000_000, due_date: vnDate(35), change_request_id: cr.id }])
check('Thêm đợt phát sinh gắn yêu cầu thay đổi → 200, 3 đợt', `${view.status}/${view.data?.installments?.length}/${view.data?.installments?.[2]?.change_request_id === cr.id}`, '200/3/true')
check('Hai đợt cùng một yêu cầu thay đổi → 422', (await plan([{ ...deposit, id: i1.id }, { ...final, id: i2.id, amount: 59_800_000 }, { name: 'PS1', amount: 5_000_000, due_date: vnDate(35), change_request_id: cr.id }, { name: 'PS2', amount: 5_000_000, due_date: vnDate(36), change_request_id: cr.id }])).status, 422)

// ---- Chứng từ: tải lên File Service gắn với đợt (entity_type = payment)
const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(256, 0x79)])
const upload = async (installmentId, token, name = 'uy-nhiem-chi.pdf') => {
  const intent = await call(`${FS}/files/upload-intents`, 'POST', { file_name: name, size_bytes: pdf.length, entity_type: 'payment', entity_id: installmentId, document_type: 'payment_proof' }, token)
  if (intent.status !== 201) return { status: intent.status }
  await fetch(intent.data.upload_url.replace(/^\/api\/files/, `${FS}/files`), { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: pdf })
  const done = await call(`${FS}/files/${intent.data.file_id}/complete`, 'POST', null, token)
  return { status: done.status, id: intent.data.file_id }
}
check('Kế toán tải chứng từ lên đợt → 403 (chỉ xem)', (await upload(i1.id, acc.token)).status, 403)
const proof1 = await upload(i1.id, em.token)
check('QLSK tải chứng từ của đợt 1 → 200', proof1.status, 200)
const proof2 = await upload(i2.id, em.token)

const P = (id = i1.id) => `${EV}/installments/${id}/payments`
const pay = { amount: 20_000_000, paid_at: vnDate(-1), payment_method: 'bank_transfer', note: 'UNC số 123', evidence_file_id: proof1.id }
const miss = await call(P(), 'POST', {}, em.token)
check('7a: thiếu thông tin → 422 liệt kê (số tiền, ngày, phương thức, chứng từ)', `${miss.status}/${['Số tiền', 'Ngày thanh toán', 'Phương thức', 'Chứng từ'].every((f) => (miss.data?.details || '').includes(f))}`, '422/true')
check('Chứng từ của đợt khác → 422', (await call(P(), 'POST', { ...pay, evidence_file_id: proof2.id }, em.token)).status, 422)
check('Chứng từ không tồn tại → 422', (await call(P(), 'POST', { ...pay, evidence_file_id: randomUUID() }, em.token)).status, 422)
check('Ngày thanh toán ở tương lai → 422', (await call(P(), 'POST', { ...pay, paid_at: vnDate(2) }, em.token)).status, 422)
check('Số tiền vượt số còn phải thu của đợt → 422', (await call(P(), 'POST', { ...pay, amount: 50_000_000 }, em.token)).status, 422)
check('Kế toán tự ghi nhận → 403', (await call(P(), 'POST', pay, acc.token)).status, 403)
check('Quản lý ghi nhận → 403 (chỉ xem)', (await call(P(), 'POST', pay, manager)).status, 403)
const key = randomUUID()
const r1 = await call(P(), 'POST', { ...pay, idempotency_key: key }, em.token)
check('QLSK ghi nhận 20tr (thu từng phần) → 201 "chờ xác nhận"', `${r1.status}/${r1.data?.status}`, '201/submitted')
check('Gửi lại cùng khóa → cùng bản ghi (không trùng)', (await call(P(), 'POST', { ...pay, idempotency_key: key }, em.token)).data?.id, r1.data.id)
view = (await call(E('/payments'), 'GET', null, em.token)).data
check('Đợt 1 → "submitted", đang chờ 20tr', `${view.installments[0].status}/${view.submitted_total}`, 'submitted/20000000')

// ---- Kế toán (12–17, 12a, 12b)
check('QLSK xác nhận → 403', (await call(`${EV}/payments/${r1.data.id}/confirm`, 'POST', null, em.token)).status, 403)
check('Quản lý xác nhận → 403', (await call(`${EV}/payments/${r1.data.id}/confirm`, 'POST', null, manager)).status, 403)
check('QLSK xem hàng đợi Kế toán → 403', (await call(`${EV}/payments/pending`, 'GET', null, em.token)).status, 403)
check('Hàng đợi Kế toán có khoản vừa ghi', (await call(`${EV}/payments/pending`, 'GET', null, acc.token)).data.some((x) => x.id === r1.data.id && x.event_name === 'Tất niên T-402'), true)
check('Từ chối không lý do → 422', (await call(`${EV}/payments/${r1.data.id}/reject`, 'POST', {}, acc.token)).status, 422)
const rej = await call(`${EV}/payments/${r1.data.id}/reject`, 'POST', { reason: 'Số tiền trên sao kê 18tr', received_amount: 18_000_000 }, acc.token)
check('12b: từ chối kèm số thực nhận → rejected', `${rej.data?.status}/${rej.data?.received_amount}`, 'rejected/18000000')
view = (await call(E('/payments'), 'GET', null, em.token)).data
check('Đợt 1 → "Cần kiểm tra" (rejected) kèm lý do', `${view.installments[0].status}/${view.installments[0].reject_reason}`, 'rejected/Số tiền trên sao kê 18tr')
check('Xác nhận khoản đã từ chối → 409', (await call(`${EV}/payments/${r1.data.id}/confirm`, 'POST', null, acc.token)).status, 409)
const r2 = await call(P(), 'POST', { ...pay, amount: 18_000_000, note: 'Sửa theo sao kê' }, em.token)
check('QLSK ghi nhận lại 18tr → 201', r2.status, 201)
check('Kế toán xác nhận → confirmed', (await call(`${EV}/payments/${r2.data.id}/confirm`, 'POST', null, acc.token)).data?.status, 'confirmed')
view = (await call(E('/payments'), 'GET', null, em.token)).data
check('Đợt 1 thu một phần 18tr, vẫn quá hạn; tổng đã thu 18tr', `${view.installments[0].paid_amount}/${view.installments[0].status}/${view.paid_total}`, '18000000/overdue/18000000')
const r3 = await call(P(), 'POST', { ...pay, amount: 25_200_000 }, em.token)
await call(`${EV}/payments/${r3.data.id}/confirm`, 'POST', null, acc.token)
view = (await call(E('/payments'), 'GET', null, em.token)).data
check('Thu đủ đợt 1 → "confirmed"; còn phải thu 69,8tr', `${view.installments[0].status}/${view.paid_total}/${view.remaining}`, 'confirmed/43200000/69800000')
check('Ghi nhận thêm cho đợt đã thu đủ → 409', (await call(P(), 'POST', { ...pay, amount: 1 }, em.token)).status, 409)
check('Xóa đợt đã có ghi nhận → 422', (await plan([{ ...final, id: i2.id, amount: 108_000_000 }, { name: 'PS', amount: 5_000_000, due_date: vnDate(35), change_request_id: cr.id, id: view.installments[2].id }])).status, 422)

// ---- Khách (Q-T402-5) và ghi chú trao đổi (3a5)
const custProof = await upload(i2.id, customer, 'unc-khach.pdf')
check('Khách tải chứng từ lên đợt của mình → 200', custProof.status, 200)
check('QLSK gọi "khách đã gửi chứng từ" → 403', (await call(`${EV}/installments/${i2.id}/customer-proof`, 'POST', { file_id: custProof.id }, em.token)).status, 403)
check('Khách báo chứng từ của đợt khác → 422', (await call(`${EV}/installments/${i2.id}/customer-proof`, 'POST', { file_id: proof1.id }, customer)).status, 422)
const cp = await call(`${EV}/installments/${i2.id}/customer-proof`, 'POST', { file_id: custProof.id }, customer)
check('Khách báo đã gửi chứng từ → 200, ghi thời điểm', `${cp.status}/${!!cp.data?.customer_proof_at}`, '200/true')
check('Khách ghi chú trao đổi → 403', (await call(`${EV}/installments/${i2.id}/notes`, 'POST', { note: 'x' }, customer)).status, 403)
check('3a5: QLSK ghi kết quả trao đổi → 201', (await call(`${EV}/installments/${i2.id}/notes`, 'POST', { note: 'Khách hẹn chuyển khoản sau sự kiện 3 ngày' }, em.token)).status, 201)
view = (await call(E('/payments'), 'GET', null, em.token)).data
check('QLSK thấy ghi chú + "khách đã gửi chứng từ" trong lịch sử đợt 2', view.installments[1].notes.some((n) => n.note?.startsWith('Khách hẹn')) && view.installments[1].notes.some((n) => n.note?.startsWith('Khách đã gửi chứng từ')), true)
const cv = (await call(E('/payments'), 'GET', null, customer)).data
check('Khách KHÔNG thấy ghi chú nội bộ, lý do từ chối, số thực nhận', JSON.stringify([cv.installments[1].notes.length, cv.installments[0].records.find((r) => r.id === r1.data.id)?.reject_reason ?? null, cv.installments[0].records.find((r) => r.id === r1.data.id)?.received_amount ?? null]), '[0,null,null]')

// ---- IDOR vai trò Kế toán (Q-T402-6): chỉ phần thanh toán
check('Kế toán xem chi tiết sự kiện → 403', (await call(E(), 'GET', null, acc.token)).status, 403)
check('Kế toán xem công việc / Kanban → 403', (await call(E('/tasks'), 'GET', null, acc.token)).status, 403)
check('Kế toán xem ngân sách gói → 403', (await call(E('/budget'), 'GET', null, acc.token)).status, 403)
check('Kế toán xem dự toán / chi phí → 403', `${(await call(E('/cost-estimate'), 'GET', null, acc.token)).status}/${(await call(E('/costs'), 'GET', null, acc.token)).status}`, '403/403')
check('Kế toán xem yêu cầu thay đổi → 403', (await call(E('/change-requests'), 'GET', null, acc.token)).status, 403)
check('Kế toán xem chứng từ thanh toán → 200', (await call(`${FS}/files/${proof1.id}/download-url`, 'GET', null, acc.token)).status, 200)
check('Kế toán xem danh sách tệp tài liệu sự kiện → 403', (await call(`${FS}/files?entity_type=event_document&entity_id=${event.id}`, 'GET', null, acc.token)).status, 403)
check('Nhân viên ngoài sự kiện xem chứng từ → 403', (await call(`${FS}/files/${proof1.id}/download-url`, 'GET', null, staff)).status, 403)

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} PASS`)
process.exit(passed === results.length ? 0 : 1)
