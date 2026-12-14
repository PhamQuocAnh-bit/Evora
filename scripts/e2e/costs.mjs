// T-401 / UC-13 – Dự toán theo hạng mục & chi phí thực tế (PM chốt Q-T401-1..4, 21/11/2026):
// sinh dự toán từ báo giá, trần 80%, hạng mục phát sinh (7a + từ yêu cầu thay đổi), khoản chi đủ thông tin (8a/8b),
// minh chứng bắt buộc từ Báo cáo công việc (10a/11a – File Service), nhân viên ghi ⇒ chờ duyệt, từ chối có lý do, gửi lại,
// chỉ khoản đã duyệt tính vào thực chi; chênh lệch theo hạng mục / giai đoạn; 17a3 không tạo trùng.
// Dữ liệu ghi ở DB dev (T-707), email @evora.test, SMTP tắt. Cần Identity 8081 + Event 8083 + File 8084.
// Dùng: node scripts/e2e/costs.mjs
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
  console.log('File Service 8084 không chạy – bộ costs cần File Service (minh chứng bắt buộc)')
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
const manager = await login('bao.pham@evora.vn')     // Quản lý (giám sát)
const staff = await login('mai.bui@evora.vn')        // event_staff – được giao việc
const outsider = await login('huy.hoang@evora.vn')   // event_staff – không thuộc sự kiện

const email = `event_manager-cost-${Date.now().toString(36)}@evora.test`
const mk = await call(`${ID}/users/staff`, 'POST', { full_name: 'QLSK T-401', email, phone: '09' + String(Date.now()).slice(-8), date_of_birth: '1992-01-01', id_number: '3' + String(Date.now()).slice(-11), address: 'Hà Nội, Việt Nam', role_code: 'event_manager', password: PASSWORD }, admin)
if (mk.status !== 201) throw new Error('tạo QLSK lỗi ' + JSON.stringify(mk.data))
const em = { id: mk.data.user.id, token: await login(email) }

const cemail = `cost-${Date.now().toString(36)}@evora.test`
await call(`${ID}/auth/register`, 'POST', { email: cemail, password: 'Khach-tam-123', full_name: 'Khách T-401', phone: '0912000401' })
await call(`${ID}/auth/verify-registration`, 'POST', { email: cemail, otp: devOtp(cemail) })
const customer = await login(cemail, 'Khach-tam-123')

