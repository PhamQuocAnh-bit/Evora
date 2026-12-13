#!/usr/bin/env node
// Kiểm thử front-end ↔ backend: gọi đúng các đường dẫn trong Front-end/src/data/api/endpoints.ts qua proxy Vite.
// Dùng: node scripts/fe-proxy-test.mjs   (cần: Identity + Event đang chạy, `npm run dev` đang chạy ở cổng 5173)
import { devOtp } from './seed-dev.mjs'

const base = 'http://127.0.0.1:5173'
const call = async (method, path, body, token) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  return { status: res.status, data }
}
const results = []
const check = (name, actual, expected) => {
  const ok = actual === expected
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${actual}${ok ? '' : ` (mong đợi ${expected})`}`)
}
const sub = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub

const email = `fe${Date.now()}@example.com`
const sent = await call('POST', '/api/auth/auth/register', { email, password: 'matkhau-123', full_name: 'Khách Giao Diện', phone: '0901234567' })
check('Đăng ký bước 1 – gửi OTP (trang Đăng ký)', sent.status, 202)
const reg = await call('POST', '/api/auth/auth/verify-registration', { email, otp: devOtp(email) })
check('Đăng ký bước 2 – nhập OTP', reg.status, 201)
const login = await call('POST', '/api/auth/auth/login', { email, password: 'matkhau-123' })
check('Đăng nhập (trang Đăng nhập)', login.status, 200)
const token = login.data.access_token
const me = await call('GET', `/api/users/users/${sub(token)}`, null, token)
check('Tải hồ sơ sau đăng nhập (userApi.get)', me.status, 200)
check('  trạng thái active', me.data?.status, 'active')
check('  vai trò customer', me.data?.roles?.join(','), 'customer')
check('Danh bạ nhân sự (userApi.directory)', (await call('GET', '/api/users/directory', null, token)).status, 200)
check('Sửa hồ sơ (userApi.update)', (await call('PATCH', `/api/users/users/${sub(token)}`, { phone: '0912345678' }, token)).status, 200)
check('Danh sách người dùng – khách bị chặn', (await call('GET', '/api/users/users?limit=100&offset=0', null, token)).status, 403)
check('Danh sách yêu cầu (requestApi.list)', (await call('GET', '/api/events/requests?limit=100&offset=0', null, token)).status, 200)
check('Danh sách sự kiện (eventApi.list)', (await call('GET', '/api/events/events?limit=100&offset=0', null, token)).status, 200)
const created = await call('POST', '/api/events/requests', { requester_name: 'Khách Giao Diện', requester_email: email, requester_phone: '0901234567', event_type: 'conference', guest_count: 80, source: 'website' }, token)
check('Gửi yêu cầu sự kiện (requestApi.create)', created.status, 201)
const refreshed = await call('POST', '/api/auth/auth/refresh-token', { refresh_token: login.data.refresh_token })
check('Tự làm mới token (http.ts)', refreshed.status, 200)
check('Đăng xuất (authApi.logout)', (await call('POST', '/api/auth/auth/logout', { refresh_token: refreshed.data.refresh_token })).status, 204)
check('API nội bộ bị chặn qua proxy', (await call('GET', '/api/users/internal/directory', null, token)).status, 401)
console.log(`\n${results.filter(Boolean).length}/${results.length} bước đạt`)
process.exit(results.every(Boolean) ? 0 : 1)
