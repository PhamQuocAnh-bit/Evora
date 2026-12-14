// Giai đoạn 3 – UC-08 Lập kế hoạch (T-301) + UC-09 Xác nhận kế hoạch (T-302). Dữ liệu thật, email @evora.test (SMTP off).
// Dùng: node scripts/e2e/phase3.mjs   (cần Identity 8081 + Event 8083 đang chạy)
import { execFileSync } from 'node:child_process'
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
const manager = await login('bao.pham@evora.vn')
const staff = await login('mai.bui@evora.vn')

// Tạo 2 QLSK mới (deterministic) qua admin: emA phụ trách sự kiện, emB là QLSK khác
const mkEm = async (tag) => {
  const email = `qlsk-${tag}-${Date.now().toString(36)}@evora.test`
  const r = await call(`${ID}/users/staff`, 'POST', { full_name: `QLSK ${tag}`, email, phone: '0987000' + (tag === 'a' ? '111' : '222'), date_of_birth: '1992-01-01', id_number: '0123456' + Date.now().toString().slice(-5), address: 'Hà Nội', role_code: 'event_manager', password: PASSWORD }, admin)
  if (r.status !== 201) throw new Error('tạo QLSK lỗi ' + JSON.stringify(r.data))
  return { id: r.data.user.id, token: await login(email) }
}
const emA = await mkEm('a'), emB = await mkEm('b')

// Khách hàng mới
const cemail = `p3-${Date.now().toString(36)}@evora.test`
await call(`${ID}/auth/register`, 'POST', { email: cemail, password: 'Khach-tam-123', full_name: 'Khách GĐ3', phone: '0912000333' })
await call(`${ID}/auth/verify-registration`, 'POST', { email: cemail, otp: devOtp(cemail) })
const customer = await login(cemail, 'Khach-tam-123')

