import { useCallback, useEffect, useRef, useState } from 'react'
import { useToast } from '../../components/ui/Toast'
import { useStore } from '../store'
import { notificationApi } from './endpoints'

export interface NotificationItem { id: string; title: string; body: string; link: string; read: boolean; created_at: string }

/**
 * Thông báo của người dùng hiện tại.
 * Chế độ API: đọc từ Notification Service (T-310; gửi riêng hoặc theo quyền của chức danh), tự làm mới mỗi 10 giây và khi quay lại tab,
 * thông báo mới đến lúc đang mở trang thì hiện thêm hộp nổi;
 * chế độ demo: thông báo trong bộ nhớ theo vai trò.
 */
export function useNotifications(roleFilter: (role: string) => boolean) {
  const { data, commit, apiMode, user } = useStore()
  const [remote, setRemote] = useState<NotificationItem[]>([])
  // Danh sách chỉ trả các thông báo gần nhất, nên số chưa đọc phải lấy từ API đếm riêng
  const [total, setTotal] = useState<number | null>(null)
  const toast = useToast()
  const toastRef = useRef(toast)
  toastRef.current = toast
  // Thông báo đã biết của lần tải trước; null = lần tải đầu, không hiện hộp nổi cho thông báo cũ
  const known = useRef<Set<string> | null>(null)

  const load = useCallback(async () => {
    if (!apiMode || !user) return
    try {
      const [rows, count] = await Promise.all([notificationApi.list(), notificationApi.unreadCount().catch(() => null)])
      setTotal(count?.unread ?? null)
      const fresh = known.current ? rows.filter((n) => !n.read && !known.current?.has(n.id)) : []
      known.current = new Set([...(known.current ?? []), ...rows.map((n) => n.id)])
      for (const n of fresh.slice(0, 2).reverse()) toastRef.current.info(n.title, n.body ?? undefined)
      setRemote(rows.map((n) => ({ id: n.id, title: n.title, body: n.body ?? '', link: n.link ?? '#', read: n.read, created_at: n.created_at })))
    } catch { /* mất kết nối tạm thời: giữ danh sách cũ */ }
  }, [apiMode, user])

  useEffect(() => {
    known.current = null
    void load()
    if (!apiMode) return
    const refresh = () => { if (!document.hidden) void load() }
    const timer = window.setInterval(refresh, 10_000)
    document.addEventListener('visibilitychange', refresh)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [load, apiMode])

  const local = data.notifications.filter((item) => roleFilter(item.user_role))
  const items: NotificationItem[] = apiMode ? remote : local

  const markRead = async (id: string) => {
    if (apiMode) {
      const wasUnread = remote.some((n) => n.id === id && !n.read)
      await notificationApi.read([id]).catch(() => undefined)
      if (wasUnread) setTotal((value) => (value === null ? null : Math.max(0, value - 1)))
      setRemote((list) => list.map((n) => (n.id === id ? { ...n, read: true } : n)))
      return
    }
    commit((draft) => { const found = draft.notifications.find((n) => n.id === id); if (found) found.read = true })
  }
  const markAllRead = async () => {
    if (apiMode) { await notificationApi.read([]).catch(() => undefined); setTotal(0); setRemote((list) => list.map((n) => ({ ...n, read: true }))); return }
    commit((draft) => { draft.notifications.forEach((n) => { if (roleFilter(n.user_role)) n.read = true }) })
  }
  const listed = items.filter((n) => !n.read).length
  return { items, unread: apiMode ? total ?? listed : listed, markRead, markAllRead }
}
