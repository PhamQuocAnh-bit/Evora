// T-501 / UC-16..18 – Trạng thái sự kiện, khách theo dõi, hoàn tất (PM chốt Q-T501-1..6, 21/11/2026):
// UC-16 tạm dừng / tiếp tục (Quản lý, lý do bắt buộc khi tạm dừng), 8a "không thể đổi ở trạng thái hiện tại", thông báo QLSK + đội + khách;
// UC-17 bản tin (QLSK đăng, khách xem + được báo), màn theo dõi (tiến độ trên mọi việc, khách chỉ thấy việc chia sẻ, phạm vi không giá vốn);
// UC-18 tổng quan trước khi hoàn tất (chặn: chưa qua giờ kết thúc / còn việc chưa xong; cảnh báo phải xác nhận), event_closures, 10b.
// Dữ liệu ghi ở DB dev (T-707), email @evora.test, SMTP tắt. Cần Identity 8081 + Event 8083 + File 8084 + Notification 8085.
// Dùng: node scripts/e2e/closure.mjs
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

for (const [name, url] of [['File 8084', FS], ['Notification 8085', NS]]) {
  if (!(await fetch(`${url}/health`).then((r) => r.ok, () => false))) { console.log(`${name} không chạy – bộ closure cần dịch vụ này`); process.exit(1) }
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

const admin = await login('admin@evora.vn')
const cskh = await login('ha.tran@evora.vn')
const manager = await login('bao.pham@evora.vn')     // Quản lý (giám sát)
const staff = await login('mai.bui@evora.vn')        // event_staff – được giao việc
const outsider = await login('huy.hoang@evora.vn')   // event_staff – không thuộc sự kiện

const email = `event_manager-close-${Date.now().toString(36)}@evora.test`
const mk = await call(`${ID}/users/staff`, 'POST', { full_name: 'QLSK T-501', email, phone: '09' + String(Date.now()).slice(-8), date_of_birth: '1991-01-01', id_number: '5' + String(Date.now()).slice(-11), address: 'Hà Nội, Việt Nam', role_code: 'event_manager', password: PASSWORD }, admin)
if (mk.status !== 201) throw new Error('tạo QLSK lỗi ' + JSON.stringify(mk.data))
const em = { id: mk.data.user.id, token: await login(email) }

const cemail = `close-${Date.now().toString(36)}@evora.test`
await call(`${ID}/auth/register`, 'POST', { email: cemail, password: 'Khach-tam-123', full_name: 'Khách T-501', phone: '0912000501' })
await call(`${ID}/auth/verify-registration`, 'POST', { email: cemail, otp: devOtp(cemail) })
const customer = await login(cemail, 'Khach-tam-123')

// ---- Chuẩn bị: báo giá (có chi tiết hạng mục, giá vốn) → sự kiện → kế hoạch 2 việc (1 chia sẻ khách) → triển khai
const req = (await call(`${EV}/requests`, 'POST', { requester_name: 'Khách T-501', requester_email: cemail, requester_phone: '0912000501', event_type: 'Hội nghị khách hàng', expected_start_time: day(40), guest_count: 60, expected_budget: 120_000_000 }, customer)).data
const R = (p = '') => `${EV}/requests/${req.id}${p}`
await call(R('/receive'), 'POST', {}, cskh)
await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, cskh)
await call(R('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Hội nghị', organization_format: 'Trực tiếp – trong nhà (hội trường, khách sạn)', expected_location: 'Hà Nội', audience: 'Khách hàng', service_groups: ['MC'] }, cskh)
await call(R('/submit-evaluation'), 'POST', { manager_id: sub(manager) }, cskh)
await call(R('/evaluations'), 'POST', { priority: 'medium', result: 'accept', scope_note: 'Trọn gói' }, manager)
const details = [{ kind: 'setup', name: 'Cách lắp nội bộ' }, { kind: 'equipment', name: 'Màn LED 3x2m', quantity: 1, unit: 'bộ', customer_visible: true }]
const q = await call(R('/quotations'), 'POST', { valid_until: day(10).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Thanh toán 100% sau sự kiện', vat_rate: 8,
  items: [{ item_name: 'Sân khấu & màn LED', category: 'Kỹ thuật', unit: 'Gói', quantity: 1, days: 1, unit_price: 80_000_000, unit_cost: 56_000_000, details }] }, manager)
