import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, RefreshCw, Save, Send, Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react'
import { Badge } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { Alert, Card, CardHeader, EmptyState } from '../../../components/ui/Card'
import { Checkbox, Textarea } from '../../../components/ui/Form'
import { Modal } from '../../../components/ui/Overlay'
import { useToast } from '../../../components/ui/Toast'
import type { Tone } from '../../../constants/status'
import type { ApiPlanStatus, ApiPlanSuggestion, ApiPlanView } from '../../../data/api/contracts'
import { planApi } from '../../../data/api/endpoints'
import { userName } from '../../../data/selectors'
import { useStore } from '../../../data/store'
import type { EventRecord } from '../../../types/models'
import { dateTime } from '../../../utils/format'
import { applySuggestion, PlanEditor, PRIORITIES, RESOURCE_TYPES, draftFromView, payloadFromDraft, type PlanDraft, type StaffOption } from './PlanEditor'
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
  const [missing, setMissing] = useState('')
  const [reviewing, setReviewing] = useState<'approve' | 'request_revision' | null>(null)
  const [note, setNote] = useState('')
  const [suggestion, setSuggestion] = useState<ApiPlanSuggestion | null>(null)
  const [pickedTasks, setPickedTasks] = useState<number[]>([])
  // Bước 5: nhân viên thực hiện đang hoạt động (máy chủ kiểm lại qua danh bạ Identity khi lưu)
  const staff: StaffOption[] = useMemo(() => data.users
    .filter(canBeAssigned)
    .map((u) => ({ id: u.id, name: u.full_name, title: u.title })), [data.users])

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const next = await planApi.get(event.id)
      setView(next)
      setDraft(draftFromView(next))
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
  // Bước 6: tải mẫu kế hoạch theo loại hình sự kiện + gợi ý công việc từ báo giá đã xác nhận
  const suggest = async () => {
    setBusy(true)
    try {
      const next = await planApi.suggestions(event.id)
      setSuggestion(next)
      setPickedTasks(next.tasks.map((_, i) => i))
    } catch (error) {
      toast.error('Không tải được gợi ý', (error as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const applySuggested = () => {
    if (!suggestion || !draft) return
    setDraft(applySuggestion(draft, suggestion, pickedTasks))
    setSuggestion(null)
    toast.success('Đã thêm gợi ý vào kế hoạch', `${pickedTasks.length} công việc – kiểm tra rồi bấm Lưu nháp`)
  }
  const review = () => reviewing && run(() => planApi.review(event.id, reviewing, note.trim() || undefined), reviewing === 'approve' ? 'Đã xác nhận kế hoạch' : 'Đã gửi yêu cầu chỉnh sửa', () => { setReviewing(null); setNote('') })

  const resources = useMemo(() => view?.tasks.flatMap((t) => t.planned_resources ?? []) ?? [], [view])

  if (loadError) return <Alert tone="red" icon={<AlertTriangle className="size-4" />} title="Không tải được kế hoạch">{loadError} <Button size="sm" variant="secondary" icon={<RefreshCw className="size-4" />} onClick={() => void load()}>Tải lại</Button></Alert>
  if (!view || !draft) return <p className="py-10 text-center text-sm text-slate-500">Đang tải kế hoạch…</p>

  const plan = view.plan
  const canReview = isManager && event.status === 'PLAN_REVIEW' && plan?.status === 'pending_approval'
  const header = (
    <CardHeader
      title={<span className="flex flex-wrap items-center gap-2">Kế hoạch tổ chức{plan && <Badge tone={PLAN_STATUS[plan.status].tone}>{PLAN_STATUS[plan.status].label}</Badge>}{plan && <span className="text-xs font-normal text-slate-500">Phiên bản {plan.version}</span>}</span>}
      description={plan?.submitted_at ? `Gửi lúc ${dateTime(plan.submitted_at)}${plan.reviewed_at ? ` · ${plan.status === 'approved' ? 'Xác nhận' : 'Phản hồi'} bởi ${userName(data, plan.reviewed_by ?? '')} lúc ${dateTime(plan.reviewed_at)}` : ''}` : 'Lập Team dự án, chia giai đoạn, công việc, phụ thuộc và phân công người phụ trách – Quản lý xác nhận cả kế hoạch lẫn phân công'}
      action={
        view.editable ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" icon={<Sparkles className="size-4" />} disabled={busy} onClick={() => void suggest()}>Gợi ý từ mẫu & báo giá</Button>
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
      {view.editable ? (
        <PlanEditor draft={draft} onChange={setDraft} staff={staff} memberName={(id) => userName(data, id)} managerId={event.event_manager_id} />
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
        open={!!suggestion}
        onClose={() => setSuggestion(null)}
        size="lg"
        title="Gợi ý kế hoạch"
        description={suggestion?.tasks.some((t) => t.source === 'dossier') ? 'Theo đúng mục "Chi tiết sự kiện" của hồ sơ: mỗi phần khách chọn là một giai đoạn, mỗi hạng mục là một công việc. Chọn những mục muốn thêm.' : suggestion?.tasks.some((t) => t.source === 'package') ? `Công việc soạn sẵn của gói "${suggestion.template_name}". Chọn những mục muốn thêm.` : suggestion?.template_name ? `Mẫu kế hoạch "${suggestion.template_name}" + hạng mục của báo giá đã xác nhận. Chọn những mục muốn thêm.` : 'Không có mẫu cho loại hình này – dùng giai đoạn mặc định + hạng mục của báo giá đã xác nhận.'}
        footer={<><Button variant="secondary" onClick={() => setSuggestion(null)}>Hủy</Button><Button disabled={!pickedTasks.length} onClick={applySuggested}>Thêm vào kế hoạch</Button></>}
      >
        {suggestion && (
          <div className="max-h-[60vh] space-y-4 overflow-y-auto text-sm">
            <div>
              <p className="mb-1 text-xs font-semibold text-slate-600">Giai đoạn ({suggestion.phases.length}) – giai đoạn trùng tên với kế hoạch hiện tại sẽ được dùng lại</p>
              <ul className="space-y-1">{suggestion.phases.map((p, i) => <li key={i} className="rounded bg-slate-50 px-3 py-1.5"><b>{i + 1}. {p.name}</b> <span className="text-xs text-slate-500">{dateTime(p.planned_start_at)} → {dateTime(p.planned_end_at)}</span></li>)}</ul>
            </div>
            <div>
              <p className="mb-1 text-xs font-semibold text-slate-600">Công việc gợi ý</p>
              <ul className="space-y-1.5">
                {suggestion.tasks.map((t, i) => (
                  <li key={i} className="rounded border border-slate-200 px-3 py-2">
                    <Checkbox label={<span><b>{t.title}</b> <Badge tone={t.source === 'dossier' ? 'violet' : t.source === 'quotation' ? 'indigo' : t.source === 'package' ? 'green' : 'gray'} dot={false}>{t.source === 'dossier' ? 'Từ hồ sơ' : t.source === 'quotation' ? 'Từ báo giá' : t.source === 'package' ? 'Từ gói' : 'Từ mẫu'}</Badge></span>}
                      checked={pickedTasks.includes(i)} onChange={(on) => setPickedTasks((list) => (on ? [...list, i] : list.filter((x) => x !== i)))} />
                    {t.description && <p className="mt-1 pl-6 text-xs whitespace-pre-line text-slate-500">{t.description}</p>}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Modal>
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
  const groups = [...view.phases.map((p) => ({ id: p.id, phase: p })), { id: '', phase: null }]
  const titleOf = (id: string) => view.tasks.find((t) => t.id === id)?.title ?? '—'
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
      {groups.map(({ id, phase }, index) => {
        const tasks = view.tasks.filter((t) => (t.phase_id ?? '') === id)
        if (!phase && !tasks.length) return null
        return (
          <Card key={id || 'none'}>
            <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-3">
              <p className="font-semibold text-slate-900">{phase ? `${index + 1}. ${phase.name}` : 'Chưa gắn giai đoạn'}</p>
              {phase && <p className="text-xs text-slate-500">{phase.planned_start_at ? dateTime(phase.planned_start_at) : '—'} → {phase.planned_end_at ? dateTime(phase.planned_end_at) : '—'}{phase.objective ? ` · ${phase.objective}` : ''}</p>}
            </div>
            <ul className="divide-y divide-slate-100">
              {tasks.map((t) => (
                <li key={t.id} className="px-5 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium text-slate-900">{t.title}</span><Badge tone={t.priority === 'high' ? 'red' : t.priority === 'medium' ? 'amber' : 'gray'}>{label(PRIORITIES, t.priority)}</Badge></div>
                  <p className="mt-0.5 text-xs text-slate-500">{t.planned_start_at ? dateTime(t.planned_start_at) : '—'} → {t.due_date ? dateTime(t.due_date) : '—'}{t.estimated_hours ? ` · ước tính ${t.estimated_hours} giờ` : ''}</p>
                  <p className="mt-1 text-xs text-slate-700">
                    <b>Phụ trách:</b> {t.lead_id ? userName(data, t.lead_id) : <span className="text-amber-700">chưa giao</span>}
                    {t.assignee_ids.filter((id) => id !== t.lead_id).length > 0 && <> · <b>Phối hợp:</b> {t.assignee_ids.filter((id) => id !== t.lead_id).map((id) => userName(data, id)).join(', ')}</>}
                  </p>
                  {!!t.predecessor_ids?.length && <p className="mt-0.5 text-xs text-slate-600">Sau khi xong: {t.predecessor_ids.map(titleOf).join(', ')}</p>}
                  {t.deliverable && <p className="mt-0.5 text-xs text-slate-600">Bàn giao: {t.deliverable}</p>}
                  {t.description && <p className="mt-1 text-slate-600">{t.description}</p>}
                  {(t.planned_resources ?? []).length > 0 && <p className="mt-1 text-xs text-slate-600">Nguồn lực: {t.planned_resources.map((r) => `${r.name} (${r.quantity} ${r.unit})`).join(', ')}</p>}
                </li>
              ))}
            </ul>
          </Card>
        )
      })}
    </div>
  )
}
