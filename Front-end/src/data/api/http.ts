// HTTP client cho chế độ API: timeout, Bearer token, tự làm mới token khi hết hạn, lỗi tiếng Việt

export const API_MODE = import.meta.env.VITE_DATA_MODE === 'api'

const BASE = {
  auth: import.meta.env.VITE_AUTH_API ?? '/api/auth',
  users: import.meta.env.VITE_USER_API ?? '/api/users',
  events: import.meta.env.VITE_EVENT_API ?? '/api/events',
  // Notification Service (T-310): base đã gồm tiền tố /notifications – endpoint dùng đường dẫn tương đối ('' , '/read')
  notifications: import.meta.env.VITE_NOTIFICATION_API ?? '/api/notifications',
  // File Service (T-300/T-306): base đã gồm tiền tố /files – đường dẫn tương đối ('/upload-intents', '/{id}/complete', '?entity_type=…')
  files: import.meta.env.VITE_FILE_API ?? '/api/files',
}
export type ServiceName = keyof typeof BASE
/** Địa chỉ đầy đủ của một API (vd. cho EventSource / SSE) */
export const apiUrl = (service: ServiceName, path: string) => `${BASE[service]}${path}`

const REFRESH_KEY = 'evora.refresh'
const ACCESS_KEY = 'evora.access'
const TIMEOUT_MS = 15000

const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'Email hoặc mật khẩu không chính xác.',
  ACCOUNT_INACTIVE: 'Tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ quản trị viên.',
  ACCOUNT_TEMPORARILY_LOCKED: 'Bạn đã nhập sai quá nhiều lần. Tài khoản tạm khóa 15 phút.',
  EMAIL_ALREADY_EXISTS: 'Email này đã được đăng ký.',
  DUPLICATE_ID_NUMBER: 'Số CMND/CCCD đã thuộc về một nhân viên khác.',
  INVALID_OTP: 'Mã OTP không chính xác hoặc đã hết hạn.',
  WRONG_PASSWORD: 'Mật khẩu hiện tại không đúng. Tài khoản tạo bằng Google/Facebook hãy đặt mật khẩu qua "Quên mật khẩu" trước.',
  EMAIL_DELIVERY_FAILED: 'Không gửi được email xác thực, vui lòng thử lại sau ít phút.',
  GOOGLE_NOT_CONFIGURED: 'Đăng nhập Google chưa được bật trên máy chủ.',
  GOOGLE_AUTH_FAILED: 'Không xác minh được tài khoản Google, vui lòng thử lại.',
  FACEBOOK_NOT_CONFIGURED: 'Đăng nhập Facebook chưa được bật trên máy chủ.',
  FACEBOOK_AUTH_FAILED: 'Không xác minh được tài khoản Facebook, vui lòng thử lại.',
  SOCIAL_EMAIL_MISSING: 'Tài khoản không cung cấp email. Hãy cho phép chia sẻ email, hoặc dùng cách đăng nhập khác.',
  RATE_LIMITED: 'Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.',
  VALIDATION_ERROR: 'Dữ liệu chưa hợp lệ, vui lòng kiểm tra lại.',
  FORBIDDEN: 'Bạn không có quyền thực hiện thao tác này.',
  UNAUTHORIZED: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.',
  NOT_FOUND: 'Không tìm thấy dữ liệu.',
  CONFLICT: 'Dữ liệu vừa được người khác thay đổi – trang đã được cập nhật, vui lòng kiểm tra lại.',
  ALREADY_RECEIVED: 'Yêu cầu đã được nhân viên khác tiếp nhận.',
  REQUEST_HELD: 'Yêu cầu đang được nhân viên khác xác minh. Vui lòng thử lại sau.',
  PAYLOAD_TOO_LARGE: 'Dữ liệu gửi lên quá lớn.',
  SERVICE_UNAVAILABLE: 'Hệ thống đang bận, vui lòng thử lại.',
  REQUEST_TIMEOUT: 'Máy chủ phản hồi quá chậm, vui lòng thử lại.',
  NETWORK_ERROR: 'Không kết nối được máy chủ. Kiểm tra mạng hoặc các service backend.',
  INTERNAL_ERROR: 'Đã xảy ra lỗi hệ thống.',
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string, public details?: string) {
    // Lỗi dữ liệu có chi tiết tiếng Việt từ máy chủ (vd. "Hồ sơ còn thiếu: …") thì hiển thị chi tiết đó
    super(details && /[À-ỹ]/.test(details) ? details : MESSAGES[code] ?? message ?? 'Đã xảy ra lỗi.')
  }
}

interface TokenPair { access_token: string; refresh_token: string; expires_in: number }

// Access token giữ trong bộ nhớ (kèm sessionStorage để giữ khi tải lại trang),
// refresh token ở localStorage để duy trì phiên giữa các lần mở trình duyệt.
let accessToken: string | null = safeGet(sessionStorage, ACCESS_KEY)
let refreshing: Promise<boolean> | null = null
let onSessionExpired: (() => void) | null = null

