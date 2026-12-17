// E2E – Gói sự kiện cố định: danh mục, soạn gói (Quản lý), áp dụng vào hồ sơ (CSKH), gợi ý kế hoạch theo công việc của gói.
// Chạy trên DB test: powershell -File scripts/start-backend.ps1 -Test ; node scripts/e2e/packages.mjs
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


// ===================== Gói sự kiện cố định (docs/superpowers/specs/2026-11-29-goi-su-kien-design.md) =====================
const mkStaff = async (tag, role) => {
  const email = `${role}-${tag}-${Date.now().toString(36)}@evora.test`
  const r = await call(`${ID}/users/staff`, 'POST', { full_name: `${role} ${tag}`, email, phone: '09' + String(Date.now()).slice(-7) + '4', date_of_birth: '1992-01-01', id_number: '1' + String(Date.now()).slice(-10) + '4', address: 'Hà Nội, Việt Nam', role_code: role, password: PASSWORD }, admin)
  if (r.status !== 201) throw new Error(`tạo ${role} lỗi ` + JSON.stringify(r.data))
  return { id: r.data.user.id, email, token: await login(email) }
}
const emA = await mkStaff('pk', 'event_manager')
const cemail = `pk-${Date.now().toString(36)}@evora.test`
await call(`${ID}/auth/register`, 'POST', { email: cemail, password: 'Khach-tam-123', full_name: 'Khách gói', phone: '0912000777' })
await call(`${ID}/auth/verify-registration`, 'POST', { email: cemail, otp: devOtp(cemail) })
const customer = await login(cemail, 'Khach-tam-123')

// ---- Danh mục gói
const seeded = await call(`${EV}/packages`, 'GET', null, cskh)
check('CSKH xem danh mục gói → 200', seeded.status, 200)
check('Có 3 gói mẫu (HN-50, GALA-100, KT-80)', ['HN-50', 'GALA-100', 'KT-80'].every((c) => seeded.data.some((p) => p.code === c)), true)
const hn = seeded.data.find((p) => p.code === 'HN-50')
check('Giá trọn gói HN-50 = 61,7tr × 1,08', hn?.price_total, 66_636_000)
check('CSKH không thấy giá vốn nội bộ', hn?.items.every((i) => i.unit_cost === undefined), true)
const shown = await call(`${EV}/packages`, 'GET', null, customer)
check('Khách xem gói đang bán kèm giá, không có giá vốn và kế hoạch nội bộ', `${shown.status}/${shown.data?.some((p) => p.code === 'HN-50' && p.price_total === 66_636_000)}/${/unit_cost|cost_total/.test(JSON.stringify(shown.data))}/${shown.data?.every((p) => !(p.tasks ?? []).length)}`, '200/true/false/true')