await call(`${EV}/quotations/${q.data.id}/send`, 'POST', null, manager)
await call(`${EV}/quotations/${q.data.id}/responses`, 'POST', { response_type: 'accepted' }, customer)
await call(R('/approve'), 'POST', null, manager) // 06/12: Quản lý duyệt hồ sơ trước khi tạo sự kiện
const event = (await call(R('/events'), 'POST', { quotation_id: q.data.id, name: 'Hội nghị T-501', event_manager_id: em.id, start_time: day(20), end_time: day(20.3), location: 'Hà Nội', guest_count: 60 }, manager)).data
const E = (p = '') => `${EV}/events/${event.id}${p}`
const phase = { key: 'p1', name: 'Chuẩn bị', planned_start_at: day(1), planned_end_at: day(18), objective: 'Chuẩn bị', note: null }
const task = (title, visible) => ({ id: null, phase_key: 'p1', title, description: null, planned_start_at: day(1), due_date: day(15), priority: 'high', is_customer_visible: visible, planned_resources: [{ type: 'personnel', name: 'Kỹ thuật', quantity: 1, unit: 'người' }] })
const plan = await call(E('/plan'), 'PUT', { summary: 'KH', team: [{ user_id: sub(staff) }], phases: [phase], tasks: [{ ...task('Dựng sân khấu', true), quotation_item_id: q.data.items[0].id, lead_id: sub(staff) }, { ...task('Đối soát nội bộ', false), lead_id: sub(staff) }] }, em.token)
const [t1, t2] = ['Dựng sân khấu', 'Đối soát nội bộ'].map((title) => plan.data.tasks.find((t) => t.title === title).id)
await call(E('/plan/submit'), 'POST', null, em.token)
// Phân công nằm trong kế hoạch: Quản lý xác nhận = phân công có hiệu lực
await call(E('/plan/review'), 'POST', { decision: 'approve' }, manager)
check('Chuẩn bị: sự kiện đang thực hiện', (await call(E('/status'), 'PUT', { status: 'in_progress' }, em.token)).data?.status, 'in_progress')

// ---- UC-16: tạm dừng / tiếp tục
check('QLSK tự tạm dừng → 403 (quyết định của Quản lý)', (await call(E('/status'), 'PUT', { status: 'paused', note: 'x' }, em.token)).status, 403)
check('Tạm dừng thiếu lý do → 422 (8b)', (await call(E('/status'), 'PUT', { status: 'paused' }, manager)).status, 422)
const paused = await call(E('/status'), 'PUT', { status: 'paused', note: 'Khách đổi địa điểm, chờ xác nhận hợp đồng mới' }, manager)
check('Quản lý tạm dừng có lý do → paused', paused.data?.status, 'paused')
const bad = await call(E('/status'), 'PUT', { status: 'completed' }, manager)
check('8a: đổi trạng thái không hợp lệ → 409 LOCKED kèm câu UC', `${bad.status}/${bad.data?.code}/${bad.data?.details}`, '409/LOCKED/Không thể thay đổi trạng thái sự kiện ở trạng thái hiện tại.')
check('Khách theo dõi: thấy trạng thái tạm dừng + lý do', JSON.stringify(((v) => [v.status, v.status_reason])((await call(E('/tracking'), 'GET', null, customer)).data)), '["paused","Khách đổi địa điểm, chờ xác nhận hợp đồng mới"]')
check('Tổng quan hoàn tất khi đang tạm dừng: chặn "Đang thực hiện"', (await call(E('/closure-check'), 'GET', null, em.token)).data?.blockers?.some((b) => b.includes('Đang thực hiện')), true)
check('Quản lý tiếp tục (lý do tùy chọn) → in_progress', (await call(E('/status'), 'PUT', { status: 'in_progress' }, manager)).data?.status, 'in_progress')
const custNotes = (await nfy(call, `${NS}/notifications`, 'GET', null, customer)).data ?? []
check('Khách nhận thông báo tạm dừng (kèm lý do) và tiếp tục', `${custNotes.some((n) => n.title === 'Sự kiện tạm dừng' && (n.body || '').includes('đổi địa điểm'))}/${custNotes.some((n) => n.title === 'Sự kiện tiếp tục thực hiện')}`, 'true/true')
const staffNotes = (await nfy(call, `${NS}/notifications`, 'GET', null, staff)).data ?? []
check('Thành viên đội nhận thông báo tạm dừng', staffNotes.some((n) => n.title === 'Sự kiện tạm dừng' && (n.body || '').includes('Hội nghị T-501')), true)
const emNotes = (await nfy(call, `${NS}/notifications`, 'GET', null, em.token)).data ?? []
check('QLSK phụ trách nhận thông báo tiếp tục', emNotes.some((n) => n.title === 'Sự kiện tiếp tục thực hiện'), true)

