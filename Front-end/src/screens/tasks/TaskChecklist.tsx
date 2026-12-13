import { useCallback, useEffect, useRef, useState } from 'react'
import { ListChecks, Plus, Trash2 } from 'lucide-react'
import { useToast } from '../../components/ui/Toast'
import { useStore } from '../../data/store'
import { taskApi, type ApiChecklistItem } from '../../data/api/tasks'
import { cn } from '../../utils/format'

/**
 * Checklist cá nhân trong công việc (06/12/2026): người được giao tự chia nhỏ công việc thành các việc cần làm của mình.
 * Mỗi người chỉ thấy và sửa checklist của chính mình.
 */
export function TaskChecklist({ taskId, locked = false }: { taskId: string; locked?: boolean }) {
  const toast = useToast()
  const { reload } = useStore()
  const [items, setItems] = useState<ApiChecklistItem[] | null>(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const changed = useRef(false)

  // Tải lỗi thì báo lỗi + nút thử lại, không hiện như danh sách trống (người dùng sẽ nhập lại thành trùng)
  const load = useCallback(() => {
    setError('')
    return taskApi.checklist(taskId).then(setItems).catch((e) => setError((e as Error).message || 'Lỗi kết nối'))
  }, [taskId])
  useEffect(() => { void load() }, [load])
  // Đóng ngăn chi tiết sau khi có thay đổi ⇒ tải lại dữ liệu chung để cột "x/y việc con xong" đúng ngay
  useEffect(() => () => { if (changed.current) { changed.current = false; void reload().catch(() => undefined) } }, [reload])

  const guard = async (action: () => Promise<void>) => {
    setBusy(true)
    try { await action(); changed.current = true } catch (e) { toast.error('Không thực hiện được', (e as Error).message) } finally { setBusy(false) }
  }
  const add = () => {
    const content = draft.trim()
    if (!content) return
    void guard(async () => {
      const item = await taskApi.addChecklist(taskId, content)
      setItems((list) => [...(list ?? []), item])
      setDraft('')
    })
  }
  const toggle = (item: ApiChecklistItem) => void guard(async () => {
    const saved = await taskApi.updateChecklist(item.id, { is_done: !item.is_done })
    setItems((list) => (list ?? []).map((i) => (i.id === saved.id ? saved : i)))
  })
  const remove = (item: ApiChecklistItem) => void guard(async () => {
    await taskApi.deleteChecklist(item.id)
    setItems((list) => (list ?? []).filter((i) => i.id !== item.id))
  })

  const readOnly = busy || locked
  const done = items?.filter((i) => i.is_done).length ?? 0
  return (
    <section className="rounded-lg border border-slate-200">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-900"><ListChecks className="size-4 text-brand-600" />Checklist của tôi</p>
        {!!items?.length && <span className="text-xs text-slate-500">{done}/{items.length} việc xong</span>}
      </div>
      {error ? (
        <p className="px-4 py-3 text-sm text-red-700">Không tải được checklist: {error} <button type="button" onClick={() => void load()} className="font-semibold underline">Thử lại</button></p>
      ) : items === null ? <p className="px-4 py-3 text-sm text-slate-500">Đang tải…</p> : (
        <ul className="divide-y divide-slate-100">
          {items.map((item) => (
            <li key={item.id} className="group flex items-center gap-3 px-4 py-2">
              <input type="checkbox" checked={item.is_done} disabled={readOnly} onChange={() => toggle(item)} className="size-4 accent-brand-600" aria-label={`Hoàn thành: ${item.content}`} />
              <span className={cn('flex-1 text-sm', item.is_done ? 'text-slate-500 line-through' : 'text-slate-800')}>{item.content}</span>
              {!locked && <button type="button" onClick={() => remove(item)} disabled={busy} className="text-slate-300 opacity-0 transition group-hover:opacity-100 hover:text-red-600" aria-label={`Xóa: ${item.content}`}><Trash2 className="size-4" /></button>}
            </li>
          ))}
          {!items.length && locked && <li className="px-4 py-3 text-xs text-slate-500">Không có việc con.</li>}
          {!items.length && !locked && <li className="px-4 py-3 text-xs text-slate-500">Chia nhỏ công việc thành các bước bạn cần làm – chỉ bạn thấy checklist này.</li>}
        </ul>
      )}
      {!locked && items !== null && !error && <div className="flex items-center gap-2 border-t border-slate-100 bg-slate-50/60 px-3 py-2">
        <Plus className="size-4 shrink-0 text-brand-600" />
        <input value={draft} maxLength={300} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
          className="h-8 flex-1 bg-transparent text-sm focus:outline-none" placeholder="Thêm việc cần làm rồi Enter" aria-label="Thêm việc vào checklist" disabled={busy} />
      </div>}
    </section>
  )
}
