#!/usr/bin/env node
// Sinh file .env cho Identity / Event / File Service và .env.local cho Front-end.
// Identity Service thay Auth Service + User Service (kiến trúc v2.0); hai thư mục cũ giữ lại đến khi nghiệm thu.
// Dùng: node scripts/setup-env.mjs --pg-password <mật khẩu postgres> [--pg-host localhost:5432] [--pg-user postgres]
//        [--identity-db event-identity-service] [--event-db event-management] [--file-db event-file-service]
//        [--notification-db event-notification-service] [--gateway]
// Giữ nguyên secret đã có nếu chạy lại (không làm mất phiên đăng nhập hiện tại).
// Luôn sinh API Gateway/kong.yml; --gateway cho front-end gọi qua Kong (http://127.0.0.1:8080) thay vì gọi thẳng service.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, index, all) => (value.startsWith('--') ? [...pairs, [value.slice(2), all[index + 1]]] : pairs), []))
const password = args['pg-password'] ?? process.env.PGPASSWORD
if (!password) {
  console.error('Thiếu mật khẩu PostgreSQL: node scripts/setup-env.mjs --pg-password <mật khẩu>')
  process.exit(1)
}
const host = args['pg-host'] ?? 'localhost:5432'
const pgUser = args['pg-user'] ?? 'postgres'
const db = (name) => `postgres://${encodeURIComponent(pgUser)}:${encodeURIComponent(password)}@${host}/${name}`
// Tên database có thể đổi: --identity-db <tên> --event-db <tên>
const identityDb = args['identity-db'] ?? 'event-identity-service'
const eventDb = args['event-db'] ?? 'event-management'
const fileDb = args['file-db'] ?? 'event-file-service'
// Notification Service (T-310): nhận sự kiện outbox của Event, thông báo trong hệ thống + nhật ký email
const notificationDb = args['notification-db'] ?? 'event-notification-service'

