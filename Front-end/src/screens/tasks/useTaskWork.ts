import { useCallback, useEffect, useState } from 'react'
import { fileApi, taskApi, type ApiFileView, type ApiTaskDetail, type ApiTaskUpdate } from '../../data/api/tasks'

/**
 * Chế độ API (T-306): chi tiết công việc + lịch sử cập nhật + báo cáo kết quả hiện hành + tệp của báo cáo đó.
 * Báo cáo hiện hành = bản `report` mới nhất tạo SAU lần gửi xác nhận / QLSK xem xét gần nhất (yêu cầu làm lại thì báo cáo mới).
 */
export function useTaskWork(taskId: string | null, enabled: boolean) {
  const [detail, setDetail] = useState<ApiTaskDetail | null>(null)
  const [updates, setUpdates] = useState<ApiTaskUpdate[]>([])
  const [files, setFiles] = useState<ApiFileView[]>([])
  const [error, setError] = useState<string | null>(null)
  // UC-12 10a: không tải được minh chứng ⇒ báo rõ (không coi là 'không có tệp')
  const [filesError, setFilesError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    if (!enabled || !taskId) return
    setLoading(true)
    setError(null)
    try {
      const [d, u] = await Promise.all([taskApi.detail(taskId), taskApi.updates(taskId)])
      setDetail(d)
      setUpdates(u)
      const report = currentReport(u) ?? submittedReport(u)
      setFilesError(null)
      try {
        setFiles(report ? await fileApi.list('task_progress', report.id) : [])
      } catch (e) {
        setFiles([])
        setFilesError((e as Error).message)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [taskId, enabled])

  useEffect(() => { void load() }, [load])

  // report: báo cáo đang soạn (nhân viên); shown: báo cáo đang hiển thị tệp (đang soạn, hoặc đã gửi khi chờ xác nhận / đã xong)
  return { detail, updates, files, filesError, error, loading, reload: load, report: currentReport(updates), shown: currentReport(updates) ?? submittedReport(updates), lastReview: lastRevision(updates) }
}

/** Lịch sử sắp mới nhất trước (máy chủ trả DESC) */
export function currentReport(updates: ApiTaskUpdate[]): ApiTaskUpdate | null {
  for (const u of updates) {
    if (u.kind === 'report') return u
    if (u.kind === 'submit' || u.kind === 'review') return null
  }
  return null
}

/** Báo cáo đã gửi gần nhất (để QLSK xem kết quả + minh chứng khi "Chờ xác nhận") */
export function submittedReport(updates: ApiTaskUpdate[]): ApiTaskUpdate | null {
  const submitIndex = updates.findIndex((u) => u.kind === 'submit')
  if (submitIndex < 0) return null
  return updates.slice(submitIndex + 1).find((u) => u.kind === 'report') ?? null
}

/** Yêu cầu bổ sung / chỉnh sửa gần nhất (nếu lần xem xét gần nhất là trả lại) */
export function lastRevision(updates: ApiTaskUpdate[]): ApiTaskUpdate | null {
  const review = updates.find((u) => u.kind === 'review')
  return review && review.new_status !== 'done' ? review : null
}
