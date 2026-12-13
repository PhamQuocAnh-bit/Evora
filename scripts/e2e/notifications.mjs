// T-310 Notification Service – kiểm thử e2e: outbox (Event) → POST /internal/events → thông báo / email_logs.
// Dùng: node scripts/e2e/notifications.mjs  (cần Identity 8081 + Event 8083 + Notification 8085 đang chạy, SMTP off)
// TỰ DỌN: đếm mọi bảng các DB trước khi chạy; finally xóa mọi thứ script tạo (user @evora.test, phiên đăng nhập của lần
// chạy, hồ sơ + lịch sử, outbox_events, thông báo / email_logs / processed_events) rồi đối chiếu số bản ghi.
// Phủ: yêu cầu mới → CSKH (theo quyền request.process) nhận thông báo + email_logs; khách không thấy; hủy yêu cầu → khách
//      nhận thông báo cùng giao dịch; gửi lại cùng event_id → 1 thông báo; khóa nội bộ sai/thiếu → 403; payload sai → 422;
//      chỉ đọc/đánh dấu thông báo của mình; unread-count; không token → 401.
// Ca "tắt Notification → nghiệp vụ vẫn 2xx, bật lại giao đủ" cần tắt/bật service: Tester hẹn Dev (xem T-310 Test log).
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { counts, diff, sql } from './lib-db.mjs'
import { backendModeNotice, serviceEnvFile } from './guard.mjs'
import { NS, nfy, settleOutbox } from './notify.mjs'
backendModeNotice()

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const env = (f) => Object.fromEntries(readFileSync(join(root, f), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"(.*)"$/, '$1')]))
const PASSWORD = env('Front-end/.env.local').VITE_DEV_SEED_PASSWORD
const otpFile = env(serviceEnvFile('Identity Service')).OTP_DEV_FILE
const KEY = env(serviceEnvFile('Notification Service')).INTERNAL_SERVICE_KEY
const devOtp = (email) => readFileSync(otpFile, 'utf8').split(/\r?\n/).reverse().find((l) => l.split('\t')[2] === email.toLowerCase())?.split('\t')[3]
const ID = 'http://127.0.0.1:8081', EV = 'http://127.0.0.1:8083'

