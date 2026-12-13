// Đăng nhập Google qua Google Identity Services (OAuth 2.0 token client).
// Access token Google luôn được Identity Service xác minh lại phía server trước khi cấp phiên.

/** access_token gửi lên Identity Service để máy chủ tự xác minh với Google (chế độ API) */
export interface GoogleProfile { email: string; name: string; picture?: string; access_token?: string }

interface TokenResponse { access_token?: string; error?: string; error_description?: string }
interface GoogleAccounts {
  accounts: { oauth2: { initTokenClient: (config: { client_id: string; scope: string; callback: (response: TokenResponse) => void; error_callback?: (error: { type: string }) => void }) => { requestAccessToken: () => void } } }
}
declare global {
  interface Window { google?: GoogleAccounts }
}

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined
const SCRIPT_SRC = 'https://accounts.google.com/gsi/client'

export const googleConfigured = Boolean(CLIENT_ID)

let loading: Promise<void> | null = null

function loadScript() {
  if (window.google?.accounts) return Promise.resolve()
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT_SRC
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => { loading = null; reject(new Error('Không tải được dịch vụ đăng nhập Google. Kiểm tra kết nối mạng.')) }
    document.head.appendChild(script)
  })
  return loading
}

export async function signInWithGoogle(): Promise<GoogleProfile> {
  if (!CLIENT_ID) throw new Error('Chưa cấu hình VITE_GOOGLE_CLIENT_ID.')
  await loadScript()
  const token = await new Promise<string>((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: 'openid email profile',
      callback: (response) => (response.access_token ? resolve(response.access_token) : reject(new Error(response.error_description || 'Đăng nhập Google bị hủy.'))),
      error_callback: (error) => reject(new Error(error.type === 'popup_closed' ? 'Bạn đã đóng cửa sổ đăng nhập Google.' : 'Đăng nhập Google không thành công.')),
    })
    client.requestAccessToken()
  })
  const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` } })
  if (!response.ok) throw new Error('Không lấy được thông tin tài khoản Google.')
  const info = (await response.json()) as { email: string; name?: string; picture?: string }
  return { email: info.email, name: info.name || info.email.split('@')[0], picture: info.picture, access_token: token }
}
