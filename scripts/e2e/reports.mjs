// T-701 – Tester kiểm độc lập GET /reports/overview: số liệu khớp psql + phân quyền/scope + bất biến.
// Dùng: node .task/.scratch/t701-verify.mjs   (Identity 8081 + Event 8083 chạy)
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backendModeNotice, serviceEnvFile } from './guard.mjs'
// T-704: in chế độ backend (dev/test), đọc .env theo chế độ đó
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
const groupMap = (rows) => Object.fromEntries((rows || []).map((r) => [r.status, Number(r.count)]))
const sqlMap = (table, dateCol, from, to, extra = '') => Object.fromEntries(sql(`SELECT status, count(*) FROM ${table} WHERE (${dateCol} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN '${from}' AND '${to}' ${extra} GROUP BY status`).split('\n').filter(Boolean).map((l) => l.split('|')).map(([k, v]) => [k.trim(), Number(String(v).trim())]))
const mapEq = (a, b) => { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every((k) => Number(a[k]) === Number(b[k])) }

const manager = await login('bao.pham@evora.vn')
const em = await login('huong.do@evora.vn'), emId = sub(em)
const cskh = await login('ha.tran@evora.vn'), staff = await login('mai.bui@evora.vn')

// ===== Phân quyền / scope =====
const ov = await call(`${EV}/reports/overview`, manager)
check('Quản lý xem overview → 200', ov.status, 200)
check('Quản lý scope = all', ov.data.scope, 'all')
const emOv = await call(`${EV}/reports/overview`, em)
check('QLSK xem overview → 200', emOv.status, 200)
check('QLSK scope = own', emOv.data.scope, 'own')
check('CSKH → 403', (await call(`${EV}/reports/overview`, cskh)).status, 403)
check('Nhân viên → 403', (await call(`${EV}/reports/overview`, staff)).status, 403)
check('Chưa đăng nhập → 401', (await call(`${EV}/reports/overview`, null)).status, 401)
check('from > to → 422', (await call(`${EV}/reports/overview?from=2026-11-05&to=2026-06-01`, manager)).status, 422)
check('Mặc định 6 tháng (from/to có)', !!(ov.data.from && ov.data.to), true)

// ===== Số liệu khớp psql (trong cửa sổ from..to của API) =====
const { from, to } = ov.data
const reqApi = groupMap(ov.data.requests_by_status), reqDb = sqlMap('event_requests', 'created_at', from, to)
check('requests_by_status khớp psql (created_at)', mapEq(reqApi, reqDb) ? 'khớp' : `API=${JSON.stringify(reqApi)} DB=${JSON.stringify(reqDb)}`, 'khớp')
const quoApi = groupMap(ov.data.quotations_by_status), quoDb = sqlMap('quotations', 'sent_at', from, to)
check('quotations_by_status khớp psql (sent_at)', mapEq(quoApi, quoDb) ? 'khớp' : `API=${JSON.stringify(quoApi)} DB=${JSON.stringify(quoDb)}`, 'khớp')
const evApi = groupMap(ov.data.events_by_status), evDb = sqlMap('events', 'created_at', from, to)
check('events_by_status khớp psql (created_at)', mapEq(evApi, evDb) ? 'khớp' : `API=${JSON.stringify(evApi)} DB=${JSON.stringify(evDb)}`, 'khớp')

// KPI hiện tại (không theo kỳ)
check('new_requests khớp psql (status=new hiện tại)', String(ov.data.new_requests), sql(`SELECT count(*) FROM event_requests WHERE status='new'`))
check('quotations_awaiting khớp psql (status=sent)', String(ov.data.quotations_awaiting), sql(`SELECT count(*) FROM quotations WHERE status='sent'`))
check('plans_awaiting = số sự kiện đang planning', String(ov.data.plans_awaiting), sql(`SELECT count(*) FROM events WHERE status='planning'`))

// ===== Bất biến =====
check('profit = revenue - actual_cost', String(ov.data.profit), String(Number(ov.data.revenue) - Number(ov.data.actual_cost)))
const monthReq = (ov.data.monthly || []).reduce((s, m) => s + Number(m.requests), 0)
check('Σ monthly.requests = funnel_requests', String(monthReq), String(ov.data.funnel_requests))
const monthRev = (ov.data.monthly || []).reduce((s, m) => s + Number(m.revenue), 0)
check('Σ monthly.revenue = revenue', String(monthRev), String(ov.data.revenue))
const a = Number(quoApi.accepted || 0), r = Number(quoApi.rejected || 0), x = Number(quoApi.expired || 0)
const wr = a + r + x === 0 ? 0 : Math.round((a / (a + r + x)) * 1000) / 1000
check('win_rate = accepted/(accepted+rejected+expired)', Math.abs(Number(ov.data.win_rate) - wr) < 0.02 ? 'khớp' : `API=${ov.data.win_rate} tính=${wr}`, 'khớp')
check('Phễu đơn điệu (quoted ≤ requests, accepted ≤ quoted, events ≤ accepted)', (ov.data.funnel_quoted <= ov.data.funnel_requests && ov.data.funnel_accepted <= ov.data.funnel_quoted && ov.data.funnel_events <= ov.data.funnel_accepted), true)