// ---- Chuẩn bị: hồ sơ → báo giá có giá vốn (HĐ trước VAT 110tr, giá vốn 82tr, trần 80% = 88tr) → sự kiện → kế hoạch → giao việc
const req = (await call(`${EV}/requests`, 'POST', { requester_name: 'Khách T-401', requester_email: cemail, requester_phone: '0912000401', event_type: 'Hội nghị - Hội thảo', expected_start_time: day(40), guest_count: 100, expected_budget: 200_000_000 }, customer)).data
const R = (p = '') => `${EV}/requests/${req.id}${p}`
await call(R('/receive'), 'POST', {}, cskh)
await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(R('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Hội nghị khách hàng', organization_format: 'Trực tiếp – trong nhà (hội trường, khách sạn)', expected_location: 'Hà Nội', audience: 'Khách hàng', service_groups: ['MC', 'Âm thanh ánh sáng'] }, cskh)
await call(R('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
await call(R('/evaluations'), 'POST', { priority: 'high', result: 'accept', scope_note: 'Âm thanh; MC' }, manager)
const q = await call(R('/quotations'), 'POST', { valid_until: day(10).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 40%', vat_rate: 8,
  items: [
    { item_name: 'Âm thanh hội nghị', category: 'Kỹ thuật', unit: 'Gói', quantity: 1, days: 2, unit_price: 50_000_000, unit_cost: 37_500_000 },
    { item_name: 'MC dẫn chương trình', category: 'Nhân sự', unit: 'Người', quantity: 1, days: 1, unit_price: 10_000_000, unit_cost: 7_000_000 },
  ] }, manager)
await call(`${EV}/quotations/${q.data.id}/send`, 'POST', null, manager)
await call(`${EV}/quotations/${q.data.id}/responses`, 'POST', { response_type: 'accepted' }, customer)
await call(R('/approve'), 'POST', null, manager) // 06/12: Quản lý duyệt hồ sơ trước khi tạo sự kiện
const event = (await call(R('/events'), 'POST', { quotation_id: q.data.id, name: 'Hội nghị T-401', event_manager_id: em.id, start_time: day(40), end_time: day(40.4) }, manager)).data
const E = (p = '') => `${EV}/events/${event.id}${p}`
const phase = { key: 'p1', name: 'Chuẩn bị', planned_start_at: day(1), planned_end_at: day(38), objective: 'Chuẩn bị', note: null }
const task = (title) => ({ id: null, phase_key: 'p1', title, description: null, planned_start_at: day(1), due_date: day(35), priority: 'high', is_customer_visible: false, planned_resources: [{ type: 'personnel', name: 'Kỹ thuật', quantity: 1, unit: 'người' }] })
const plan = await call(E('/plan'), 'PUT', { summary: 'KH', team: [{ user_id: sub(staff) }, { user_id: sub(outsider) }], phases: [phase], tasks: [{ ...task('Âm thanh'), quotation_item_id: q.data.items[0].id, lead_id: sub(staff) }, { ...task('MC'), quotation_item_id: q.data.items[1].id, lead_id: sub(outsider) }] }, em.token)
// Lấy theo tên: thứ tự trả về không cố định khi hai việc cùng thời hạn
const [t1, t2] = ['Âm thanh', 'MC'].map((title) => plan.data.tasks.find((t) => t.title === title).id)
await call(E('/plan/submit'), 'POST', null, em.token)
// Phân công nằm trong kế hoạch: Quản lý xác nhận = phân công có hiệu lực
await call(E('/plan/review'), 'POST', { decision: 'approve' }, manager)
await call(E('/status'), 'PUT', { status: 'in_progress' }, em.token)
check('Chuẩn bị: sự kiện đang triển khai', (await call(E(), 'GET', null, em.token)).data?.status, 'in_progress')

// ---- Dự toán theo hạng mục (ERD A.35)
check('Nhân viên xem dự toán → 403', (await call(E('/cost-estimate'), 'GET', null, staff)).status, 403)
check('Khách xem dự toán → 403', (await call(E('/cost-estimate'), 'GET', null, customer)).status, 403)
const gen = await call(E('/cost-estimate/generate'), 'POST', null, em.token)
check('Sinh dự toán từ báo giá → 2 hạng mục, tổng = SL × ngày × giá vốn = 82tr', `${gen.status}/${gen.data?.items?.length}/${gen.data?.estimate_total}`, '200/2/82000000')
check('Sinh lại → không nhân đôi', (await call(E('/cost-estimate/generate'), 'POST', null, em.token)).data?.items?.length, 2)
const audio = gen.data.items.find((i) => i.name === 'Âm thanh hội nghị'), mc = gen.data.items.find((i) => i.name === 'MC dẫn chương trình')
check('…hạng mục gắn quotation_item_id', !!audio?.quotation_item_id && !audio.is_extra, true)
check('Sửa dự toán vượt trần 80% HĐ (90tr + 7tr > 88tr) → 422', (await call(`${EV}/cost-estimate-items/${audio.id}`, 'PATCH', { estimated_amount: 90_000_000 }, em.token)).status, 422)
check('Sửa dự toán MC 8tr → 200', (await call(`${EV}/cost-estimate-items/${mc.id}`, 'PATCH', { estimated_amount: 8_000_000 }, em.token)).data?.estimated_amount, 8_000_000)
const child = await call(E('/cost-estimate/items'), 'POST', { name: 'Thêm micro không dây', estimated_amount: 3_000_000, parent_id: audio.id }, em.token)
check('7a: thêm hạng mục phát sinh vào hạng mục đã có → 201', `${child.status}/${child.data?.is_extra}/${child.data?.parent_id === audio.id}`, '201/true/true')
check('Thêm hạng mục con vào hạng mục con → 422', (await call(E('/cost-estimate/items'), 'POST', { name: 'x', parent_id: child.data.id }, em.token)).status, 422)
check('Nhân viên thêm hạng mục → 403', (await call(E('/cost-estimate/items'), 'POST', { name: 'x' }, staff)).status, 403)

// ---- Khoản chi: 10a – công việc chưa có báo cáo
const base = { cost_name: 'Thuê loa line-array', amount: 12_000_000, paid_at: vnDate(), payment_method: 'bank_transfer', payee: 'Công ty Âm thanh ABC', cost_estimate_item_id: audio.id }
const noReport = await call(`${EV}/tasks/${t1}/costs`, 'POST', { ...base, evidence_report_id: randomUUID(), evidence_file_id: randomUUID() }, staff)
check('Công việc chưa có báo cáo → 422 "cần tải minh chứng"', `${noReport.status}/${(noReport.data?.details || '').includes('cần tải minh chứng')}`, '422/true')

// Nhân viên bắt đầu, tạo báo cáo, tải hóa đơn lên báo cáo (File Service)
await call(`${EV}/tasks/${t1}/start`, 'POST', {}, staff)
const report = (await call(`${EV}/tasks/${t1}/reports`, 'POST', {}, staff)).data?.report_id
const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(300, 0x78)])
const intent = await call(`${FS}/files/upload-intents`, 'POST', { file_name: 'hoa-don-loa.pdf', size_bytes: pdf.length, entity_type: 'task_progress', entity_id: report, document_type: 'invoice' }, staff)
await fetch(intent.data.upload_url.replace(/^\/api\/files/, `${FS}/files`), { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: pdf })
check('Chuẩn bị: hóa đơn đã tải vào báo cáo công việc', (await call(`${FS}/files/${intent.data.file_id}/complete`, 'POST', null, staff)).status, 200)
const proof = { evidence_report_id: report, evidence_file_id: intent.data.file_id }

