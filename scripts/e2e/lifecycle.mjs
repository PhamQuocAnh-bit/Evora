// Trang "Sự kiện": danh sách một dòng / một sự kiện trong cả vòng đời (GET /requests/search?stage=…)
// và lịch sử riêng của từng sự kiện (GET /reports/activity?request_id=…). Chỉ đọc; đối chiếu với psql.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backendModeNotice, serviceEnvFile } from './guard.mjs'
backendModeNotice()

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const env = (f) => Object.fromEntries(readFileSync(join(root, f), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"(.*)"$/, '$1')]))
const PASSWORD = env('Front-end/.env.local').VITE_DEV_SEED_PASSWORD
const ID = 'http://127.0.0.1:8081', EV = 'http://127.0.0.1:8083'
const call = async (url, token) => { const r = await fetch(url, { headers: token ? { authorization: `Bearer ${token}` } : {} }); const t = await r.text(); let d = null; try { d = t ? JSON.parse(t) : null } catch { d = t } return { status: r.status, data: d } }
const results = []
const check = (name, actual, expected) => { const ok = String(actual) === String(expected); results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${actual}${ok ? '' : ` (mong đợi ${expected})`}`) }
const login = async (e, p = PASSWORD) => (await (await fetch(`${ID}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: e, password: p }) })).json()).access_token
const sub = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub
const dbUrl = new URL(env(serviceEnvFile('Event Service')).DATABASE_URL)
const sql = (q) => execFileSync('D:\\PostgreSQL\\bin\\psql.exe', ['-h', dbUrl.hostname, '-p', dbUrl.port || '5432', '-U', decodeURIComponent(dbUrl.username), '-d', decodeURIComponent(dbUrl.pathname.slice(1)), '-t', '-A', '-c', q], { env: { ...process.env, PGPASSWORD: decodeURIComponent(dbUrl.password), PGCLIENTENCODING: 'UTF8' } }).toString().trim()

const STAGES = ['requested', 'contacting', 'quoting', 'approving', 'running', 'completed', 'closed']
const manager = await login('bao.pham@evora.vn')
const em = await login('huong.do@evora.vn'), emId = sub(em)
const cskh = await login('ha.tran@evora.vn'), cskhId = sub(cskh), staff = await login('mai.bui@evora.vn')
const search = (token, params) => call(`${EV}/requests/search?${new URLSearchParams(params)}`, token)
const one = (q) => { const out = sql(q); return Array.isArray(out) ? String(out[0]).trim() : String(out).trim() }
const countEvents = (where) => Number(one(`SELECT count(*) FROM events WHERE ${where}`))

// ===== Số đếm từng giai đoạn khớp cơ sở dữ liệu =====
const all = await search(manager, { stage: 'all', limit: 100 })
check('Quản lý xem danh sách → 200', all.status, 200)
check('Mọi hồ sơ đều có trong danh sách', all.data.total, one('SELECT count(*) FROM event_requests'))
check('Tổng các giai đoạn = tổng danh sách', Object.values(all.data.stages).reduce((a, b) => a + b, 0), all.data.total)
check('Không có giai đoạn lạ', Object.keys(all.data.stages).every((s) => STAGES.includes(s)), true)
const noEvent = 'NOT EXISTS (SELECT 1 FROM events e WHERE e.event_request_id = r.id)'
const n = (s) => all.data.stages[s] ?? 0
check('Đợi tiếp nhận', n('requested'), one(`SELECT count(*) FROM event_requests r WHERE status = 'new' AND ${noEvent}`))
check('Đang liên hệ', n('contacting'), one(`SELECT count(*) FROM event_requests r WHERE status IN ('received','consulting','awaiting_customer_update') AND ${noEvent}`))
check('Đang báo giá', n('quoting'), one(`SELECT count(*) FROM event_requests r WHERE status IN ('qualified','assigned_to_manager','evaluating','awaiting_quotation','quoted','revision_requested','awaiting_customer') AND ${noEvent}`))
check('Chờ duyệt', n('approving'), one(`SELECT count(*) FROM event_requests r WHERE status IN ('accepted','approved','event_created') AND ${noEvent}`))
check('Đang triển khai', n('running'), countEvents("status NOT IN ('completed','cancelled')"))
check('Hoàn thành', n('completed'), countEvents("status = 'completed'"))

// ===== Lọc theo giai đoạn =====
for (const stage of STAGES) {
  const r = await search(manager, { stage, limit: 100 })
  check(`Lọc ${stage}: đúng số và đúng loại`, r.status === 200 && r.data.total === n(stage) && r.data.items.every((i) => i.stage === stage), true)
}
check('Chọn giai đoạn không làm đổi số đếm', JSON.stringify((await search(manager, { stage: 'running', limit: 1 })).data.stages), JSON.stringify(all.data.stages))
check('Giai đoạn lạ → 422', (await search(manager, { stage: 'abc' })).status, 422)
check('Không gửi stage → không có số đếm (API cũ giữ nguyên)', (await search(manager, { limit: 1 })).data.stages, undefined)