// ===== QLSK scope own: sự kiện theo trạng thái khớp DB lọc theo event_manager_id =====
const emEvApi = groupMap(emOv.data.events_by_status), emEvDb = sqlMap('events', 'created_at', emOv.data.from, emOv.data.to)
// lọc DB theo QLSK
const emEvDbOwn = Object.fromEntries(sql(`SELECT status, count(*) FROM events WHERE event_manager_id='${emId}' AND (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN '${emOv.data.from}' AND '${emOv.data.to}' GROUP BY status`).split('\n').filter(Boolean).map((l) => l.split('|')).map(([k,v])=>[k.trim(), Number(String(v).trim())]))
check('QLSK events_by_status chỉ gồm sự kiện mình phụ trách', mapEq(emEvApi, emEvDbOwn) ? 'khớp' : `API=${JSON.stringify(emEvApi)} DBown=${JSON.stringify(emEvDbOwn)}`, 'khớp')
void emEvDb

// ===== Thời gian phản hồi =====
const t0 = Date.now(); await call(`${EV}/reports/overview`, manager); const ms = Date.now() - t0
check(`Thời gian phản hồi < 1000ms (đo được ${ms}ms, DB ~130 hồ sơ)`, ms < 1000, true)

// ===== T-703: Hoạt động gần đây + phân trang (gài sau cờ RUN_T703 để không làm vỡ run-all khi endpoint chưa build) =====
// Chạy khi T-703 xong: RUN_T703=1 node scripts/e2e/reports.mjs
// Hợp đồng API (Dev chốt Q-T703, 06/11): GET /reports/activity?limit&offset → {items,total,limit,offset,scope};
//   item: id, entity_type, entity_id, entity_label, request_id, event_id, old_status(null=tạo), new_status, note, actor_id(null=hệ thống), created_at;
//   limit 1..100 (mặc định 20), offset≥0; sai → 422; sắp created_at DESC, id DESC; supervisor=all, event.manage=own, nhân viên/khách 403, chưa đăng nhập 401.
if (process.env.RUN_T703) {
  const skip = (name, msg) => console.log(`SKIP  ${name}: ${msg}`)
  const AP = '/reports/activity'
  const probe = await call(`${EV}${AP}?limit=5`, manager)
  if (probe.status === 404) {
    skip('T-703 Hoạt động gần đây', `endpoint ${AP} chưa có trên backend (404) – chạy lại sau khi Dev build T-703`)
  } else {
    const r1 = await call(`${EV}${AP}?limit=5`, manager)
    check('T-703 Quản lý xem hoạt động → 200', r1.status, 200)
    check('T-703 shape {items,total,limit,offset,scope}', ['items', 'total', 'limit', 'offset', 'scope'].every((k) => k in (r1.data || {})), true)
    check('T-703 scope=all cho Quản lý', r1.data?.scope, 'all')
    const items = r1.data?.items || []
    check('T-703 items là mảng', Array.isArray(items), true)
    check('T-703 tôn trọng limit=5 (≤5)', items.length <= 5, true)
    const it0 = items[0] || {}
    check('T-703 item đủ trường chính', ['id', 'entity_type', 'entity_id', 'new_status', 'created_at'].every((k) => k in it0), true)
    check('T-703 entity_type hợp lệ', ['event_request', 'quotation', 'event', 'event_plan', 'task', 'payment_installment', 'issue', undefined].includes(it0.entity_type), true)
    // Sắp created_at DESC, id DESC
    const okSort = items.every((v, i) => { if (i === 0) return true; const p = items[i - 1]; const a = new Date(p.created_at), b = new Date(v.created_at); return a > b || (a.getTime() === b.getTime() && String(p.id) >= String(v.id)) })
    check('T-703 sắp created_at DESC, id DESC', items.length < 2 ? 'không đủ dữ liệu' : okSort ? 'đúng' : 'SAI', items.length < 2 ? 'không đủ dữ liệu' : 'đúng')
    // Validate tham số
    check('T-703 limit=0 → 422', (await call(`${EV}${AP}?limit=0`, manager)).status, 422)
    check('T-703 limit=101 → 422', (await call(`${EV}${AP}?limit=101`, manager)).status, 422)
    check('T-703 offset=-1 → 422', (await call(`${EV}${AP}?offset=-1`, manager)).status, 422)
    // Phân trang offset
    const full = await call(`${EV}${AP}?limit=100&offset=0`, manager)
    const total = Number(full.data?.total || 0)
    const p2 = await call(`${EV}${AP}?limit=5&offset=5`, manager)
    check('T-703 phân trang offset: total ổn định', Number(p2.data?.total || -1), total)
    check('T-703 phân trang trả trang khác (hoặc rỗng khi hết)', (p2.data?.items || []).length === 0 || (p2.data.items[0]?.id !== items[0]?.id), true)
    // Phân quyền
    check('T-703 QLSK scope=own → 200', (await call(`${EV}${AP}?limit=5`, em)).data?.scope, 'own')
    check('T-703 CSKH → 403', (await call(`${EV}${AP}?limit=5`, cskh)).status, 403)
    check('T-703 nhân viên → 403', (await call(`${EV}${AP}?limit=5`, staff)).status, 403)
    check('T-703 chưa đăng nhập → 401', (await call(`${EV}${AP}?limit=5`, null)).status, 401)
    // Đối chiếu psql: items[0].id = status_histories mới nhất (scope all)
    const latestId = sql(`SELECT id FROM status_histories ORDER BY created_at DESC, id DESC LIMIT 1`)
    check('T-703 items[0].id = status_histories mới nhất (psql)', String(it0.id), latestId)
    // Bổ sung (Tester code-fb, 06/11): total khớp psql, mặc định 20, offset vượt tổng, phạm vi QLSK khớp psql độc lập
    check('T-703 total (all) = count(status_histories) psql', total, sql(`SELECT count(*) FROM status_histories`))
    const def = await call(`${EV}${AP}`, manager)
    check('T-703 mặc định limit=20, offset=0', `${def.data?.limit}/${def.data?.offset}/${(def.data?.items || []).length <= 20}`, '20/0/true')
    const beyond = await call(`${EV}${AP}?limit=5&offset=${total + 10}`, manager)
    check('T-703 offset vượt tổng → 200, items rỗng, total giữ nguyên', `${beyond.status}/${(beyond.data?.items || []).length}/${beyond.data?.total}`, `200/0/${total}`)
    const ownSql = `WITH evs AS (SELECT id, event_request_id FROM events WHERE event_manager_id = '${emId}')
      SELECT count(*) FROM status_histories h WHERE
        (h.entity_type = 'event' AND h.entity_id IN (SELECT id FROM evs))
        OR (h.entity_type = 'task' AND h.entity_id IN (SELECT t.id FROM event_tasks t WHERE t.event_id IN (SELECT id FROM evs)))
        OR (h.entity_type = 'event_plan' AND h.entity_id IN (SELECT p.id FROM event_plans p WHERE p.event_id IN (SELECT id FROM evs)))
        OR (h.entity_type = 'event_request' AND h.entity_id IN (SELECT event_request_id FROM evs))
        OR (h.entity_type = 'quotation' AND h.entity_id IN (SELECT q.id FROM quotations q WHERE q.event_request_id IN (SELECT event_request_id FROM evs)))
        OR (h.entity_type = 'payment_installment' AND h.entity_id IN (SELECT i.id FROM payment_installments i WHERE i.event_id IN (SELECT id FROM evs)))
        OR (h.entity_type = 'issue' AND h.entity_id IN (SELECT i.id FROM event_issues i WHERE i.event_id IN (SELECT id FROM evs)))`
    const own = await call(`${EV}${AP}?limit=100`, em)
    check('T-703 QLSK total (own) khớp psql độc lập', own.data?.total, sql(ownSql))
    const ownEvents = new Set(sql(`SELECT id FROM events WHERE event_manager_id = '${emId}'`).split(/\r?\n/).filter(Boolean))
    check('T-703 QLSK mọi item có event_id thuộc sự kiện mình phụ trách', (own.data?.items || []).every((v) => v.event_id ? ownEvents.has(v.event_id) : true), true)
    check('T-703 QLSK total ≤ total (all)', Number(own.data?.total) <= total, true)
  }
}

console.log(`\n${results.filter(Boolean).length}/${results.length} ca đạt`)
process.exit(results.every(Boolean) ? 0 : 1)
