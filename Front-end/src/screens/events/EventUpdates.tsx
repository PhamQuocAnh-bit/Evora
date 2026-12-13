// T-501 / UC-17 (T-502): bản tin cập nhật cho khách – QLSK phụ trách / Quản lý đăng (chỉ thêm, khách được báo); khách và đội xem.
import { useCallback, useEffect, useState } from 'react'
import { Megaphone, Send } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Input, Textarea } from '../../components/ui/Form'
import { closureApi, type ApiEventUpdate } from '../../data/api/closure'
import { useApi } from '../../data/api/useApi'
import { dateTime } from '../../utils/format'

export function EventUpdatesPanel({ eventId, canPost, compact = false }: { eventId: string; canPost: boolean; compact?: boolean }) {
  const api = useApi()
  const [list, setList] = useState<ApiEventUpdate[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [form, setForm] = useState({ title: '', content: '' })
  const load = useCallback(() => closureApi.updates(eventId).then((l) => { setList(l); setFailed(false) }).catch(() => setFailed(true)), [eventId])
  useEffect(() => { void load() }, [load])
  const post = () => void api.run(() => closureApi.postUpdate(eventId, form.title.trim(), form.content.trim()), 'Đã đăng bản tin – khách đã được thông báo')
    .then((ok) => { if (ok) { setForm({ title: '', content: '' }); void load() } })
  return (
    <div className={compact ? 'space-y-3' : 'space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5'}>
      <p className="flex items-center gap-2 font-semibold text-slate-900"><Megaphone className="size-4 text-slate-400" />Thông tin cập nhật</p>
      {canPost && (
        <div className="space-y-2 rounded-lg bg-slate-50 p-3">
          <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Tiêu đề bản tin" />
          <Textarea value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} placeholder="Nội dung gửi khách hàng (tiến độ, lưu ý, lịch trình…)" />
          <div className="flex justify-end"><Button size="sm" icon={<Send className="size-4" />} disabled={!form.title.trim() || !form.content.trim()} onClick={post}>Đăng cho khách</Button></div>
        </div>
      )}
      {failed ? <p className="text-sm text-red-600">Không thể tải thông tin cập nhật.</p>
        : !list ? <p className="text-sm text-slate-500">Đang tải…</p>
        : list.length ? (
          <ul className="space-y-3">
            {list.map((u) => (
              <li key={u.id} className="border-l-2 border-blue-200 pl-3">
                <p className="text-sm font-medium text-slate-900">{u.title}</p>
                <p className="text-xs text-slate-500">{dateTime(u.created_at)}</p>
                <p className="mt-1 text-sm whitespace-pre-line text-slate-700">{u.content}</p>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-slate-500">Chưa có thông tin cập nhật mới.</p>}
    </div>
  )
}