const call = async (url, method = 'GET', body, token, headers = {}) => {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined })
  const t = await r.text(); let d = null; try { d = t ? JSON.parse(t) : null } catch { d = t }; return { status: r.status, data: d }
}
const results = []
const check = (name, actual, expected) => { const ok = String(actual) === String(expected); results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${actual}${ok ? '' : ` (mong đợi ${expected})`}`) }
const login = async (e, p = PASSWORD) => (await call(`${ID}/auth/login`, 'POST', { email: e, password: p })).data.access_token
const sub = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub
const internal = (body, key = KEY) => call(`${NS}/internal/events`, 'POST', body, null, key === null ? {} : { 'x-internal-service-key': key })
const uuids = (list) => list.filter(Boolean).map((id) => `'${id}'`).join(',') || 'NULL'

const DB_LIST = ['identity', 'event', 'notification']
const before = Object.fromEntries(DB_LIST.map((db) => [db, counts(db)]))
const startedAt = sql('identity', 'select now()')[0][0]
const created = { users: [], emails: [], requests: [], injected: [] }
console.log(`Mốc: users=${before.identity.users}, hồ sơ=${before.event.event_requests}, outbox=${before.event.outbox_events ?? 0}, thông báo=${before.notification.notifications}`)
let failedEarly = null
try {
  check('Notification Service chạy', (await call(`${NS}/health`)).status, 200)
  const cskh = await login('ha.tran@evora.vn')

  // Khách mới đăng ký (@evora.test) gửi yêu cầu
  const cemail = `nt-${Date.now().toString(36)}@evora.test`
  created.emails.push(cemail)
  await call(`${ID}/auth/register`, 'POST', { email: cemail, password: 'Khach-tam-123', full_name: 'Khách thông báo', phone: '0912000777' })
  await call(`${ID}/auth/verify-registration`, 'POST', { email: cemail, otp: devOtp(cemail) })
  const customer = await login(cemail, 'Khach-tam-123')
  created.users.push(sub(customer))

  const day = (d) => new Date(Date.now() + d * 864e5).toISOString()
  const req = await call(`${EV}/requests`, 'POST', { requester_name: 'Khách thông báo', requester_email: cemail, requester_phone: '0912000777', event_type: 'Tiệc T310', expected_start_time: day(30), guest_count: 50, expected_budget: 40_000_000 }, customer)
  check('Gửi yêu cầu (nghiệp vụ 2xx)', req.status, 201)
  const id = req.data?.id
  created.requests.push(id)

  // Outbox ghi CÙNG giao dịch tạo hồ sơ
  const [outRow] = sql('event', `select id, status from outbox_events where aggregate_id = '${id}' and event_type = 'request.created'`)
  check('Outbox có sự kiện request.created', Boolean(outRow), true)
  check('Outbox gửi xong (thăm dò ≤ 10 s)', await settleOutbox(), true)
  check('Outbox đánh dấu sent', sql('event', `select status from outbox_events where id = '${outRow?.[0]}'`)[0]?.[0], 'sent')
  check('processed_events ghi nhận sự kiện', sql('notification', `select count(*) from processed_events where event_id = '${outRow?.[0]}'`)[0][0], 1)
  const emails = Number(sql('notification', `select count(*) from email_logs where source_event_id = '${outRow?.[0]}'`)[0][0])
  check('email_logs cho CSKH/Sales (không gửi mail thật)', emails > 0, true)

  const forCskh = (await nfy(call, `${NS}/notifications`, 'GET', null, cskh)).data
  const note = forCskh?.find((n) => n.link === `/app/requests/${id}`)
  check('CSKH (quyền request.process) nhận thông báo yêu cầu mới', note?.title, 'Yêu cầu tổ chức sự kiện mới')
  check('JSON giữ hợp đồng cũ (id,title,body,link,read,created_at)', ['id', 'title', 'body', 'link', 'read', 'created_at'].every((k) => k in (note ?? {})), true)
  check('Nhóm thông báo = request', note?.category, 'request')
  check('Khách không thấy thông báo gửi theo quyền CSKH', (await nfy(call, `${NS}/notifications`, 'GET', null, customer)).data?.some((n) => n.id === note?.id), false)

  // Hủy yêu cầu (CSKH tiếp nhận rồi đóng kèm lý do) → khách nhận thông báo
  await call(`${EV}/requests/${id}/receive`, 'POST', {}, cskh)
  const closed = await call(`${EV}/requests/${id}/status`, 'PUT', { status: 'closed', note: 'Khách đổi kế hoạch (T-310)' }, cskh)
  check('Đóng yêu cầu (nghiệp vụ 2xx)', closed.status, 200)
  const mine = (await nfy(call, `${NS}/notifications`, 'GET', null, customer)).data
  const cancelled = mine?.find((n) => n.title === 'Yêu cầu tổ chức sự kiện đã bị hủy')
  check('Khách nhận thông báo hủy kèm lý do', cancelled?.body?.includes('Khách đổi kế hoạch'), true)
  check('unread-count của khách ≥ 1', (await call(`${NS}/notifications/unread-count`, 'GET', null, customer)).data?.unread >= 1, true)

  // Chống trùng: gửi lại đúng sự kiện outbox (cùng id) → không tạo thêm
  const [[payload, aggregate]] = sql('event', `select payload::text, aggregate_id from outbox_events where id = '${outRow?.[0]}'`)
  const replay = await internal({ id: outRow?.[0], event_type: 'request.created', aggregate_type: 'event_request', aggregate_id: aggregate, payload: JSON.parse(payload) })
  check('Gửi lại cùng event_id → 200 (đã xử lý)', replay.status, 200)
  check('Gửi lại không tạo thêm thông báo', sql('notification', `select count(*) from notifications where source_event_id = '${outRow?.[0]}'`)[0][0], 1)

  // Khóa nội bộ + kiểm tra dữ liệu
  const probe = { id: randomUUID(), event_type: 'system.test', aggregate_type: 'system', aggregate_id: randomUUID(), payload: { notifications: [{ recipient_id: sub(customer), title: 'Thử T-310' }] } }
  check('Thiếu khóa nội bộ → 403', (await internal(probe, null)).status, 403)
  check('Sai khóa nội bộ → 403', (await internal(probe, 'x'.repeat(48))).status, 403)
  check('Sự kiện không có người nhận → 422', (await internal({ ...probe, payload: { notifications: [{ title: 'x' }] } })).status, 422)
  check('Liên kết ngoài hệ thống → 422', (await internal({ ...probe, payload: { notifications: [{ recipient_id: sub(customer), title: 'x', link: 'https://evil.example' }] } })).status, 422)
  check('Tiêu đề email có xuống dòng → 422', (await internal({ ...probe, payload: { emails: [{ to: cemail, subject: 'a\r\nBcc: x@y.z', body: 'b' }] } })).status, 422)
  created.injected.push(probe.id)
  check('Sự kiện hợp lệ → 201', (await internal(probe)).status, 201)
  check('Sự kiện hợp lệ lần 2 → 200', (await internal(probe)).status, 200)

  // Phân quyền đọc / đánh dấu
  check('Không token → 401', (await call(`${NS}/notifications`)).status, 401)
  const cskhUnread = (await call(`${NS}/notifications/unread-count`, 'GET', null, cskh)).data?.unread
  check('Khách đánh dấu thông báo của CSKH → 204 (bỏ qua im lặng)', (await call(`${NS}/notifications/read`, 'POST', { ids: [note?.id] }, customer)).status, 204)
  check('…thông báo của CSKH vẫn chưa đọc', (await call(`${NS}/notifications/unread-count`, 'GET', null, cskh)).data?.unread, cskhUnread)
  check('Khách đánh dấu tất cả của mình → 204', (await call(`${NS}/notifications/read`, 'POST', { ids: [] }, customer)).status, 204)
  check('unread-count của khách = 0', (await call(`${NS}/notifications/unread-count`, 'GET', null, customer)).data?.unread, 0)
  check('Event không còn phục vụ /notifications', [404, 405].includes((await call(`${EV}/notifications`, 'GET', null, customer)).status), true)
} catch (error) {
  failedEarly = error
  console.log(`LỖI giữa chừng: ${error.message}`)
} finally {
  await cleanup()
}

async function cleanup() {
  console.log('\n---- Dọn dữ liệu đã tạo ----')
  await settleOutbox()
  const users = uuids(created.users)
  const emails = created.emails.map((e) => `'${e}'`).join(',') || 'NULL'
  const userMatch = created.users.filter(Boolean).map((u) => `position('${u}' in payload::text) > 0`).join(' or ') || 'false'
  const outboxIds = sql('event', `select id from outbox_events where aggregate_id in (${uuids(created.requests)}) or ${userMatch}`).map(([x]) => x)
  const events = uuids([...outboxIds, ...created.injected])
  sql('notification', `delete from notifications where source_event_id in (${events}) or recipient_id in (${users})`)
  sql('notification', `delete from email_logs where source_event_id in (${events})`)
  sql('notification', `delete from processed_events where event_id in (${events})`)
  sql('event', `delete from outbox_events where id in (${uuids(outboxIds)})`)
  sql('event', `delete from status_histories where entity_id in (${uuids(created.requests)}) or actor_id in (${users})`)
  sql('event', `delete from event_requests where id in (${uuids(created.requests)})`)
  const ours = `(user_agent is null or user_agent ilike 'node%' or user_agent ilike 'undici%')`
  sql('identity', `delete from refresh_tokens where created_at >= '${startedAt}' and ${ours}`)
  sql('identity', `delete from login_attempts where (attempted_at >= '${startedAt}' and ${ours}) or user_id in (${users}) or email in (${emails})`)
  sql('identity', `delete from pending_registrations where email in (${emails})`)
  sql('identity', `delete from account_audit_logs where target_id in (select id from users where id in (${users}) or email in (${emails}))`)
  sql('identity', `delete from users where id in (${users}) or email in (${emails})`)
  let clean = true
  for (const db of DB_LIST) {
    const changed = diff(before[db], counts(db))
    for (const d of changed) console.log(`  ✗ ${db}.${d.table}: trước ${d.before}, sau ${d.after}`)
    if (changed.length) clean = false
  }
  const total = (c) => Object.values(c).reduce((a, b) => a + b, 0)
  for (const db of DB_LIST) console.log(`  ${db}: trước ${total(before[db])} bản ghi, sau ${total(counts(db))} bản ghi`)
  console.log(clean ? '✓ Số bản ghi mọi bảng bằng trước khi chạy' : '✗ Còn sót dữ liệu – xem dòng ✗ ở trên')
  results.push(clean)
  const pass = results.filter(Boolean).length
  console.log(`\n${pass}/${results.length} ca đạt`)
  process.exit(failedEarly || pass !== results.length ? 1 : 0)
}
