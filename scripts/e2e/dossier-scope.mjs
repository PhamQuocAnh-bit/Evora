// E2E – Hồ sơ sự kiện: mục 3 "Loại hình yêu cầu" (trọn gói / từng mảng) và mục 4 "Chi tiết sự kiện" (hạng mục theo từng phần).
// Chạy trên DB test: powershell -File scripts/start-backend.ps1 -Test ; node scripts/e2e/dossier-scope.mjs
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backendModeNotice, serviceEnvFile } from './guard.mjs'
backendModeNotice()

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const env = (f) => Object.fromEntries(readFileSync(join(root, f), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]))
const PASSWORD = env('Front-end/.env.local').VITE_DEV_SEED_PASSWORD
const otpFile = env(serviceEnvFile('Identity Service')).OTP_DEV_FILE
const devOtp = (email) => readFileSync(otpFile, 'utf8').split(/\r?\n/).reverse().find((l) => l.split('\t')[2] === email.toLowerCase())?.split('\t')[3]
const ID = 'http://127.0.0.1:8081', EV = 'http://127.0.0.1:8083'

const call = async (url, method = 'GET', body, token) => {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const t = await r.text(); let d = null; try { d = t ? JSON.parse(t) : null } catch { d = t }; return { status: r.status, data: d }
}
const results = []
const check = (name, actual, expected) => { const ok = String(actual) === String(expected); results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : ` (mong đợi ${JSON.stringify(expected)})`}`) }
const login = async (e, p = PASSWORD) => (await call(`${ID}/auth/login`, 'POST', { email: e, password: p })).data.access_token
const sub = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub
const day = (d) => new Date(Date.now() + d * 864e5).toISOString()

const cskh = await login('ha.tran@evora.vn')
const manager = await login('bao.pham@evora.vn')
const cemail = `scope-${Date.now().toString(36)}@evora.test`
await call(`${ID}/auth/register`, 'POST', { email: cemail, password: 'Khach-tam-123', full_name: 'Khách loại hình', phone: '0912000888' })
await call(`${ID}/auth/verify-registration`, 'POST', { email: cemail, otp: devOtp(cemail) })
const customer = await login(cemail, 'Khach-tam-123')

const req = (await call(`${EV}/requests`, 'POST', { requester_name: 'Khách loại hình', requester_email: cemail, requester_phone: '0912000888', event_type: 'Hội nghị - Hội thảo', expected_start_time: day(45), guest_count: 80, expected_budget: 90_000_000 }, customer)).data
const R = (p = '') => `${EV}/requests/${req.id}${p}`
await call(R('/receive'), 'POST', {}, cskh)
await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
const base = { objective: 'Hội thảo', organization_format: 'Hội thảo', expected_location: 'Hà Nội', audience: 'Khách hàng', service_groups: ['MC'] }
const patch = (body) => call(R('/dossier'), 'PATCH', body, cskh)
const submit = () => call(R('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)

// ---- Bắt buộc loại hình khi chuyển đánh giá
await patch(base)
const blocked = await submit()
check('Chưa chọn loại hình → chuyển đánh giá 422', blocked.status, 422)
check('Thông báo thiếu nêu "Loại hình yêu cầu"', JSON.stringify(blocked.data).includes('Loại hình yêu cầu'), true)

// ---- Kiểm tra dữ liệu loại hình / phần / hạng mục
check('Chọn phần khi chưa có loại hình → 422', (await patch({ support_areas: ['equipment'] })).status, 422)
check('Loại hình không hợp lệ → 422', (await patch({ request_scope: 'mixed' })).status, 422)
check('Trọn gói nhưng chọn mảng của "từng mảng" → 422', (await patch({ request_scope: 'full', support_areas: ['equipment'] })).status, 422)
check('Chi tiết thuộc phần chưa chọn → 422', (await patch({ request_scope: 'full', support_areas: ['concept_plan'], area_details: { staffing: ['MC'] } })).status, 422)
check('Hạng mục dài hơn 150 ký tự → 422', (await patch({ request_scope: 'full', support_areas: ['concept_plan'], area_details: { concept_plan: ['x'.repeat(151)] } })).status, 422)

// ---- Lưu trọn gói với hạng mục theo nhóm (như form gửi: phẳng theo phần, gồm cả mục "Khác")
const full = ['concept_plan', 'sourcing_booking', 'production', 'staffing', 'media_coverage', 'onsite_ops']
check('Mảng "Địa điểm và ẩm thực" không thuộc trọn gói → 422', (await patch({ request_scope: 'full', support_areas: ['venue_catering'] })).status, 422)
const saved = await patch({ request_scope: 'full', support_areas: [...full, 'concept_plan'], area_details: { concept_plan: ['Khảo sát nhu cầu (brief)', ' Kịch bản MC ', 'Kịch bản MC', 'Workshop nội bộ'], staffing: ['MC', 'Ca sĩ'], production: [] },
  service_groups: ['Khảo sát nhu cầu (brief)', 'Kịch bản MC', 'Workshop nội bộ', 'MC', 'Ca sĩ'] })
check('Lưu trọn gói → 200', saved.status, 200)
check('Loại hình = full', saved.data?.request_scope, 'full')
check('Các phần được khử trùng lặp', saved.data?.support_areas?.join(','), full.join(','))
check('Hạng mục được cắt khoảng trắng, khử trùng lặp, giữ mục "Khác"', saved.data?.area_details?.concept_plan?.join('|'), 'Khảo sát nhu cầu (brief)|Kịch bản MC|Workshop nội bộ')
check('Phần có danh sách rỗng bị bỏ khỏi chi tiết', Object.keys(saved.data?.area_details ?? {}).sort().join(','), 'concept_plan,staffing')
check('Dịch vụ khách cần = hạng mục đã chọn', saved.data?.service_groups?.length, 5)
const reread = (await call(R(), 'GET', null, cskh)).data
check('Đọc lại hồ sơ giữ nguyên loại hình & chi tiết', `${reread?.request_scope}|${reread?.area_details?.staffing?.join(',')}`, 'full|MC,Ca sĩ')

// ---- Lỗi 06/12: trọn gói tích nhiều hạng mục (> 20) từng bị chặn "Nhóm dịch vụ: tối đa 20 mục, mỗi mục tối đa 80 ký tự"
const bigDetails = Object.fromEntries(full.map((k) => [k, Array.from({ length: 10 }, (_, i) => `${k} – hạng mục chi tiết số ${i + 1} có tên khá dài để vượt quá tám mươi ký tự như danh mục thật`)]))
const big = await patch({ request_scope: 'full', support_areas: full, area_details: bigDetails, service_groups: Object.values(bigDetails).flat() })
check('Trọn gói 60 hạng mục (> 80 ký tự) → lưu được 200', big.status, 200)
check('Dịch vụ khách cần giữ đủ 60 mục', big.data?.service_groups?.length, 60)
check('Quá 200 dịch vụ → 422', (await patch({ service_groups: Array.from({ length: 201 }, (_, i) => `m${i}`) })).status, 422)

// ---- Đổi loại hình mà không gửi phần → xoá phần & chi tiết cũ
const switched = await patch({ request_scope: 'partial' })
check('Đổi sang từng mảng → 200', switched.status, 200)
check('Phần & chi tiết cũ bị xoá', `${switched.data?.support_areas?.length}|${Object.keys(switched.data?.area_details ?? {}).length}`, '0|0')
const noArea = await submit()
check('Từng mảng chưa chọn mảng nào → chuyển đánh giá 422', noArea.status, 422)
check('Thông báo thiếu nêu "Các phần cần hỗ trợ"', JSON.stringify(noArea.data).includes('Các phần cần hỗ trợ'), true)

// ---- Từng mảng hợp lệ → chuyển đánh giá được
check('Chọn mảng địa điểm và ẩm thực → 200', (await patch({ request_scope: 'partial', support_areas: ['venue_catering'], area_details: { venue_catering: ['Buffet'] }, service_groups: ['Buffet'] })).data?.support_areas?.join(','), 'venue_catering')
check('Chọn mảng thiết bị + hạng mục → 200', (await patch({ request_scope: 'partial', support_areas: ['equipment'], area_details: { equipment: ['Loa full', 'Màn hình LED'] }, service_groups: ['Loa full', 'Màn hình LED'] })).status, 200)
const sent = await submit()
check('Chuyển Quản lý → 200, thẳng "Chờ lập báo giá"', `${sent.status}|${sent.data?.status}`, '200|awaiting_quotation')
check('Sau khi chuyển đánh giá, CSKH không sửa loại hình được', (await patch({ request_scope: 'full' })).status >= 400, true)
// Quản lý từ chối hồ sơ (kèm lý do, khách xem được)
const rejected = await call(R('/reject'), 'POST', { note: 'Ngày tổ chức đã kín lịch' }, manager)
check('Quản lý từ chối → "Từ chối", lưu lý do', `${rejected.data?.status}|${rejected.data?.status_reason}`, 'rejected|Ngày tổ chức đã kín lịch')
check('Khách thấy yêu cầu bị từ chối', (await call(R(), 'GET', null, customer)).data?.status, 'rejected')

// ---- Trọn gói → báo giá → sự kiện: mỗi hạng mục (thứ công ty cung cấp) được chia thành các việc phải làm; trọn gói có thêm việc điều phối chung
const admin = await login('admin@evora.vn')
const emMail = `scope-em-${Date.now().toString(36)}@evora.test`
const em = (await call(`${ID}/users/staff`, 'POST', { full_name: 'QLSK loại hình', email: emMail, phone: '09' + String(Date.now()).slice(-8), date_of_birth: '1992-01-01', id_number: '1' + String(Date.now()).slice(-11), address: 'Hà Nội, Việt Nam', role_code: 'event_manager', password: PASSWORD }, admin)).data
const emToken = await login(emMail)
const planOf = async (scope, parts) => {
  const r = (await call(`${EV}/requests`, 'POST', { requester_name: 'Khách loại hình', requester_email: cemail, requester_phone: '0912000888', event_type: 'Hội nghị - Hội thảo', expected_start_time: day(45), guest_count: 80, expected_budget: 90_000_000 }, customer)).data
  const U = (p = '') => `${EV}/requests/${r.id}${p}`
  await call(U('/receive'), 'POST', {}, cskh)
  await call(U('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
  await call(U('/dossier'), 'PATCH', { ...base, request_scope: scope, support_areas: parts.map(([key]) => key), area_details: Object.fromEntries(parts.map(([key, , items]) => [key, items])), service_groups: parts.flatMap(([, , items]) => items) }, cskh)
  await call(U('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
  const items = parts.flatMap(([, category, names]) => names.map((item_name) => ({ item_name, category, unit: 'Gói', quantity: 1, days: 1, unit_price: 5_000_000, unit_cost: 0 })))
  const q = (await call(U('/quotations'), 'POST', { valid_until: day(10).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 50%', vat_rate: 0, items }, manager)).data
  await call(`${EV}/quotations/${q.id}/send`, 'POST', null, manager)
  await call(`${EV}/quotations/${q.id}/responses`, 'POST', { response_type: 'accepted' }, customer)
  await call(U('/approve'), 'POST', null, manager)
  const event = (await call(U('/events'), 'POST', { quotation_id: q.id, name: `Sự kiện ${scope}`, event_manager_id: em.user.id, start_time: day(45), end_time: day(45.2) }, manager)).data
  return { event, plan: (await call(`${EV}/events/${event.id}/plan/suggestions`, 'GET', null, emToken)).data }
}
const whole = await planOf('full', [['sourcing_booking', 'Tìm kiếm và đặt chỗ', ['Thuê địa điểm tổ chức']], ['media_coverage', 'Truyền thông và quay chụp', ['Quay phim toàn bộ sự kiện', 'Đăng bài PR']], ['onsite_ops', 'Vận hành hiện trường', ['Tháo dỡ, hoàn trả mặt bằng']]])
const quoted = whole.plan?.tasks.filter((t) => t.quotation_item_id) ?? [], inner = whole.plan?.tasks.filter((t) => !t.quotation_item_id) ?? []
check('Trọn gói: giai đoạn = các phần đã báo giá + "Điều phối chung"', whole.plan?.phases.map((p) => p.name).join(','), 'Tìm kiếm và đặt chỗ,Truyền thông và quay chụp,Vận hành hiện trường,Điều phối chung')
check('Trọn gói: 4 hạng mục → 10 việc, thêm 6 việc điều phối chung', `${new Set(quoted.map((t) => t.quotation_item_id)).size}|${quoted.length}|${inner.length}`, '4|10|6')
check('Hạng mục "Thuê địa điểm" → các việc phải làm', quoted.slice(0, 3).map((t) => t.title).join('; '), 'Khảo sát và chốt địa điểm; Ký hợp đồng thuê, đặt cọc địa điểm; Nhận bàn giao địa điểm')
check('Việc chuẩn bị không bắt đầu trong quá khứ, xong trước giờ tổ chức', quoted.slice(0, 3).every((t) => +new Date(t.planned_start_at) > Date.now() - 60_000 && t.planned_start_at < t.due_date && new Date(t.due_date) <= new Date(whole.event.start_time)), true)
const filming = quoted.find((t) => t.title.startsWith('Ghi hình'))
check('Quay phim diễn ra trong giờ sự kiện', `${+new Date(filming?.planned_start_at) === +new Date(whole.event.start_time)}|${+new Date(filming?.due_date) === +new Date(whole.event.end_time)}`, 'true|true')
check('Tháo dỡ sau khi sự kiện kết thúc', new Date(quoted.find((t) => t.title.startsWith('Tháo dỡ, hoàn trả'))?.planned_start_at) >= new Date(whole.event.end_time), true)
const piece = await planOf('partial', [['venue_catering', 'Mảng địa điểm và ẩm thực', ['Buffet']]])
check('Từng mảng: chỉ có việc của hạng mục đã báo giá, không thêm việc điều phối chung', piece.plan?.tasks.map((t) => t.title).join('; '), 'Chốt thực đơn, số suất buffet; Giám sát phục vụ buffet')

console.log(`\n${results.filter(Boolean).length}/${results.length} ca đạt`)
if (results.some((r) => !r)) process.exit(1)
