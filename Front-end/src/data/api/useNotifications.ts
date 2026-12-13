import { useCallback, useEffect, useState } from 'react'
import { useStore } from '../store'
import { notificationApi } from './endpoints'

export interface NotificationItem { id: string; title: string; body: string; link: string; read: boolean; created_at: string }

/**
 * Thông báo của người dùng hiện tại.
 * Chế độ API: đọc từ Notification Service (T-310; gửi riêng hoặc theo quyền của chức danh), tự làm mới mỗi 30 giây;
 * chế độ demo: thông báo trong bộ nhớ theo vai trò.
 */
export function useNotifications(roleFilter: (role: string) => boolean) {
  const { data, commit, apiMode, user } = useStore()
  const [remote, setRemote] = useState<NotificationItem[]>([])

  const load = useCallback(async () => {
    if (!apiMode || !user) return
    try {
      const rows = await notificationApi.list()
      setRemote(rows.map((n) => ({ id: n.id, title: n.title, body: n.body ?? '', link: n.link ?? '#', read: n.read, created_at: n.created_at })))
    } catch { /* mất kết nối tạm thời: giữ danh sách cũ */ }
  }, [apiMode, user])

  useEffect(() => {
    void load()
    if (!apiMode) return
    const timer = window.setInterval(() => void load(), 30_000)
    return () => window.clearInterval(timer)
  }, [load, apiMode])

  const local = data.notifications.filter((item) => roleFilter(item.user_role))
  const items: NotificationItem[] = apiMode ? remote : local

  const markRead = async (id: string) => {
    if (apiMode) { await notificationApi.read([id]).catch(() => undefined); setRemote((list) => list.map((n) => (n.id === id ? { ...n, read: true } : n))); return }
    commit((draft) => { const found = draft.notifications.find((n) => n.id === id); if (found) found.read = true })
  }
  const markAllRead = async () => {
    if (apiMode) { await notificationApi.read([]).catch(() => undefined); setRemote((list) => list.map((n) => ({ ...n, read: true }))); return }
    commit((draft) => { draft.notifications.forEach((n) => { if (roleFilter(n.user_role)) n.read = true }) })
  }
  return { items, unread: items.filter((n) => !n.read).length, markRead, markAllRead }
}
