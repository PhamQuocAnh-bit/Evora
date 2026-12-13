#!/usr/bin/env node
// T-704 – DB test riêng cho kiểm thử tự động (không làm bẩn DB dev).
// Sinh .build/test-env/<Service>/.env từ .env dev: chỉ đổi DATABASE_URL sang "<tên DB dev>-test", kho tệp sang
// .build/file-storage-test, bỏ REDIS_URL (Event dùng bộ nhớ – không chung khóa giữ hồ sơ với dev), SMTP_HOST trống
// (không gửi mail thật). Secret giữ nguyên.
// start-backend.ps1 -Test chạy service với thư mục làm việc là .build/test-env/<Service> nên dotenvy đọc .env test;
// migration nhúng trong exe nên tự chạy trên DB test khi khởi động.
//
// Dùng:
//   node scripts/test-db.mjs prepare   – sinh .env test + tạo DB test nếu chưa có (start-backend.ps1 -Test tự gọi)
//   node scripts/test-db.mjs reset     – XÓA + tạo lại DB test, xóa kho tệp test (backend test phải bật lại sau đó)
//   node scripts/test-db.mjs status    – in tên DB dev/test (không in mật khẩu)
// Chốt an toàn: chỉ DROP đúng 3 tên trong TEST_DATABASES (và khác tên DB dev).
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
export const TEST_ENV_DIR = join(root, '.build', 'test-env')
export const SERVICES = ['Identity Service', 'Event Service', 'File Service', 'Notification Service']
const PSQL = existsSync('D:/PostgreSQL/bin/psql.exe') ? 'D:/PostgreSQL/bin/psql.exe' : 'psql'
const fwd = (p) => p.replaceAll('\\', '/')

const parse = (text) => text.split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])
const unquote = (v) => v.replace(/^"(.*)"$/, '$1').replace(/\\"/g, '"')
const dbName = (url) => decodeURIComponent(new URL(url).pathname.slice(1))
// Danh sách CỐ ĐỊNH (PM 07/11): chỉ 3 DB này được tạo/xóa – không suy ra theo hậu tố hay ký tự đại diện.
export const TEST_DATABASES = {
  'Identity Service': 'event-user-service-test',
  'Event Service': 'event-service-test',
  'File Service': 'event-file-service-test',
  'Notification Service': 'event-notification-service-test',
}

/** Các service đã cấu hình (.env dev tồn tại) */
export const configured = () => SERVICES.filter((s) => existsSync(join(root, s, '.env')))

/** Tên DB dev / test của từng service */
export function databases() {
  return Object.fromEntries(configured().map((s) => {
    const url = unquote(Object.fromEntries(parse(readFileSync(join(root, s, '.env'), 'utf8'))).DATABASE_URL ?? '')
    if (!url) throw new Error(`Thiếu DATABASE_URL trong ${s}/.env`)
    return [s, { dev: dbName(url), test: TEST_DATABASES[s], url }]
  }))
}

function psql(url, database, query) {
  const u = new URL(url)
  const r = spawnSync(PSQL, ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-h', u.hostname, '-p', u.port || '5432', '-U', decodeURIComponent(u.username), '-d', database, '-c', query], {
    encoding: 'utf8', env: { ...process.env, PGPASSWORD: decodeURIComponent(u.password), PGCLIENTENCODING: 'UTF8' },
  })
  if (r.status !== 0) throw new Error(`psql: ${r.stderr.trim()}`)
  return r.stdout.trim()
}
const ident = (name) => `"${name.replaceAll('"', '""')}"`

function writeEnvFiles(dbs) {
  for (const [service, { test, url }] of Object.entries(dbs)) {
    const lines = parse(readFileSync(join(root, service, '.env'), 'utf8'))
    const out = []
    for (const [key, value] of lines) {
      if (key === 'REDIS_URL') continue
      // Kiểm thử không bao giờ gửi mail thật: SMTP_HOST trống ⇒ Identity tắt gửi mail, OTP chỉ ghi OTP_DEV_FILE
      if (key === 'SMTP_HOST') { out.push('SMTP_HOST='); continue }
      if (key === 'DATABASE_URL') {
        const u = new URL(url)
        u.pathname = `/${encodeURIComponent(test)}`
        out.push(`${key}=${u.toString()}`)
      } else if (key === 'FILE_STORAGE_ROOT') out.push(`${key}=${fwd(join(root, '.build', 'file-storage-test'))}`)
      else if (key === 'FILE_STORAGE_ENV') out.push(`${key}=test`)
      else out.push(`${key}=${value}`)
    }
    const dir = join(TEST_ENV_DIR, service)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, '.env'), `# Sinh tự động bởi scripts/test-db.mjs (T-704) – DB TEST, KHÔNG commit\n${out.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 })
  }
}

function assertSafe(dev, test) {
  if (!Object.values(TEST_DATABASES).includes(test) || test === dev) throw new Error(`Từ chối: "${test}" không nằm trong danh sách DB test cố định`)
}

export function prepare({ reset = false, quiet = false } = {}) {
  const dbs = databases()
  for (const [service, { dev, test, url }] of Object.entries(dbs)) {
    assertSafe(dev, test)
    const exists = psql(url, 'postgres', `select 1 from pg_database where datname = '${test.replaceAll("'", "''")}'`) === '1'
    if (exists && reset) {
      psql(url, 'postgres', `drop database ${ident(test)} with (force)`)
      if (!quiet) console.log(`  Đã xóa DB ${test}`)
    }
    if (!exists || reset) {
      psql(url, 'postgres', `create database ${ident(test)}`)
      if (!quiet) console.log(`  Đã tạo DB ${test} (${service}) – migration chạy khi service khởi động`)
    } else if (!quiet) console.log(`  DB ${test} đã có (${service})`)
  }
  if (reset) rmSync(join(root, '.build', 'file-storage-test'), { recursive: true, force: true })
  writeEnvFiles(dbs)
  if (!quiet) console.log(`✓ .env test: ${fwd(TEST_ENV_DIR)}/<Service>/.env`)
  return dbs
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2] ?? 'prepare'
  try {
    if (cmd === 'prepare') prepare()
    else if (cmd === 'reset') { prepare({ reset: true }); console.log('Bật lại backend test: powershell -ExecutionPolicy Bypass -File scripts\\start-backend.ps1 -Test') }
    else if (cmd === 'status') console.table(Object.fromEntries(Object.entries(databases()).map(([s, d]) => [s, { dev: d.dev, test: d.test }])))
    else { console.error('Dùng: node scripts/test-db.mjs prepare|reset|status'); process.exit(2) }
  } catch (error) { console.error(`✗ ${error.message}`); process.exit(1) }
}