// ---- UC-17: bản tin + theo dõi
check('Khách đăng bản tin → 403', (await call(E('/updates'), 'POST', { title: 'x', content: 'y' }, customer)).status, 403)
check('Thành viên đội đăng bản tin → 403', (await call(E('/updates'), 'POST', { title: 'x', content: 'y' }, staff)).status, 403)
check('Bản tin thiếu tiêu đề → 422', (await call(E('/updates'), 'POST', { title: ' ', content: 'y' }, em.token)).status, 422)
const up = await call(E('/updates'), 'POST', { title: 'Đã chốt sân khấu', content: 'Bản vẽ sân khấu đã duyệt, dựng từ 8h sáng ngày tổ chức.' }, em.token)
check('QLSK đăng bản tin → 201', up.status, 201)
check('Khách xem bản tin của sự kiện mình', (await call(E('/updates'), 'GET', null, customer)).data?.[0]?.title, 'Đã chốt sân khấu')
check('Nhân viên ngoài sự kiện xem bản tin → 403', (await call(E('/updates'), 'GET', null, outsider)).status, 403)
check('Khách được báo có bản tin mới', ((await nfy(call, `${NS}/notifications`, 'GET', null, customer)).data ?? []).some((n) => n.title === 'Cập nhật mới: Đã chốt sân khấu'), true)
const track = (await call(E('/tracking'), 'GET', null, customer)).data
check('Theo dõi (khách): tiến độ tổng thể có số, chỉ thấy 1 việc được chia sẻ', `${typeof track.overall_percent}/${track.shared_tasks.length}/${track.shared_tasks[0]?.title}`, 'number/1/Dựng sân khấu')
check('…phạm vi dịch vụ chỉ kèm chi tiết đã đánh dấu cho khách, KHÔNG có giá vốn', `${track.service_scope[0]?.details?.[0]?.name}/${'unit_cost' in track.service_scope[0]}/${'cost_total' in track}`, 'Màn LED 3x2m/false/false')
check('…có địa điểm, quy mô, bản tin', `${track.location}/${track.guest_count}/${track.updates.length}`, 'Hà Nội/60/1')
check('Theo dõi (QLSK): thấy cả việc nội bộ', (await call(E('/tracking'), 'GET', null, em.token)).data?.shared_tasks?.length, 2)
check('Nhân viên ngoài sự kiện theo dõi → 403', (await call(E('/tracking'), 'GET', null, outsider)).status, 403)