function safeGet(storage: Storage, key: string) {
  try { return storage.getItem(key) } catch { return null }
}
function safeSet(storage: Storage, key: string, value: string | null) {
  try { if (value) storage.setItem(key, value); else storage.removeItem(key) } catch { /* bộ nhớ bị chặn */ }
}

export const session = {
  setTokens(tokens: TokenPair) {
    accessToken = tokens.access_token
    safeSet(sessionStorage, ACCESS_KEY, tokens.access_token)
    safeSet(localStorage, REFRESH_KEY, tokens.refresh_token)
  },
  clear() {
    accessToken = null
    safeSet(sessionStorage, ACCESS_KEY, null)
    safeSet(localStorage, REFRESH_KEY, null)
  },
  refreshToken: () => safeGet(localStorage, REFRESH_KEY),
  accessToken: () => accessToken,
  onExpired(handler: () => void) { onSessionExpired = handler },
  /** Đọc `sub` từ access token (chỉ để định danh – chữ ký đã được backend kiểm tra) */
  subject(): string | null {
    if (!accessToken) return null
    try {
      const payload = JSON.parse(atob(accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: string; exp?: number }
      return payload.sub ?? null
    } catch {
      return null
    }
  },
}

type Init = RequestInit & { auth?: boolean; timeoutMs?: number }

async function rawFetch(service: ServiceName, path: string, { timeoutMs = TIMEOUT_MS, ...init }: Init = {}) {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')
  if (init.body) headers.set('Content-Type', 'application/json')
  headers.set('X-Request-Id', crypto.randomUUID?.() ?? `${Date.now()}`)
  if (init.auth !== false && accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
  try {
    return await fetch(`${BASE[service]}${path}`, { ...init, headers, signal: controller.signal, credentials: 'omit' })
  } catch (error) {
    throw new ApiError(0, (error as Error).name === 'AbortError' ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR')
  } finally {
    window.clearTimeout(timer)
  }
}

/** Làm mới token – nhiều request cùng lúc hết hạn chỉ gọi refresh một lần */
async function refreshSession(): Promise<boolean> {
  const token = session.refreshToken()
  if (!token) return false
  refreshing ??= (async () => {
    try {
      const response = await rawFetch('auth', '/auth/refresh-token', { method: 'POST', body: JSON.stringify({ refresh_token: token }), auth: false })
      if (!response.ok) return false
      session.setTokens(await response.json())
      return true
    } catch {
      return false
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

/** Đảm bảo có access token hợp lệ khi mở tab mới (chỉ còn refresh token) */
export async function ensureAccessToken(): Promise<boolean> {
  if (accessToken) return true
  return refreshSession()
}

/** Phản hồi lỗi không có mã (vd. do proxy tự trả) – suy ra mã để hiện thông báo tiếng Việt */
function codeFromStatus(status: number) {
  const known: Record<number, string> = {
    401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 413: 'PAYLOAD_TOO_LARGE',
    429: 'RATE_LIMITED', 502: 'SERVICE_UNAVAILABLE', 503: 'SERVICE_UNAVAILABLE', 504: 'REQUEST_TIMEOUT',
  }
  return known[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR')
}

export async function request<T>(service: ServiceName, path: string, init: Init = {}): Promise<T> {
  let response = await rawFetch(service, path, init)
  if (response.status === 401 && init.auth !== false && session.refreshToken()) {
    if (await refreshSession()) {
      response = await rawFetch(service, path, init)
    } else {
      session.clear()
      onSessionExpired?.()
    }
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { code?: string; message?: string; details?: string } | null
    throw new ApiError(response.status, body?.code ?? codeFromStatus(response.status), body?.message, body?.details ?? (service === 'files' || (service === 'users' && body?.code === 'VALIDATION_ERROR' && body.message !== 'Dữ liệu không hợp lệ') ? body?.message : undefined))
  }
  if (response.status === 204) return undefined as T
  const text = await response.text()
  return (text ? JSON.parse(text) : undefined) as T
}

export const http = {
  get: <T>(service: ServiceName, path: string) => request<T>(service, path),
  post: <T>(service: ServiceName, path: string, body?: unknown, auth = true) => request<T>(service, path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body), auth }),
  // Việc chạy lâu (vd. AI gợi ý kế hoạch – EV-S12): chờ lâu hơn mức 15 giây mặc định
  postSlow: <T>(service: ServiceName, path: string, timeoutMs: number) => request<T>(service, path, { method: 'POST', timeoutMs }),
  put: <T>(service: ServiceName, path: string, body?: unknown) => request<T>(service, path, { method: 'PUT', body: body === undefined ? undefined : JSON.stringify(body) }),
  patch: <T>(service: ServiceName, path: string, body: unknown) => request<T>(service, path, { method: 'PATCH', body: JSON.stringify(body) }),
  del: <T>(service: ServiceName, path: string) => request<T>(service, path, { method: 'DELETE' }),
}
