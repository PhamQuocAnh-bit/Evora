// Chạy toàn bộ bộ kiểm hồi quy lần lượt và in bảng tổng kết.
// Thứ tự: seed-dev → phase1 → phase2 → phase3 → (chờ 65s) → api-test → staffing → related → operations → reports → (File) tasks-progress, files, costs, payments → (Notification) notifications → closure → directory (cuối); mỗi bộ sau api-test chờ 65s
// → (chờ 65s) → files. Chờ trước api-test, staffing, related, files để tránh 429 (giới hạn 300 request/phút/IP + ca api-test cố tình vượt giới hạn đăng nhập).
// Dùng: node scripts/e2e/run-all.mjs   (cần Identity 8081 + Event 8083; File 8084 đang chạy thì thêm bộ files; SMTP off)
// T-704 (quyết định chủ đồ án 07/11): chạy trên DB dev (chỉ cảnh báo, dọn một lần ở T-707) hoặc DB test nếu backend bật
// bằng start-backend.ps1 -Test (tùy chọn). Ở chế độ test: đối chiếu số bản ghi DB dev trước/sau – khác nhau là LỖI.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { backendMode, backendModeNotice } from './guard.mjs'
import { counts, diff, DEV_DBS } from './lib-db.mjs'

backendModeNotice()
const testMode = backendMode() === 'test'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '../..')
// [nhãn, đường dẫn tương đối gốc, số ca mong đợi (để tham chiếu), chờ trước khi chạy (ms)]
const SUITES = [
  ['phase1 (GĐ1 UC-01..04)', 'scripts/e2e/phase1.mjs', 29, 0],
  ['phase2 (GĐ2 UC-05..07 + T-004)', 'scripts/e2e/phase2.mjs', 50, 0],
  ['phase3 (GĐ3 UC-08 + UC-09 + Team, tiền nhiệm)', 'scripts/e2e/phase3.mjs', 73, 0],
  ['api-test (tích hợp Identity+Event)', 'scripts/api-test.mjs', 50, 65_000],
  ['staffing (phân công trong kế hoạch)', 'scripts/e2e/staffing.mjs', 33, 65_000],
  ['packages (gói sự kiện cố định)', 'scripts/e2e/packages.mjs', 57, 65_000],
  ['dossier-scope (loại hình yêu cầu + chi tiết)', 'scripts/e2e/dossier-scope.mjs', 26, 65_000],
  ['admin-apis (danh mục, khách hàng, nhật ký)', 'scripts/e2e/admin-apis.mjs', 34, 65_000],
  ['related (T-705 phạm vi dữ liệu gom)', 'scripts/e2e/related.mjs', 58, 65_000],
  ['operations (GĐ6 T-800 + T-308/T-403)', 'scripts/e2e/operations.mjs', 106, 65_000],
  ['reports (T-701 báo cáo tổng quan)', 'scripts/e2e/reports.mjs', 46, 65_000],
  ['lifecycle (danh sách Sự kiện theo giai đoạn + lịch sử từng sự kiện)', 'scripts/e2e/lifecycle.mjs', 42, 0],
]
// files.mjs (T-300, tự dọn) khi File Service 8084 đang chạy
const fileUp = await fetch('http://127.0.0.1:8084/health').then((r) => r.ok, () => false)
if (fileUp) SUITES.push(['tasks-progress (UC-11/12 T-304/T-305)', 'scripts/e2e/tasks-progress.mjs', 163, 65_000], ['files (T-300 File Service)', 'scripts/e2e/files.mjs', 31, 65_000], ['costs (T-401 UC-13 dự toán & chi phí)', 'scripts/e2e/costs.mjs', 51, 65_000], ['payments (T-402 UC-14 thanh toán)', 'scripts/e2e/payments.mjs', 60, 65_000])
else console.log('ℹ File Service 8084 không chạy – bỏ qua bộ files')
// notifications.mjs (T-310, tự dọn) khi Notification Service 8085 đang chạy
const notificationUp = await fetch('http://127.0.0.1:8085/health').then((r) => r.ok, () => false)
if (notificationUp) SUITES.push(['notifications (T-310 Notification + outbox)', 'scripts/e2e/notifications.mjs', 30, 65_000])
else console.log('ℹ Notification Service 8085 không chạy – bỏ qua bộ notifications')
// closure.mjs (T-501) cần File (minh chứng hoàn thành việc) + Notification (kiểm người nhận thông báo)
if (fileUp && notificationUp) SUITES.push(['closure (T-501 UC-16..18)', 'scripts/e2e/closure.mjs', 46, 65_000])
if (fileUp && notificationUp) SUITES.push(['task-comments (khách góp ý công việc)', 'scripts/e2e/task-comments.mjs', 47, 65_000])
// directory chạy CUỐI: bộ này đăng ký bù tới 55 khách, làm cạn giới hạn register (60 lần/10 phút) của các bộ sau (21/11 PM)
SUITES.push(['directory (T-005 danh bạ)', 'scripts/e2e/directory.mjs', 16, 65_000])

