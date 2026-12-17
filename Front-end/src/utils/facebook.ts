// Đăng nhập Facebook qua Facebook JS SDK: trình duyệt chỉ lấy access token,
// Identity Service tự kiểm tra token với Graph API (đúng ứng dụng) rồi mới lấy email và cấp phiên.

interface AuthResponse { accessToken: string }
interface LoginResponse { status: 'connected' | 'not_authorized' | 'unknown'; authResponse?: AuthResponse | null }
interface FacebookSdk {
  init: (options: { appId: string; cookie?: boolean; xfbml?: boolean; version: string }) => void
  login: (callback: (response: LoginResponse) => void, options: { scope: string; auth_type?: string }) => void
}
declare global {
  interface Window { FB?: FacebookSdk; fbAsyncInit?: () => void }
}

const APP_ID = (import.meta.env.VITE_FACEBOOK_APP_ID as string | undefined)?.trim()
const SDK_SRC = 'https://connect.facebook.net/vi_VN/sdk.js'
const VERSION = 'v21.0'

export const facebookConfigured = Boolean(APP_ID)

let loading: Promise<FacebookSdk> | null = null

/** Tải SDK sớm (khi mở trang) để lúc bấm nút cửa sổ đăng nhập mở ngay, không bị chặn popup */
export function preloadFacebook(): Promise<FacebookSdk> {
  if (!APP_ID) return Promise.reject(new Error('Chưa cấu hình VITE_FACEBOOK_APP_ID.'))
  loading ??= new Promise<FacebookSdk>((resolve, reject) => {
    window.fbAsyncInit = () => {
      window.FB!.init({ appId: APP_ID, cookie: false, xfbml: false, version: VERSION })
      resolve(window.FB!)
    }
    const script = document.createElement('script')
    script.src = SDK_SRC
    script.async = true
    script.crossOrigin = 'anonymous'
    script.onerror = () => { loading = null; reject(new Error('Không tải được dịch vụ đăng nhập Facebook. Kiểm tra kết nối mạng hoặc trình chặn quảng cáo.')) }
    document.head.appendChild(script)
  })
  return loading
}

/** Mở cửa sổ đăng nhập Facebook, trả access token để gửi lên máy chủ */
export async function signInWithFacebook(): Promise<string> {
  const FB = await preloadFacebook()
  return new Promise<string>((resolve, reject) => {
    FB.login((response) => {
      const token = response.authResponse?.accessToken
      if (response.status === 'connected' && token) resolve(token)
      else reject(new Error('Bạn đã hủy đăng nhập Facebook.'))
    }, { scope: 'public_profile,email', auth_type: 'rerequest' })
  })
}