// ---- Soạn gói (Quản lý)
const code = `E2E-${Date.now().toString(36).toUpperCase()}`
const body = (over = {}) => ({
  code, name: 'Hội thảo 60 khách – 3 giờ (e2e)', event_type: 'Hội nghị - Hội thảo', description: 'Gói kiểm thử', guest_count: 60, duration_hours: 3, vat_rate: 10,
  service_groups: ['Địa điểm', 'MC'], is_active: true, sort_order: 99,
  items: [
    { item_name: 'Phòng hội thảo', category: 'Địa điểm', unit: 'Gói', quantity: 1, days: 1, unit_price: 20_000_000, unit_cost: 15_000_000, details: [] },
    { item_name: 'MC', category: 'Nhân sự', unit: 'Người', quantity: 1, days: 1, unit_price: 5_000_000, unit_cost: 3_500_000, details: [] },
  ],
  tasks: [
    { item_line_no: 1, title: 'Chốt phòng', deliverable: 'Hợp đồng phòng', start_offset_days: -10, due_offset_days: -5, priority: 'high', planned_resources: [{ type: 'venue', name: 'Phòng', quantity: 1, unit: 'phòng' }] },
    { item_line_no: 1, title: 'Nhận phòng, kê bàn ghế', start_offset_days: -1, due_offset_days: -1, priority: 'medium', estimated_hours: 4, planned_resources: [] },
    { phase_name: 'Tổ chức', title: 'Điều phối hội thảo', start_offset_days: 0, due_offset_days: 0, priority: 'high', planned_resources: [{ type: 'personnel', name: 'Điều phối', quantity: 2, unit: 'người' }] },
    { phase_name: 'Kết thúc', title: 'Nghiệm thu', start_offset_days: 1, due_offset_days: 2, priority: 'medium', planned_resources: [] },
  ],
  ...over,
})
check('CSKH không được tạo gói → 403', (await call(`${EV}/packages`, 'POST', body(), cskh)).status, 403)
check('Gói có công việc hạn trước ngày bắt đầu → 422', (await call(`${EV}/packages`, 'POST', body({ tasks: [{ phase_name: 'X', title: 'Y', start_offset_days: -2, due_offset_days: -5, priority: 'low' }] }), manager)).status, 422)
const created = await call(`${EV}/packages`, 'POST', body(), manager)
check('Quản lý tạo gói → 201', created.status, 201)
const pkg = created.data
check('Giá trọn gói = (20tr + 5tr) × 1,1', pkg?.price_total, 27_500_000)
check('Lưu đủ 2 hạng mục + 4 công việc', `${pkg?.items.length}|${pkg?.tasks.length}`, '2|4')
check('Công việc gắn hạng mục → giai đoạn = mục của báo giá', pkg?.tasks.map((t) => `${t.item_line_no ?? '-'}:${t.phase_name}`).join(','), '1:Địa điểm,1:Địa điểm,-:Tổ chức,-:Kết thúc')
check('Công việc gắn hạng mục không có trong gói → 422', (await call(`${EV}/packages`, 'POST', body({ code: `${code}-X`, tasks: [{ item_line_no: 3, title: 'Y', start_offset_days: -2, due_offset_days: -1, priority: 'low' }] }), manager)).status, 422)
const sample = seeded.data.filter((p) => ['HN-50', 'GALA-100', 'KT-80'].includes(p.code))
check('Gói mẫu: mỗi hạng mục báo giá có công việc riêng, đúng mục', sample.every((p) => p.items.every((i) => p.tasks.some((t) => t.item_line_no === i.line_no && t.phase_name === i.category))), true)
check('Trùng mã gói → 409', (await call(`${EV}/packages`, 'POST', body(), manager)).status, 409)
check('Quản lý ngừng bán gói → 200', (await call(`${EV}/packages/${pkg.id}`, 'PUT', body({ is_active: false }), manager)).status, 200)
check('Gói ngừng bán không hiện với CSKH', (await call(`${EV}/packages`, 'GET', null, cskh)).data.some((p) => p.id === pkg.id), false)
check('Quản lý vẫn thấy gói ngừng bán', (await call(`${EV}/packages`, 'GET', null, manager)).data.some((p) => p.id === pkg.id), true)
await call(`${EV}/packages/${pkg.id}`, 'PUT', body(), manager)

// BR-01 / UC-01 2a: chưa đăng nhập không gửi được yêu cầu
check('Chưa đăng nhập gửi yêu cầu → 401', (await call(`${EV}/requests`, 'POST', { requester_name: 'Khách lạ', requester_email: cemail, requester_phone: '0912000777', event_type: 'Hội thảo' })).status, 401)

// ---- Áp dụng gói vào hồ sơ (CSKH phụ trách)
const req = (await call(`${EV}/requests`, 'POST', { requester_name: 'Khách gói', requester_email: cemail, requester_phone: '0912000777', event_type: 'Hội nghị - Hội thảo', expected_start_time: day(40), guest_count: 55, expected_budget: 25_000_000 }, customer)).data
const R = (p = '') => `${EV}/requests/${req.id}${p}`
await call(R('/receive'), 'POST', {}, cskh)
check('Áp dụng gói khi chưa liên hệ được → 422', (await call(R('/package'), 'PUT', { package_id: pkg.id }, cskh)).status, 422)
await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
check('Nhân viên sự kiện không áp dụng gói → 403', (await call(R('/package'), 'PUT', { package_id: pkg.id }, staff)).status, 403)
const applied = await call(R('/package'), 'PUT', { package_id: pkg.id }, cskh)
check('CSKH áp dụng gói → 200', applied.status, 200)
check('Hồ sơ ghi gói + điền số khách, ngân sách = giá gói, thời lượng, nhóm dịch vụ',
  [applied.data?.package_id === pkg.id, applied.data?.guest_count, applied.data?.expected_budget, applied.data?.expected_duration_hours, applied.data?.service_groups?.join(',')].join('|'),
  'true|60|27500000|3|Địa điểm,MC')
check('Bỏ gói → package_id trống', (await call(R('/package'), 'PUT', { package_id: null }, cskh)).data?.package_id ?? null, null)
await call(R('/package'), 'PUT', { package_id: pkg.id }, cskh)