// ---- Dựng 1 sự kiện (QLSK = emA) ----
const req = (await call(`${EV}/requests`, 'POST', { requester_name: 'Khách GĐ3', requester_email: cemail, requester_phone: '0912000333', event_type: 'Hội nghị GĐ3', expected_start_time: day(45), guest_count: 100, expected_budget: 150_000_000 }, customer)).data
const R = (p = '') => `${EV}/requests/${req.id}${p}`
await call(R('/receive'), 'POST', {}, cskh)
await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(R('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Hội nghị', organization_format: 'Hội nghị', expected_location: 'Hà Nội', audience: 'KH', service_groups: ['MC'] }, cskh)
await call(R('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
await call(R('/evaluations'), 'POST', { priority: 'high', result: 'accept', scope_note: 'OK' }, manager)
const q = (await call(R('/quotations'), 'POST', { valid_until: day(10).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 50%', items: [{ item_name: 'Gói', unit: 'Gói', quantity: 1, unit_price: 50_000_000 }] }, manager)).data
await call(`${EV}/quotations/${q.id}/send`, 'POST', null, manager)
await call(`${EV}/quotations/${q.id}/responses`, 'POST', { response_type: 'accepted' }, customer)
await call(R('/approve'), 'POST', null, manager) // 06/12: Quản lý duyệt hồ sơ trước khi tạo sự kiện
const event = (await call(R('/events'), 'POST', { quotation_id: q.id, name: 'Sự kiện GĐ3', event_manager_id: emA.id, start_time: day(45), end_time: day(45.2) }, manager)).data
const E = (p = '') => `${EV}/events/${event.id}${p}`
check('Chuẩn bị: sự kiện đã tạo (status new)', event.status, 'new')

// Body kế hoạch
const resource = [{ type: 'personnel', name: 'Kỹ thuật', quantity: 4, unit: 'người' }]
const phase = { key: 'p1', name: 'Chuẩn bị', planned_start_at: day(30), planned_end_at: day(40), objective: 'Dàn dựng', note: null }
// "Làm rõ phân công công việc": Team dự án + người chịu trách nhiệm chính được giao ngay trong kế hoạch
const staffId = sub(staff)
const team = [{ user_id: staffId, project_role: 'Kỹ thuật sân khấu' }]
const task = (title, full = true, extra = {}) => ({ id: null, phase_key: 'p1', title, description: null, planned_start_at: day(31), due_date: day(39), priority: 'high', is_customer_visible: true, planned_resources: full ? resource : [], quotation_item_id: q.items[0].id, lead_id: staffId, ...extra })
const planFull = () => ({ summary: 'Kế hoạch tổ chức hội nghị', team, phases: [phase], tasks: [task('Dựng sân khấu', true, { estimated_hours: 16, deliverable: 'Biên bản nghiệm thu sân khấu', note: 'Làm đêm' })] })

// ================= Phân quyền PUT kế hoạch =================
check('UC-08 Khách không lập kế hoạch (PUT)', (await call(E('/plan'), 'PUT', planFull(), customer)).status, 403)
check('UC-08 Nhân viên không lập kế hoạch (PUT)', (await call(E('/plan'), 'PUT', planFull(), staff)).status, 403)
check('UC-08 Quản lý giám sát không lập thay (PUT)', (await call(E('/plan'), 'PUT', planFull(), manager)).status, 403)
check('UC-08 QLSK khác không lập (PUT)', (await call(E('/plan'), 'PUT', planFull(), emB.token)).status, 403)

// ================= QLSK phụ trách lưu nháp =================
const draft = await call(E('/plan'), 'PUT', planFull(), emA.token)
check('UC-08 QLSK phụ trách lưu nháp (PUT) 200', draft.status, 200)
check('UC-08 Kế hoạch ở trạng thái nháp', draft.data?.plan?.status, 'draft')
check('UC-08 Lưu nháp KHÔNG đổi trạng thái sự kiện', (await call(E(), 'GET', null, manager)).data.status, 'new')

// ================= Quyền xem (GET) =================
check('UC-08 Quản lý giám sát xem được kế hoạch (GET)', (await call(E('/plan'), 'GET', null, manager)).status, 200)
check('UC-08 Khách không xem kế hoạch (GET)', (await call(E('/plan'), 'GET', null, customer)).status, 403)

// ================= Bỏ công việc khỏi payload → bị xóa =================
await call(E('/plan'), 'PUT', { summary: 'x', team, phases: [phase], tasks: [task('Việc 1'), task('Việc 2')] }, emA.token)
check('UC-08 Lưu 2 công việc', (await call(E('/plan'), 'GET', null, emA.token)).data.tasks.length, 2)
await call(E('/plan'), 'PUT', { summary: 'x', team, phases: [phase], tasks: [task('Việc 1')] }, emA.token)
check('UC-08 Bỏ 1 công việc khỏi payload → bị xóa', (await call(E('/plan'), 'GET', null, emA.token)).data.tasks.length, 1)

// ================= Bước 6: gợi ý từ mẫu kế hoạch + hạng mục báo giá =================
const suggest = await call(E('/plan/suggestions'), 'GET', null, emA.token)
check('Gợi ý kế hoạch → 200', suggest.status, 200)
// 06/12/2026: giai đoạn = mục trong chi tiết báo giá; mỗi hạng mục chia thành các công việc
check('Gợi ý theo chi tiết báo giá', suggest.data?.template_name, 'Theo chi tiết báo giá')
check('Gợi ý: mọi công việc từ hạng mục báo giá', suggest.data?.tasks.length > 0 && suggest.data.tasks.every((t) => t.source === 'quotation'), true)
check('Gợi ý: QLSK khác không xem → 403', (await call(E('/plan/suggestions'), 'GET', null, emB.token)).status, 403)

// ================= Bước 5, 10: Team dự án + phân công trong kế hoạch =================
check('Người phụ trách ngoài Team dự án → 422', (await call(E('/plan'), 'PUT', { ...planFull(), team: [] }, emA.token)).status, 422)
check('Thành viên team không phải Nhân viên thực hiện (QLSK) → 422', (await call(E('/plan'), 'PUT', { ...planFull(), team: [...team, { user_id: emB.id }] }, emA.token)).status, 422)
check('Người phối hợp trùng người chính → 422', (await call(E('/plan'), 'PUT', { ...planFull(), tasks: [task('X', true, { collaborator_ids: [staffId] })] }, emA.token)).status, 422)
const saved = await call(E('/plan'), 'PUT', planFull(), emA.token)
check('Lưu nháp có Team + người phụ trách → 200', saved.status, 200)
check('Kế hoạch trả về Team dự án kèm vai trò', saved.data?.team?.[0]?.project_role, 'Kỹ thuật sân khấu')
check('Công việc lưu người phụ trách chính, thời lượng, kết quả bàn giao', [saved.data?.tasks?.[0]?.lead_id === staffId, saved.data?.tasks?.[0]?.estimated_hours, saved.data?.tasks?.[0]?.deliverable].join('|'), 'true|16|Biên bản nghiệm thu sân khấu')
check('Giao trong kế hoạch → công việc "Đã giao", chưa thông báo nhân viên', saved.data?.tasks?.[0]?.status, 'assigned')

// ================= Bước 8, 14: công việc tiền nhiệm =================
const dep = (key, preds, start, due) => task(`Việc ${key}`, true, { key, predecessor_keys: preds, planned_start_at: start, due_date: due })
check('Phụ thuộc vòng (A sau B, B sau A) → 422', (await call(E('/plan'), 'PUT', { ...planFull(), tasks: [dep('a', ['b'], day(31), day(33)), dep('b', ['a'], day(34), day(36))] }, emA.token)).status, 422)
check('Tiền nhiệm không có trong kế hoạch → 422', (await call(E('/plan'), 'PUT', { ...planFull(), tasks: [dep('a', ['zzz'], day(31), day(33))] }, emA.token)).status, 422)
await call(E('/plan'), 'PUT', { ...planFull(), tasks: [dep('a', [], day(31), day(35)), dep('b', ['a'], day(33), day(38))] }, emA.token)
const conflict = await call(E('/plan/submit'), 'POST', null, emA.token)
check('Bắt đầu trước khi tiền nhiệm xong → gửi 422', conflict.status, 422)
check('422 nêu rõ mâu thuẫn tiền nhiệm', JSON.stringify(conflict.data).includes('tiền nhiệm'), true)
const chain = await call(E('/plan'), 'PUT', { ...planFull(), tasks: [dep('a', [], day(31), day(33)), dep('b', ['a'], day(34), day(38))] }, emA.token)
check('Chuỗi tiền nhiệm hợp lệ lưu id công việc trước', chain.data?.tasks?.find((t) => t.title === 'Việc b')?.predecessor_ids?.[0], chain.data?.tasks?.find((t) => t.title === 'Việc a')?.id)

// ================= Bước 14: thiếu Team / người phụ trách → 422 kèm danh sách =================
await call(E('/plan'), 'PUT', { summary: 'x', team: [], phases: [phase], tasks: [task('Chưa giao', true, { lead_id: null })] }, emA.token)
const noLead = await call(E('/plan/submit'), 'POST', null, emA.token)
const noLeadText = JSON.stringify(noLead.data)
check('Gửi khi chưa có Team dự án và người phụ trách → 422', noLead.status, 422)
check('422 liệt kê "Team dự án" và "người chịu trách nhiệm chính"', noLeadText.includes('Team dự án') && noLeadText.includes('người chịu trách nhiệm chính'), true)

// ================= Gửi khi thiếu → 422 kèm danh sách =================
await call(E('/plan'), 'PUT', { summary: 'x', team, phases: [phase], tasks: [task('Thiếu nguồn lực', false)] }, emA.token)
const miss = await call(E('/plan/submit'), 'POST', null, emA.token)
check('UC-08 11a2 Gửi khi thiếu nguồn lực → 422', miss.status, 422)
check('UC-08 11a2 422 có danh sách thiếu', (miss.data?.details || miss.data?.message || '').length > 0, true)

// ================= Kế hoạch phải theo đúng báo giá đã chốt =================
const basis = (await call(E('/plan'), 'GET', null, emA.token)).data.quotation
check('Kế hoạch kèm báo giá làm căn cứ', `${basis?.id === q.id}|${basis?.items.length}`, `true|${q.items.length}`)
check('Báo giá trong kế hoạch không lộ giá vốn', basis?.items.some((i) => 'unit_cost' in i), false)
check('Gợi ý gắn công việc với hạng mục báo giá', suggest.data.tasks.every((t) => q.items.some((i) => i.id === t.quotation_item_id)), true)
await call(E('/plan'), 'PUT', { ...planFull(), tasks: [task('Việc nội bộ', true, { quotation_item_id: null })] }, emA.token)
const uncovered = await call(E('/plan/submit'), 'POST', null, emA.token)
check('Hạng mục báo giá chưa có công việc → gửi 422', uncovered.status, 422)
check('…nêu tên hạng mục còn thiếu', JSON.stringify(uncovered.data).includes('Hạng mục báo giá') && JSON.stringify(uncovered.data).includes(q.items[0].item_name), true)
check('Hạng mục không thuộc báo giá này → 422', (await call(E('/plan'), 'PUT', { ...planFull(), tasks: [task('X', true, { quotation_item_id: '00000000-0000-0000-0000-000000000000' })] }, emA.token)).status, 422)
check('Một hạng mục chia thành nhiều công việc → 200', (await call(E('/plan'), 'PUT', { ...planFull(), tasks: [task('Phần 1'), task('Phần 2')] }, emA.token)).status, 200)

// ================= Phân quyền submit =================
await call(E('/plan'), 'PUT', planFull(), emA.token) // nháp hợp lệ
check('UC-08 Khách không gửi duyệt', (await call(E('/plan/submit'), 'POST', null, customer)).status, 403)
check('UC-08 Nhân viên không gửi duyệt', (await call(E('/plan/submit'), 'POST', null, staff)).status, 403)
check('UC-08 QLSK khác không gửi duyệt', (await call(E('/plan/submit'), 'POST', null, emB.token)).status, 403)
check('UC-08 Quản lý giám sát không gửi duyệt thay', (await call(E('/plan/submit'), 'POST', null, manager)).status, 403)

// ================= Gửi duyệt hợp lệ =================
const sent = await call(E('/plan/submit'), 'POST', null, emA.token)
check('UC-08 Gửi duyệt hợp lệ → plan "Chờ xác nhận"', sent.data?.plan?.status, 'pending_approval')
check('UC-08 Gửi duyệt → sự kiện "Chờ lập kế hoạch"(planning)', sent.data?.event?.status ?? (await call(E(), 'GET', null, manager)).data.status, 'planning')
check('UC-08 Quản lý nhận thông báo kế hoạch chờ xác nhận', (await nfy(call, `${NS}/notifications`, 'GET', null, manager)).data.some((n) => n.title.includes('chờ xác nhận') || n.title.includes('kế hoạch') || n.title.toLowerCase().includes('kế hoạch')), true)

// ================= snapshot đủ giai đoạn + công việc =================
const dbUrl = new URL(env(serviceEnvFile('Event Service')).DATABASE_URL)
const sql = (query) => execFileSync('D:\\PostgreSQL\\bin\\psql.exe', ['-h', dbUrl.hostname, '-p', dbUrl.port || '5432', '-U', decodeURIComponent(dbUrl.username), '-d', decodeURIComponent(dbUrl.pathname.slice(1)), '-t', '-A', '-c', query], { env: { ...process.env, PGPASSWORD: decodeURIComponent(dbUrl.password), PGCLIENTENCODING: 'UTF8' } }).toString().trim()
const snap = sql(`SELECT snapshot::text FROM event_plans WHERE event_id='${event.id}' ORDER BY version DESC LIMIT 1`)
check('UC-08 snapshot có giai đoạn "Chuẩn bị"', snap.includes('Chuẩn bị'), true)
check('UC-08 snapshot có công việc "Dựng sân khấu"', snap.includes('Dựng sân khấu'), true)

// ================= Sửa sau khi gửi → 409 =================
check('UC-08 Sửa kế hoạch sau khi gửi (event planning) → 409', (await call(E('/plan'), 'PUT', planFull(), emA.token)).status, 409)

// ================= UC-09 (T-302) Xác nhận kế hoạch – tiếp tục trên cùng sự kiện (plan pending_approval) =================
const REVIEW = `${EV}/events/${event.id}/plan/review`
const planStatus = () => sql(`SELECT status FROM event_plans WHERE event_id='${event.id}' ORDER BY version DESC LIMIT 1`)
check('UC-09 QLSK phụ trách không tự duyệt', (await call(REVIEW, 'POST', { decision: 'approve' }, emA.token)).status, 403)
check('UC-09 QLSK khác không duyệt', (await call(REVIEW, 'POST', { decision: 'approve' }, emB.token)).status, 403)
check('UC-09 Nhân viên không duyệt', (await call(REVIEW, 'POST', { decision: 'approve' }, staff)).status, 403)
check('UC-09 Khách không duyệt', (await call(REVIEW, 'POST', { decision: 'approve' }, customer)).status, 403)
check('UC-09 7a Yêu cầu chỉnh sửa thiếu lý do → 422', (await call(REVIEW, 'POST', { decision: 'request_revision', note: '' }, manager)).status, 422)
check('UC-09 7a Yêu cầu chỉnh sửa có lý do → 200', (await call(REVIEW, 'POST', { decision: 'request_revision', note: 'Bổ sung nguồn lực giai đoạn Trong sự kiện' }, manager)).status, 200)
check('UC-09 7a Kế hoạch → revision_requested', planStatus(), 'revision_requested')
check('UC-09 7a Sự kiện planning → new (trả lại)', (await call(E(), 'GET', null, manager)).data.status, 'new')
check('UC-09 7a Lưu người + thời điểm + nội dung yêu cầu', sql(`SELECT (reviewed_by IS NOT NULL)::int + (reviewed_at IS NOT NULL)::int || '|' || coalesce(review_note,'') FROM event_plans WHERE event_id='${event.id}' ORDER BY version DESC LIMIT 1`).startsWith('2|Bổ sung'), true)
check('UC-09 7a QLSK phụ trách nhận thông báo yêu cầu chỉnh sửa', (await nfy(call, `${NS}/notifications`, 'GET', null, emA.token)).data.some((n) => n.link === `/app/events/${event.id}` || (n.title + (n.body || '')).toLowerCase().includes('chỉnh sửa')), true)
check('UC-09 QLSK sửa lại kế hoạch (PUT) → 200', (await call(E('/plan'), 'PUT', planFull(), emA.token)).status, 200)
check('UC-09 Gửi lại sau chỉnh sửa → 200 (không 409)', (await call(E('/plan/submit'), 'POST', null, emA.token)).status, 200)
check('UC-09 Gửi lại → kế hoạch pending_approval (phiên bản mới)', planStatus(), 'pending_approval')
check('UC-09 Gửi lại → sự kiện planning', (await call(E(), 'GET', null, manager)).data.status, 'planning')
check('UC-09 Xác nhận → 200', (await call(REVIEW, 'POST', { decision: 'approve' }, manager)).status, 200)
check('UC-09 Kế hoạch → approved', planStatus(), 'approved')
const approved = (await call(E(), 'GET', null, manager)).data
check('UC-09 Sự kiện → assigned', approved.status, 'assigned')
check('Xác nhận kế hoạch = hoàn tất phân công (staffing_completed_at)', !!approved.staffing_completed_at, true)
check('Nhân viên được giao nhận thông báo phân công khi kế hoạch được xác nhận', (await nfy(call, `${NS}/notifications`, 'GET', null, staff)).data.some((n) => n.title === 'Bạn được phân công công việc' && (n.body || '').includes('Sự kiện GĐ3')), true)
check('Không còn bước "Hoàn tất phân công" riêng → 409', (await call(E('/assignments/complete'), 'POST', null, emA.token)).status, 409)
check('UC-09 Lưu người + thời điểm xác nhận', sql(`SELECT (reviewed_by IS NOT NULL)::int + (reviewed_at IS NOT NULL)::int FROM event_plans WHERE event_id='${event.id}' ORDER BY version DESC LIMIT 1`), '2')
check('UC-09 QLSK nhận thông báo kết quả xác nhận', (await nfy(call, `${NS}/notifications`, 'GET', null, emA.token)).data.some((n) => (n.title + (n.body || '')).toLowerCase().includes('xác nhận')), true)
check('UC-09 Lịch sử trạng thái kế hoạch đầy đủ (≥3 mốc)', Number(sql(`SELECT count(*) FROM status_histories WHERE entity_type='event_plan' AND entity_id IN (SELECT id FROM event_plans WHERE event_id='${event.id}')`)) >= 3, true)
check('UC-09 Duyệt lại kế hoạch đã xác nhận → 409', (await call(REVIEW, 'POST', { decision: 'approve' }, manager)).status, 409)

console.log(`\n${results.filter(Boolean).length}/${results.length} ca đạt`)
process.exit(results.every(Boolean) ? 0 : 1)
