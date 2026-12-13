#!/usr/bin/env node
// Tạo tài khoản mẫu cho môi trường phát triển qua chính các API (không ghi thẳng database).
// Dùng: node scripts/seed-dev.mjs   (đọc mật khẩu chung từ Front-end/.env.local → VITE_DEV_SEED_PASSWORD)
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const env = Object.fromEntries(readFileSync(join(root, 'Front-end', '.env.local'), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
const PASSWORD = env.VITE_DEV_SEED_PASSWORD
// Identity Service (v2.0) phục vụ cả /auth/* lẫn /users/*
const AUTH = 'http://127.0.0.1:8081'
const USERS = AUTH

// Email admin phải nằm trong BOOTSTRAP_ADMIN_EMAILS của Identity Service để được cấp quyền admin
export const ACCOUNTS = [
  { email: 'admin@evora.vn', full_name: 'Nguyễn Văn An', phone: '0901000001', role: 'admin' },
  { email: 'bao.pham@evora.vn', full_name: 'Phạm Quốc Bảo', phone: '0901000004', role: 'manager' },
  { email: 'ha.tran@evora.vn', full_name: 'Trần Thu Hà', phone: '0901000002', role: 'cskh' },
  { email: 'huong.do@evora.vn', full_name: 'Đỗ Thanh Hương', phone: '0901000005', role: 'event_manager' },
  { email: 'long.vu@evora.vn', full_name: 'Vũ Đức Long', phone: '0901000006', role: 'event_manager' },
  { email: 'mai.bui@evora.vn', full_name: 'Bùi Ngọc Mai', phone: '0901000007', role: 'event_staff' },
  { email: 'huy.hoang@evora.vn', full_name: 'Hoàng Gia Huy', phone: '0901000008', role: 'event_staff' },
  { email: 'yen.ly@techvina.vn', full_name: 'Lý Hải Yến', phone: '0912345678', role: 'customer' },
]

async function call(url, init = {}) {
  const response = await fetch(url, { ...init, headers: { 'content-type': 'application/json', ...(init.headers ?? {}) } })
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : null }
}

const sub = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub

async function login(email) {
  const res = await call(`${AUTH}/auth/login`, { method: 'POST', body: JSON.stringify({ email, password: PASSWORD }) })
  if (res.status !== 200) throw new Error(`Đăng nhập ${email} thất bại: ${res.status}`)
  return res.body
}

// Đăng ký cần OTP gửi qua email; môi trường dev Identity ghi thêm mã vào OTP_DEV_FILE
const identityEnv = Object.fromEntries(readFileSync(join(root, 'Identity Service', '.env'), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
export function devOtp(email, purpose = 'register') {
  const file = identityEnv.OTP_DEV_FILE
  if (!file) throw new Error('Thiếu OTP_DEV_FILE trong Identity Service/.env (chạy lại scripts/setup-env.mjs).')
  const line = readFileSync(file, 'utf8').split(/\r?\n/).reverse().find((l) => l.split('\t')[1] === purpose && l.split('\t')[2] === email.toLowerCase())
  if (!line) throw new Error(`Không thấy OTP ${purpose} của ${email} trong ${file}`)
  return line.split('\t')[3]
}

/** Đăng ký đủ 2 bước (gửi OTP → nhập OTP) và trả cặp token */
export async function registerWithOtp(base, input) {
  const sent = await call(`${base}/auth/register`, { method: 'POST', body: JSON.stringify(input) })
  if (sent.status !== 202) return sent
  return call(`${base}/auth/verify-registration`, { method: 'POST', body: JSON.stringify({ email: input.email, otp: devOtp(input.email) }) })
}

async function ensureAccount(account) {
  const registered = await registerWithOtp(AUTH, { email: account.email, password: PASSWORD, full_name: account.full_name, phone: account.phone })
  if (registered.status === 201) return registered.body
  if (registered.status !== 409) throw new Error(`Đăng ký ${account.email} thất bại: ${registered.status} ${JSON.stringify(registered.body)}`)
  return login(account.email)
}

export async function seed({ quiet = false } = {}) {
  if (!PASSWORD) throw new Error('Thiếu VITE_DEV_SEED_PASSWORD trong Front-end/.env.local (chạy scripts/setup-env.mjs).')
  const tokens = {}
  for (const account of ACCOUNTS) tokens[account.email] = await ensureAccount(account)
  const admin = tokens['admin@evora.vn'].access_token
  for (const account of ACCOUNTS.filter((a) => !['admin', 'customer'].includes(a.role))) {
    const id = sub(tokens[account.email].access_token)
    const granted = await call(`${USERS}/users/${id}/roles/${account.role}`, { method: 'PUT', headers: { authorization: `Bearer ${admin}` } })
    if (granted.status !== 204) throw new Error(`Gán vai trò ${account.role} cho ${account.email} thất bại: ${granted.status} ${JSON.stringify(granted.body)}`)
    // Tài khoản nội bộ không giữ vai trò khách hàng mặc định
    await call(`${USERS}/users/${id}/roles/customer`, { method: 'DELETE', headers: { authorization: `Bearer ${admin}` } })
    // Vai trò nằm trong access token: đăng nhập lại để token mang vai trò vừa gán
    tokens[account.email] = await login(account.email)
  }
  if (!quiet) {
    console.table(ACCOUNTS.map(({ email, role }) => ({ email, role })))
    console.log('Mật khẩu chung: xem Front-end/.env.local → VITE_DEV_SEED_PASSWORD')
  }
  return { password: PASSWORD, tokens }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  seed().catch((error) => { console.error(error.message); process.exit(1) })
}
