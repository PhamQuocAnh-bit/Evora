#!/usr/bin/env node
// Kiểm thử tích hợp bảo mật + luồng nghiệp vụ trên Identity (8081) và Event (8083) đang chạy.
// Dùng: node scripts/api-test.mjs   (cần: setup-env.mjs đã chạy, 2 service đang chạy)
// Kết quả: in bảng PASS/FAIL và ghi TEST-REPORT.md
import { createHmac, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { devOtp, registerWithOtp, seed } from './seed-dev.mjs'
import { backendModeNotice, serviceEnvFile } from './e2e/guard.mjs'
// T-704: in chế độ backend (dev/test), đọc .env theo chế độ đó
backendModeNotice()

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const readEnv = (file) => Object.fromEntries(readFileSync(join(root, file), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
const authEnv = readEnv(serviceEnvFile('Identity Service'))
const SECRET = authEnv.AUTH_ACCESS_TOKEN_SECRET
const LOGIN_LIMIT = Number(authEnv.RATE_LIMIT_LOGIN_PER_MINUTE ?? 10)
// Kiến trúc v2.0: Identity Service (8081) phục vụ cả auth lẫn users
// T-305: thêm File Service (minh chứng công việc UC-11/UC-12)
const S = { auth: 'http://127.0.0.1:8081', users: 'http://127.0.0.1:8081', events: 'http://127.0.0.1:8083', files: 'http://127.0.0.1:8084' }
const claimsOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())
const ORIGIN = 'http://localhost:5173'

const results = []
async function test(group, name, fn) {
  try {
    await fn()
    results.push({ group, name, ok: true })
    console.log(`  \x1b[32m✓\x1b[0m ${name}`)
  } catch (error) {
    results.push({ group, name, ok: false, error: error.message })
    console.log(`  \x1b[31m✗ ${name}\x1b[0m\n      ${error.message}`)
  }
}
function expect(condition, message) { if (!condition) throw new Error(message) }
function expectStatus(res, status, label = '') { expect(res.status === status, `${label} mong đợi ${status}, nhận ${res.status} ${JSON.stringify(res.body)?.slice(0, 160)}`) }

async function call(service, path, { method = 'GET', token, body, headers = {}, raw } = {}) {
  const init = { method, headers: { ...(body !== undefined || raw !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers } }
  if (raw !== undefined) init.body = raw
  else if (body !== undefined) init.body = JSON.stringify(body)
  const response = await fetch(`${S[service]}${path}`, init)
  const text = await response.text()
  let parsed = null
  try { parsed = text ? JSON.parse(text) : null } catch { parsed = text }
  return { status: response.status, body: parsed, headers: response.headers }
}

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
function forge(claims, secret = SECRET, alg = 'HS256') {
  const head = b64({ alg, typ: 'JWT' })
  const payload = b64(claims)
  if (alg === 'none') return `${head}.${payload}.`
  return `${head}.${payload}.${createHmac('sha256', secret).update(`${head}.${payload}`).digest('base64url')}`
}
const subOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub
const now = () => Math.floor(Date.now() / 1000)
const future = (days) => new Date(Date.now() + days * 86400000).toISOString()

// Đăng ký 2 bước: gửi OTP rồi nhập mã (đọc từ file OTP dev của Identity)
async function register(email, extra = {}) {
  const res = await registerWithOtp(S.auth, { email, password: 'Str0ng-Passw0rd!', full_name: 'Khách Kiểm Thử', phone: '0912000111', ...extra })
  expectStatus(res, 201, `đăng ký ${email}`)
  return res.body
}

async function main() {
  console.log('Chuẩn bị tài khoản mẫu...')
  const { password, tokens } = await seed({ quiet: true })
  const tok = (email) => tokens[email].access_token
  const admin = tok('admin@evora.vn'), manager = tok('bao.pham@evora.vn'), cskh = tok('ha.tran@evora.vn')
  const em = tok('huong.do@evora.vn'), em2 = tok('long.vu@evora.vn'), staff = tok('mai.bui@evora.vn'), staff2 = tok('huy.hoang@evora.vn')
  const managerId = subOf(manager), emId = subOf(em), staffId = subOf(staff), staff2Id = subOf(staff2)
  const run = randomUUID().slice(0, 8)

  // ============ 1. Bảo mật Auth Service ============
  console.log('\n1. Bảo mật – Auth Service')
  await test('Auth', 'Health + header bảo mật (nosniff, DENY, CSP, no-store, X-Request-Id)', async () => {
    for (const service of Object.keys(S)) {
      const res = await call(service, '/health')
      expectStatus(res, 200, service)
      for (const [h, v] of [['x-content-type-options', 'nosniff'], ['x-frame-options', 'DENY'], ['cache-control', 'no-store']]) expect(res.headers.get(h) === v, `${service} thiếu ${h}`)
      expect(res.headers.get('content-security-policy')?.includes("default-src 'none'"), `${service} thiếu CSP`)
      expect(res.headers.get('x-request-id'), `${service} thiếu x-request-id`)
    }
  })
  await test('Auth', 'CORS: chỉ cho phép origin trong danh sách', async () => {
    const pre = (origin) => fetch(`${S.auth}/auth/login`, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } })
    expect((await pre(ORIGIN)).headers.get('access-control-allow-origin') === ORIGIN, 'origin hợp lệ bị chặn')
    expect(!(await pre('https://evil.example')).headers.get('access-control-allow-origin'), 'origin lạ được phép')
  })
  await test('Auth', 'JSON sai định dạng → 400 dạng JSON {code,message}', async () => {
    const res = await call('auth', '/auth/login', { method: 'POST', raw: '{"email":' })
    expectStatus(res, 400); expect(res.body?.code === 'BAD_REQUEST', 'không có mã lỗi JSON')
  })
  await test('Auth', 'Body > 64KB → 413', async () => {
    const res = await call('auth', '/auth/login', { method: 'POST', body: { email: 'a@evora.test', password: 'x'.repeat(70_000) } })
    expectStatus(res, 413); expect(res.body?.code === 'PAYLOAD_TOO_LARGE', 'sai mã lỗi')
  })
  await test('Auth', 'Sai Content-Type → 415', async () => {
    const res = await call('auth', '/auth/login', { method: 'POST', headers: { 'content-type': 'text/plain' }, raw: 'email=a' })
    expectStatus(res, 415)
  })
  await test('Auth', 'Đăng ký gửi OTP về email; chưa nhập mã thì chưa có tài khoản', async () => {
    const email = `otp-${run}@evora.test`
    const sent = await call('auth', '/auth/register', { method: 'POST', body: { email, password: 'Str0ng-Passw0rd!', full_name: 'Khách Chờ Mã' } })
    expectStatus(sent, 202, 'gửi mã'); expect(sent.body.expires_in_minutes === 10, 'thiếu thời hạn mã')
    expectStatus(await call('auth', '/auth/login', { method: 'POST', body: { email, password: 'Str0ng-Passw0rd!' } }), 401, 'đăng nhập trước khi xác thực')
    const wrong = await call('auth', '/auth/verify-registration', { method: 'POST', body: { email, otp: devOtp(email) === '000000' ? '111111' : '000000' } })
    expectStatus(wrong, 400, 'mã sai'); expect(wrong.body.code === 'INVALID_OTP', 'sai mã lỗi')
    const ok = await call('auth', '/auth/verify-registration', { method: 'POST', body: { email, otp: devOtp(email) } })
    expectStatus(ok, 201, 'mã đúng'); expect(claimsOf(ok.body.access_token).roles.join(',') === 'customer', 'vai trò sai')
    expectStatus(await call('auth', '/auth/verify-registration', { method: 'POST', body: { email, otp: devOtp(email) } }), 400, 'dùng lại mã')
    expectStatus(await call('auth', '/auth/register', { method: 'POST', body: { email, password: 'Str0ng-Passw0rd!', full_name: 'Trùng' } }), 409, 'đăng ký lại email đã có')
  })
  await test('Auth', 'Đăng nhập Google: token giả bị từ chối, không tạo tài khoản', async () => {
    const res = await call('auth', '/auth/google', { method: 'POST', body: { access_token: 'ya29.forged-token' } })
    // 503 khi chưa cấu hình GOOGLE_CLIENT_ID, 401 khi đã cấu hình (Google từ chối token giả)
    expect([401, 503].includes(res.status), `nhận ${res.status}`)
    expect(['GOOGLE_AUTH_FAILED', 'GOOGLE_NOT_CONFIGURED'].includes(res.body?.code), `mã lỗi ${res.body?.code}`)
  })
  await test('Auth', 'Mật khẩu yếu / email sai định dạng → 422', async () => {
    expectStatus(await call('auth', '/auth/register', { method: 'POST', body: { email: `weak-${run}@evora.test`, password: '123', full_name: 'Ab' } }), 422, 'mật khẩu ngắn')
    expectStatus(await call('auth', '/auth/register', { method: 'POST', body: { email: 'not-an-email', password: 'Str0ng-Passw0rd!', full_name: 'Ab' } }), 422, 'email sai')
  })
  await test('Auth', 'Sai mật khẩu và email không tồn tại trả về cùng một lỗi (chống dò tài khoản)', async () => {
    const wrong = await call('auth', '/auth/login', { method: 'POST', body: { email: 'mai.bui@evora.vn', password: 'wrong-password-1' } })
    const missing = await call('auth', '/auth/login', { method: 'POST', body: { email: `nobody-${run}@evora.test`, password: 'wrong-password-1' } })
    expectStatus(wrong, 401); expectStatus(missing, 401)
    expect(wrong.body.code === missing.body.code && wrong.body.message === missing.body.message, 'thông báo khác nhau')
  })
  // Đăng nhập đúng lần nữa để đặt lại bộ đếm sai của tài khoản nhân viên
  await call('auth', '/auth/login', { method: 'POST', body: { email: 'mai.bui@evora.vn', password } })
  await test('Auth', 'Khóa tạm thời sau 5 lần sai mật khẩu (kể cả khi nhập đúng sau đó)', async () => {
    const email = `lock-${run}@evora.test`
    await register(email)
    for (let i = 0; i < 5; i++) expectStatus(await call('auth', '/auth/login', { method: 'POST', body: { email, password: `wrong-${i}-xxxx` } }), 401, `lần sai ${i + 1}`)
    const res = await call('auth', '/auth/login', { method: 'POST', body: { email, password: 'Str0ng-Passw0rd!' } })
    expectStatus(res, 429, 'đăng nhập đúng khi đang khóa'); expect(res.body.code === 'ACCOUNT_TEMPORARILY_LOCKED', 'sai mã lỗi')
  })
  await test('Auth', 'Đã bỏ /auth/introspect (vai trò nằm trong token, không cần hỏi Identity)', async () => {
    expectStatus(await call('auth', '/auth/introspect', { method: 'POST', body: { access_token: admin } }), 404)
  })
  await test('Auth', 'Access token mang vai trò hiện tại (manager, admin, customer)', async () => {
    expect(claimsOf(manager).roles?.includes('manager'), `manager: ${claimsOf(manager).roles}`)
    expect(claimsOf(admin).roles?.includes('admin'), `admin: ${claimsOf(admin).roles}`)
    const pair = await register(`roles-${run}@evora.test`)
    expect(claimsOf(pair.access_token).roles?.join(',') === 'customer', 'khách mới phải có vai trò customer')
  })
  await test('Auth', 'Refresh token xoay vòng; dùng lại token cũ thì thu hồi cả chuỗi phiên', async () => {
    const pair = await register(`refresh-${run}@evora.test`)
    const rotated = await call('auth', '/auth/refresh-token', { method: 'POST', body: { refresh_token: pair.refresh_token } })
    expectStatus(rotated, 200, 'refresh lần 1'); expect(rotated.body.refresh_token !== pair.refresh_token, 'không xoay token')
    expectStatus(await call('auth', '/auth/refresh-token', { method: 'POST', body: { refresh_token: pair.refresh_token } }), 401, 'dùng lại token cũ')
    expectStatus(await call('auth', '/auth/refresh-token', { method: 'POST', body: { refresh_token: rotated.body.refresh_token } }), 401, 'token mới nhất phải bị thu hồi theo chuỗi')
  })
  await test('Auth', 'FR-04 Quên mật khẩu: luôn 202 (không lộ email), OTP sai → 400 INVALID_OTP', async () => {
    const email = `forgot-${run}@evora.test`
    await register(email)
    expectStatus(await call('auth', '/auth/forgot-password', { method: 'POST', body: { email } }), 202, 'email có thật')
    expectStatus(await call('auth', '/auth/forgot-password', { method: 'POST', body: { email: `nobody-${run}@evora.test` } }), 202, 'email không tồn tại')
    const wrong = await call('auth', '/auth/reset-password', { method: 'POST', body: { email, otp: '000000', new_password: 'New-Passw0rd!' } })
    expectStatus(wrong, 400, 'OTP sai'); expect(wrong.body.code === 'INVALID_OTP', 'sai mã lỗi')
    expectStatus(await call('auth', '/auth/login', { method: 'POST', body: { email, password: 'Str0ng-Passw0rd!' } }), 200, 'mật khẩu cũ vẫn dùng được')
  })
  await test('Auth', 'Khóa tài khoản có hiệu lực ngay: không đăng nhập, không làm mới token được', async () => {
    const email = `locked-${run}@evora.test`
    const pair = await register(email)
    expectStatus(await call('users', `/users/${subOf(pair.access_token)}/status`, { method: 'PUT', token: admin, body: { status: 'locked' } }), 200, 'admin khóa')
    expectStatus(await call('auth', '/auth/refresh-token', { method: 'POST', body: { refresh_token: pair.refresh_token } }), 401, 'refresh sau khi khóa')
    expectStatus(await call('auth', '/auth/login', { method: 'POST', body: { email, password: 'Str0ng-Passw0rd!' } }), 403, 'đăng nhập sau khi khóa')
    expectStatus(await call('users', `/users/${subOf(pair.access_token)}/status`, { method: 'PUT', token: admin, body: { status: 'active' } }), 200, 'mở khóa')
    expectStatus(await call('auth', '/auth/login', { method: 'POST', body: { email, password: 'Str0ng-Passw0rd!' } }), 200, 'đăng nhập sau khi mở khóa')
  })
  await test('Auth', 'Đổi vai trò thu hồi phiên cũ để token mới mang vai trò mới', async () => {
    const email = `promote-${run}@evora.test`
    const pair = await register(email)
    expectStatus(await call('users', `/users/${subOf(pair.access_token)}/roles/sales`, { method: 'PUT', token: admin }), 204, 'gán sales')
    expectStatus(await call('auth', '/auth/refresh-token', { method: 'POST', body: { refresh_token: pair.refresh_token } }), 401, 'refresh token cũ')
    const again = await call('auth', '/auth/login', { method: 'POST', body: { email, password: 'Str0ng-Passw0rd!' } })
    expectStatus(again, 200); expect(claimsOf(again.body.access_token).roles.includes('sales'), 'token mới thiếu vai trò sales')
  })
  await test('Auth', 'Admin tạo nhân viên kèm tài khoản đăng nhập', async () => {
    const email = `staff-${run}@evora.test`
    expectStatus(await call('users', '/users', { method: 'POST', token: admin, body: { full_name: 'Nhân Viên Mới', email, password: 'Initial-Passw0rd!' } }), 201, 'tạo')
    expectStatus(await call('auth', '/auth/login', { method: 'POST', body: { email, password: 'Initial-Passw0rd!' } }), 200, 'đăng nhập')
  })
  await test('Auth', 'Đăng xuất thu hồi refresh token', async () => {
    const pair = await register(`logout-${run}@evora.test`)
    expectStatus(await call('auth', '/auth/logout', { method: 'POST', body: { refresh_token: pair.refresh_token } }), 204)
    expectStatus(await call('auth', '/auth/refresh-token', { method: 'POST', body: { refresh_token: pair.refresh_token } }), 401)
  })
  await test('Auth', 'Đăng ký tạo hồ sơ người dùng trong cùng giao dịch (vai trò customer)', async () => {
    const pair = await register(`profile-${run}@evora.test`, { full_name: 'Nguyễn Hồ Sơ' })
    const me = await call('users', `/users/${subOf(pair.access_token)}`, { token: pair.access_token })
    expectStatus(me, 200); expect(me.body.roles.includes('customer') && me.body.full_name === 'Nguyễn Hồ Sơ', 'hồ sơ sai')
  })

  // ============ 2. Bảo mật API (User + Event) ============
  console.log('\n2. Bảo mật – xác thực & phân quyền API')
  const base = { sub: emId, email: 'huong.do@evora.vn', iat: now(), exp: now() + 600, iss: 'event-management-auth' }
  await test('API', 'Thiếu token → 401 JSON', async () => {
    for (const [svc, path] of [['users', '/roles'], ['events', '/events']]) { const r = await call(svc, path); expectStatus(r, 401, svc); expect(r.body?.code, 'không phải JSON') }
  })
  await test('API', 'Token bị sửa chữ ký → 401', async () => {
    expectStatus(await call('events', '/events', { token: `${em.slice(0, -4)}AAAA` }), 401)
  })
  await test('API', 'Token ký bằng secret khác → 401', async () => {
    expectStatus(await call('users', `/users/${emId}`, { token: forge({ ...base, aud: 'event-management-api', typ: 'access' }, 'attacker-secret-attacker-secret-1234') }), 401)
  })
  await test('API', 'Token đúng chữ ký nhưng thiếu/sai audience hoặc sai loại → 401', async () => {
    expectStatus(await call('events', '/events', { token: forge({ ...base, typ: 'access' }) }), 401, 'thiếu aud')
    expectStatus(await call('events', '/events', { token: forge({ ...base, aud: 'other-api', typ: 'access' }) }), 401, 'sai aud')
    expectStatus(await call('users', `/users/${emId}`, { token: forge({ ...base, aud: 'event-management-api', typ: 'refresh' }) }), 401, 'sai typ')
  })
  await test('API', 'Token alg=none → 401', async () => {
    expectStatus(await call('users', `/users/${emId}`, { token: forge({ ...base, aud: 'event-management-api', typ: 'access' }, '', 'none') }), 401)
  })
  await test('API', 'Token hết hạn → 401', async () => {
    expectStatus(await call('users', `/users/${emId}`, { token: forge({ ...base, exp: now() - 3600, aud: 'event-management-api', typ: 'access' }) }), 401)
  })
  await test('API', 'Endpoint nội bộ /internal/* từ chối khi thiếu/sai khóa', async () => {
    for (const path of ['/internal/directory', `/internal/users/${randomUUID()}/status`]) {
      expectStatus(await call('users', path), 401, `${path} thiếu khóa`)
      expectStatus(await call('users', path, { headers: { 'x-internal-service-key': 'x'.repeat(48) } }), 401, `${path} sai khóa`)
      expectStatus(await call('users', path, { token: admin }), 401, `${path} chỉ có token admin`)
    }
  })
  await test('API', 'Token giả vai trò admin (ký bằng secret khác) không được Event chấp nhận', async () => {
    expectStatus(await call('events', '/events', { token: forge({ ...base, roles: ['admin'], aud: 'event-management-api', typ: 'access' }, 'attacker-secret-attacker-secret-1234') }), 401)
  })
  await test('API', 'Phân quyền vai trò: khách/nhân viên không xem danh sách người dùng, không gán vai trò', async () => {
    expectStatus(await call('users', '/users', { token: staff }), 403, 'staff list users')
    expectStatus(await call('users', `/users/${staffId}/roles/admin`, { method: 'PUT', token: cskh }), 403, 'cskh tự nâng quyền')
  })
  await test('API', 'Đầu vào độc hại: ID không phải UUID / chuỗi SQL không gây lỗi 500', async () => {
    const r1 = await call('events', "/requests/1' OR '1'='1", { token: admin })
    expect([400, 404].includes(r1.status), `nhận ${r1.status}`)
    const r2 = await call('events', '/requests', { method: 'POST', token: cskh, body: { requester_name: "Robert'); DROP TABLE event_requests;--", requester_email: `sql-${run}@evora.test`, requester_phone: '0912000000', event_type: 'Hội nghị' } })
    expectStatus(r2, 201, 'tạo yêu cầu'); expect(r2.body.requester_name.includes('DROP TABLE'), 'dữ liệu bị biến đổi')
  })

  // ============ 3. Luồng nghiệp vụ trọn vẹn ============
  console.log('\n3. Luồng nghiệp vụ: yêu cầu → báo giá → sự kiện → hoàn tất')
  const customerA = await register(`customer-a-${run}@evora.test`, { full_name: 'Khách Hàng A' })
  const customerB = await register(`customer-b-${run}@evora.test`, { full_name: 'Khách Hàng B' })
  const ctx = {}
  await test('Flow', 'UC-01 Khách hàng gửi yêu cầu tổ chức sự kiện', async () => {
    const r = await call('events', '/requests', { method: 'POST', token: customerA.access_token, body: { requester_name: 'Khách Hàng A', requester_email: `customer-a-${run}@evora.test`, requester_phone: '0912000111', event_type: 'Tiệc tất niên', expected_start_time: future(40), expected_location: 'Hà Nội', guest_count: 200, expected_budget: 300_000_000 } })
    expectStatus(r, 201); expect(r.body.status === 'new', 'trạng thái sai'); ctx.request = r.body.id
  })
  await test('Flow', 'IDOR: khách hàng B không xem được yêu cầu của khách A', async () => {
    expectStatus(await call('events', `/requests/${ctx.request}`, { token: customerB.access_token }), 403)
    const list = await call('events', '/requests', { token: customerB.access_token })
    expect(!list.body.some((r) => r.id === ctx.request), 'lộ yêu cầu trong danh sách')
  })
  await test('Flow', 'UC-02/03 CSKH tiếp nhận, tư vấn, chuyển Quản lý', async () => {
    expectStatus(await call('events', `/requests/${ctx.request}/status`, { method: 'PUT', token: cskh, body: { status: 'received' } }), 200, 'received')
    expectStatus(await call('events', `/requests/${ctx.request}/status`, { method: 'PUT', token: cskh, body: { status: 'consulting' } }), 200, 'consulting')
    expectStatus(await call('events', `/requests/${ctx.request}/consultations`, { method: 'POST', token: cskh, body: { content: 'Đã tư vấn concept và ngân sách' } }), 201, 'nhật ký')
    // UC-03: hồ sơ phải đủ thông tin bắt buộc mới chuyển Quản lý đánh giá
    expectStatus(await call('events', `/requests/${ctx.request}/dossier`, { method: 'PATCH', token: cskh, body: { request_scope: 'partial', support_areas: ['personnel'], objective: 'Tri ân nhân viên', organization_format: 'Tiệc gala', audience: 'Nhân viên công ty', service_groups: ['Sân khấu', 'MC'], expected_budget: 50_000_000 } }), 200, 'hồ sơ')
    expectStatus(await call('events', `/requests/${ctx.request}/status`, { method: 'PUT', token: cskh, body: { status: 'qualified' } }), 200, 'qualified')
    expectStatus(await call('events', `/requests/${ctx.request}/status`, { method: 'PUT', token: cskh, body: { status: 'assigned_to_manager', assigned_manager_id: managerId } }), 200, 'assigned')
  })
  await test('Flow', 'Chặn nhảy trạng thái sai quy trình (khách không tự duyệt yêu cầu)', async () => {
    expectStatus(await call('events', `/requests/${ctx.request}/status`, { method: 'PUT', token: customerA.access_token, body: { status: 'received' } }), 403)
  })
  await test('Flow', 'UC-04 Quản lý đánh giá yêu cầu', async () => {
    expectStatus(await call('events', `/requests/${ctx.request}/evaluations`, { method: 'POST', token: manager, body: { feasibility: 'feasible', scope_note: 'Trọn gói', conclusion: 'Khả thi' } }), 201)
  })
  await test('Flow', 'UC-05 Lập báo giá có chiết khấu + VAT, tổng tiền tính đúng ở backend', async () => {
    const r = await call('events', `/requests/${ctx.request}/quotations`, { method: 'POST', token: manager, body: { valid_until: future(14).slice(0, 10), payment_method: 'Chuyển khoản', payment_terms: 'Cọc 40%', discount_amount: 1_000_000, vat_rate: 8, items: [{ item_name: 'Sân khấu', unit: 'Gói', quantity: 2, unit_price: 5_000_000 }] } })
    expectStatus(r, 201); expect(r.body.total_amount === 9_720_000, `tổng sai: ${r.body.total_amount}`); expect(r.body.items[0].unit === 'Gói', 'mất đơn vị tính')
    ctx.quote = r.body.id; ctx.quoteItems = r.body.items.map((i) => i.id)
  })
  await test('Flow', 'Khách hàng không thấy báo giá nháp', async () => {
    const r = await call('events', `/requests/${ctx.request}/quotations`, { token: customerA.access_token })
    expectStatus(r, 200); expect(r.body.length === 0, 'thấy bản nháp')
  })
  await test('Flow', 'Gửi báo giá; khách B không thể phản hồi báo giá của khách A (403, không lộ trạng thái)', async () => {
    expectStatus(await call('events', `/quotations/${ctx.quote}/send`, { method: 'POST', token: manager }), 200, 'gửi')
    expectStatus(await call('events', `/quotations/${ctx.quote}/responses`, { method: 'POST', token: customerB.access_token, body: { response_type: 'accepted' } }), 403, 'khách B')
  })
  await test('Flow', 'UC-06 Khách hàng A đồng ý báo giá', async () => {
    expectStatus(await call('events', `/quotations/${ctx.quote}/responses`, { method: 'POST', token: customerA.access_token, body: { response_type: 'accepted', message: 'Đồng ý' } }), 201)
  })
  await test('Flow', 'Quản lý duyệt hồ sơ khách đã đồng ý (06/12)', async () => {
    const r = await call('events', `/requests/${ctx.request}/approve`, { method: 'POST', token: manager })
    expectStatus(r, 200); expect(r.body.status === 'approved', 'chưa sang Đã duyệt')
  })
  await test('Flow', 'UC-07 Quản lý tạo sự kiện và giao cho Quản lý sự kiện', async () => {
    const r = await call('events', `/requests/${ctx.request}/events`, { method: 'POST', token: manager, body: { quotation_id: ctx.quote, name: `YEP kiểm thử ${run}`, event_manager_id: emId, start_time: future(40), end_time: future(40.2), location: 'Hà Nội', guest_count: 200, budget: 7_000_000 } })
    expectStatus(r, 201); expect(r.body.event_manager_id === emId, 'sai người phụ trách'); ctx.event = r.body.id
  })
  await test('Flow', 'Hồi quy lỗi: QLSK khác không đổi được trạng thái sự kiện không phụ trách', async () => {
    expectStatus(await call('events', `/events/${ctx.event}/status`, { method: 'PUT', token: em2, body: { status: 'planning' } }), 403)
  })
  await test('Flow', 'UC-08/09/10 Lập kế hoạch, Quản lý xác nhận, phân công 2 nhân viên', async () => {
    const t = await call('events', `/events/${ctx.event}/tasks`, { method: 'POST', token: em, body: { title: 'Dựng sân khấu', phase: 'before_event', priority: 'high', due_date: future(30), is_customer_visible: true } })
    expectStatus(t, 201, 'tạo việc'); ctx.task = t.body.id
    // UC-10: chưa xác nhận kế hoạch thì chưa phân công được
    expectStatus(await call('events', `/tasks/${ctx.task}/assignees`, { method: 'POST', token: em, body: { user_id: staffId } }), 422, 'giao trước khi duyệt')
    // UC-08 11a: công việc chưa có giai đoạn / thời gian bắt đầu / nguồn lực → không gửi được, liệt kê thiếu
    const incomplete = await call('events', `/events/${ctx.event}/status`, { method: 'PUT', token: em, body: { status: 'planning' } })
    expectStatus(incomplete, 422, 'gửi khi thiếu'); expect(incomplete.body?.details?.includes('Kế hoạch còn thiếu'), 'không liệt kê thiếu')
    // UC-08 10a: lưu nháp giai đoạn + công việc (giữ công việc đã có và người thực hiện) – sự kiện vẫn "new"
    // Làm rõ phân công: Team dự án + người phụ trách chính (staff 1) / phối hợp (staff 2) giao ngay trong kế hoạch
    const plan = await call('events', `/events/${ctx.event}/plan`, { method: 'PUT', token: em, body: {
      summary: 'Kế hoạch kiểm thử',
      team: [{ user_id: staffId, project_role: 'Sân khấu' }, { user_id: staff2Id, project_role: 'Hậu cần' }],
      phases: [{ key: 'p1', name: 'Chuẩn bị', planned_start_at: future(20), planned_end_at: future(39) }],
      tasks: [{ id: ctx.task, phase_key: 'p1', title: 'Dựng sân khấu', priority: 'high', planned_start_at: future(25), due_date: future(30), is_customer_visible: true,
        planned_resources: [{ type: 'personnel', name: 'Kỹ thuật sân khấu', quantity: 4, unit: 'người' }], quotation_item_id: ctx.quoteItems[0], lead_id: staffId, collaborator_ids: [staff2Id] }],
    } })
    expectStatus(plan, 200, 'lưu nháp'); expect(plan.body.plan?.status === 'draft' && plan.body.tasks.some((t) => t.id === ctx.task), 'nháp sai / mất công việc đã có')
    expectStatus(await call('events', `/events/${ctx.event}/status`, { method: 'PUT', token: em, body: { status: 'planning' } }), 200, 'planning')
    // UC-09: Quản lý xác nhận → sự kiện "Chờ phân công"
    expectStatus(await call('events', `/events/${ctx.event}/status`, { method: 'PUT', token: manager, body: { status: 'assigned' } }), 200, 'assigned')
    // UC-10 6a: người không phải nhân viên thực hiện (QLSK khác) → 422; giao 2 nhân viên → 204
    expectStatus(await call('events', `/tasks/${ctx.task}/assignees`, { method: 'POST', token: em, body: { user_id: subOf(em2) } }), 422, 'giao người không phải event_staff')
    expectStatus(await call('events', `/tasks/${ctx.task}/assignees`, { method: 'POST', token: em, body: { user_id: staffId } }), 204, 'giao staff 1')
    expectStatus(await call('events', `/tasks/${ctx.task}/assignees`, { method: 'POST', token: em, body: { user_id: staff2Id } }), 204, 'giao staff 2')
  })
  await test('Flow', 'Hồi quy lỗi: công việc nhiều người thực hiện không bị lặp, có assignee_ids', async () => {
    const r = await call('events', `/events/${ctx.event}/tasks`, { token: em })
    expectStatus(r, 200); expect(r.body.filter((t) => t.id === ctx.task).length === 1, 'bị lặp')
    expect(r.body.find((t) => t.id === ctx.task).assignee_ids.length === 2, 'thiếu assignee_ids')
  })
  await test('Flow', 'Kế hoạch được xác nhận = hoàn tất phân công; QLSK bắt đầu triển khai', async () => {
    const event = await call('events', `/events/${ctx.event}`, { token: em })
    expectStatus(event, 200); expect(!!event.body?.staffing_completed_at, 'xác nhận kế hoạch chưa ghi hoàn tất phân công')
    expectStatus(await call('events', `/events/${ctx.event}/assignments/complete`, { method: 'POST', token: em }), 409, 'không còn bước hoàn tất phân công riêng')
    expectStatus(await call('events', `/events/${ctx.event}/status`, { method: 'PUT', token: em, body: { status: 'in_progress' } }), 200, 'in_progress')
  })
  // T-304/T-305: nhân viên không tự đặt "Hoàn thành" – Bắt đầu → Lưu cập nhật → Gửi xác nhận kèm minh chứng (File 8084) → QLSK xác nhận (UC-12)
  await test('Flow', 'UC-11/UC-12 Nhân viên bắt đầu, cập nhật tiến độ, gửi xác nhận kèm minh chứng; QLSK xác nhận hoàn thành', async () => {
    expectStatus(await call('events', `/tasks/${ctx.task}/progress`, { method: 'PUT', token: staff, body: { progress_percent: 10, note: 'Chưa bắt đầu' } }), 409, 'cập nhật khi chưa bắt đầu')
    expectStatus(await call('events', `/tasks/${ctx.task}/start`, { method: 'POST', token: staff, body: {} }), 200, 'bắt đầu')
    expectStatus(await call('events', `/tasks/${ctx.task}/start`, { method: 'POST', token: staff, body: {} }), 409, 'bắt đầu lần 2')
    expectStatus(await call('events', `/tasks/${ctx.task}/progress`, { method: 'PUT', token: staff, body: { progress_percent: 40, note: 'Đã khảo sát' } }), 200, '40%')
    expectStatus(await call('events', `/tasks/${ctx.task}/progress`, { method: 'PUT', token: staff, body: { status: 'in_progress', progress_percent: 80, note: 'Đã lắp đặt' } }), 200, '80%')
    expectStatus(await call('events', `/tasks/${ctx.task}/progress`, { method: 'PUT', token: staff, body: { status: 'done', progress_percent: 100, note: 'x' } }), 422, 'nhân viên tự đặt done')
    const report = await call('events', `/tasks/${ctx.task}/reports`, { method: 'POST', token: staff, body: {} })
    expectStatus(report, 201, 'báo cáo nháp')
    const missing = await call('events', `/tasks/${ctx.task}/submit-completion`, { method: 'POST', token: staff, body: { report_id: report.body?.report_id, result: 'Đã xong' } })
    expect(missing.status === 422 || missing.status === 503, `gửi xác nhận không minh chứng phải bị chặn (422, hoặc 503 khi File tắt): ${missing.status}`)
    const detail = await call('events', `/tasks/${ctx.task}`, { token: staff })
    expectStatus(detail, 200); expect(detail.body.status === 'in_progress' && detail.body.progress_percent === 80 && !!detail.body.started_at, `chi tiết sai ${JSON.stringify(detail.body).slice(0, 200)}`)
    // Minh chứng: tải lên File Service gắn vào báo cáo (entity_type task_progress, document_type evidence)
    const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 0x78)])
    const intent = await call('files', '/files/upload-intents', { method: 'POST', token: staff, body: { file_name: 'minh-chung.pdf', size_bytes: pdf.length, entity_type: 'task_progress', entity_id: report.body?.report_id, document_type: 'evidence' } })
    expectStatus(intent, 201, 'xin URL tải minh chứng (cần File Service 8084)')
    const put = await fetch(intent.body.upload_url.replace(/^\/api\/files/, `${S.files}/files`), { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: pdf })
    expect(put.ok, `tải nội dung minh chứng lỗi ${put.status}`)
    expectStatus(await call('files', `/files/${intent.body.file_id}/complete`, { method: 'POST', token: staff }), 200, 'hoàn tất tải minh chứng')
    ctx.report = report.body?.report_id; ctx.evidenceFile = intent.body.file_id // T-401: dùng lại làm minh chứng khoản chi UC-13
    const sent = await call('events', `/tasks/${ctx.task}/submit-completion`, { method: 'POST', token: staff, body: { report_id: report.body?.report_id, result: 'Đã lắp đặt xong, nghiệm thu nội bộ' } })
    expectStatus(sent, 200, 'gửi xác nhận kèm minh chứng'); expect(sent.body.status === 'pending_review', `chưa chờ xác nhận: ${sent.body?.status}`)
    expectStatus(await call('events', `/tasks/${ctx.task}/progress`, { method: 'PUT', token: staff, body: { progress_percent: 90, note: 'x' } }), 409, 'cập nhật khi chờ xác nhận')
    expectStatus(await call('events', `/tasks/${ctx.task}/review`, { method: 'POST', token: staff, body: { decision: 'approve' } }), 404, 'nhân viên tự xác nhận')
    expectStatus(await call('events', `/tasks/${ctx.task}/review`, { method: 'POST', token: em, body: { decision: 'request_revision' } }), 422, 'yêu cầu làm lại thiếu lý do')
    const ok = await call('events', `/tasks/${ctx.task}/review`, { method: 'POST', token: em, body: { decision: 'approve' } })
    expectStatus(ok, 200, 'QLSK xác nhận'); expect(ok.body.status === 'done' && ok.body.progress_percent === 100, `chưa hoàn thành: ${JSON.stringify(ok.body).slice(0, 160)}`)
    const confirmed = await call('events', `/tasks/${ctx.task}`, { token: em })
    expect(!!confirmed.body?.confirmed_at && !!confirmed.body?.confirmed_by, 'thiếu người / thời điểm xác nhận')
  })
  await test('Flow', 'Phân quyền: nhân viên không ghi chi phí, khách không xem chi phí', async () => {
    expectStatus(await call('events', `/events/${ctx.event}/costs`, { method: 'POST', token: staff, body: { cost_name: 'x', cost_type: 'actual', amount: 1 } }), 403, 'staff ghi chi phí')
    expectStatus(await call('events', `/events/${ctx.event}/costs`, { token: customerA.access_token }), 403, 'khách xem chi phí')
  })
  await test('Flow', 'UC-13 QLSK ghi chi phí thực tế, xem tổng hợp lợi nhuận', async () => {
    // T-401 (PM Q-T401-2): actual / extra bắt buộc công việc + ngày chi, phương thức TT, minh chứng trong báo cáo của công việc
    expectStatus(await call('events', `/events/${ctx.event}/costs`, { method: 'POST', token: em, body: { cost_name: 'Thuê sân khấu', cost_type: 'actual', amount: 5_000_000 } }), 422, 'thiếu công việc')
    const paid_at = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
    const cost = { cost_name: 'Thuê sân khấu', cost_type: 'actual', amount: 5_000_000, note: 'Sân khấu - Trang trí', task_id: ctx.task, paid_at, payment_method: 'bank_transfer' }
    expectStatus(await call('events', `/events/${ctx.event}/costs`, { method: 'POST', token: em, body: cost }), 422, 'thiếu minh chứng')
    const saved = await call('events', `/events/${ctx.event}/costs`, { method: 'POST', token: em, body: { ...cost, evidence_report_id: ctx.report, evidence_file_id: ctx.evidenceFile } })
    expectStatus(saved, 201); expect(saved.body.status === 'approved', `QLSK ghi phải duyệt ngay: ${saved.body?.status}`)
    const s = await call('events', `/events/${ctx.event}/summary`, { token: em })
    expectStatus(s, 200); expect(s.body.actual_cost === 5_000_000 && s.body.task_done === 1, `tổng hợp sai ${JSON.stringify(s.body)}`)
  })
  await test('Flow', 'UC-17 Khách hàng theo dõi sự kiện của mình; khách B không xem được', async () => {
    expectStatus(await call('events', `/events/${ctx.event}`, { token: customerA.access_token }), 200, 'khách A')
    expectStatus(await call('events', `/events/${ctx.event}`, { token: customerB.access_token }), 403, 'khách B')
  })
  await test('Flow', 'UC-18 Hoàn tất sự kiện', async () => {
    // T-501 (UC-18): chỉ hoàn tất khi đã qua thời điểm kết thúc; còn cảnh báo (vd. chưa thu đủ) phải xác nhận đã xem
    // 17/12: quản lý sự kiện viết báo cáo tổng kết → quản lý chung duyệt → sự kiện đóng
    const report = { result_summary: 'Thành công', customer_summary: 'Cảm ơn quý khách', cost_note: 'Trong dự toán' }
    expectStatus(await call('events', `/events/${ctx.event}/report`, { method: 'PUT', token: em, body: report }), 200, 'lưu báo cáo')
    const submit = () => call('events', `/events/${ctx.event}/report/submit`, { method: 'POST', token: em, body: { acknowledge_warnings: true } })
    expectStatus(await submit(), 422, 'gửi duyệt khi chưa qua giờ kết thúc')
    const past = (h) => new Date(Date.now() - h * 3600_000).toISOString()
    expectStatus(await call('events', `/events/${ctx.event}`, { method: 'PATCH', token: em, body: { start_time: past(5), end_time: past(1) } }), 200, 'dời thời gian tổ chức về quá khứ')
    expectStatus(await submit(), 200, 'gửi duyệt')
    const r = await call('events', `/events/${ctx.event}/report/review`, { method: 'POST', token: manager, body: { decision: 'approve' } })
    expectStatus(r, 200); expect(r.body.report.status === 'approved' && r.body.frozen, 'chưa hoàn tất')
  })

  // ============ Giới hạn tần suất (chạy cuối vì khóa IP trong 1 phút) ============
  console.log('\n4. Giới hạn tần suất')
  await test('Auth', `Rate limit đăng nhập: vượt ${LOGIN_LIMIT} lần/phút → 429 + Retry-After`, async () => {
    let limited = null
    for (let i = 0; i < LOGIN_LIMIT + 5 && !limited; i++) {
      const r = await call('auth', '/auth/login', { method: 'POST', body: { email: `rate-${run}@evora.test`, password: 'whatever-123' } })
      if (r.status === 429) limited = r
    }
    expect(limited, 'không bị giới hạn'); expect(limited.headers.get('retry-after'), 'thiếu Retry-After')
  })

  // ============ Báo cáo ============
  const passed = results.filter((r) => r.ok).length
  console.log(`\nKết quả: ${passed}/${results.length} đạt`)
  const lines = [
    '# Báo cáo kiểm thử tích hợp API', '', `Thời điểm: ${new Date().toLocaleString('vi-VN')} · Kết quả: **${passed}/${results.length} đạt**`, '',
    '| Nhóm | Ca kiểm thử | Kết quả |', '|---|---|---|',
    ...results.map((r) => `| ${r.group} | ${r.name} | ${r.ok ? '✅ Đạt' : `❌ ${r.error.replace(/\|/g, '/')}`} |`),
  ]
  writeFileSync(join(root, 'TEST-REPORT.md'), `${lines.join('\n')}\n`, 'utf8')
  process.exit(passed === results.length ? 0 : 1)
}

main().catch((error) => { console.error('Lỗi chạy kiểm thử:', error.message); process.exit(2) })
