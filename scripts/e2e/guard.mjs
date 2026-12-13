// T-704 – Nhận biết backend đang chạy trên DB dev hay DB test (chế độ -Test, tùy chọn).
// Quyết định chủ đồ án 07/11: e2e ĐƯỢC chạy trên DB dev (dọn dữ liệu test một lần ở T-707) ⇒ không chặn, chỉ CẢNH BÁO.
// Bằng chứng chế độ test: .build/run/backend-mode.json do start-backend.ps1 ghi (chế độ, tên DB, PID từng service) và PID
// đang lắng nghe từng cổng (netstat) phải đúng PID trong file đó. Không khớp ⇒ coi là dev.
// Script e2e đọc .env theo chế độ: test ⇒ .build/test-env/<Service>/.env (DB *-test); dev ⇒ <Service>/.env.
import { existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TEST_DATABASES } from '../test-db.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const MODE_FILE = join(root, '.build', 'run', 'backend-mode.json')

/** PID đang LISTEN trên cổng <port> */
function listeningPid(port) {
  const r = spawnSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' })
  for (const line of (r.stdout || '').split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/)
    if (cols.length >= 5 && cols[3] === 'LISTENING' && cols[1].endsWith(`:${port}`)) return Number(cols[4])
  }
  return null
}

/** Lý do backend KHÔNG ở chế độ test, hoặc null nếu đúng chế độ test */
export function testBackendProblem({ requireFile = false } = {}) {
  if (!existsSync(MODE_FILE)) return 'chưa có .build/run/backend-mode.json'
  let mode
  try { mode = JSON.parse(readFileSync(MODE_FILE, 'utf8').replace(/^﻿/, '')) } catch { return 'backend-mode.json hỏng' }
  if (mode.mode !== 'test') return `backend đang ở chế độ "${mode.mode}"`
  const services = mode.services ?? []
  for (const port of [8081, 8083, ...(requireFile ? [8084] : [])]) if (!services.some((s) => s.port === port)) return `thiếu service cổng ${port} trong chế độ test`
  for (const s of services) {
    if (s.database !== TEST_DATABASES[s.name]) return `${s.name} trỏ DB "${s.database}"`
    const pid = listeningPid(s.port)
    if (pid === null) return `${s.name} không lắng nghe cổng ${s.port}`
    if (pid !== s.pid) return `cổng ${s.port} do tiến trình khác (PID ${pid}) giữ, không phải bản test (PID ${s.pid})`
  }
  return null
}

let cachedMode
/** 'test' | 'dev' – tính một lần cho mỗi tiến trình */
export const backendMode = () => (cachedMode ??= testBackendProblem() === null ? 'test' : 'dev')

/** .env của service theo chế độ backend đang chạy – đường dẫn tương đối gốc dự án */
export const serviceEnvFile = (service) => (backendMode() === 'test' ? `.build/test-env/${service}/.env` : `${service}/.env`)

/** T-702: backend đang chạy DB DEMO (start-backend.ps1 -Demo) ⇒ e2e không bao giờ được chạy (làm bẩn dữ liệu bảo vệ) */
export function demoBackendRunning() {
  if (!existsSync(MODE_FILE)) return false
  try { return JSON.parse(readFileSync(MODE_FILE, 'utf8').replace(/^﻿/, '')).mode === 'demo' } catch { return false }
}

/** In chế độ đang dùng; DB dev ⇒ cảnh báo (không chặn – quyết định chủ đồ án 07/11); DB demo ⇒ DỪNG */
export function backendModeNotice() {
  if (demoBackendRunning()) {
    console.error('✗ DỪNG: backend đang ở CHẾ ĐỘ DEMO (DB evora-demo-*) – không chạy e2e. Về dev: start-backend.ps1 -NoBuild')
    process.exit(1)
  }
  if (backendMode() === 'test') console.log('ℹ Backend ở CHẾ ĐỘ TEST (DB *-test).')
  else console.log('⚠ Kiểm thử chạy trên DB DEV – dữ liệu test sẽ ở lại DB dev (dọn một lần ở T-707; bản sao lưu .build/backup/*-pre-e2e.dump).')
}
