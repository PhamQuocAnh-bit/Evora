import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ActivityLog, AppData, RoleCode, User } from '../types/models'
import { uid } from '../utils/format'
import type { ApiUser } from './api/contracts'
import { authApi, userApi } from './api/endpoints'
import { API_MODE, ApiError, ensureAccessToken, session } from './api/http'
import { loadWorkspace, toUser } from './api/mapping'
import { createSeed } from './seed'

const DATA_KEY = 'evora.data.v2'
const SESSION_KEY = 'evora.session.v2'

type ActivityInput = Omit<ActivityLog, 'id' | 'created_at' | 'actor_id'>
type RegisterInput = { full_name: string; email: string; phone: string; password: string; company?: string }
/** Chế độ API: đăng ký chỉ gửi OTP, tài khoản được tạo sau `verifyRegistration`. Chế độ demo: tạo ngay. */
export type RegisterResult =
  | { status: 'created'; user: User }
  | { status: 'otp_sent'; email: string; expiresInMinutes: number; delivery: 'email' | 'dev_file' }

interface StoreValue {
  data: AppData
  user: User | null
  /** true khi dữ liệu lấy từ các service backend (VITE_DATA_MODE=api) */
  apiMode: boolean
  /** Đã khôi phục xong phiên đăng nhập (chế độ API cần gọi máy chủ khi mở trang) */
  ready: boolean
  /** Thay đổi dữ liệu cục bộ qua bản nháp (draft) và ghi lịch sử thao tác nếu có */
  commit: (mutate: (draft: AppData) => void, activity?: ActivityInput | ActivityInput[]) => void
  /** Tải lại toàn bộ dữ liệu từ máy chủ (chế độ API) */
  reload: () => Promise<void>
  login: (email: string, password: string) => Promise<User>
  loginAs: (userId: string) => void
  logout: () => void
  register: (input: RegisterInput) => Promise<RegisterResult>
  /** Đăng ký bước 2 (chế độ API): nhập OTP đã gửi về email → tạo tài khoản và đăng nhập */
  verifyRegistration: (email: string, otp: string) => Promise<User>
  /** Đăng nhập bằng Google: tìm tài khoản theo email, chưa có thì tạo tài khoản khách hàng */
  loginWithGoogle: (profile: { email: string; name: string; access_token?: string }) => Promise<User>
  /** Đăng nhập/đăng ký bằng Facebook (chế độ API): máy chủ xác minh access token, chưa có tài khoản thì tạo */
  loginWithFacebook: (accessToken: string) => Promise<User>
  switchRole: (role: RoleCode) => void
  resetDemo: () => void
}

const StoreContext = createContext<StoreValue | null>(null)

function readJSON<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function writeJSON(key: string, value: unknown) {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Bộ nhớ trình duyệt không khả dụng: dữ liệu chỉ tồn tại trong phiên
  }
}