const miss = await call(`${EV}/tasks/${t1}/costs`, 'POST', { cost_name: '', amount: 1 }, staff)
check('8a: thiếu thông tin → 422 liệt kê trường', `${miss.status}/${['Nội dung', 'Ngày chi', 'Phương thức'].every((f) => (miss.data?.details || '').includes(f))}`, '422/true')
check('8b: số tiền ≤ 0 → 422', (await call(`${EV}/tasks/${t1}/costs`, 'POST', { ...base, ...proof, amount: 0 }, staff)).status, 422)
check('Ngày chi ở tương lai → 422', (await call(`${EV}/tasks/${t1}/costs`, 'POST', { ...base, ...proof, paid_at: vnDate(2) }, staff)).status, 422)
check('Phương thức thanh toán sai → 422', (await call(`${EV}/tasks/${t1}/costs`, 'POST', { ...base, ...proof, payment_method: 'crypto' }, staff)).status, 422)
const noProof = await call(`${EV}/tasks/${t1}/costs`, 'POST', base, staff)
check('11a: chưa chọn minh chứng → 422 "Vui lòng bổ sung minh chứng"', `${noProof.status}/${(noProof.data?.details || '').includes('Vui lòng bổ sung minh chứng')}`, '422/true')
check('Minh chứng không tồn tại → 422', (await call(`${EV}/tasks/${t1}/costs`, 'POST', { ...base, evidence_report_id: report, evidence_file_id: randomUUID() }, staff)).status, 422)
check('Báo cáo của công việc khác → 422', (await call(`${EV}/tasks/${t2}/costs`, 'POST', { ...base, ...proof }, outsider)).status, 422)
check('Hạng mục dự toán không thuộc sự kiện → 422', (await call(`${EV}/tasks/${t1}/costs`, 'POST', { ...base, ...proof, cost_estimate_item_id: randomUUID() }, staff)).status, 422)
check('Người ngoài công việc ghi chi phí → 403', (await call(`${EV}/tasks/${t1}/costs`, 'POST', { ...base, ...proof }, outsider)).status, 403)

