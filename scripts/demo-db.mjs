#!/usr/bin/env node
// T-702 – DB DEMO riêng cho buổi bảo vệ (PM chốt Q-T702-1..3, 21/11/2026). Không bao giờ đụng DB dev / test.
// Sinh .build/demo-env/<Service>/.env từ .env dev: đổi DATABASE_URL sang DB demo cố định, kho tệp .build/file-storage-demo,
// bỏ REDIS_URL, SMTP_HOST trống (không gửi mail thật), OTP ghi .build/dev-otp-demo.log, nới giới hạn đăng ký / đăng nhập
// CHỈ trong .env demo (Q-T702-2), admin bootstrap = admin@evora.test. Mật khẩu tài khoản demo: DEMO_PASSWORD trong
// .build/demo-env/demo.env (sinh ngẫu nhiên lần đầu, giữ nguyên qua các lần reset; .build/ không vào repo).
// start-backend.ps1 -Demo chạy 4 service với thư mục làm việc .build/demo-env/<Service> (cùng cổng ⇒ thay bản dev đang chạy).
// Về dev: chạy lại start-backend.ps1 KHÔNG cờ (có thể kèm -NoBuild).
//
// Dùng:
//   node scripts/demo-db.mjs prepare   – sinh .env demo + tạo DB demo nếu chưa có
//   node scripts/demo-db.mjs reset     – XÓA + tạo lại DB demo, xóa kho tệp demo (backend demo phải bật lại sau đó)
//   node scripts/demo-db.mjs status    – tên DB dev / demo + DB demo đã có dữ liệu chưa (không in mật khẩu)
// Chốt an toàn: chỉ tạo / DROP đúng 4 tên trong DEMO_DATABASES (và khác tên DB dev).
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
export const DEMO_ENV_DIR = join(root, '.build', 'demo-env')
export const DEMO_SECRET_FILE = join(DEMO_ENV_DIR, 'demo.env')
export const DEMO_R2_FILE = join(DEMO_ENV_DIR, 'r2.env')
export const DEMO_OTP_FILE = join(root, '.build', 'dev-otp-demo.log')
export const DEMO_ADMIN_EMAIL = 'admin@evora.test'
const SERVICES = ['Identity Service', 'Event Service', 'File Service', 'Notification Service']
const PSQL = existsSync('D:/PostgreSQL/bin/psql.exe') ? 'D:/PostgreSQL/bin/psql.exe' : 'psql'
const fwd = (p) => p.replaceAll('\\', '/')

const parse = (text) => text.split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])
const unquote = (v) => v.replace(/^"(.*)"$/, '$1').replace(/\\"/g, '"')
const dbName = (url) => decodeURIComponent(new URL(url).pathname.slice(1))
// Danh sách CỐ ĐỊNH – không suy ra theo hậu tố hay ký tự đại diện
export const DEMO_DATABASES = {
  'Identity Service': 'evora-demo-identity',
  'Event Service': 'evora-demo-event',
  'File Service': 'evora-demo-file',
  'Notification Service': 'evora-demo-notification',
}
// Bảng dùng để biết DB demo "đã có dữ liệu" (Q-T702-3)
const DATA_PROBES = {
  'Identity Service': 'select count(*) from users',
  'Event Service': 'select count(*) from event_requests',
}

const configured = () => SERVICES.filter((s) => existsSync(join(root, s, '.env')))

export function databases() {
  return Object.fromEntries(configured().map((s) => {
    const url = unquote(Object.fromEntries(parse(readFileSync(join(root, s, '.env'), 'utf8'))).DATABASE_URL ?? '')
    if (!url) throw new Error(`Thiếu DATABASE_URL trong ${s}/.env`)
    return [s, { dev: dbName(url), demo: DEMO_DATABASES[s], url }]
  }))
}

function psql(url, database, query, { allowFail = false } = {}) {
  const u = new URL(url)
  const r = spawnSync(PSQL, ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-h', u.hostname, '-p', u.port || '5432', '-U', decodeURIComponent(u.username), '-d', database, '-c', query], {
    encoding: 'utf8', env: { ...process.env, PGPASSWORD: decodeURIComponent(u.password), PGCLIENTENCODING: 'UTF8' },
  })
  if (r.status !== 0) {
    if (allowFail) return null
    throw new Error(`psql: ${r.stderr.trim()}`)
  }
  return r.stdout.trim()
}
const ident = (name) => `"${name.replaceAll('"', '""')}"`