// ---- UC-18: tổng quan + chặn
check('Khách xem tổng quan hoàn tất → 403', (await call(E('/closure-check'), 'GET', null, customer)).status, 403)
check('Thành viên đội xem tổng quan hoàn tất → 403', (await call(E('/closure-check'), 'GET', null, staff)).status, 403)
let cc = (await call(E('/closure-check'), 'GET', null, em.token)).data
check('Tổng quan: chưa qua giờ kết thúc + còn 2 việc ⇒ không hoàn tất được', `${cc.can_complete}/${cc.blockers.length}/${cc.open_tasks.length}/${cc.ended}`, 'false/2/2/false')
check('…liệt kê việc chưa xong kèm người được giao', cc.open_tasks.every((t) => t.assignee_ids.includes(sub(staff))), true)
check('…có cảnh báo khách còn phải thanh toán', cc.warnings.some((w) => w.includes('còn phải thanh toán')), true)
const CONTENT = { result_summary: 'Sự kiện diễn ra tốt, khách hài lòng', done_well: 'Đúng giờ', not_as_expected: 'Không có', cost_note: '', lessons: 'Chốt số khách sớm', customer_summary: 'Cảm ơn quý khách đã tin tưởng.', customer_recommendation: 'Chốt danh sách sớm hơn' }
const submit = (token, ack = true) => call(E('/report/submit'), 'POST', { acknowledge_warnings: ack }, token)
check('Đường hoàn tất cũ đã bỏ → 404', (await call(E('/complete'), 'POST', { acknowledge_warnings: true }, em.token)).status, 404)
check('Lưu nháp báo cáo khi sự kiện đang chạy → 200', (await call(E('/report'), 'PUT', CONTENT, em.token)).data?.report?.status, 'draft')
check('Thành viên đội xem / sửa báo cáo → 403', `${(await call(E('/report'), 'GET', null, staff)).status}/${(await call(E('/report'), 'PUT', CONTENT, staff)).status}`, '403/403')
const early = await submit(em.token)
check('Gửi báo cáo khi chưa đủ điều kiện → 422 nêu lý do (5a / 10a)', `${early.status}/${(early.data?.details || '').includes('công việc bắt buộc chưa hoàn thành')}`, '422/true')

