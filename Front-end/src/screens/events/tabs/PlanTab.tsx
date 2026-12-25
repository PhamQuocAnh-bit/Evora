import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, FileText, Plus, RefreshCw, Save, Send, Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react'
import { Badge } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { Alert, Card, CardHeader, EmptyState } from '../../../components/ui/Card'
import { Textarea } from '../../../components/ui/Form'
import { Modal } from '../../../components/ui/Overlay'
import { useToast } from '../../../components/ui/Toast'
import type { Tone } from '../../../constants/status'
import type { ApiPlanStatus, ApiPlanView } from '../../../data/api/contracts'
import { planApi } from '../../../data/api/endpoints'
import { quotationCode } from '../../../data/api/mapping'
import { userName } from '../../../data/selectors'
import { useStore } from '../../../data/store'
import type { EventRecord } from '../../../types/models'
import { dateTime } from '../../../utils/format'
import { PlanEditor } from './PlanEditor'
import { aiAdditions, applySuggestion, draftFromView, itemSummary, payloadFromDraft, RESOURCE_TYPES, totalResources, uncoveredItems, type PlanDraft, type StaffOption } from './planDraft'
import { PlanTableView } from './PlanTable'
import { canBeAssigned } from '../../../constants/roles'

const PLAN_STATUS: Record<ApiPlanStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Bản nháp', tone: 'gray' },
  pending_approval: { label: 'Chờ xác nhận', tone: 'amber' },
  approved: { label: 'Đã xác nhận', tone: 'green' },
  revision_requested: { label: 'Yêu cầu chỉnh sửa', tone: 'red' },
}
const label = (list: { value: string; label: string }[], value: string) => list.find((item) => item.value === value)?.label ?? value