function assertSafe(dev, demo) {
  if (!Object.values(DEMO_DATABASES).includes(demo) || demo === dev || !demo.includes('demo')) throw new Error(`Từ chối: "${demo}" không nằm trong danh sách DB demo cố định`)
}

/** Mật khẩu tài khoản demo – sinh một lần, giữ qua các lần reset */
export function demoPassword() {
  if (existsSync(DEMO_SECRET_FILE)) {
    const value = Object.fromEntries(parse(readFileSync(DEMO_SECRET_FILE, 'utf8'))).DEMO_PASSWORD
    if (value) return unquote(value)
  }
  mkdirSync(DEMO_ENV_DIR, { recursive: true })
  // Đủ mạnh cho chính sách mật khẩu của Identity: chữ hoa, chữ thường, số, ký tự đặc biệt
  const value = `Evora-${randomBytes(6).toString('base64url')}-${randomBytes(2).toString('hex')}9a`
  writeFileSync(DEMO_SECRET_FILE, `# Sinh tự động bởi scripts/demo-db.mjs (T-702) – mật khẩu mọi tài khoản demo, KHÔNG commit\nDEMO_PASSWORD=${value}\n`, { encoding: 'utf8', mode: 0o600 })
  return value
}

/** Kho tệp Cloudflare R2 cho bản demo: chỉ khi r2.env ghi USE_R2=yes; còn lại giữ kho trên máy. Dev / test không bao giờ dùng. */
function r2Settings() {
  if (!existsSync(DEMO_R2_FILE)) return null
  const env = Object.fromEntries(parse(readFileSync(DEMO_R2_FILE, 'utf8')).map(([k, v]) => [k.trim(), unquote(v.trim())]))
  if (env.USE_R2?.toLowerCase() !== 'yes') return null
  const missing = ['R2_ENDPOINT', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'].filter((k) => !env[k])
  if (missing.length) throw new Error(`r2.env còn thiếu: ${missing.join(', ')}`)
  let endpoint
  // Dashboard hiện địa chỉ kèm /tên-bucket: chỉ lấy phần máy chủ
  try { endpoint = new URL(env.R2_ENDPOINT).origin } catch { throw new Error('R2_ENDPOINT phải có dạng https://<ACCOUNT_ID>.r2.cloudflarestorage.com') }
  if (!endpoint.startsWith('https://')) throw new Error('R2_ENDPOINT phải bắt đầu bằng https://')
  return {
    STORAGE_DRIVER: 's3', S3_PROVIDER: 's3', S3_ENDPOINT: endpoint, S3_PUBLIC_ENDPOINT: endpoint, S3_BUCKET: env.R2_BUCKET,
    S3_REGION: 'auto', S3_ACCESS_KEY: env.R2_ACCESS_KEY_ID, S3_SECRET_KEY: env.R2_SECRET_ACCESS_KEY,
  }
}

function writeEnvFiles(dbs) {
  const r2 = r2Settings()
  for (const [service, { demo, url }] of Object.entries(dbs)) {
    const lines = parse(readFileSync(join(root, service, '.env'), 'utf8'))
    const out = []
    const seen = new Set()
    for (const [key, value] of lines) {
      seen.add(key)
      if (key === 'REDIS_URL') continue
      if (service === 'File Service' && r2 && key in r2) continue
      if (key === 'SMTP_HOST') { out.push('SMTP_HOST='); continue }
      if (key === 'DATABASE_URL') {
        const u = new URL(url)
        u.pathname = `/${encodeURIComponent(demo)}`
        out.push(`${key}=${u.toString()}`)
      } else if (key === 'FILE_STORAGE_ROOT') out.push(`${key}=${fwd(join(root, '.build', 'file-storage-demo'))}`)
      else if (key === 'FILE_STORAGE_ENV') out.push(`${key}=demo`)
      else if (key === 'OTP_DEV_FILE') out.push(`${key}=${fwd(DEMO_OTP_FILE)}`)
      else if (key === 'BOOTSTRAP_ADMIN_EMAILS') out.push(`${key}=${DEMO_ADMIN_EMAIL}`)
      else if (key.startsWith('RATE_LIMIT_REGISTER') || key.startsWith('RATE_LIMIT_LOGIN') || key.startsWith('RATE_LIMIT_VERIFY')) continue
      else out.push(`${key}=${value}`)
    }
    if (service === 'Identity Service') {
      // Q-T702-2: chỉ nới trong .env demo – seed tạo ~25 khách + đăng nhập nhiều vai
      out.push('RATE_LIMIT_REGISTER_PER_10_MINUTES=200', 'RATE_LIMIT_LOGIN_PER_MINUTE=120', 'RATE_LIMIT_VERIFY_PER_10_MINUTES=400')
      if (!seen.has('OTP_DEV_FILE')) out.push(`OTP_DEV_FILE=${fwd(DEMO_OTP_FILE)}`)
      if (!seen.has('BOOTSTRAP_ADMIN_EMAILS')) out.push(`BOOTSTRAP_ADMIN_EMAILS=${DEMO_ADMIN_EMAIL}`)
    }
    if (service === 'File Service' && r2) out.push(...Object.entries(r2).map(([k, v]) => `${k}=${v}`))
    const dir = join(DEMO_ENV_DIR, service)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, '.env'), `# Sinh tự động bởi scripts/demo-db.mjs (T-702) – DB DEMO, KHÔNG commit\n${out.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 })
  }
}

/** Số bản ghi chính trong DB demo (null = DB / bảng chưa có) – để seed từ chối chạy khi đã có dữ liệu */
export function demoDataCounts() {
  const dbs = databases()
  return Object.fromEntries(Object.entries(DATA_PROBES).filter(([s]) => dbs[s]).map(([s, q]) => {
    const exists = psql(dbs[s].url, 'postgres', `select 1 from pg_database where datname = '${dbs[s].demo}'`) === '1'
    const n = exists ? psql(dbs[s].url, dbs[s].demo, q, { allowFail: true }) : null
    return [s, n === null ? null : Number(n)]
  }))
}

/** keepAccounts: giữ DB Identity (tài khoản, mật khẩu), chỉ làm mới Event / File / Notification */
export function prepare({ reset: resetAll = false, keepAccounts = false, quiet = false } = {}) {
  const dbs = databases()
  for (const [service, { dev, demo, url }] of Object.entries(dbs)) {
    assertSafe(dev, demo)
    const reset = resetAll && !(keepAccounts && service === 'Identity Service')
    const exists = psql(url, 'postgres', `select 1 from pg_database where datname = '${demo.replaceAll("'", "''")}'`) === '1'
    if (exists && reset) {
      psql(url, 'postgres', `drop database ${ident(demo)} with (force)`)
      if (!quiet) console.log(`  Đã xóa DB ${demo}`)
    }
    if (!exists || reset) {
      psql(url, 'postgres', `create database ${ident(demo)}`)
      if (!quiet) console.log(`  Đã tạo DB ${demo} (${service}) – migration chạy khi service khởi động`)
    } else if (!quiet) console.log(`  DB ${demo} đã có (${service})`)
  }
  if (resetAll) {
    rmSync(join(root, '.build', 'file-storage-demo'), { recursive: true, force: true })
    if (!keepAccounts) rmSync(DEMO_OTP_FILE, { force: true })
  }
  demoPassword()
  writeEnvFiles(dbs)
  if (!quiet) console.log(`✓ .env demo: ${fwd(DEMO_ENV_DIR)}/<Service>/.env · mật khẩu tài khoản demo: ${fwd(DEMO_SECRET_FILE)} (DEMO_PASSWORD)`)
  return dbs
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2] ?? 'prepare'
  try {
    if (cmd === 'prepare') prepare()
    else if (cmd === 'reset') { prepare({ reset: true }); console.log('Bật lại backend demo: powershell -ExecutionPolicy Bypass -File scripts\\start-backend.ps1 -Demo -NoBuild') }
    else if (cmd === 'status') {
      const counts = demoDataCounts()
      console.table(Object.fromEntries(Object.entries(databases()).map(([s, d]) => [s, { dev: d.dev, demo: d.demo, 'bản ghi demo': counts[s] ?? '-' }])))
    } else { console.error('Dùng: node scripts/demo-db.mjs prepare|reset|status'); process.exit(2) }
  } catch (error) { console.error(`✗ ${error.message}`); process.exit(1) }
}