const key = randomUUID()
const c1 = await call(`${EV}/tasks/${t1}/costs`, 'POST', { ...base, ...proof, idempotency_key: key }, staff)
check('Nhân viên ghi khoản chi đủ minh chứng → 201, chờ duyệt (Q-T401-3)', `${c1.status}/${c1.data?.status}/${c1.data?.payment_method}/${c1.data?.paid_at}`, `201/pending/bank_transfer/${vnDate()}`)
check('17a3: gửi lại cùng khóa → cùng bản ghi', (await call(`${EV}/tasks/${t1}/costs`, 'POST', { ...base, ...proof, idempotency_key: key }, staff)).data?.id, c1.data.id)
let view = (await call(E('/cost-estimate'), 'GET', null, em.token)).data
check('Khoản chờ duyệt KHÔNG tính vào thực chi, hiển thị riêng', `${view.actual_total}/${view.pending_total}/${view.pending_count}`, '0/12000000/1')
let tc = (await call(`${EV}/tasks/${t1}/costs`, 'GET', null, staff)).data
check('Chi phí gói (nhân viên xem): thực chi 0, chờ duyệt 12tr', `${tc.actual}/${tc.pending}`, '0/12000000')
check('Nhân viên tự duyệt → 403', (await call(`${EV}/costs/${c1.data.id}/review`, 'POST', { decision: 'approve' }, staff)).status, 403)
check('Từ chối không lý do → 422', (await call(`${EV}/costs/${c1.data.id}/review`, 'POST', { decision: 'reject' }, em.token)).status, 422)
const rej = await call(`${EV}/costs/${c1.data.id}/review`, 'POST', { decision: 'reject', reason: 'Hóa đơn ghi sai số tiền' }, em.token)
check('QLSK từ chối có lý do → rejected', `${rej.data?.status}/${rej.data?.reject_reason}`, 'rejected/Hóa đơn ghi sai số tiền')
check('Duyệt lại khoản đã xử lý → 409', (await call(`${EV}/costs/${c1.data.id}/review`, 'POST', { decision: 'approve' }, em.token)).status, 409)
check('Người khác sửa khoản chi → 403', (await call(`${EV}/costs/${c1.data.id}`, 'PUT', { ...base, ...proof, amount: 11_000_000 }, outsider)).status, 403)
const again = await call(`${EV}/costs/${c1.data.id}`, 'PUT', { ...base, ...proof, amount: 11_000_000 }, staff)
check('Nhân viên sửa và gửi lại → chờ duyệt, xóa lý do cũ', `${again.status}/${again.data?.status}/${again.data?.amount}/${again.data?.reject_reason}`, '200/pending/11000000/null')
check('QLSK duyệt → approved', (await call(`${EV}/costs/${c1.data.id}/review`, 'POST', { decision: 'approve' }, em.token)).data?.status, 'approved')
check('Sửa khoản đã duyệt → 409', (await call(`${EV}/costs/${c1.data.id}`, 'PUT', { ...base, ...proof }, staff)).status, 409)

