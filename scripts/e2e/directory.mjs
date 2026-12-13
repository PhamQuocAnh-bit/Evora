// Danh bạ nhân sự (T-005): lọc ở SQL, không rơi khi DB nhiều khách; ?role=, ?q=, role sai → 422;
// /internal/directory (x-internal-service-key) cùng logic + gồm tài khoản khóa (active=false), /directory chỉ active.
// Dùng: node scripts/e2e/directory.mjs   (Identity 8081 + Event 8083 chạy, SMTP off, email @evora.test)
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { backendModeNotice, serviceEnvFile } from './guard.mjs'
// T-704: in chế độ backend (dev/test), đọc .env theo chế độ đó
backendModeNotice()

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const env = (f) => Object.fromEntries(readFileSync(join(root, f), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"(.*)"$/, '$1')]))
const PASSWORD = env('Front-end/.env.local').VITE_DEV_SEED_PASSWORD
const otpFile = env(serviceEnvFile('Identity Service')).OTP_DEV_FILE
const INTERNAL_KEY = env(serviceEnvFile('Event Service')).INTERNAL_SERVICE_KEY
const devOtp = (email) => readFileSync(otpFile, 'utf8').split(/\r?\n/).reverse().find((l) => l.split('\t')[2] === email.toLowerCase())?.split('\t')[3]
const ID = 'http://127.0.0.1:8081'

const call = async (url, method = 'GET', body, token, headers = {}) => {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined })
  const t = await r.text(); let d = null; try { d = t ? JSON.parse(t) : null } catch { d = t }; return { status: r.status, data: d }
}
const results = []
const check = (name, actual, expected) => { const ok = String(actual) === String(expected); results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${actual}${ok ? '' : ` (mong đợi ${expected})`}`) }
const login = async (e, p = PASSWORD) => (await call(`${ID}/auth/login`, 'POST', { email: e, password: p })).data.access_token
const sub = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub

const admin = await login('admin@evora.vn')
const manager = await login('bao.pham@evora.vn')
const emEmail = 'huong.do@evora.vn', staffEmail = 'mai.bui@evora.vn'
const emId = sub(await login(emEmail))

// Bảo đảm DB có > 100 khách (điều kiện bug cũ). Chỉ tạo bù nếu thiếu, GIÃN NHỊP (300 req/phút/IP).
const TARGET = 105
let total = (await call(`${ID}/customers?limit=1&offset=0`, 'GET', null, admin)).data?.total ?? 0
console.log(`(DB có ${total} khách hàng)`)
if (total < TARGET) {
  const need = TARGET - total
  console.log(`Tạo bù ${need} khách (giãn nhịp)...`)
  for (let i = 0; i < need; i += 4) {
    await Promise.all(Array.from({ length: Math.min(4, need - i) }, async (_, k) => {
      const email = `flood-${Date.now().toString(36)}-${i + k}@evora.test`
      await call(`${ID}/auth/register`, 'POST', { email, password: 'Khach-tam-123', full_name: `Khách Ngập ${i + k}`, phone: '0912' + String(1000000 + i + k).slice(-7) })
      await call(`${ID}/auth/verify-registration`, 'POST', { email, otp: devOtp(email) })
    }))
    await sleep(400) // giãn nhịp để tránh 429
  }
  total = (await call(`${ID}/customers?limit=1&offset=0`, 'GET', null, admin)).data?.total ?? total
}
check('DB có > 100 khách hàng (điều kiện bug cũ)', total > 100, true)

const has = (list, email) => Array.isArray(list) && list.some((u) => (u.email || '').toLowerCase() === email)
const hasId = (list, id) => Array.isArray(list) && list.some((u) => u.id === id)
const allRole = (list, role) => Array.isArray(list) && list.length > 0 && list.every((u) => (u.roles || []).includes(role))

const dir = await call(`${ID}/directory`, 'GET', null, manager)
check('/directory 200', dir.status, 200)
check('/directory còn QLSK cũ (huong.do) dù DB nhiều khách', hasId(dir.data, emId), true)
check('/directory còn nhân viên cũ (mai.bui)', has(dir.data, staffEmail), true)
check('/directory chỉ nhân sự (không có tài khoản chỉ role customer)', Array.isArray(dir.data) && dir.data.every((u) => (u.roles || []).some((r) => r !== 'customer')), true)

const byEm = await call(`${ID}/directory?role=event_manager`, 'GET', null, manager)
check('?role=event_manager chỉ gồm event_manager', allRole(byEm.data, 'event_manager'), true)
check('?role=event_manager có huong.do', hasId(byEm.data, emId), true)
check('?role=event_manager không có nhân viên (mai.bui)', has(byEm.data, staffEmail), false)
check('?role=event_staff có mai.bui', has((await call(`${ID}/directory?role=event_staff`, 'GET', null, manager)).data, staffEmail), true)
check('?q=hương tìm theo tên có huong.do', hasId((await call(`${ID}/directory?q=${encodeURIComponent('hương')}`, 'GET', null, manager)).data, emId), true)
check('?role sai định dạng → 422', (await call(`${ID}/directory?role=${encodeURIComponent("x'")}`, 'GET', null, manager)).status, 422)

// Nhân sự bị KHÓA: /directory ẩn, /internal/directory gồm (active=false)
const lockEmail = `lockstaff-${Date.now().toString(36)}@evora.test`
const created = await call(`${ID}/users/staff`, 'POST', { full_name: 'Nhân Viên Khóa', email: lockEmail, phone: '0987000999', date_of_birth: '1990-01-01', id_number: String(Date.now()).slice(-12), address: 'Hà Nội, Việt Nam', role_code: 'event_staff', password: PASSWORD }, admin)
if (created.status !== 201) { console.error('LỖI tạo staff:', created.status, JSON.stringify(created.data)); process.exit(1) }
const lockId = created.data?.user?.id
await call(`${ID}/users/${lockId}/status`, 'PUT', { status: 'locked' }, admin)
check('Nhân sự bị khóa KHÔNG xuất hiện ở /directory', hasId((await call(`${ID}/directory?role=event_staff`, 'GET', null, manager)).data, lockId), false)

const internal = await call(`${ID}/internal/directory?role=event_staff`, 'GET', null, null, { 'x-internal-service-key': INTERNAL_KEY })
check('/internal/directory 200 (x-internal-service-key)', internal.status, 200)
const lockEntry = Array.isArray(internal.data) ? internal.data.find((u) => u.id === lockId) : null
check('/internal/directory GỒM tài khoản khóa', !!lockEntry, true)
check('/internal/directory tài khoản khóa có active=false', lockEntry?.active, false)
check('/internal/directory thiếu key → 401', (await call(`${ID}/internal/directory`, 'GET')).status, 401)

console.log(`\n${results.filter(Boolean).length}/${results.length} ca đạt`)
process.exit(results.every(Boolean) ? 0 : 1)