const devDbs = Object.keys(DEV_DBS).filter((k) => existsSync(join(root, DEV_DBS[k])))
const devCounts = () => Object.fromEntries(devDbs.map((k) => [k, counts(k, DEV_DBS)]))
const total = (c) => Object.values(c).reduce((a, b) => a + b, 0)
const fmt = (c) => devDbs.map((k) => `${k}=${total(c[k])}`).join(', ')
const devBefore = devCounts()
console.log(`Số bản ghi DB dev (trước): ${fmt(devBefore)}`)

// Tài khoản mẫu (idempotent: đã có thì chỉ đăng nhập + gán lại vai trò)
console.log(`\n===== seed-dev (tài khoản mẫu trên DB ${testMode ? 'test' : 'dev'}) =====`)
const seeded = spawnSync(process.execPath, [join(root, 'scripts/seed-dev.mjs')], { cwd: root, stdio: 'inherit' })
if (seeded.status !== 0) { console.error('✗ seed-dev thất bại'); process.exit(1) }

const summary = []
for (const [label, rel, expected, waitMs] of SUITES) {
  if (waitMs > 0) { console.log(`\n⏳ Chờ ${waitMs / 1000}s trước ${label} (tránh 429)...`); await sleep(waitMs) }
  console.log(`\n===== ${label} =====`)
  const started = Date.now()
  const res = spawnSync(process.execPath, [join(root, rel)], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' })
  process.stdout.write(res.stdout || '')
  if (res.stderr) process.stderr.write(res.stderr)
  // Lấy dòng tổng kết "N/M ca|bước đạt" nếu có
  const m = (res.stdout || '').match(/(\d+)\/(\d+)\s+(?:(?:ca|bước)\s+)?đạt/)
  const pass = res.status === 0
  summary.push({ label, expected, pass, score: m ? `${m[1]}/${m[2]}` : (pass ? 'OK' : 'LỖI'), secs: ((Date.now() - started) / 1000).toFixed(0), code: res.status })
}

console.log('\n\n================ TỔNG KẾT ================')
console.log('Bộ kiểm'.padEnd(38), 'Kết quả'.padEnd(10), 'Mong đợi'.padEnd(10), 'Giây')
for (const s of summary) {
  console.log((s.pass ? '✓ ' : '✗ ') + s.label.padEnd(36), String(s.score).padEnd(10), String(s.expected).padEnd(10), s.secs)
}
const devAfter = devCounts()
const failed = summary.filter((s) => !s.pass)
if (testMode) {
  const devChanged = devDbs.flatMap((k) => diff(devBefore[k], devAfter[k]).map((d) => `${k}.${d.table} ${d.before}→${d.after}`))
  console.log(devChanged.length === 0 ? `✓ DB dev không đổi (${fmt(devAfter)})` : `✗ DB DEV BỊ THAY ĐỔI: ${devChanged.join('; ')}`)
  if (devChanged.length > 0) failed.push({ label: 'chế độ test nhưng DB dev bị thay đổi' })
} else {
  console.log(`Số bản ghi DB dev (sau): ${fmt(devAfter)} – dữ liệu test ở lại DB dev, dọn ở T-707`)
}
console.log('==========================================')
console.log(failed.length === 0 ? `TẤT CẢ ĐẠT (${summary.length} bộ)` : `CÓ LỖI: ${failed.map((s) => s.label).join(', ')}`)
process.exit(failed.length === 0 ? 0 : 1)