// QLSK ghi ⇒ duyệt ngay; khoản phát sinh vào hạng mục con
const c2 = await call(`${EV}/tasks/${t1}/costs`, 'POST', { ...base, ...proof, cost_name: 'Mua thêm 2 micro', cost_type: 'extra', amount: 2_500_000, cost_estimate_item_id: child.data.id }, em.token)
check('QLSK ghi khoản phát sinh → 201, duyệt ngay', `${c2.status}/${c2.data?.status}/${c2.data?.cost_type}`, '201/approved/extra')
view = (await call(E('/cost-estimate'), 'GET', null, em.token)).data
const audioLine = view.items.find((i) => i.id === audio.id)
check('Thực chi đã duyệt 13,5tr; tổng dự toán 86tr (75 + 8 + 3); chênh lệch 72,5tr', `${view.actual_total}/${view.estimate_total}/${view.variance}`, '13500000/86000000/72500000')
check('Hạng mục cha gộp con: dự toán 78tr, thực chi 13,5tr', `${audioLine.actual}/${audioLine.rollup_estimate}/${audioLine.rollup_actual}/${audioLine.variance}`, '11000000/78000000/13500000/64500000')
check('Theo giai đoạn: "Chuẩn bị" 13,5tr', JSON.stringify(view.phases.map((p) => [p.name, p.actual])), '[["Chuẩn bị",13500000]]')
check('Ngân sách gói (T-800) dùng cùng số liệu: thực chi 13,5tr', (await call(E('/budget'), 'GET', null, manager)).data.actual_total, 13_500_000)
check('Tổng hợp sự kiện: chi thực tế 11tr + phát sinh 2,5tr', JSON.stringify(((s) => [s.actual_cost, s.extra_cost])((await call(E('/summary'), 'GET', null, em.token)).data)), '[11000000,2500000]')
check('QLSK gán lại hạng mục khoản chi → MC', (await call(`${EV}/costs/${c2.data.id}/item`, 'PATCH', { cost_estimate_item_id: mc.id }, em.token)).data?.cost_estimate_item_id, mc.id)
check('Nhân viên gán hạng mục → 403', (await call(`${EV}/costs/${c2.data.id}/item`, 'PATCH', { cost_estimate_item_id: audio.id }, staff)).status, 403)

// Q-T401-2: API cũ POST /events/{id}/costs
check('API cũ: actual thiếu công việc → 422', (await call(E('/costs'), 'POST', { cost_name: 'x', cost_type: 'actual', amount: 1 }, em.token)).status, 422)
check('API cũ: công việc khác sự kiện → 422', (await call(E('/costs'), 'POST', { ...base, ...proof, cost_type: 'actual', task_id: randomUUID() }, em.token)).status, 422)
check('API cũ: actual có công việc + minh chứng → 201', (await call(E('/costs'), 'POST', { ...base, ...proof, cost_type: 'actual', amount: 1_000_000, task_id: t1 }, em.token)).status, 201)
check('API cũ: estimated vẫn nhận (ghi chú dự toán cũ) → 201', (await call(E('/costs'), 'POST', { cost_name: 'Dự toán cũ', cost_type: 'estimated', amount: 5 }, em.token)).status, 201)
check('Khách xem khoản chi → 403', (await call(E('/costs'), 'GET', null, customer)).status, 403)

// Q-T401-4: hạng mục phát sinh từ yêu cầu thay đổi đã chấp nhận
const cr = (await call(E('/change-requests'), 'POST', { category: 'technical', title: 'Thêm màn LED', content: 'Thêm màn LED 3x2m', priority: 'high' }, customer)).data
check('Yêu cầu chưa chấp nhận → 422', (await call(`${EV}/change-requests/${cr.id}/cost-item`, 'POST', null, em.token)).status, 422)
await call(`${EV}/change-requests/${cr.id}/decision`, 'POST', { status: 'accepted', cost_impact: 6_000_000, note: 'Thêm LED' }, em.token)
const fromCr = await call(`${EV}/change-requests/${cr.id}/cost-item`, 'POST', null, em.token)
check('Tạo hạng mục phát sinh từ yêu cầu → 201, dự toán = chi phí phát sinh', `${fromCr.status}/${fromCr.data?.is_extra}/${fromCr.data?.estimated_amount}/${fromCr.data?.name}`, '201/true/6000000/Phát sinh: Thêm màn LED')
check('Tạo lần 2 → 409', (await call(`${EV}/change-requests/${cr.id}/cost-item`, 'POST', null, em.token)).status, 409)
check('Nhân viên tạo từ yêu cầu → 403', (await call(`${EV}/change-requests/${cr.id}/cost-item`, 'POST', null, staff)).status, 403)

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} PASS`)
process.exit(passed === results.length ? 0 : 1)
