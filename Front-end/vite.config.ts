import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, loadEnv, type Plugin, type ProxyOptions } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Mỗi service được phục vụ dưới một tiền tố /api/<service>; proxy bỏ tiền tố trước khi chuyển tiếp.
// Cùng origin với giao diện nên trình duyệt không cần CORS khi chạy dev.
const service = (prefix: string, port: number) => ({
  target: `http://127.0.0.1:${port}`,
  changeOrigin: true,
  xfwd: true,
  rewrite: (path: string) => path.replace(new RegExp(`^${prefix}`), '') || '/',
})

/**
 * Chỉ khi chạy `vite` (dev): GET /__dev/accounts trả về tài khoản thử nghiệm theo chế độ backend đang chạy
 * (.build/run/backend-mode.json do start-backend.ps1 ghi): dev → tài khoản seed-dev (@evora.vn), demo → tài khoản demo (@evora.test).
 * Chỉ trả lời yêu cầu từ chính máy này (loopback) – máy khác trong mạng LAN không đọc được mật khẩu thử nghiệm.
 */
function devAccounts(env: Record<string, string>): Plugin {
  const root = join(__dirname, '..')
  const read = (file: string) => { try { return readFileSync(join(root, file), 'utf8') } catch { return '' } }
  const DEV = [['admin@evora.vn', 'ADMIN'], ['bao.pham@evora.vn', 'MANAGER'], ['ha.tran@evora.vn', 'CSKH'], ['huong.do@evora.vn', 'EVENT_MANAGER'], ['mai.bui@evora.vn', 'STAFF']]
  const DEMO = [['admin@evora.test', 'ADMIN'], ['quanly@evora.test', 'MANAGER'], ['cskh@evora.test', 'CSKH'], ['qlsk@evora.test', 'EVENT_MANAGER'], ['nhanvien@evora.test', 'STAFF'], ['ketoan@evora.test', 'ACCOUNTANT']]
  return {
    name: 'evora-dev-accounts',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__dev/accounts', (req, res) => {
        const ip = req.socket.remoteAddress ?? ''
        if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)) { res.statusCode = 404; res.end(); return }
        let mode = 'dev'
        try { mode = JSON.parse(read('.build/run/backend-mode.json').replace(/^﻿/, '')).mode ?? 'dev' } catch { /* chưa chạy start-backend */ }
        const demoPassword = /^DEMO_PASSWORD=(.*)$/m.exec(read('.build/demo-env/demo.env'))?.[1]?.trim().replace(/^"(.*)"$/, '$1') ?? ''
        const demo = mode === 'demo'
        res.setHeader('content-type', 'application/json; charset=utf-8')
        res.setHeader('cache-control', 'no-store')
        res.end(JSON.stringify({ mode, password: demo ? demoPassword : env.VITE_DEV_SEED_PASSWORD ?? '', accounts: (demo ? DEMO : DEV).map(([email, role]) => ({ email, role })) }))
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // API_GATEWAY_URL (Front-end/.env.local, sinh bởi setup-env.mjs --gateway): mọi /api đi qua Kong, Kong tự bỏ tiền tố.
  // Để trống thì gọi thẳng từng service như trước.
  const gateway = loadEnv(mode, '.', '').API_GATEWAY_URL
  const proxy: Record<string, ProxyOptions> = gateway
    ? { '/api': { target: gateway, changeOrigin: true, xfwd: true } }
    : {
        // Identity Service (8081) phục vụ cả /auth/* lẫn /users, /directory, /roles
        '/api/auth': service('/api/auth', 8081),
        '/api/users': service('/api/users', 8081),
        '/api/events': service('/api/events', 8083),
        // File Service (8084) có tiền tố /files: /api/files/x → /files/x (gồm URL nội dung đã ký /files/{id}/content)
        '/api/files': service('/api', 8084),
        // Notification Service (8085, T-310) có tiền tố /notifications: /api/notifications/x → /notifications/x.
        // /internal/* không nằm dưới tiền tố này nên trình duyệt không gọi tới được.
        '/api/notifications': service('/api', 8085),
      }
  return {
    plugins: [react(), tailwindcss(), devAccounts(loadEnv(mode, '.', ''))],
    server: {
      // Lắng nghe mọi địa chỉ để cả localhost (IPv4/IPv6) và 127.0.0.1 đều mở được
      host: true,
      port: 5173,
      open: true,
      proxy,
    },
  }
})
