// Góp ý của khách hàng trong công việc đang thực hiện; Quản lý sự kiện / Quản lý trả lời, người được giao việc chỉ đọc.
import { http } from './http'

export type CommentSender = 'customer' | 'manager' | 'event_manager'
export interface ApiTaskComment {
  id: string
  task_id: string
  sender_id: string
  sender_role: CommentSender
  content: string
  file_ids: string[]
  created_at: string
}
export interface ApiTaskCommentThread {
  task_id: string
  can_post: boolean
  /** Vì sao không gửi được (null = gửi được) */
  closed_reason: string | null
  comments: ApiTaskComment[]
}

export const COMMENT_MAX_CHARS = 2000
export const COMMENT_MAX_FILES = 5
/** Loại đối tượng của tệp trong góp ý ở File Service */
export const COMMENT_FILES = 'task_comment'

export const taskCommentApi = {
  thread: (taskId: string) => http.get<ApiTaskCommentThread>('events', `/tasks/${taskId}/comments`),
  send: (taskId: string, content: string, fileIds: string[]) =>
    http.post<ApiTaskComment>('events', `/tasks/${taskId}/comments`, { content, file_ids: fileIds }),
}
