// Truy cập PostgreSQL cho script e2e tự dọn (đọc DATABASE_URL từ .env của từng service, không in mật khẩu).
// Dùng psql (PostgreSQL 17 cài ở D:\PostgreSQL\bin hoặc có trong PATH).
import { existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serviceEnvFile } from './guard.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const envOf = (f) => Object.fromEntries(readFileSync(join(root, f), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"(.*)"$/, '$1')]))
const PSQL = existsSync('D:/PostgreSQL/bin/psql.exe') ? 'D:/PostgreSQL/bin/psql.exe' : 'psql'
// T-704: DBS = DB mà backend đang dùng (test nếu bật start-backend -Test, ngược lại dev). DEV_DBS luôn là DB dev
// (run-all ở chế độ test đọc số bản ghi DB dev trước/sau – chứng minh e2e không ghi vào DB dev).
export const DBS = { identity: serviceEnvFile('Identity Service'), event: serviceEnvFile('Event Service'), file: serviceEnvFile('File Service'), notification: serviceEnvFile('Notification Service') }
export const DEV_DBS = { identity: 'Identity Service/.env', event: 'Event Service/.env', file: 'File Service/.env', notification: 'Notification Service/.env' }

/** Chạy SQL, trả về các dòng (cột cách nhau bằng tab). Lỗi SQL → ném lỗi (ON_ERROR_STOP). */
export function sql(db, query, dbs = DBS) {
  const url = new URL(envOf(dbs[db]).DATABASE_URL)
  const r = spawnSync(PSQL, ['-X', '-q', '-A', '-t', '-F', '\t', '-v', 'ON_ERROR_STOP=1', '-h', url.hostname, '-p', url.port || '5432', '-U', decodeURIComponent(url.username), '-d', decodeURIComponent(url.pathname.slice(1)), '-c', query], {
    encoding: 'utf8', env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password), PGCLIENTENCODING: 'UTF8' },
  })
  if (r.status !== 0) throw new Error(`psql ${db}: ${r.stderr.trim()}`)
  return r.stdout.split(/\r?\n/).filter(Boolean).map((l) => l.split('\t'))
}

/** Số bản ghi của MỌI bảng (schema public, trừ bảng migration) – để đối chiếu trước/sau */
export function counts(db, dbs = DBS) {
  const tables = sql(db, "select tablename from pg_tables where schemaname='public' and tablename <> '_sqlx_migrations' order by 1", dbs).map(([t]) => t)
  if (tables.length === 0) return {}
  const rows = sql(db, tables.map((t) => `select '${t}', count(*) from "${t}"`).join(' union all '), dbs)
  return Object.fromEntries(rows.map(([t, n]) => [t, Number(n)]))
}

/** Khác biệt giữa hai lần đếm: [{table, before, after}] */
export function diff(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((t) => (before[t] ?? 0) !== (after[t] ?? 0)).map((t) => ({ table: t, before: before[t] ?? 0, after: after[t] ?? 0 }))
}
