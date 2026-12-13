#!/usr/bin/env node
// T-310 – chuyển thông báo cũ từ DB Event (notifications, notification_reads) sang DB Notification Service.
// - GIỮ NGUYÊN id ⇒ trạng thái đã đọc khớp; mỗi thông báo có processed_events riêng (legacy.import, event_id = id
//   thông báo) làm source_event_id – giữ ràng buộc UNIQUE của ERD; category suy từ link.
// - Idempotent: chạy lại không tạo trùng (ON CONFLICT DO NOTHING).
// - Sao lưu trước khi ghi: pg_dump DB Notification → .build/backup/<db>-<ngày>-pre-migrate-notifications.dump.
// - KHÔNG xóa / sửa bảng cũ trong Event (giữ tới T-707, PM duyệt xóa).
// Yêu cầu: Notification Service đã chạy ít nhất 1 lần (đã tạo bảng). Dùng:
//   node scripts/migrate-notifications.mjs --dry   – chỉ đếm, không ghi
//   node scripts/migrate-notifications.mjs         – sao lưu + chép
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const bin = (name) => (existsSync(`D:/PostgreSQL/bin/${name}.exe`) ? `D:/PostgreSQL/bin/${name}.exe` : name)
const dbUrl = (service) => {
  const line = readFileSync(join(root, service, '.env'), 'utf8').split(/\r?\n/).find((l) => l.startsWith('DATABASE_URL='))
  if (!line) throw new Error(`Thiếu DATABASE_URL trong ${service}/.env`)
  return new URL(line.slice(13).replace(/^"(.*)"$/, '$1'))
}
const conn = (u) => ({
  args: ['-h', u.hostname, '-p', u.port || '5432', '-U', decodeURIComponent(u.username), '-d', decodeURIComponent(u.pathname.slice(1))],
  env: { ...process.env, PGPASSWORD: decodeURIComponent(u.password), PGCLIENTENCODING: 'UTF8' },
})
/** Chạy SQL qua stdin (tránh giới hạn độ dài dòng lệnh Windows), trả stdout đã trim */
function psql(u, query) {
  const c = conn(u)
  const r = spawnSync(bin('psql'), ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', ...c.args, '-f', '-'], { input: query, encoding: 'utf8', env: c.env, maxBuffer: 256 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`psql ${decodeURIComponent(u.pathname.slice(1))}: ${r.stderr.trim()}`)
  return r.stdout.trim()
}

const dry = process.argv.includes('--dry')
const event = dbUrl('Event Service'), notification = dbUrl('Notification Service')
const count = (u, table) => Number(psql(u, `select count(*) from ${table}`))

const tables = psql(notification, "select count(*) from pg_tables where schemaname='public' and tablename in ('notifications','notification_reads','processed_events')")
if (tables !== '3') throw new Error('DB Notification chưa có bảng – bật Notification Service một lần trước (migration tự chạy)')

const before = { event: count(event, 'notifications'), eventReads: count(event, 'notification_reads'), notification: count(notification, 'notifications'), notificationReads: count(notification, 'notification_reads') }
console.log('Trước:', before)
if (dry) process.exit(0)

// Sao lưu DB đích trước khi ghi
const backupDir = join(root, '.build', 'backup')
mkdirSync(backupDir, { recursive: true })
const day = new Date().toISOString().slice(0, 10).replaceAll('-', '')
const target = join(backupDir, `${decodeURIComponent(notification.pathname.slice(1))}-${day}-pre-migrate-notifications.dump`)
const c = conn(notification)
const dump = spawnSync(bin('pg_dump'), ['-Fc', ...c.args, '-f', target], { env: c.env, encoding: 'utf8' })
if (dump.status !== 0) throw new Error(`pg_dump lỗi – không chép dữ liệu: ${dump.stderr.trim()}`)
console.log(`Đã sao lưu: ${target}`)

const notes = psql(event, "select coalesce(json_agg(n), '[]') from (select id, recipient_id, recipient_permission, title, body, link, created_at from notifications) n")
const reads = psql(event, "select coalesce(json_agg(r), '[]') from (select notification_id, user_id, read_at from notification_reads) r")
const tag = '$evora_migrate$'
if (notes.includes(tag) || reads.includes(tag)) throw new Error('Dữ liệu chứa chuỗi phân cách – dừng')
const result = psql(notification, `
BEGIN;
-- Mỗi thông báo cũ có một "sự kiện nguồn" riêng (event_id = id thông báo, legacy.import): giữ được ràng buộc ERD
-- UNIQUE NULLS NOT DISTINCT (source_event_id, recipient_id, recipient_permission) – nếu để NULL thì mọi thông báo cũ
-- gửi cùng một quyền bị coi là trùng nhau.
INSERT INTO processed_events (event_id, event_type, source, processed_at)
SELECT x.id, 'legacy.import', 'event-legacy', x.created_at
FROM json_to_recordset(${tag}${notes}${tag}::json) AS x(id uuid, created_at timestamptz)
ON CONFLICT (event_id) DO NOTHING;
WITH ins AS (
  INSERT INTO notifications (id, source_event_id, recipient_id, recipient_permission, category, title, body, link, created_at)
  SELECT x.id, x.id, x.recipient_id, x.recipient_permission,
         CASE WHEN x.link ~ '(/quotations/|/bao-gia)' THEN 'quotation'
              WHEN x.link ~ '(/events/|/su-kien)' THEN 'event'
              WHEN x.link ~ '(/requests|/yeu-cau)' THEN 'request'
              WHEN x.link ~ 'my-tasks|/tasks' THEN 'task'
              ELSE 'system' END,
         x.title, x.body, x.link, x.created_at
  FROM json_to_recordset(${tag}${notes}${tag}::json)
       AS x(id uuid, recipient_id uuid, recipient_permission varchar, title varchar, body text, link varchar, created_at timestamptz)
  ON CONFLICT (id) DO NOTHING RETURNING 1)
SELECT 'notifications=' || count(*) FROM ins;
WITH ins AS (
  INSERT INTO notification_reads (notification_id, user_id, read_at)
  SELECT r.notification_id, r.user_id, r.read_at
  FROM json_to_recordset(${tag}${reads}${tag}::json) AS r(notification_id uuid, user_id uuid, read_at timestamptz)
  WHERE EXISTS (SELECT 1 FROM notifications n WHERE n.id = r.notification_id)
  ON CONFLICT DO NOTHING RETURNING 1)
SELECT 'notification_reads=' || count(*) FROM ins;
COMMIT;`)
console.log('Đã chép thêm:', result.split(/\r?\n/).join(', '))
const after = { notification: count(notification, 'notifications'), notificationReads: count(notification, 'notification_reads') }
console.log('Sau:', after, '| Event (không đổi):', { notifications: count(event, 'notifications'), reads: count(event, 'notification_reads') })
if (after.notification < before.event) console.warn('⚠ DB Notification có ít thông báo hơn DB Event – kiểm tra lại')