/** UC-08 lập kế hoạch (QLSK phụ trách) · UC-09 xác nhận / yêu cầu chỉnh sửa (Quản lý) – chế độ API */
export function PlanTab({ event, isOwner, isManager }: { event: EventRecord; isOwner: boolean; isManager: boolean }) {
  const { data, reload } = useStore()
  const toast = useToast()
  const [view, setView] = useState<ApiPlanView | null>(null)
  const [draft, setDraft] = useState<PlanDraft | null>(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [missing, setMissing] = useState('')
  const [reviewing, setReviewing] = useState<'approve' | 'request_revision' | null>(null)
  const [note, setNote] = useState('')
  // Kế hoạch vừa dựng sẵn từ báo giá, chưa lưu
  const [prefilled, setPrefilled] = useState(false)
  // Bước 5: nhân viên thực hiện đang hoạt động (máy chủ kiểm lại qua danh bạ Identity khi lưu)
  const staff: StaffOption[] = useMemo(() => data.users
    .filter(canBeAssigned)
    .map((u) => ({ id: u.id, name: u.full_name, title: u.title })), [data.users])

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const next = await planApi.get(event.id)
      let start = draftFromView(next)
      // Kế hoạch còn trống: dựng sẵn theo báo giá đã chốt – mỗi mục là một giai đoạn, mỗi hạng mục chia thành các công việc phải làm
      const fromQuote = next.editable && !next.phases.length && !next.tasks.length
      if (fromQuote) start = applySuggestion(start, await planApi.suggestions(event.id))
      setPrefilled(fromQuote)
      setView(next)
      setDraft(start)
    } catch (error) {
      // UC-09 4a: không tải được kế hoạch → cho tải lại
      setLoadError((error as Error).message)
    }
  }, [event.id])
  useEffect(() => { void load() }, [load, event.status])

  const run = async (action: () => Promise<unknown>, success: string, after?: () => void) => {
    setBusy(true)
    setMissing('')
    try {
      await action()
      toast.success(success)
      after?.()
      await reload()
      await load()
    } catch (error) {
      const message = (error as Error).message
      // UC-08 11a: máy chủ liệt kê thông tin còn thiếu
      // Danh sách đầy đủ nằm ở khung cảnh báo đầu trang; thông báo nổi chỉ nêu số mục để không che biểu mẫu
      if (message.startsWith('Kế hoạch còn thiếu')) {
        setMissing(message)
        toast.error('Chưa gửi được kế hoạch', `Còn ${message.split('; ').length} mục thiếu – xem danh sách ở đầu trang.`)
      } else toast.error('Không thực hiện được', message)
    } finally {
      setBusy(false)
    }
  }
  const save = () => draft && run(() => planApi.save(event.id, payloadFromDraft(draft)), 'Đã lưu nháp kế hoạch')
  // Lưu xong thì nạp lại bản nháp theo máy chủ (có id) trước khi gửi – gửi bị từ chối (11a) thì lần lưu sau không tạo trùng công việc
  const submit = () => draft && run(async () => {
    const saved = await planApi.save(event.id, payloadFromDraft(draft))
    setView(saved)
    setDraft(draftFromView(saved))
    await planApi.submit(event.id)
  }, 'Đã gửi kế hoạch cho Quản lý')
  // Đưa lại các hạng mục báo giá còn thiếu vào kế hoạch (vd. đã lỡ xóa công việc)
  const addMissing = async (itemIds: string[]) => {
    setBusy(true)
    try {
      const suggestion = await planApi.suggestions(event.id)
      setDraft((current) => current && applySuggestion(current, suggestion, itemIds))
      toast.success('Đã thêm vào kế hoạch', `${itemIds.length} hạng mục – phân công rồi bấm Lưu nháp`)
    } catch (error) {
      toast.error('Không tải được hạng mục báo giá', (error as Error).message)
    } finally {
      setBusy(false)
    }
  }
  // EV-S12: AI đề xuất việc còn thiếu; chỉ thêm vào bản nháp, QLSK kiểm lại rồi mới Lưu nháp
  const suggestWithAi = async () => {
    if (!draft) return
    setBusy(true)
    setAiBusy(true)
    try {
      const extra = aiAdditions(draft, await planApi.aiSuggestions(event.id))
      if (!extra.tasks.length) {
        toast.success('AI không đề xuất thêm việc', 'Kế hoạch hiện tại đã bao quát các hạng mục báo giá')
        return
      }
      setDraft((current) => current && applySuggestion(current, extra))
      toast.success(`AI đã thêm ${extra.tasks.length} công việc`, 'Các việc có nhãn "AI gợi ý" – kiểm tra, phân công rồi bấm Lưu nháp')
    } catch (error) {
      toast.error('Chưa lấy được gợi ý từ AI', (error as Error).message)
    } finally {
      setBusy(false)
      setAiBusy(false)
    }
  }
  const review = () => reviewing && run(() => planApi.review(event.id, reviewing, note.trim() || undefined), reviewing === 'approve' ? 'Đã xác nhận kế hoạch' : 'Đã gửi yêu cầu chỉnh sửa', () => { setReviewing(null); setNote('') })

  const resources = useMemo(() => totalResources(view?.tasks ?? []), [view])

  if (loadError) return <Alert tone="red" icon={<AlertTriangle className="size-4" />} title="Không tải được kế hoạch">{loadError} <Button size="sm" variant="secondary" icon={<RefreshCw className="size-4" />} onClick={() => void load()}>Tải lại</Button></Alert>
  if (!view || !draft) return <p className="py-10 text-center text-sm text-slate-500">Đang tải kế hoạch…</p>

  const plan = view.plan
  const canReview = isManager && event.status === 'PLAN_REVIEW' && plan?.status === 'pending_approval'
  const items = view.quotation?.items ?? []
  const uncovered = uncoveredItems(items, view.editable ? draft.tasks.map((t) => t.itemId) : view.tasks.map((t) => t.quotation_item_id))
  const basis = items.length ? `Căn cứ báo giá ${quotationCode(event.event_request_id)} · v${view.quotation.version}` : ''
  const header = (
    <CardHeader
      title={<span className="flex flex-wrap items-center gap-2">Kế hoạch tổ chức{plan && <Badge tone={PLAN_STATUS[plan.status].tone}>{PLAN_STATUS[plan.status].label}</Badge>}{plan && <span className="text-xs font-normal text-slate-500">Phiên bản {plan.version}</span>}</span>}
      description={[basis, plan?.submitted_at && `Gửi lúc ${dateTime(plan.submitted_at)}`, plan?.reviewed_at && `${plan.status === 'approved' ? 'Xác nhận' : 'Phản hồi'} bởi ${userName(data, plan.reviewed_by ?? '')} lúc ${dateTime(plan.reviewed_at)}`].filter(Boolean).join(' · ')}
      action={
        view.editable ? (
          <div className="flex flex-wrap gap-2">
            {items.length > 0 && <Button variant="secondary" icon={<Sparkles className="size-4" />} disabled={busy} title="AI đề xuất các việc còn thiếu theo báo giá (có thể mất khoảng 1 phút); bạn kiểm tra trước khi lưu" onClick={() => void suggestWithAi()}>{aiBusy ? 'AI đang gợi ý…' : 'Gợi ý bằng AI'}</Button>}
            <Button variant="secondary" icon={<Save className="size-4" />} disabled={busy} onClick={save}>Lưu nháp</Button>
            <Button icon={<Send className="size-4" />} disabled={busy} onClick={submit}>Gửi kế hoạch</Button>
          </div>
        ) : canReview ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" icon={<ThumbsDown className="size-4" />} disabled={busy} onClick={() => setReviewing('request_revision')}>Yêu cầu chỉnh sửa</Button>
            <Button variant="success" icon={<ThumbsUp className="size-4" />} disabled={busy} onClick={() => setReviewing('approve')}>Xác nhận kế hoạch</Button>
          </div>
        ) : undefined
      }
    />
  )

  return (
    <div className="space-y-5">
      <Card>{header}</Card>
      {plan?.status === 'revision_requested' && plan.review_note && <Alert tone="red" icon={<AlertTriangle className="size-4" />} title="Quản lý yêu cầu chỉnh sửa">{plan.review_note}</Alert>}
      {missing && <Alert tone="amber" icon={<AlertTriangle className="size-4" />} title="Chưa gửi được kế hoạch"><ul className="list-disc pl-5">{missing.replace(/^Kế hoạch còn thiếu:\s*/, '').split('; ').map((item) => <li key={item}>{item}</li>)}</ul></Alert>}
      {view.editable && prefilled && (
        <Alert tone="blue" icon={<FileText className="size-4" />} title={items.length ? 'Kế hoạch đã được lập sẵn theo báo giá' : 'Kế hoạch đã được lập sẵn theo hồ sơ'}>
          {draft.phases.length} giai đoạn, {draft.tasks.length} công việc. Việc còn lại: thêm người vào team, phân công, chỉnh thời gian rồi bấm <b>Lưu nháp</b>.
        </Alert>
      )}
      {uncovered.length > 0 && (view.editable || canReview) && (
        <Alert tone="amber" icon={<AlertTriangle className="size-4" />} title={`${uncovered.length} hạng mục báo giá chưa có trong kế hoạch`}>
          <ul className="list-disc pl-5">{uncovered.map((item) => <li key={item.id}><b className="font-medium">{item.item_name}</b> – {itemSummary(item)}</li>)}</ul>
          {view.editable && <Button className="mt-2" size="sm" variant="secondary" disabled={busy} icon={<Plus className="size-4" />} onClick={() => void addMissing(uncovered.map((item) => item.id))}>Thêm vào kế hoạch</Button>}
        </Alert>
      )}
      {view.editable ? (
        <PlanEditor eventId={event.id} items={items} draft={draft} onChange={setDraft} staff={staff} memberName={(id) => userName(data, id)} managerId={event.event_manager_id} />
      ) : !view.phases.length && !view.tasks.length ? (
        <EmptyState title="Chưa có kế hoạch" description={isOwner ? 'Kế hoạch chỉ chỉnh sửa được khi sự kiện ở trạng thái Chờ lập kế hoạch.' : 'Quản lý sự kiện chưa lập kế hoạch.'} />
      ) : (
        <PlanReadOnly view={view} />
      )}
      {resources.length > 0 && !view.editable && (
        <Card>
          <CardHeader title="Tổng hợp nguồn lực dự kiến" description={`${resources.length} mục`} />
          <ul className="grid gap-2 p-5 text-sm sm:grid-cols-2">{resources.map((r, i) => <li key={i} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2"><span><Badge tone="indigo" dot={false}>{label(RESOURCE_TYPES, r.type)}</Badge> {r.name}</span><span className="tabular-nums">{r.quantity} {r.unit}</span></li>)}</ul>
        </Card>
      )}
      <Modal
        open={!!reviewing}
        onClose={() => { setReviewing(null); setNote('') }}
        title={reviewing === 'approve' ? 'Xác nhận kế hoạch?' : 'Yêu cầu chỉnh sửa kế hoạch'}
        description={reviewing === 'approve' ? 'Kế hoạch và phân công có hiệu lực: sự kiện chuyển sang Đã phân công, Quản lý sự kiện và từng nhân viên được giao nhận thông báo.' : 'Kế hoạch được trả lại cho Quản lý sự kiện kèm nội dung cần chỉnh sửa.'}
        footer={<><Button variant="secondary" onClick={() => { setReviewing(null); setNote('') }}>Hủy</Button><Button variant={reviewing === 'approve' ? 'success' : 'danger'} disabled={busy || (reviewing === 'request_revision' && !note.trim())} title={reviewing === 'request_revision' && !note.trim() ? 'Nhập nội dung cần chỉnh sửa' : undefined} onClick={review}>{reviewing === 'approve' ? 'Xác nhận' : 'Gửi yêu cầu chỉnh sửa'}</Button></>}
      >
        <Textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder={reviewing === 'approve' ? 'Ý kiến (không bắt buộc)' : 'Nội dung cần chỉnh sửa và lưu ý *'} />
      </Modal>
    </div>
  )
}

function PlanReadOnly({ view }: { view: ApiPlanView }) {
  const { data } = useStore()
  return (
    <div className="space-y-4">
      {view.plan?.summary && <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700">{view.plan.summary}</p>}
      {(view.team ?? []).length > 0 && (
        <Card>
          <CardHeader title="Team dự án" description={`${view.team.length} thành viên`} />
          <ul className="grid gap-2 p-5 text-sm sm:grid-cols-2">
            {view.team.map((m) => <li key={m.user_id} className="flex justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2"><span className="font-medium text-slate-900">{userName(data, m.user_id)}</span><span className="text-slate-500">{m.project_role ?? '—'}</span></li>)}
          </ul>
        </Card>
      )}
      <PlanTableView view={view} nameOf={(id) => userName(data, id)} />
    </div>
  )
}