// ---- Đi tiếp tới sự kiện ⇒ kế hoạch gợi ý theo công việc của gói
await call(R('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], area_details: { personnel: ['MC', 'Lễ tân (PG/PB)'] }, objective: 'Hội thảo', organization_format: 'Hội thảo', expected_location: 'Hà Nội', audience: 'Khách hàng' }, cskh)
check('Chuyển đánh giá → 200', (await call(R('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)).status, 200)
await call(R('/evaluations'), 'POST', { priority: 'medium', result: 'accept', scope_note: 'Địa điểm; MC' }, manager)
const q = (await call(R('/quotations'), 'POST', { valid_until: day(10).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 50%', vat_rate: 10,
  items: body().items.map(({ item_name, unit, quantity, days, unit_price, unit_cost, category }) => ({ item_name, unit, quantity, days, unit_price, unit_cost, category })) }, manager)).data
check('Báo giá theo hạng mục gói = giá gói', q?.total_amount, pkg.price_total)
await call(`${EV}/quotations/${q.id}/send`, 'POST', null, manager)
await call(`${EV}/quotations/${q.id}/responses`, 'POST', { response_type: 'accepted' }, customer)
await call(R('/approve'), 'POST', null, manager) // 06/12: Quản lý duyệt hồ sơ trước khi tạo sự kiện
const event = (await call(R('/events'), 'POST', { quotation_id: q.id, name: 'Hội thảo theo gói', event_manager_id: emA.id, start_time: day(40), end_time: day(40.125) }, manager)).data
check('Tạo sự kiện từ hồ sơ có gói → new', event?.status, 'new')
const sug = await call(`${EV}/events/${event.id}/plan/suggestions`, 'GET', null, emA.token)
check('Gợi ý kế hoạch → 200', sug.status, 200)
// 06/12/2026: tiến độ công việc theo chi tiết báo giá – mỗi mục (category) = 1 giai đoạn, mỗi hạng mục chia thành các công việc
const qItems = q?.items ?? []
const sPhases = sug.data?.phases.map((p) => p.name) ?? []
const sTasks = sug.data?.tasks ?? []
check('Gợi ý ghi nguồn là gói', sug.data?.template_code, pkg.code)
check('Giai đoạn = các mục của báo giá (đúng thứ tự), rồi tới việc chung của gói', sPhases.join(','), [...new Set(qItems.map((i) => i.category)), 'Tổ chức', 'Kết thúc'].join(','))
check('Hạng mục có trong gói → các việc chi tiết; hạng mục gói chưa soạn việc → việc theo luật chung', sTasks.map((t) => `${sPhases[t.phase_index]}/${t.title}/${t.source}`).join(','),
  'Địa điểm/Chốt phòng/package,Địa điểm/Nhận phòng, kê bàn ghế/package,Nhân sự/Chọn và ký hợp đồng MC/quotation,Nhân sự/Duyệt lời dẫn với MC/quotation,Tổ chức/Điều phối hội thảo/package,Kết thúc/Nghiệm thu/package')
check('Công việc chi tiết gắn đúng hạng mục báo giá', sTasks.map((t) => t.quotation_item_id ?? '-').join(','), [qItems[0].id, qItems[0].id, qItems[1].id, qItems[1].id, '-', '-'].join(','))
check('Công việc theo hạng mục có nguồn lực, hạn trước giờ tổ chức', sTasks.filter((t) => t.quotation_item_id).every((t) => t.planned_resources.length > 0 && t.due_date <= event.start_time), true)
check('Mang theo giờ ước tính và kết quả bàn giao', `${sTasks[1]?.estimated_hours}|${sTasks[0]?.deliverable}`, '4|Hợp đồng phòng')

// ---- Khách đồng ý gói ⇒ bỏ qua đánh giá, báo giá nháp tạo sẵn từ gói, Quản lý kiểm tra rồi gửi
const req2 = (await call(`${EV}/requests`, 'POST', { requester_name: 'Khách chốt gói', requester_email: cemail, requester_phone: '0912000777', event_type: 'Hội nghị - Hội thảo', expected_start_time: day(50), guest_count: 55, expected_budget: 30_000_000 }, customer)).data
const R2 = (p = '') => `${EV}/requests/${req2.id}${p}`
await call(R2('/receive'), 'POST', {}, cskh)
await call(R2('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(R2('/dossier'), 'PATCH', { request_scope: 'full', support_areas: ['concept_plan'], objective: 'Hội thảo', organization_format: 'Hội thảo', expected_location: 'Hà Nội', audience: 'Khách hàng', service_groups: ['MC'] }, cskh)
const accept = () => call(R2('/package/accept'), 'POST', { manager_id: sub(manager) }, cskh)
check('Chốt gói khi chưa áp dụng gói → 422', (await accept()).status, 422)
await call(R2('/package'), 'PUT', { package_id: pkg.id }, cskh)
check('Nhân viên sự kiện không chốt gói được → 403', (await call(R2('/package/accept'), 'POST', { manager_id: sub(manager) }, staff)).status, 403)
check('CSKH tự giao cho chính mình → 422', (await call(R2('/package/accept'), 'POST', { manager_id: sub(cskh) }, cskh)).status, 422)
const accepted = await accept()
check('Khách đồng ý gói → 200', accepted.status, 200)
check('Hồ sơ "Chờ duyệt" (không qua lập / gửi báo giá), giao Quản lý', `${accepted.data?.status}|${accepted.data?.assigned_manager_id === sub(manager)}`, 'accepted|true')
check('Chưa có báo giá trước khi Quản lý duyệt', ((await call(R2('/quotations'), 'GET', null, manager)).data ?? []).length, 0)
check('Chốt gói lần 2 (hồ sơ đã rời bước lập hồ sơ) → 409', (await accept()).status, 409)
check('CSKH không duyệt hồ sơ được → 403', (await call(R2('/approve'), 'POST', null, cskh)).status, 403)
check('Quản lý trả hồ sơ gói về CSKH → "Chờ khách cập nhật"', (await call(R2('/return'), 'POST', { note: 'Xác nhận lại ngày tổ chức' }, manager)).data?.status, 'awaiting_customer_update')
check('CSKH chốt gói lại → "Chờ duyệt"', (await accept()).data?.status, 'accepted')
const approved = await call(R2('/approve'), 'POST', null, manager)
check('Quản lý duyệt → "Đã duyệt"', `${approved.status}|${approved.data?.status}`, '200|approved')
const pkgQuotes = (await call(R2('/quotations'), 'GET', null, manager)).data ?? []
check('Báo giá gói ghi "đã chấp nhận", tổng = giá gói', `${pkgQuotes.length}|${pkgQuotes[0]?.status}|${pkgQuotes[0]?.total_amount}`, `1|accepted|${pkg.price_total}`)
check('Khách xem được báo giá gói', ((await call(R2('/quotations'), 'GET', null, customer)).data ?? []).some((q) => q.id === pkgQuotes[0]?.id), true)
check('Duyệt lần 2 → 409', (await call(R2('/approve'), 'POST', null, manager)).status, 409)
const pkgEvent = await call(R2('/events'), 'POST', { quotation_id: pkgQuotes[0]?.id, name: 'Hội thảo chốt gói', event_manager_id: emA.id, start_time: day(50), end_time: day(50.125) }, manager)
check('Tạo sự kiện từ hồ sơ gói đã duyệt → 201', pkgEvent.status, 201)

// ================= 12/12/2026: sửa lỗi sau rà soát (duyệt hồ sơ, gửi báo giá, lưu nháp kế hoạch) =================
const dossier = { request_scope: 'full', support_areas: ['concept_plan'], objective: 'Hội thảo', organization_format: 'Hội thảo', expected_location: 'Hà Nội', audience: 'Khách hàng', service_groups: ['MC'] }
const newRequest = async (name) => {
  const r = (await call(`${EV}/requests`, 'POST', { requester_name: name, requester_email: cemail, requester_phone: '0912000777', event_type: 'Hội nghị - Hội thảo', expected_start_time: day(60), guest_count: 55, expected_budget: 30_000_000 }, customer)).data
  const U = (p = '') => `${EV}/requests/${r.id}${p}`
  await call(U('/receive'), 'POST', {}, cskh)
  await call(U('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
  await call(U('/dossier'), 'PATCH', dossier, cskh)
  return U
}
const quoteBody = (price) => ({ valid_until: day(10).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 50%', vat_rate: 0, items: [{ item_name: 'Âm thanh', unit: 'Gói', quantity: 1, days: 1, unit_price: price, unit_cost: 0, category: 'Kỹ thuật' }] })
const quotesOf = async (U, who = manager) => (await call(U('/quotations'), 'GET', null, who)).data ?? []

// Hồ sơ còn báo giá nháp rồi khách chốt gói ⇒ vẫn duyệt được; giá = giá lúc khách đồng ý dù gói bị sửa sau đó
const U3 = await newRequest('Khách đổi sang gói')
await call(U3('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
check('Quản lý lưu nháp báo giá → 201', (await call(U3('/quotations'), 'POST', quoteBody(9_000_000), manager)).status, 201)
await call(U3('/return'), 'POST', { note: 'Khách muốn chọn gói' }, manager)
await call(U3('/package'), 'PUT', { package_id: pkg.id }, cskh)
check('Khách chốt gói khi hồ sơ còn bản nháp → "Chờ duyệt"', (await call(U3('/package/accept'), 'POST', { manager_id: sub(manager) }, cskh)).data?.status, 'accepted')
const dearer = body()
dearer.items[0].unit_price = 90_000_000
check('Quản lý tăng giá gói sau khi khách đồng ý → 200', (await call(`${EV}/packages/${pkg.id}`, 'PUT', dearer, manager)).status, 200)
check('Duyệt hồ sơ còn bản nháp → "Đã duyệt"', (await call(U3('/approve'), 'POST', null, manager)).data?.status, 'approved')
const q3 = await quotesOf(U3)
check('Đúng 1 báo giá "đã chấp nhận", theo giá khách đã đồng ý', `${q3.length}|${q3[0]?.status}|${q3[0]?.total_amount}|${q3[0]?.items.length}`, `1|accepted|${pkg.price_total}|2`)
await call(`${EV}/packages/${pkg.id}`, 'PUT', body(), manager)

// Bản nháp chưa đủ giá: lưu được, không gửi được; hồ sơ bị từ chối ⇒ bản nháp không gửi được, hồ sơ không sống lại
const U4 = await newRequest('Khách bị từ chối')
await call(U4('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
const q4 = await call(U4('/quotations'), 'POST', quoteBody(0), manager)
check('Lưu nháp khi còn dòng chưa có đơn giá → 201', q4.status, 201)
const send4 = () => call(`${EV}/quotations/${q4.data.id}/send`, 'POST', null, manager)
check('Gửi khách khi còn dòng chưa có đơn giá → 422', (await send4()).status, 422)
await call(`${EV}/quotations/${q4.data.id}`, 'PUT', quoteBody(8_000_000), manager)
check('Quản lý từ chối hồ sơ → "Từ chối"', (await call(U4('/reject'), 'POST', { note: 'Không đủ nhân lực' }, manager)).data?.status, 'rejected')
check('Gửi bản nháp của hồ sơ đã từ chối → 422', (await send4()).status, 422)
check('Hồ sơ vẫn "Từ chối", khách không thấy báo giá', `${(await call(U4(), 'GET', null, manager)).data?.status}|${(await quotesOf(U4, customer)).length}`, 'rejected|0')

// Từ chối hồ sơ khách đã chấp nhận báo giá ⇒ báo giá hết hiệu lực
const U5 = await newRequest('Khách đã chấp nhận')
await call(U5('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
const q5 = (await call(U5('/quotations'), 'POST', quoteBody(8_000_000), manager)).data
check('Gửi báo giá đủ giá → 200', (await call(`${EV}/quotations/${q5.id}/send`, 'POST', null, manager)).status, 200)
await call(`${EV}/quotations/${q5.id}/responses`, 'POST', { response_type: 'accepted' }, customer)
await call(U5('/reject'), 'POST', { note: 'Trùng lịch' }, manager)
check('Báo giá đã chấp nhận của hồ sơ bị từ chối → "Hết hiệu lực"', (await quotesOf(U5, customer))[0]?.status, 'expired')

// Lưu nháp kế hoạch không gỡ người được thêm sau khi tải
const P = (p = '') => `${EV}/events/${pkgEvent.data.id}${p}`
const memberIds = async () => ((await call(P('/team'), 'GET', null, manager)).data ?? []).map((m) => m.user_id)
const savePlan = (base) => call(P('/plan'), 'PUT', { team: [{ user_id: sub(staff) }], team_base: base, phases: [], tasks: [] }, emA.token)
await savePlan([])
await call(P('/members'), 'POST', { user_id: sub(staff2) }, manager)
check('Lưu nháp với danh sách cũ → giữ người Quản lý vừa thêm', `${(await savePlan([sub(staff)])).status}|${(await memberIds()).includes(sub(staff2))}`, '200|true')
await savePlan([sub(staff), sub(staff2)])
check('Chủ động bỏ người khỏi team → gỡ được', (await memberIds()).includes(sub(staff2)), false)

console.log(`\n${results.filter(Boolean).length}/${results.length} ca đạt`)
if (results.some((r) => !r)) process.exit(1)