// ===== Nội dung dòng, tìm kiếm, sắp xếp =====
const withEvent = all.data.items.find((i) => i.event)
check('Có dòng đã tạo sự kiện', !!withEvent, true)
check('Mã sự kiện khớp', withEvent.event.event_code, one(`SELECT event_code FROM events WHERE event_request_id = '${withEvent.id}'`))
check('Tiến độ khớp', withEvent.event.progress, one(`SELECT COALESCE(round(avg(progress_percent)), 0) FROM event_tasks WHERE event_id = '${withEvent.event.id}'`))
const byCode = await search(manager, { stage: 'all', q: withEvent.event.event_code })
check('Tìm theo mã sự kiện', byCode.data.items.some((i) => i.id === withEvent.id), true)
check('Tìm theo tên sự kiện', (await search(manager, { stage: 'all', limit: 100, q: withEvent.event.name })).data.items.some((i) => i.id === withEvent.id), true)
check('Tìm theo mã hồ sơ YC-', (await search(manager, { stage: 'all', q: `YC-${withEvent.id.slice(0, 6).toUpperCase()}` })).data.items.some((i) => i.id === withEvent.id), true)
check('Số đếm theo từ khóa', Object.values(byCode.data.stages).reduce((a, b) => a + b, 0), byCode.data.total)
const dates = (await search(manager, { stage: 'all', sort: 'event_date', limit: 100 })).data.items.map((i) => i.event?.start_time ?? i.expected_start_time)
const known = dates.filter(Boolean).map((d) => Date.parse(d))
check('Sắp theo ngày tổ chức', known.every((d, i) => !i || known[i - 1] <= d) && dates.slice(known.length).every((d) => !d), true)

// ===== Phạm vi theo vai trò =====
const emAll = await search(em, { stage: 'all', limit: 100 })
check('QLSK → 200', emAll.status, 200)
check('QLSK chỉ thấy hồ sơ mới hoặc của mình', emAll.data.items.every((i) => i.status === 'new' || i.assigned_manager_id === emId || i.received_by === emId || i.event?.event_manager_id === emId), true)
check('QLSK thấy đủ sự kiện mình phụ trách', emAll.data.total > 100 || emAll.data.items.filter((i) => i.event?.event_manager_id === emId).length === countEvents(`event_manager_id = '${emId}'`), true)
const csAll = await search(cskh, { stage: 'all', limit: 100 })
check('CSKH chỉ thấy hồ sơ mới hoặc của mình', csAll.status === 200 && csAll.data.items.every((i) => i.status === 'new' || i.received_by === cskhId || i.assigned_manager_id === cskhId), true)
check('Số đếm của CSKH theo đúng phạm vi', Object.values(csAll.data.stages).reduce((a, b) => a + b, 0), csAll.data.total)
check('Nhân viên → 403', (await search(staff, { stage: 'all' })).status, 403)
check('Chưa đăng nhập → 401', (await search(null, { stage: 'all' })).status, 401)

// ===== Lịch sử riêng của một sự kiện =====
const activity = (token, params) => call(`${EV}/reports/activity?${new URLSearchParams(params)}`, token)
const history = await activity(manager, { request_id: withEvent.id, limit: 100 })
check('Lịch sử của sự kiện → 200', history.status, 200)
check('Có hoạt động', history.data.total > 0, true)
check('Chỉ gồm hoạt động của sự kiện này', history.data.items.every((i) => i.event_id === withEvent.event.id || i.request_id === withEvent.id), true)
const whole = await activity(manager, { limit: 1 })
check('Ít hơn lịch sử toàn hệ thống', history.data.total < whole.data.total, true)
const ids = [...new Set(all.data.items.map((i) => i.id))]
if (all.data.total <= 100) {
  let sum = 0
  for (const id of ids) sum += (await activity(manager, { request_id: id, limit: 1 })).data.total
  check('Cộng lịch sử mọi sự kiện = lịch sử toàn hệ thống', sum, whole.data.total)
}
const typed = await activity(manager, { request_id: withEvent.id, entity_type: 'event', limit: 100 })
check('Lọc loại trong lịch sử sự kiện', typed.data.items.every((i) => i.entity_type === 'event') && typed.data.total <= history.data.total, true)
const notMine = all.data.items.find((i) => i.event && i.event.event_manager_id !== emId && i.assigned_manager_id !== emId)
if (notMine) check('QLSK không xem được lịch sử sự kiện người khác', (await activity(em, { request_id: notMine.id })).data.total, 0)
check('CSKH → 403', (await activity(cskh, { request_id: withEvent.id })).status, 403)

const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed}/${results.length} ca đạt`)
process.exit(failed ? 1 : 0)
