// UC-11 / UC-12 (T-306): API thực hiện & theo dõi công việc (Event) + tệp minh chứng (File Service).
import type { ApiTask } from './contracts'
import { ApiError, http } from './http'

/** GET /tasks/{id}, /tasks/mine – công việc + sự kiện + mốc thời gian */
export interface ApiTaskDetail extends ApiTask {
  phase_id?: string | null
  planned_start_at?: string | null
  event_name: string
  event_status: string
  event_manager_id: string
  started_at: string | null
  submitted_at: string | null
  confirmed_by: string | null
  confirmed_at: string | null
}

export type TaskUpdateKind = 'start' | 'progress' | 'report' | 'submit' | 'issue' | 'review' | 'remind' | 'extend' | 'reassign' | 'overdue'
export interface ApiTaskUpdate {
  id: string
  task_id: string
  kind: TaskUpdateKind
  updated_by: string
  old_status: string
  new_status: string
  old_progress: number
  new_progress: number
  note: string | null
  interim_result: string | null
  result: string | null
  created_at: string
}

export interface ApiPhaseProgress {
  id: string | null
  name: string
  planned_start_at: string | null
  planned_end_at: string | null
  percent: number
  task_count: number
  done: number
  overdue: number
  tasks: ApiTask[]
}
export interface ApiEventProgress {
  event_id: string
  overall_percent: number
  task_count: number
  done: number
  pending_review: number
  in_progress: number
  overdue: number
  phases: ApiPhaseProgress[]
}

export interface ApiFileView {
  id: string
  original_name: string
  mime_type: string | null
  file_kind: string
  size_bytes: number
  status: string
  document_type: string | null
  title: string | null
  is_customer_visible: boolean
  uploaded_by: string
  uploaded_at: string | null
}
interface UploadIntent { file_id: string; upload_url: string; method: string; content_type: string; expires_in: number }

/** Checklist cá nhân trong công việc */
export interface ApiChecklistItem { id: string; task_id: string; content: string; is_done: boolean; created_at: string; done_at: string | null }

export const taskApi = {
  mine: () => http.get<ApiTaskDetail[]>('events', '/tasks/mine'),
  checklist: (taskId: string) => http.get<ApiChecklistItem[]>('events', `/tasks/${taskId}/checklist`),
  addChecklist: (taskId: string, content: string) => http.post<ApiChecklistItem>('events', `/tasks/${taskId}/checklist`, { content }),
  updateChecklist: (id: string, input: { content?: string; is_done?: boolean }) => http.patch<ApiChecklistItem>('events', `/checklist/${id}`, input),
  deleteChecklist: (id: string) => http.del<void>('events', `/checklist/${id}`),
  detail: (id: string) => http.get<ApiTaskDetail>('events', `/tasks/${id}`),
  updates: (id: string) => http.get<ApiTaskUpdate[]>('events', `/tasks/${id}/updates`),
  progress: (eventId: string) => http.get<ApiEventProgress>('events', `/events/${eventId}/progress`),
}

/** Loại tệp / dung lượng như File Service (T-300) – kiểm trước để báo lỗi sớm; máy chủ vẫn kiểm lại nội dung */
export const FILE_ACCEPT = '.jpg,.jpeg,.png,.webp,.pdf,.docx,.xlsx'
export const FILE_MAX_BYTES = 20 * 1024 * 1024
const ALLOWED = /\.(jpe?g|png|webp|pdf|docx|xlsx)$/i

/** Lỗi phía trình duyệt trước khi tải (null = hợp lệ) */
export function fileProblem(file: File): string | null {
  if (!ALLOWED.test(file.name)) return 'Chỉ nhận tệp JPG, PNG, WEBP, PDF, DOCX, XLSX'
  if (file.size === 0) return 'Tệp rỗng'
  if (file.size > FILE_MAX_BYTES) return 'Tệp vượt quá 20 MB'
  return null
}

export const fileApi = {
  list: (entityType: string, entityId: string) => http.get<ApiFileView[]>('files', `?entity_type=${entityType}&entity_id=${entityId}`),
  downloadUrl: (id: string) => http.get<{ url: string }>('files', `/${id}/download-url`),
  remove: (id: string) => http.del<void>('files', `/${id}`),
  /** Xin URL ký → PUT nội dung → hoàn tất (File kiểm loại thật, macro Office…). Lỗi giữ nguyên thông điệp tiếng Việt của File. */
  async upload(file: File, entityType: string, entityId: string, documentType: string) {
    const intent = await http.post<UploadIntent>('files', '/upload-intents', { file_name: file.name, size_bytes: file.size, entity_type: entityType, entity_id: entityId, document_type: documentType })
    let put: Response
    try {
      put = await fetch(intent.upload_url, { method: intent.method || 'PUT', headers: { 'content-type': intent.content_type }, body: file, credentials: 'omit' })
    } catch {
      throw new ApiError(0, 'NETWORK_ERROR', 'Không tải được tệp lên – kiểm tra kết nối rồi thử lại')
    }
    if (!put.ok) {
      const body = await put.json().catch(() => null) as { code?: string; message?: string } | null
      throw new ApiError(put.status, body?.code ?? 'UPLOAD_FAILED', body?.message ?? 'Không tải được tệp lên', body?.message)
    }
    // Máy chủ trả `file_id` (không phải `id`)
    const done = await http.post<{ file_id: string; status: string }>('files', `/${intent.file_id}/complete`)
    return { id: done.file_id, status: done.status }
  },
}