const readEnv = (file) => (existsSync(file) ? Object.fromEntries(readFileSync(file, 'utf8').split(/\r?\n/).filter((line) => line.includes('=') && !line.startsWith('#')).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).replace(/^"(.*)"$/, '$1').replace(/\\"/g, '"')])) : {})
// Giữ secret cũ (của Identity, hoặc Auth Service khi mới chuyển sang v2.0) để không mất phiên đăng nhập
const identityEnv = readEnv(join(root, 'Identity Service', '.env'))
const previous = identityEnv.AUTH_ACCESS_TOKEN_SECRET ? identityEnv : readEnv(join(root, 'Auth Service', '.env'))
// Khóa bí mật do người dùng tự điền (SMTP, Google) được giữ lại khi chạy lại script.
// Có thể truyền qua tham số: --google-client-id, --smtp-host, --smtp-port, --smtp-username, --smtp-password, --smtp-from
const keep = (key, arg) => args[arg] ?? identityEnv[key] ?? ''
// Chủ đồ án 07/11: máy dev KHÔNG dùng Redis / Docker – REDIS_URL để trống (Event dùng bộ nhớ). Chỉ đặt khi truyền
// --redis-url (production nhiều instance); không giữ lại giá trị cũ.
const eventEnv = readEnv(join(root, 'Event Service', '.env'))
const redisUrl = args['redis-url'] ?? ''
// File Service (T-300): kho local trên ổ D (chủ đồ án chốt 06/11 – không Docker/MinIO trên máy dev).
// Secret ký URL nội dung giữ nguyên khi chạy lại; khóa S3 chỉ giữ lại nếu người vận hành đã tự điền (production).
const fileEnv = readEnv(join(root, 'File Service', '.env'))
const fileUrlSecret = fileEnv.FILE_URL_SECRET ?? randomBytes(48).toString('base64url')
const s3Keep = Object.fromEntries(['S3_PROVIDER', 'S3_ENDPOINT', 'S3_PUBLIC_ENDPOINT', 'S3_BUCKET', 'S3_REGION', 'S3_ACCESS_KEY', 'S3_SECRET_KEY'].filter((k) => fileEnv[k]).map((k) => [k, fileEnv[k]]))
const mail = {
  SMTP_HOST: keep('SMTP_HOST', 'smtp-host'),
  SMTP_PORT: keep('SMTP_PORT', 'smtp-port') || '465',
  SMTP_USERNAME: keep('SMTP_USERNAME', 'smtp-username'),
  // App Password của Gmail hiển thị dạng "abcd efgh ijkl mnop" – dấu cách chỉ để dễ đọc
  SMTP_PASSWORD: keep('SMTP_PASSWORD', 'smtp-password').replace(/^"|"$/g, '').replace(/\s+/g, ''),
  SMTP_FROM: keep('SMTP_FROM', 'smtp-from'),
  SMTP_FROM_NAME: keep('SMTP_FROM_NAME', 'smtp-from-name') || 'Evora',
}
const googleClientId = keep('GOOGLE_CLIENT_ID', 'google-client-id')
// Facebook: App ID công khai (front-end cũng dùng); App Secret chỉ nằm ở Identity Service
const facebookAppId = keep('FACEBOOK_APP_ID', 'facebook-app-id')
const facebookAppSecret = keep('FACEBOOK_APP_SECRET', 'facebook-app-secret')
const secret = previous.AUTH_ACCESS_TOKEN_SECRET ?? randomBytes(48).toString('base64url')
const internalKey = previous.INTERNAL_SERVICE_KEY ?? randomBytes(48).toString('base64url')
const seedPassword = readEnv(join(root, 'Front-end', '.env.local')).VITE_DEV_SEED_PASSWORD ?? `Evora-${randomBytes(6).toString('base64url')}!`
const origins = 'http://localhost:5173,http://127.0.0.1:5173'
// Dev: trình duyệt (qua proxy Vite) và lời gọi giữa các service cùng đến từ 127.0.0.1 nên nới giới hạn chung
const devLimit = '3000'
const useGateway = 'gateway' in args
// Service chỉ lắng nghe 127.0.0.1 nên chỉ proxy cùng máy (Vite, Kong) gọi tới được – tin IP do proxy gắn vào X-Forwarded-For
const trustProxy = 'true'

const files = {
  'Identity Service/.env': {
    DATABASE_URL: db(identityDb),
    AUTH_ACCESS_TOKEN_SECRET: secret,
    AUTH_ACCESS_TOKEN_TTL_MINUTES: '15',
    AUTH_REFRESH_TOKEN_TTL_DAYS: '14',
    IDENTITY_BIND_ADDR: '127.0.0.1:8081',
    AUTH_MAX_FAILED_LOGINS: '5',
    AUTH_LOCKOUT_MINUTES: '15',
    INTERNAL_SERVICE_KEY: internalKey,
    BOOTSTRAP_ADMIN_EMAILS: 'admin@evora.vn',
    CORS_ALLOWED_ORIGINS: origins,
    RATE_LIMIT_PER_MINUTE: devLimit,
    // Dev: cho phép seed và chạy bộ kiểm thử nhiều lần; production giữ mặc định 10/phút và 5/10 phút
    // api-test.mjs đăng nhập khoảng 35 lần trong phút đầu (seed + các ca kiểm thử)
    RATE_LIMIT_LOGIN_PER_MINUTE: '60',
    RATE_LIMIT_REGISTER_PER_10_MINUTES: '60',
    RATE_LIMIT_FORGOT_PER_10_MINUTES: '30',
    RATE_LIMIT_VERIFY_PER_10_MINUTES: '200',
    TRUST_PROXY_HEADERS: trustProxy,
    // Dev: OTP (đăng ký, quên mật khẩu) ghi thêm ra log và file .build/tmp/dev-otp.log để thử giao diện
    // và chạy test tự động không cần hộp thư. Production: bỏ hai dòng này, cấu hình SMTP.
    OTP_DEV_LOG: 'true',
    // Dấu "/" thay "\": dotenvy coi "\t" trong ".build\tmp" là ký tự tab
    OTP_DEV_FILE: join(root, '.build', 'tmp', 'dev-otp.log').replaceAll('\\', '/'),
    // Gửi OTP qua email thật. Gmail: smtp.gmail.com, cổng 465, SMTP_PASSWORD là App Password 16 ký tự
    ...mail,
    // Đăng nhập Google: OAuth client ID loại Web; trống thì tắt
    GOOGLE_CLIENT_ID: googleClientId,
    // Đăng nhập Facebook: developers.facebook.com → App ID + App Secret; trống thì tắt
    FACEBOOK_APP_ID: facebookAppId,
    FACEBOOK_APP_SECRET: facebookAppSecret,
  },
  'Event Service/.env': {
    DATABASE_URL: db(eventDb),
    ACCESS_TOKEN_SECRET: secret,
    BIND_ADDR: '127.0.0.1:8083',
    CORS_ALLOWED_ORIGINS: origins,
    RATE_LIMIT_PER_MINUTE: devLimit,
    TRUST_PROXY_HEADERS: trustProxy,
    // Giữ xác minh hồ sơ (như giữ ghế) + cập nhật tức thì; trống thì tắt, hệ thống vẫn chạy bằng PostgreSQL
    // Gọi Identity nội bộ: danh bạ nhân viên (kiểm tra Quản lý sự kiện) + gửi email (báo giá)
    IDENTITY_INTERNAL_URL: 'http://127.0.0.1:8081',
    // Link trong email gửi nhân viên / khách
    APP_PUBLIC_URL: 'http://localhost:5173',
    INTERNAL_SERVICE_KEY: internalKey,
    REDIS_URL: redisUrl,
    // Mở hồ sơ là giữ; trang đang mở tự gia hạn mỗi 30 giây; tối đa ~10 phút
    HOLD_SECONDS: eventEnv.HOLD_SECONDS ?? '90',
    HOLD_MAX_EXTENSIONS: eventEnv.HOLD_MAX_EXTENSIONS ?? '20',
    // T-310: tiến trình outbox gửi sự kiện nghiệp vụ sang Notification Service (POST /internal/events)
    NOTIFICATION_INTERNAL_URL: 'http://127.0.0.1:8085',
    // T-304: đếm minh chứng công việc ở File Service (GET /internal/attachments/count)
    FILE_INTERNAL_URL: 'http://127.0.0.1:8084',
    // T-305: chu kỳ job báo QLSK công việc trễ hạn (giây); e2e có thể đặt ngắn
    OVERDUE_SCAN_SECONDS: eventEnv.OVERDUE_SCAN_SECONDS ?? '300',
  },
  'File Service/.env': {
    DATABASE_URL: db(fileDb),
    ACCESS_TOKEN_SECRET: secret,
    BIND_ADDR: '127.0.0.1:8084',
    CORS_ALLOWED_ORIGINS: origins,
    RATE_LIMIT_PER_MINUTE: devLimit,
    TRUST_PROXY_HEADERS: trustProxy,
    // Hỏi quyền theo sự kiện: Event Service GET /internal/access
    EVENT_INTERNAL_URL: 'http://127.0.0.1:8083',
    INTERNAL_SERVICE_KEY: internalKey,
    // Kho: local (mặc định) | s3 (production: điền S3_* rồi đổi STORAGE_DRIVER=s3 – xem File Service/.env.example)
    STORAGE_DRIVER: fileEnv.STORAGE_DRIVER ?? 'local',
    // Dấu "/" thay "\" (dotenvy coi "\t" là tab); thư mục nằm trong .build (không commit)
    FILE_STORAGE_ROOT: join(root, '.build', 'file-storage').replaceAll('\\', '/'),
    // URL nội dung đã ký do File Service phục vụ, trình duyệt gọi qua proxy Vite / Kong
    FILE_PUBLIC_BASE: '/api/files',
    FILE_URL_SECRET: fileUrlSecret,
    FILE_STORAGE_ENV: fileEnv.FILE_STORAGE_ENV ?? 'dev',
    FILE_MAX_BYTES: '20971520',
    FILE_URL_TTL_SECS: '300',
    FILE_PENDING_TTL_SECS: '86400',
    // Tải tệp 20 MB cần nhiều thời gian hơn 15 s mặc định
    REQUEST_TIMEOUT_SECS: '60',
    ...s3Keep,
  },
  'Notification Service/.env': {
    DATABASE_URL: db(notificationDb),
    ACCESS_TOKEN_SECRET: secret,
    BIND_ADDR: '127.0.0.1:8085',
    CORS_ALLOWED_ORIGINS: origins,
    RATE_LIMIT_PER_MINUTE: devLimit,
    TRUST_PROXY_HEADERS: trustProxy,
    // Khóa nội bộ: chỉ Event Service gửi được sự kiện (POST /internal/events)
    INTERNAL_SERVICE_KEY: internalKey,
    // Email: dev/demo KHÔNG gửi mail thật – Notification chỉ ghi email_logs + log (SMTP thật: T-311)
  },
  'Front-end/.env.local': {
    VITE_DATA_MODE: 'api',
    VITE_DEV_SEED_PASSWORD: seedPassword,
    // Cùng client ID với Identity Service (trình duyệt xin token, Identity xác minh token đó)
    VITE_GOOGLE_CLIENT_ID: googleClientId,
    VITE_FACEBOOK_APP_ID: facebookAppId,
    // Đọc trong vite.config.ts (không có tiền tố VITE_ nên không lọt vào bundle)
    ...(useGateway ? { API_GATEWAY_URL: 'http://127.0.0.1:8080' } : {}),
  },
}

for (const [file, values] of Object.entries(files)) {
  // Giá trị có dấu cách/# phải đặt trong ngoặc kép: dotenvy gặp dòng sai cú pháp sẽ bỏ qua mọi biến phía sau
  const format = (value) => (/[\s#"]/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value)
  const body = `# Sinh tự động bởi scripts/setup-env.mjs – KHÔNG commit file này\n${Object.entries(values).map(([key, value]) => `${key}=${format(String(value))}`).join('\n')}\n`
  writeFileSync(join(root, file), body, { encoding: 'utf8', mode: 0o600 })
  console.log(`✓ ${file}`)
}

// Kong dùng cùng secret với các service để kiểm tra chữ ký access token trước khi chuyển tiếp
const kong = readFileSync(join(root, 'API Gateway', 'kong.template.yml'), 'utf8')
  .replaceAll('{{ACCESS_TOKEN_SECRET}}', secret)
  .replaceAll('{{CORS_ORIGINS}}', JSON.stringify(origins.split(',')))
  .replaceAll('{{RATE_LIMIT_PER_MINUTE}}', devLimit)
writeFileSync(join(root, 'API Gateway', 'kong.yml'), `# Sinh tự động bởi scripts/setup-env.mjs – KHÔNG commit file này\n${kong}`, { encoding: 'utf8', mode: 0o600 })
console.log('✓ API Gateway/kong.yml')
console.log('\nHoàn tất. Mật khẩu tài khoản mẫu (seed) nằm trong Front-end/.env.local → VITE_DEV_SEED_PASSWORD')