const EMPTY: AppData = {
  users: [], customers: [], requests: [], consultations: [], evaluations: [], quotations: [], quotationResponses: [],
  events: [], tasks: [], costs: [], payments: [], issues: [], activities: [], notifications: [],
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(() => (API_MODE ? EMPTY : readJSON<AppData>(DATA_KEY) ?? createSeed()))
  const [userId, setUserId] = useState<string | null>(() => (API_MODE ? null : readJSON<string>(SESSION_KEY)))
  const [apiUser, setApiUser] = useState<ApiUser | null>(null)
  const [ready, setReady] = useState(!API_MODE)
  const meRef = useRef<ApiUser | null>(null)

  useEffect(() => { if (!API_MODE) writeJSON(DATA_KEY, data) }, [data])
  useEffect(() => { if (!API_MODE) writeJSON(SESSION_KEY, userId) }, [userId])

  const user = useMemo(() => {
    if (API_MODE) return apiUser ? toUser(apiUser) : null
    return data.users.find((item) => item.id === userId) ?? null
  }, [apiUser, data.users, userId])

  const commit = useCallback<StoreValue['commit']>((mutate, activity) => {
    setData((current) => {
      const draft = structuredClone(current)
      mutate(draft)
      const entries = activity ? (Array.isArray(activity) ? activity : [activity]) : []
      for (const entry of entries) {
        draft.activities.unshift({ ...entry, id: uid('a'), actor_id: user?.id ?? 'system', created_at: new Date().toISOString() })
      }
      return draft
    })
  }, [user?.id])

  // ---------- Chế độ API ----------
  const signOutLocal = useCallback(() => {
    session.clear()
    meRef.current = null
    setApiUser(null)
    setData(EMPTY)
  }, [])

  const reload = useCallback(async () => {
    if (!API_MODE || !meRef.current) return
    const me = await userApi.get(meRef.current.id)
    meRef.current = me
    setApiUser(me)
    setData(await loadWorkspace(me))
  }, [])

  const startSession = useCallback(async (): Promise<User> => {
    const sub = session.subject()
    if (!sub) throw new ApiError(401, 'UNAUTHORIZED')
    const me = await userApi.get(sub)
    if (me.status !== 'active') {
      signOutLocal()
      throw new ApiError(403, 'ACCOUNT_INACTIVE')
    }
    meRef.current = me
    setApiUser(me)
    setData(await loadWorkspace(me))
    return toUser(me)
  }, [signOutLocal])

  useEffect(() => {
    if (!API_MODE) return
    session.onExpired(signOutLocal)
    let cancelled = false
    ;(async () => {
      // Lỗi mạng / máy chủ thoáng qua thì thử lại (1s, 2s, 4s); chỉ xóa phiên khi máy chủ báo phiên / tài khoản không hợp lệ
      for (let attempt = 0; !cancelled; attempt++) {
        try {
          if (session.refreshToken() && (await ensureAccessToken())) await startSession()
          break
        } catch (error) {
          const transient = error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500)
          if (!transient) { if (!cancelled) signOutLocal(); break }
          if (attempt >= 3) break
          await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt))
        }
      }
      if (!cancelled) setReady(true)
    })()
    return () => { cancelled = true }
  }, [signOutLocal, startSession])

  // ---------- Xác thực (hai chế độ) ----------
  const login = useCallback<StoreValue['login']>(async (email, password) => {
    if (API_MODE) {
      session.setTokens(await authApi.login(email.trim(), password))
      return startSession()
    }
    const found = data.users.find((item) => item.email.toLowerCase() === email.trim().toLowerCase())
    if (!found || password.length < 6) throw new Error('Email hoặc mật khẩu không chính xác.')
    if (found.status === 'LOCKED') throw new Error('Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.')
    setUserId(found.id)
    return found
  }, [data.users, startSession])

  const register = useCallback<StoreValue['register']>(async (input) => {
    if (API_MODE) {
      const sent = await authApi.register({ email: input.email.trim(), password: input.password, full_name: input.full_name.trim(), phone: input.phone || undefined })
      return { status: 'otp_sent', email: sent.email, expiresInMinutes: sent.expires_in_minutes, delivery: sent.delivery }
    }
    if (data.users.some((item) => item.email.toLowerCase() === input.email.toLowerCase())) {
      throw new Error('Email này đã được đăng ký.')
    }
    const now = new Date().toISOString()
    const created: User = { id: uid('u'), role: 'CUSTOMER', full_name: input.full_name, email: input.email, phone: input.phone, status: 'ACTIVE', created_at: now }
    setData((current) => ({
      ...current,
      users: [...current.users, created],
      customers: [...current.customers, {
        id: uid('c'), user_id: created.id, customer_type: input.company ? 'COMPANY' : 'INDIVIDUAL', name: input.company || input.full_name,
        contact_name: input.full_name, email: input.email, phone: input.phone, created_by: created.id, created_at: now,
      }],
    }))
    setUserId(created.id)
    return { status: 'created', user: created }
  }, [data.users])

  const loginWithFacebook = useCallback<StoreValue['loginWithFacebook']>(async (accessToken) => {
    if (!API_MODE) throw new Error('Đăng nhập Facebook chỉ dùng được khi kết nối máy chủ (VITE_DATA_MODE=api).')
    session.setTokens(await authApi.facebook(accessToken))
    return startSession()
  }, [startSession])

  const verifyRegistration = useCallback<StoreValue['verifyRegistration']>(async (email, otp) => {
    session.setTokens(await authApi.verifyRegistration(email.trim(), otp.trim()))
    return startSession()
  }, [startSession])

  const loginWithGoogle = useCallback<StoreValue['loginWithGoogle']>(async (profile) => {
    if (API_MODE) {
      // Identity Service xác minh access token với Google rồi mới cấp phiên – không tin email từ trình duyệt
      if (!profile.access_token) throw new Error('Đăng nhập Google chưa được cấu hình (thiếu VITE_GOOGLE_CLIENT_ID).')
      session.setTokens(await authApi.google(profile.access_token))
      return startSession()
    }
    const found = data.users.find((item) => item.email.toLowerCase() === profile.email.toLowerCase())
    if (found) {
      if (found.status === 'LOCKED') throw new Error('Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.')
      setUserId(found.id)
      return found
    }
    const now = new Date().toISOString()
    const created: User = { id: uid('u'), role: 'CUSTOMER', full_name: profile.name, email: profile.email, phone: '', status: 'ACTIVE', created_at: now }
    setData((current) => ({
      ...current,
      users: [...current.users, created],
      customers: [...current.customers, { id: uid('c'), user_id: created.id, customer_type: 'INDIVIDUAL', name: profile.name, contact_name: profile.name, email: profile.email, phone: '', created_by: created.id, created_at: now }],
    }))
    setUserId(created.id)
    return created
  }, [data.users, startSession])

  const logout = useCallback(() => {
    if (API_MODE) {
      const refresh = session.refreshToken()
      if (refresh) authApi.logout(refresh).catch(() => undefined)
      signOutLocal()
      return
    }
    setUserId(null)
  }, [signOutLocal])

  // Chế độ demo: chuyển nhanh sang tài khoản mẫu đầu tiên của vai trò
  const switchRole = useCallback((role: RoleCode) => {
    if (API_MODE) return
    const target = data.users.find((item) => item.role === role && item.status === 'ACTIVE')
    if (target) setUserId(target.id)
  }, [data.users])

  const value = useMemo<StoreValue>(() => ({
    data, user, apiMode: API_MODE, ready, commit, reload, login, register, verifyRegistration, loginWithGoogle, loginWithFacebook, switchRole, logout,
    loginAs: (id) => { if (!API_MODE) setUserId(id) },
    resetDemo: () => { if (!API_MODE) setData(createSeed()) },
  }), [data, user, ready, commit, reload, login, register, verifyRegistration, loginWithGoogle, loginWithFacebook, switchRole, logout])

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore() {
  const value = useContext(StoreContext)
  if (!value) throw new Error('useStore phải nằm trong StoreProvider')
  return value
}

/** Dùng trong các trang đã qua guard nên luôn có người dùng */
export function useCurrentUser() {
  const { user } = useStore()
  if (!user) throw new Error('Chưa đăng nhập')
  return user
}
