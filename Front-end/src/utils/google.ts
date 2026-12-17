// Đăng nhập Google bằng chuyển hướng cả trang (OAuth 2.0, response_type=token): sang Google rồi quay về /dang-nhap.
// Không dùng cửa sổ popup vì có trình duyệt làm mất kết quả gửi về trang gọi.
// Google Cloud Console phải khai báo <nguồn>/dang-nhap ở "Authorized redirect URIs"

export interface GoogleProfile { email: string; name: string; picture?: string; access_token?: string }

interface Pending { state: string; from?: string }

const CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim()
const PENDING_KEY = 'evora.google.pending'

export const googleConfigured = Boolean(CLIENT_ID)

const redirectUri = () => `${window.location.origin}/dang-nhap`

/** Rời trang sang Google; `from` là trang cần mở lại sau khi đăng nhập */
export function startGoogleSignIn(from?: string) {
  if (!CLIENT_ID) throw new Error('Chưa cấu hình VITE_GOOGLE_CLIENT_ID.')
  const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ state, from } satisfies Pending))
  const query = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: 'openid email profile',
    prompt: 'select_account',
    state,
  })
  // Bấm Back từ Google: trang được khôi phục nguyên trạng (nút đang quay) nên tải lại
  window.addEventListener('pageshow', (event) => { if (event.persisted) window.location.reload() }, { once: true })
  window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${query}`)
}

/** Kết quả Google gắn vào phần # của địa chỉ khi quay về; null nếu không phải lượt quay về từ Google */
export function takeGoogleRedirect(): { token: string; from?: string } | { error: string } | null {
  const params = new URLSearchParams(window.location.hash.slice(1))
  const state = params.get('state')
  if (!state || !(params.has('access_token') || params.has('error'))) return null
  // Xóa token khỏi địa chỉ và lịch sử trình duyệt ngay
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
  const raw = sessionStorage.getItem(PENDING_KEY)
  sessionStorage.removeItem(PENDING_KEY)
  const pending = raw ? (JSON.parse(raw) as Pending) : null
  // state khác lượt đã bắt đầu ⇒ có thể là đường dẫn giả mạo, không nhận
  if (pending?.state !== state) return { error: 'Phiên đăng nhập Google không hợp lệ. Vui lòng thử lại.' }
  const token = params.get('access_token')
  if (!token) return { error: params.get('error') === 'access_denied' ? 'Bạn đã hủy đăng nhập Google.' : 'Đăng nhập Google không thành công.' }
  return { token, from: pending.from }
}

export async function googleProfile(token: string): Promise<GoogleProfile> {
  const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` } })
  if (!response.ok) throw new Error('Không lấy được thông tin tài khoản Google.')
  const info = (await response.json()) as { email: string; name?: string; picture?: string }
  return { email: info.email, name: info.name || info.email.split('@')[0], picture: info.picture, access_token: token }
}
