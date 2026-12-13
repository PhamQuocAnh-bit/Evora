// Cập nhật tức thì (SSE) từ Event Service: một kết nối dùng chung cho cả ứng dụng.
// Tin nhắn: { kind: 'request', id, status, held_by, held_until } – màn hình nhận được thì làm mới dữ liệu liên quan.
import { useEffect, useRef } from 'react'
import { API_MODE, apiUrl, session } from './http'
import { requestApi } from './endpoints'

export interface LiveMessage { kind: 'request'; id: string; status: string | null; held_by: string | null; held_until: string | null }

type Listener = (message: LiveMessage) => void
const listeners = new Set<Listener>()
let source: EventSource | null = null
let retry: number | undefined

function connect() {
  if (source || !API_MODE || !listeners.size) return
  const token = session.accessToken()
  if (!token) return
  source = new EventSource(apiUrl('events', `/live?access_token=${encodeURIComponent(token)}`))
  source.addEventListener('update', (event) => {
    try {
      const message = JSON.parse((event as MessageEvent<string>).data) as LiveMessage
      listeners.forEach((listener) => listener(message))
    } catch { /* bỏ qua tin hỏng */ }
  })
  source.onerror = () => {
    // Mất kết nối hoặc token hết hạn: đóng, làm mới token bằng một lời gọi API rồi nối lại
    source?.close()
    source = null
    window.clearTimeout(retry)
    retry = window.setTimeout(async () => {
      await requestApi.holds().catch(() => undefined)
      connect()
    }, 3000)
  }
}

function disconnectIfIdle() {
  if (listeners.size) return
  window.clearTimeout(retry)
  source?.close()
  source = null
}

/** Nhận tin cập nhật tức thì (chỉ nhân viên xem được mọi yêu cầu mới được máy chủ cho kết nối) */
export function useLive(handler: Listener, enabled = true) {
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => {
    if (!enabled || !API_MODE) return
    const listener: Listener = (message) => ref.current(message)
    listeners.add(listener)
    connect()
    return () => { listeners.delete(listener); disconnectIfIdle() }
  }, [enabled])
}
