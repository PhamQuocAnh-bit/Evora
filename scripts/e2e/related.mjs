// T-705 – Hồi quy: dữ liệu gom /requests/related + /events/related (thay N+1 của Front-end) giữ đúng phạm vi quyền.
// Dùng: node scripts/e2e/related.mjs  (cần Identity 8081 + Event 8083). Tạo dữ liệu mới @evora.test (SMTP off),
// không sửa dữ liệu sẵn có. Nguồn: .task/.scratch/t705-ab.mjs + t705-scope.mjs (Tester code-67, 07/11).
// Phủ: (A) khách A không thấy báo giá nháp; khách B không thấy báo giá/tư vấn/đánh giá của A; CSKH không phụ trách
//      không thấy; (B) với 6 vai trò, related = gộp đúng endpoint từng mục; khách/nhân viên/CSKH không thấy chi phí;
//      nhân viên 403; không token 401; tham số biên không 5xx.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backendModeNotice, serviceEnvFile } from './guard.mjs'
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
const ok = (name, cond, info = '') => { results.push(!!cond); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${info ? ' – ' + info : ''}`) }
const login = async (e, p = PASSWORD) => (await call(`${ID}/auth/login`, 'POST', { email: e, password: p })).data?.access_token
const sub = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub
const day = (d) => new Date(Date.now() + d * 864e5).toISOString()
const ids = (a) => new Set((a ?? []).map((x) => x.id))
const eqSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x))
const sub_ = (a, b) => [...a].every((x) => b.has(x))
const rel = async (tok) => (await call(`${EV}/requests/related?limit=100&offset=0`, 'GET', null, tok)).data

const tok = {}
for (const [k, e] of Object.entries({ admin: 'admin@evora.vn', manager: 'bao.pham@evora.vn', cskh: 'ha.tran@evora.vn', qlsk: 'huong.do@evora.vn', staff: 'mai.bui@evora.vn' })) {
  tok[k] = await login(e); ok(`Chuẩn bị: đăng nhập ${k}`, !!tok[k])
}

// ================= (A) Khách A/B, báo giá nháp, CSKH theo phạm vi =================
const c2email = `cskh-rel-${Date.now().toString(36)}@evora.test`
const c2 = await call(`${ID}/users/staff`, 'POST', { full_name: 'CSKH phụ', email: c2email, phone: '09' + String(Date.now()).slice(-8), date_of_birth: '1993-01-01', id_number: '2' + String(Date.now()).slice(-11), address: 'Hà Nội, Việt Nam', role_code: 'cskh', password: PASSWORD }, tok.admin)
ok('Chuẩn bị: tạo CSKH không phụ trách', c2.status === 201, `status ${c2.status}`)
const cskh2 = await login(c2email)
const mkCustomer = async (tag) => {
  const email = `rel-${tag}-${Date.now().toString(36)}@evora.test`
  await call(`${ID}/auth/register`, 'POST', { email, password: 'Khach-tam-123', full_name: `Khách ${tag}`, phone: '0912000888' })
  await call(`${ID}/auth/verify-registration`, 'POST', { email, otp: devOtp(email) })
  return { email, tok: await login(email, 'Khach-tam-123') }
}
const A = await mkCustomer('a'), B = await mkCustomer('b')
tok.customer = A.tok
const req = (await call(`${EV}/requests`, 'POST', { requester_name: 'Khách A', requester_email: A.email, requester_phone: '0912000888', event_type: 'Tiệc T705', expected_start_time: day(40), guest_count: 60, expected_budget: 80_000_000 }, A.tok)).data
const R = (p = '') => `${EV}/requests/${req.id}${p}`
await call(R('/receive'), 'POST', {}, tok.cskh)
await call(R('/contacts'), 'POST', { contacted_at: new Date().toISOString(), channel: 'phone', result: 'reached' }, tok.cskh)
await call(R('/consultations'), 'POST', { content: 'Tư vấn gói tiệc', channel: 'phone' }, tok.cskh)
await call(R('/dossier'), 'PATCH', { request_scope: 'partial', support_areas: ['personnel'], objective: 'Tiệc', organization_format: 'Tiệc', expected_location: 'Hà Nội', audience: 'KH', service_groups: ['MC'] }, tok.cskh)
await call(R('/submit-evaluation'), 'POST', { manager_id: sub(tok.manager) }, tok.cskh)
await call(R('/evaluations'), 'POST', { priority: 'high', result: 'accept', scope_note: 'OK' }, tok.manager)
const q = (await call(R('/quotations'), 'POST', { valid_until: day(10).slice(0, 10), payment_method: 'Chuyển khoản', payment_schedule: 'Cọc 50%', items: [{ item_name: 'Gói', unit: 'Gói', quantity: 1, unit_price: 40_000_000 }] }, tok.manager)).data
ok('Chuẩn bị: báo giá nháp', q?.status === 'draft', q?.status)

let a = await rel(A.tok), b
ok('Nháp: khách A KHÔNG thấy báo giá nháp', !a.quotations.some((x) => x.id === q.id))
ok('Khách A không thấy tư vấn/đánh giá', a.consultations.length === 0 && a.evaluations.length === 0)
ok('Quản lý thấy báo giá nháp', (await rel(tok.manager)).quotations.some((x) => x.id === q.id))
ok('CSKH phụ trách thấy tư vấn của hồ sơ', (await rel(tok.cskh)).consultations.some((x) => x.event_request_id === req.id))
await call(`${EV}/quotations/${q.id}/send`, 'POST', null, tok.manager)
a = await rel(A.tok); b = await rel(B.tok)
ok('Đã gửi: khách A thấy báo giá', a.quotations.some((x) => x.id === q.id))
ok('Khách B KHÔNG thấy gì của hồ sơ A (báo giá/tư vấn/đánh giá)', ![...b.quotations, ...b.consultations, ...b.evaluations].some((x) => x.event_request_id === req.id))
const c2r = await rel(cskh2)
ok('CSKH không phụ trách KHÔNG thấy dữ liệu hồ sơ A', ![...c2r.quotations, ...c2r.consultations, ...c2r.evaluations].some((x) => x.event_request_id === req.id))
ok('Khách B GET /requests/{A}/quotations bị chặn (403/404)', [403, 404].includes((await call(R('/quotations'), 'GET', null, B.tok)).status))

// ================= (B) related = gộp endpoint từng mục, theo vai trò =================
ok('/requests/related không token → 401', (await fetch(EV + '/requests/related')).status === 401)
ok('/events/related không token → 401', (await fetch(EV + '/events/related')).status === 401)
const get = (t, p) => call(EV + p, 'GET', null, t)
const N = 15 // so khớp đầy đủ khi ≤ N mục; nhiều hơn thì kiểm tập con trên N mục đầu (tránh 429)
for (const role of ['admin', 'manager', 'cskh', 'customer', 'qlsk', 'staff']) {
  const t = tok[role]
  const list = await get(t, '/requests?limit=100&offset=0'), r = await get(t, '/requests/related?limit=100&offset=0')
  if (list.status !== 200) ok(`${role}: /requests ${list.status} ⇒ related cũng từ chối`, r.status === list.status && !r.data?.quotations, `related ${r.status}`)
  else {
    const reqs = list.data.items ?? list.data, reqIds = ids(reqs), qs = r.data?.quotations ?? []
    ok(`${role}: requests/related 200, báo giá thuộc hồ sơ của mình`, r.status === 200 && qs.every((x) => reqIds.has(x.event_request_id)), `${qs.length} báo giá / ${reqIds.size} hồ sơ`)
    const one = { q: new Set(), c: new Set(), e: new Set() }
    for (const x of reqs.slice(0, N)) {
      for (const x2 of (await get(t, `/requests/${x.id}/quotations`)).data ?? []) one.q.add(x2.id)
      if (role !== 'customer') {
        const c = await get(t, `/requests/${x.id}/consultations`); if (c.status === 200) for (const y of c.data) one.c.add(y.id)
        const e = await get(t, `/requests/${x.id}/evaluations`); if (e.status === 200) for (const y of e.data) one.e.add(y.id)
      }
    }
    ok(`${role}: báo giá related ${reqIds.size <= N ? '=' : '⊇'} từng hồ sơ`, reqIds.size <= N ? eqSet(ids(qs), one.q) : sub_(one.q, ids(qs)))
    if (role !== 'customer') {
      ok(`${role}: tư vấn related khớp từng hồ sơ`, reqIds.size <= N ? eqSet(ids(r.data.consultations), one.c) : sub_(one.c, ids(r.data.consultations)))
      ok(`${role}: đánh giá related khớp từng hồ sơ`, reqIds.size <= N ? eqSet(ids(r.data.evaluations), one.e) : sub_(one.e, ids(r.data.evaluations)))
    } else ok('customer: không nháp, không tư vấn/đánh giá', qs.every((x) => x.status !== 'draft') && !r.data.consultations.length && !r.data.evaluations.length)
  }
  const evs = await get(t, '/events?limit=100&offset=0'), er = await get(t, '/events/related?limit=100&offset=0')
  if (evs.status !== 200) { ok(`${role}: /events ${evs.status} ⇒ related cũng từ chối`, er.status === evs.status); continue }
  const evList = evs.data.items ?? evs.data, evIds = ids(evList), tasks = er.data?.tasks ?? [], costs = er.data?.costs ?? []
  ok(`${role}: events/related 200, công việc thuộc sự kiện của mình`, er.status === 200 && tasks.every((x) => evIds.has(x.event_id)), `${tasks.length} việc / ${evIds.size} sự kiện`)
  if (['customer', 'staff', 'cskh'].includes(role)) ok(`${role}: không thấy chi phí`, costs.length === 0)
  const one = { t: new Set(), c: new Set() }
  for (const ev of evList.slice(0, N)) {
    const x = await get(t, `/events/${ev.id}/tasks`); if (x.status === 200) for (const y of x.data) one.t.add(y.id)
    const c = await get(t, `/events/${ev.id}/costs`); if (c.status === 200) for (const y of (c.data.items ?? c.data)) one.c.add(y.id)
  }
  ok(`${role}: công việc/chi phí related khớp từng sự kiện`, evIds.size <= N ? eqSet(ids(tasks), one.t) && eqSet(ids(costs), one.c) : sub_(one.t, ids(tasks)) && sub_(one.c, ids(costs)))
}
for (const qs of ['limit=0', 'limit=-5', 'limit=100000', 'offset=-1', 'limit=abc', 'offset=1;DROP TABLE x']) {
  const r = await get(tok.manager, `/requests/related?${qs}`)
  ok(`related ?${qs} không 5xx`, r.status < 500, `status ${r.status}`)
}

console.log(`\n${results.filter(Boolean).length}/${results.length} ca đạt`)
if (results.some((r) => !r)) process.exit(1)
