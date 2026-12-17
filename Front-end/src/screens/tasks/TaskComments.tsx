// Góp ý của khách hàng trong công việc: khách gửi, Quản lý sự kiện / Quản lý trả lời, người được giao việc đọc.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type UIEvent } from 'react'
import { FileText, Paperclip, Send, X } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Textarea } from '../../components/ui/Form'
import { useToast } from '../../components/ui/Toast'
import { COMMENT_FILES, COMMENT_MAX_CHARS, COMMENT_MAX_FILES, taskCommentApi, type ApiTaskComment, type ApiTaskCommentThread, type CommentSender } from '../../data/api/taskComments'
import { FILE_ACCEPT, fileApi, fileProblem, type ApiFileView } from '../../data/api/tasks'
import { useCurrentUser, useStore } from '../../data/store'
import { cn, dateTime } from '../../utils/format'
import { canPreview, FilePreview } from './FilePreview'

const ROLE: Record<CommentSender, string> = { customer: 'Khách hàng', manager: 'Quản lý', event_manager: 'Quản lý sự kiện' }
/** Góp ý mới của bên kia hiện sau tối đa chừng này khi đang mở khung */
const REFRESH_MS = 10_000

export function TaskComments({ taskId }: { taskId: string }) {
  const { data, reload } = useStore()
  const user = useCurrentUser()
  const toast = useToast()
  const [thread, setThread] = useState<ApiTaskCommentThread | null>(null)
  const [failed, setFailed] = useState(false)
  const [files, setFiles] = useState<Record<string, ApiFileView>>({})
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<File[]>([])
  const [sending, setSending] = useState(false)
  // Tệp đã tải lên nhưng gửi tin lỗi: gửi lại không tải lên lần nữa
  const uploaded = useRef(new Map<File, string>())
  const picker = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLOListElement>(null)

  const load = useCallback(() => taskCommentApi.thread(taskId)
    .then((next) => {
      setThread((now) => (now && now.can_post === next.can_post && now.closed_reason === next.closed_reason && now.comments.length === next.comments.length ? now : next))
      setFailed(false)
    })
    .catch(() => setFailed(true)), [taskId])
  useEffect(() => {
    void load()
    const timer = window.setInterval(() => { if (!document.hidden) void load() }, REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load])

  const messages = thread?.comments
  const missing = messages?.some((m) => m.file_ids.some((id) => !files[id]))
  useEffect(() => {
    if (!missing) return
    fileApi.list(COMMENT_FILES, taskId).then((all) => setFiles(Object.fromEntries(all.map((f) => [f.id, f])))).catch(() => undefined)
    // Chỉ hỏi lại khi có tin mới, không lặp nếu một tệp không còn đọc được
  }, [missing, messages?.length, taskId])

  // Luôn thấy tin mới nhất (kể cả khi ảnh tải xong làm khung dài ra), trừ khi đang kéo lên đọc tin cũ
  const atEnd = useRef(true)
  const follow = useCallback(() => { const box = list.current; if (box && atEnd.current) box.scrollTo({ top: box.scrollHeight }) }, [])
  const lastTop = useRef(0)
  const onScroll = ({ currentTarget: box }: UIEvent<HTMLOListElement>) => {
    // Chỉ kéo lên mới là rời tin cuối; khung dài ra do ảnh tải xong thì không
    if (box.scrollHeight - box.scrollTop - box.clientHeight < 48) atEnd.current = true
    else if (box.scrollTop < lastTop.current) atEnd.current = false
    lastTop.current = box.scrollTop
  }
  useLayoutEffect(follow, [messages?.length, files, follow])

  const isCustomer = user.role === 'CUSTOMER'
  const eventId = data.tasks.find((t) => t.id === taskId)?.event_id
  const requestId = data.events.find((e) => e.id === eventId)?.event_request_id
  const requester = data.requests.find((r) => r.id === requestId)
  const customer = data.customers.find((c) => c.id === requester?.customer_id)?.contact_name
  const senderName = (m: ApiTaskComment) => {
    if (m.sender_id === user.id) return 'Bạn'
    const name = data.users.find((u) => u.id === m.sender_id)?.full_name ?? (m.sender_role === 'customer' ? customer : undefined)
    return name ? `${name} · ${ROLE[m.sender_role]}` : ROLE[m.sender_role]
  }

  const pick = (chosen: FileList | null) => {
    const next = [...picked]
    for (const file of chosen ?? []) {
      const problem = next.length >= COMMENT_MAX_FILES ? `Mỗi góp ý gửi tối đa ${COMMENT_MAX_FILES} tệp` : fileProblem(file)
      if (problem) { toast.error(file.name, problem); continue }
      next.push(file)
    }
    setPicked(next)
    if (picker.current) picker.current.value = ''
  }

  const ready = !sending && (!!text.trim() || !!picked.length)
  const send = async () => {
    if (!ready) return
    setSending(true)
    try {
      const ids: string[] = []
      for (const file of picked) {
        const id = uploaded.current.get(file) ?? (await fileApi.upload(file, COMMENT_FILES, taskId, 'other')).id
        uploaded.current.set(file, id)
        ids.push(id)
      }
      await taskCommentApi.send(taskId, text.trim(), ids)
      atEnd.current = true
      setText('')
      setPicked([])
      uploaded.current.clear()
      // Cập nhật số góp ý trên danh sách công việc
      void reload().catch(() => undefined)
    } catch (error) {
      toast.error('Chưa gửi được', (error as Error).message)
    } finally {
      setSending(false)
      void load()
    }
  }

  // Nội bộ: chưa có góp ý và cũng chưa gửi được thì không chiếm chỗ; khách luôn thấy lý do chưa góp ý được
  if (!isCustomer && !messages?.length && !thread?.can_post) return null
  return (
    <section className="rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-4 py-3">
        <p className="text-sm font-semibold text-slate-900">{isCustomer ? 'Góp ý của bạn' : 'Góp ý của khách hàng'}</p>
        <p className="mt-0.5 text-sm text-slate-500">{isCustomer ? 'Quản lý sự kiện sẽ đọc và trả lời bạn ở đây.' : 'Khách hàng thấy mọi nội dung ở đây. Trao đổi nội bộ ghi ở phần ghi chú bên dưới.'}</p>
      </div>

      {!thread ? (
        <p className={cn('px-4 py-6 text-center text-sm', failed ? 'text-red-600' : 'text-slate-500')}>{failed ? 'Không tải được góp ý. Hệ thống sẽ tự thử lại.' : 'Đang tải…'}</p>
      ) : !messages?.length ? (
        <p className="px-4 py-6 text-center text-sm text-slate-500">Chưa có góp ý nào.</p>
      ) : (
        <ol ref={list} onScroll={onScroll} aria-live="polite" tabIndex={0} aria-label="Nội dung góp ý" className="max-h-96 space-y-4 overflow-y-auto p-4">
          {messages.map((m) => {
            const ours = isCustomer === (m.sender_role === 'customer')
            return (
              <li key={m.id} className={cn('flex flex-col', ours ? 'items-end' : 'items-start')}>
                <p className="mb-1 text-xs text-slate-500"><span className="font-medium text-slate-700">{senderName(m)}</span> · {dateTime(m.created_at)}</p>
                {m.content && <p className={cn('max-w-[min(100%,36rem)] rounded-2xl px-4 py-2.5 text-sm break-words whitespace-pre-line', ours ? 'bg-brand-50 text-slate-900' : 'bg-slate-100 text-slate-900')}>{m.content}</p>}
                {!!m.file_ids.length && <div className={cn('mt-1.5 flex flex-wrap gap-2', ours && 'justify-end')}>{m.file_ids.map((id) => <Attachment key={id} id={id} file={files[id]} onGrow={follow} />)}</div>}
              </li>
            )
          })}
        </ol>
      )}

      {thread && (thread.can_post ? (
        <form className="border-t border-slate-100 p-4" onSubmit={(e) => { e.preventDefault(); void send() }}>
          <Textarea rows={3} value={text} maxLength={COMMENT_MAX_CHARS} aria-label="Nội dung góp ý gửi đi" onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send() } }}
            placeholder={isCustomer ? 'Bạn muốn góp ý gì cho hạng mục này?' : 'Nội dung trả lời khách hàng'} />
          {!!picked.length && (
            <ul className="mt-2 flex flex-wrap gap-2">
              {picked.map((file, i) => (
                <li key={`${file.name}-${i}`} className="flex max-w-full items-center gap-1 rounded-lg bg-slate-100 py-1 pr-1 pl-2.5 text-xs text-slate-700">
                  <span className="truncate">{file.name}</span>
                  <button type="button" disabled={sending} aria-label={`Bỏ tệp ${file.name}`} onClick={() => setPicked(picked.filter((f) => f !== file))} className="grid size-6 shrink-0 place-items-center rounded hover:bg-slate-200"><X className="size-3.5" /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex items-center justify-between gap-3">
            <input ref={picker} type="file" multiple hidden accept={FILE_ACCEPT} aria-label="Tệp đính kèm" onChange={(e) => pick(e.target.files)} />
            <Button type="button" variant="secondary" size="sm" icon={<Paperclip className="size-4" />} disabled={sending} onClick={() => picker.current?.click()}>Đính kèm tệp</Button>
            <Button type="submit" size="sm" icon={<Send className="size-4" />} disabled={!ready}>{sending ? 'Đang gửi…' : 'Gửi'}</Button>
          </div>
        </form>
      ) : <p className="border-t border-slate-100 bg-slate-50 px-4 py-3 text-sm text-slate-600">{thread.closed_reason}</p>)}
    </section>
  )
}

/** Ảnh hiện ngay trong luồng (khách hay gửi ảnh mẫu), tệp khác là một nút mở */
function Attachment({ id, file, onGrow }: { id: string; file?: ApiFileView; onGrow: () => void }) {
  const toast = useToast()
  const isImage = !!file?.mime_type?.startsWith('image/')
  const [preview, setPreview] = useState<string | null>(null)
  useEffect(() => {
    if (!isImage) return
    let live = true
    fileApi.downloadUrl(id).then(({ url }) => { if (live) setPreview(url) }).catch(() => undefined)
    return () => { live = false }
  }, [id, isImage])
  // Đường dẫn chỉ sống vài phút nên xin lại mỗi lần mở
  const [viewing, setViewing] = useState(false)
  const open = () => canPreview(file) ? setViewing(true) : void fileApi.downloadUrl(id).then(({ url }) => window.open(url, '_blank', 'noopener')).catch((error: Error) => toast.error('Không mở được tệp', error.message))
  const name = file?.original_name ?? 'Tệp đính kèm'
  const viewer = <FilePreview file={viewing && file ? { id, original_name: name, mime_type: file.mime_type } : null} onClose={() => setViewing(false)} />
  if (preview) {
    return <>{viewer}<button type="button" onClick={open} aria-label={`Mở ảnh ${name}`} className="overflow-hidden rounded-xl border border-slate-200"><img src={preview} alt={name} onLoad={onGrow} onError={() => setPreview(null)} className="h-36 w-auto max-w-60 object-cover" /></button></>
  }
  return <>{viewer}<button type="button" onClick={open} className="inline-flex max-w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:border-brand-300 hover:text-brand-700"><FileText className="size-4 shrink-0 text-slate-400" /><span className="truncate">{name}</span></button></>
}