// Hoàn thành 2 công việc (UC-11/12: bắt đầu → báo cáo + minh chứng → gửi xác nhận → QLSK xác nhận)
const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 0x7a)])
for (const t of [t1, t2]) {
  await call(`${EV}/tasks/${t}/start`, 'POST', {}, staff)
  const report = (await call(`${EV}/tasks/${t}/reports`, 'POST', {}, staff)).data?.report_id
  const intent = await call(`${FS}/files/upload-intents`, 'POST', { file_name: 'nghiem-thu.pdf', size_bytes: pdf.length, entity_type: 'task_progress', entity_id: report, document_type: 'evidence' }, staff)
  await fetch(intent.data.upload_url.replace(/^\/api\/files/, `${FS}/files`), { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: pdf })
  await call(`${FS}/files/${intent.data.file_id}/complete`, 'POST', null, staff)
  await call(`${EV}/tasks/${t}/submit-completion`, 'POST', { report_id: report, result: 'Đã xong' }, staff)
  await call(`${EV}/tasks/${t}/review`, 'POST', { decision: 'approve' }, em.token)
}
cc = (await call(E('/closure-check'), 'GET', null, em.token)).data
check('Hai việc đã xong, đã có báo cáo; còn chặn vì chưa qua giờ kết thúc', `${cc.task_done}/${cc.tasks_with_report}/${cc.blockers.length}/${cc.blockers[0]?.includes('chưa kết thúc')}`, '2/2/1/true')
const past = (h) => new Date(Date.now() - h * 3600_000).toISOString()
check('Dời thời gian tổ chức về quá khứ → 200', (await call(E(), 'PATCH', { start_time: past(6), end_time: past(1) }, em.token)).status, 200)
cc = (await call(E('/closure-check'), 'GET', null, em.token)).data
check('Đủ điều kiện: không còn chặn, còn cảnh báo, biên tính trước VAT', `${cc.can_complete}/${cc.blockers.length}/${cc.warnings.length > 0}/${cc.revenue_net}/${cc.revenue}`, 'true/0/true/80000000/86400000')
const noAck = await submit(em.token, false)
check('Gửi duyệt chưa tick "đã xem cảnh báo" → 422', noAck.status, 422)
const review1 = (token, decision, note) => call(E('/report/review'), 'POST', { decision, note }, token)
check('Khách gửi báo cáo → 403', (await submit(customer)).status, 403)
check('Duyệt khi chưa gửi → bị chặn', (await review1(manager, 'approve')).status >= 400, true)
check('QLSK gửi báo cáo → submitted', ((r) => `${r.status}/${r.data?.report?.status}`)(await submit(em.token)), '200/submitted')
check('Đang chờ duyệt thì không sửa được', (await call(E('/report'), 'PUT', CONTENT, em.token)).status >= 400, true)
check('QLSK tự duyệt báo cáo → 403', (await review1(em.token, 'approve')).status, 403)
check('Khách chưa thấy lời tổng kết khi chưa duyệt', ((v) => `${v.approved}/${v.summary}`)((await call(E('/customer-report'), 'GET', null, customer)).data), 'false/null')
check('Trả lại thiếu lý do → 422', (await review1(manager, 'return')).status, 422)
check('Quản lý chung trả lại → returned', (await review1(manager, 'return', 'Bổ sung bài học')).data?.report?.status, 'returned')
await call(E('/report'), 'PUT', { ...CONTENT, lessons: 'Chốt số khách trước 7 ngày' }, em.token)
await submit(em.token)
const done = await review1(manager, 'approve')
check('Quản lý chung duyệt → đóng sự kiện, chốt số liệu', `${done.status}/${done.data?.report?.status}/${done.data?.frozen}/${(await call(E(), 'GET', null, em.token)).data?.status}`, '200/approved/true/completed')
check('Báo cáo của khách: có lời tổng kết, không lộ chi phí nội bộ', ((v) => `${v.approved}/${v.summary}/${/cost|profit|margin/.test(JSON.stringify(v))}`)((await call(E('/customer-report'), 'GET', null, customer)).data), 'true/Cảm ơn quý khách đã tin tưởng./false')
cc = (await call(E('/closure-check'), 'GET', null, em.token)).data
check('event_closures: ghi chú, doanh thu gồm VAT / trước VAT, tổng chi, cảnh báo đã xem, người hoàn tất', JSON.stringify([cc.closure?.result_note, cc.closure?.revenue, cc.closure?.revenue_net, cc.closure?.total_cost, cc.closure?.warnings?.length > 0, cc.closure?.completed_by === sub(manager), cc.closure?.previous_status]), '["Sự kiện diễn ra tốt, khách hài lòng",86400000,80000000,0,true,true,"in_progress"]')
check('Duyệt lần 2 → bị chặn', (await review1(manager, 'approve')).status >= 400, true)
check('Lịch sử trạng thái có dòng hoàn tất kèm ghi chú', ((await call(E('/history'), 'GET', null, em.token)).data ?? []).some((h) => h.new_status === 'completed' && h.note === 'Sự kiện diễn ra tốt, khách hài lòng'), true)
check('Khách theo dõi: hoàn thành, có thời điểm hoàn tất', JSON.stringify(((v) => [v.status, !!v.completed_at])((await call(E('/tracking'), 'GET', null, customer)).data)), '["completed",true]')
check('Khách được báo hoàn tất (kèm mời đánh giá)', ((await nfy(call, `${NS}/notifications`, 'GET', null, customer)).data ?? []).some((n) => n.title === 'Sự kiện đã được hoàn tất' && (n.body || '').includes('đánh giá')), true)
check('Quản lý (quyền giám sát) được báo hoàn tất', ((await nfy(call, `${NS}/notifications`, 'GET', null, manager)).data ?? []).some((n) => n.title === 'Sự kiện đã được hoàn tất' && n.body === 'Hội nghị T-501'), true)

// Khách đánh giá sau khi hoàn thành: một lần, 1–5 sao; nhân viên phụ trách xem được
const review = (body, token) => call(E('/review'), 'POST', body, token)
check('Đánh giá 6 sao → 422', (await review({ rating: 6 }, customer)).status, 422)
check('Nhân viên không đánh giá thay khách → 403', (await review({ rating: 5 }, em.token)).status, 403)
check('Khách đánh giá 4 sao → 201', ((r) => `${r.status}/${r.data?.rating}`)(await review({ rating: 4, comment: 'Tổ chức chu đáo' }, customer)), '201/4')
check('Đánh giá lần 2 → 409', (await review({ rating: 5 }, customer)).status, 409)
check('QLSK xem được đánh giá', (await call(E('/review'), 'GET', null, em.token)).data?.comment, 'Tổ chức chu đáo')

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} PASS`)
process.exit(passed === results.length ? 0 : 1)
