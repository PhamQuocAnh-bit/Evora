import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { AlertTriangle, Save, Send } from 'lucide-react'
import { NotFound } from '../../app/guards'
import { stageLink } from '../../app/lifecycle'
import { can, PERM } from '../../app/permissions'
import { PageHeader } from '../../components/layout/PageHeader'
import { Button } from '../../components/ui/Button'
import { Alert, Card, CardHeader } from '../../components/ui/Card'
import { Field, Input, Select, Textarea } from '../../components/ui/Form'
import { ConfirmDialog } from '../../components/ui/Overlay'
import { useToast } from '../../components/ui/Toast'
import { quotationApi, requestApi, type QuotationPayload } from '../../data/api/endpoints'
import { dossierQuoteLines } from '../requests/supportScope'
import { useApi } from '../../data/api/useApi'
import { useReloadOnMiss } from '../../data/api/useReloadOnMiss'
import { quotationBreakdown, quotationCost } from '../../data/selectors'
import { financeCheck, MARGIN_MIN, packageApi, templateCodeFor, type ApiPackage } from '../../data/api/operations'
import { itemsFromTemplate, MarginPanel, orderByGroup, QuotationItemsEditor, QuoteAdjustmentsEditor, StaffingNotice, TemplatePicker, useTemplates } from './QuotationItemsEditor'
import { useCurrentUser, useStore } from '../../data/store'
import type { Quotation, QuotationItem, QuoteAdjustment, QuoteCharge } from '../../types/models'
import { date, money, toInputDate, uid } from '../../utils/format'

// Bộ khởi đầu khi chưa chọn mẫu theo loại sự kiện (GĐ6: chọn mẫu ở thẻ "Mẫu báo giá theo loại sự kiện")
const TEMPLATES: Omit<QuotationItem, 'id'>[] = [
  { category: 'Địa điểm', name: 'Thuê địa điểm & setup', unit: 'Gói', quantity: 1, days: 1, unit_price: 0, unit_cost: 0, details: [] },
  { category: 'Kỹ thuật', name: 'Âm thanh - ánh sáng - LED', unit: 'Gói', quantity: 1, days: 1, unit_price: 0, unit_cost: 0, details: [] },
  { category: 'Kỹ thuật', name: 'Sân khấu & trang trí', unit: 'Gói', quantity: 1, days: 1, unit_price: 0, unit_cost: 0, details: [] },
  { category: 'Nhân sự', name: 'MC chuyên nghiệp', unit: 'Người', quantity: 1, days: 1, unit_price: 0, unit_cost: 0, details: [] },
]

const parseNum = (value: string) => Number(value.replace(/\D/g, '')) || 0

/**
 * Rà FE UC-05 (cùng lớp lỗi T-709): báo giá / yêu cầu / phiếu đánh giá tạo sau lúc đăng nhập không có trong store.
 * Trước đây mở /quotations/:id/edit khi chưa có ⇒ trang lặng lẽ thành "tạo báo giá mới". Nay tải lại một lần trước khi
 * dựng biểu mẫu (các ô khởi tạo từ dữ liệu nguồn nên chỉ dựng khi đã có); vẫn không có báo giá ⇒ NotFound.
 */
export function QuotationEditorPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { data } = useStore()
  const requestParam = params.get('request') ?? undefined
  const req = requestParam ? data.requests.find((item) => item.id === requestParam) : undefined
  const found = id
    ? data.quotations.some((item) => item.id === id)
    : !requestParam || (!!req && (req.status !== 'EVALUATED' || data.evaluations.some((item) => item.event_request_id === requestParam)))
  const lookup = useReloadOnMiss(id ?? requestParam, found)
  if (lookup === 'loading') return <p className="py-16 text-center text-sm text-slate-500">Đang tải…</p>
  if (id && lookup === 'missing') return <NotFound />
  return <QuotationEditor key={id ?? requestParam ?? 'new'} />
}

function QuotationEditor() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { data, commit } = useStore()
  const user = useCurrentUser()
  const navigate = useNavigate()
  const toast = useToast()
  const api = useApi()
  const api_mode = () => api.apiMode

  const source = id ? data.quotations.find((item) => item.id === id) : undefined
  const requestId = source?.event_request_id ?? params.get('request') ?? ''
  // Chỉ hồ sơ mình phụ trách (người giám sát: mọi hồ sơ) – máy chủ kiểm lại
  const eligible = data.requests.filter((item) => (item.status === 'EVALUATED' && (!api.apiMode || can(user, PERM.EVENT_SUPERVISE) || item.assigned_manager_id === user.id)) || item.id === requestId)
  const selectedRequest = requestId
  // Đổi hồ sơ ⇒ đổi đường dẫn, biểu mẫu dựng lại từ đầu (key theo hồ sơ): không mang hạng mục của khách trước sang khách sau
  const selectRequest = (next: string) => navigate(next ? `/app/quotations/new?request=${next}` : '/app/quotations/new', { replace: true })
  const request = data.requests.find((item) => item.id === selectedRequest)
  const evaluation = data.evaluations.filter((item) => item.event_request_id === selectedRequest).at(-1)
  const versions = data.quotations.filter((item) => item.event_request_id === selectedRequest)
  // Sửa báo giá đã gửi sẽ tạo phiên bản mới (FR-16, FR-17)
  const isNewVersion = !!source && source.status !== 'DRAFT'
  const version = source && !isNewVersion ? source.version : (versions.reduce((max, item) => Math.max(max, item.version), 0) + 1)
  const code = source?.quotation_code ?? versions[0]?.quotation_code ?? `BG-${(request?.code.split('-').at(-1)) ?? ''}`
  const lastResponse = source && data.quotationResponses.filter((item) => item.quotation_id === source.id).at(-1)

  const [items, setItems] = useState<QuotationItem[]>(() => source ? structuredClone(source.items) : TEMPLATES.map((item) => ({ ...item, id: uid('qi') })))
  // GĐ6: mẫu báo giá theo loại sự kiện (API), mã mẫu đã áp dụng
  const templates = useTemplates(api_mode())
  const [templateCode, setTemplateCode] = useState(source?.template_code)
  const [discount, setDiscount] = useState(String(source?.discount ?? 0))
  const [vat, setVat] = useState(String(source?.vat_rate ?? 8))
  const [validUntil, setValidUntil] = useState(toInputDate(source && !isNewVersion ? source.valid_until : new Date(Date.now() + 14 * 86400000).toISOString()))
  // UC-05 bước 10: phương thức thanh toán, các giai đoạn / thời hạn thanh toán, điều kiện cung cấp, nội dung khách cần lưu ý
  const [paymentMethod, setPaymentMethod] = useState(source?.payment_method ?? 'Chuyển khoản ngân hàng')
  const [schedule, setSchedule] = useState(source?.payment_schedule ?? source?.payment_terms ?? 'Đặt cọc 40% khi ký hợp đồng, 50% trước sự kiện 7 ngày, 10% sau nghiệm thu.')
  const [conditions, setConditions] = useState(source?.service_conditions ?? '')
  const [customerNotes, setCustomerNotes] = useState(source?.customer_notes ?? '')
  const [note, setNote] = useState(source?.note ?? '')
  // Bước 10, 12: chi phí tổng hợp, điều chỉnh khác, chi phí đã bao gồm / chưa bao gồm
  const [charges, setCharges] = useState<QuoteCharge[]>(() => (source?.extra_charges ?? []).map(({ name, mode, value }) => ({ name, mode, value })))
  const [adjustments, setAdjustments] = useState<QuoteAdjustment[]>(() => source?.adjustments ?? [])
  const [included, setIncluded] = useState(source?.included_costs ?? '')
  const [excluded, setExcluded] = useState(source?.excluded_costs ?? '')
  // Bước 6–7: báo giá mới tự chọn mẫu theo loại hình sự kiện của hồ sơ (vẫn đổi được ở thẻ "Mẫu báo giá")
  const [autoTemplate, setAutoTemplate] = useState(!source)
  // Gói sự kiện cố định: báo giá mới của hồ sơ có gói ⇒ đúng hạng mục + VAT của gói (Quản lý vẫn chỉnh được)
  const [fromPackage, setFromPackage] = useState<ApiPackage | null>(null)
  useEffect(() => {
    if (source || !request?.package_id || !api_mode()) return
    let alive = true
    packageApi.get(request.package_id).then((pkg) => {
      if (!alive) return
      setFromPackage(pkg)
      setItems(pkg.items.map((i) => ({ id: uid('qi'), name: i.item_name, description: i.description ?? undefined, unit: i.unit ?? 'Gói', quantity: i.quantity, days: i.days, unit_price: i.unit_price, unit_cost: i.unit_cost ?? 0, category: i.category ?? undefined, details: i.details ?? [], note: i.note ?? undefined })))
      setVat(String(pkg.vat_rate))
      setTemplateCode(undefined)
    }).catch(() => undefined)
    return () => { alive = false }
  }, [source, request?.package_id]) // eslint-disable-line react-hooks/exhaustive-deps
  // 06/12/2026: báo giá mới (không theo gói) điền sẵn theo mục 4 "Chi tiết sự kiện" của hồ sơ – phần = mục, hạng mục = dòng
  const [fromDossier, setFromDossier] = useState<{ category: string; name: string }[] | null>(null)
  const [dossierChecked, setDossierChecked] = useState(!!source || !api_mode())
  const applyDossier = (lines: { category: string; name: string }[]) => {
    setItems(lines.map((l) => ({ id: uid('qi'), category: l.category, name: l.name, unit: 'Gói', quantity: 1, days: 1, unit_price: 0, unit_cost: 0, details: [] })))
    setTemplateCode(undefined)
  }
  useEffect(() => {
    if (source || !api_mode() || !request || request.package_id) { setDossierChecked(true); return }
    let alive = true
    requestApi.get(request.id).then((r) => {
      if (!alive) return
      const lines = dossierQuoteLines(r.request_scope, r.support_areas ?? [], r.area_details ?? {})
      if (lines.length) { setFromDossier(lines); setAutoTemplate(false); applyDossier(lines) }
    }).catch(() => undefined).finally(() => { if (alive) setDossierChecked(true) })
    return () => { alive = false }
  }, [source, request?.id, request?.package_id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // Hồ sơ đã áp dụng gói ⇒ dùng hạng mục của gói (effect bên dưới), không tự chọn mẫu theo loại sự kiện
    // Hồ sơ có chi tiết ⇒ báo giá theo hồ sơ, không tự chọn mẫu
    if (!dossierChecked || fromDossier || !autoTemplate || !templates.length || !request || request.package_id) return
    setAutoTemplate(false)
    const match = templates.find((t) => t.code === templateCodeFor(request.event_type))
    if (!match) return
    setItems(itemsFromTemplate(match, request.guest_count || match.base_guests))
    setTemplateCode(match.code)
    toast.info('Đã chọn mẫu báo giá theo loại hình sự kiện', `${match.name} – kiểm tra lại nhóm, hạng mục và đơn giá`)
  }, [autoTemplate, templates, request, toast, dossierChecked, fromDossier])
  // Yêu cầu điều chỉnh của khách trên phiên bản đang làm lại (UC-06 11a) – hiển thị cạnh từng hạng mục
  const revisions = isNewVersion ? source?.revision_requests ?? [] : []
  const revisionFor = (itemId: string) => revisions.filter((r) => r.item_id === itemId)
  const [confirmSend, setConfirmSend] = useState(false)

  const draftQuote = useMemo(() => ({ items, discount: parseNum(discount), vat_rate: Number(vat), extra_charges: charges, adjustments }), [items, discount, vat, charges, adjustments])
  const breakdown = quotationBreakdown(draftQuote)
  const { subtotal, total } = breakdown
  const budgetDiff = request ? total - request.expected_budget : 0
  // GĐ6: giá vốn nội bộ – biên lợi nhuận trên giá trị trước VAT (tổng các nhóm + chi phí tổng hợp − chiết khấu)
  const cost = quotationCost(draftQuote)
  const finance = financeCheck(breakdown.taxable, cost)

  const validate = () => {
    if (!request) return 'Chọn yêu cầu sự kiện cần lập báo giá.'
    if (!items.length) return 'Báo giá cần ít nhất một hạng mục.'
    if (items.some((item) => !item.name.trim() || item.quantity <= 0)) return 'Mỗi hạng mục cần tên và số lượng lớn hơn 0.'
    if (!validUntil || new Date(`${validUntil}T23:59:59`).getTime() < Date.now()) return 'Ngày hiệu lực không được ở quá khứ.'
    if (charges.some((c) => !c.name.trim())) return 'Nhập tên cho mọi chi phí tổng hợp.'
    if (adjustments.some((a) => a.amount && !a.name.trim())) return 'Nhập tên cho mọi khoản điều chỉnh.'
    if (parseNum(discount) > subtotal + breakdown.chargesTotal) return 'Chiết khấu không được vượt tổng các nhóm cộng chi phí tổng hợp.'
    if (total < 0) return 'Tổng báo giá sau điều chỉnh không được âm.'
    return null
  }
  // UC-05 bước 13a: đủ nội dung bắt buộc mới được gửi (máy chủ kiểm tra lại)
  // GĐ6 (góp ý GVHD): mọi hạng mục có giá vốn; tổng giá vốn ≤ 80% giá trị trước VAT (biên ≥ 20%) mới được gửi
  const validateCost = () => !api.apiMode ? null
    : items.some((item) => !item.unit_cost) ? 'Nhập đơn giá vốn cho mọi hạng mục để kiểm tra biên lợi nhuận.'
    : finance.level === 'low' || finance.level === 'loss' ? `Biên lợi nhuận ${finance.margin?.toFixed(1)}% thấp hơn ${MARGIN_MIN}% – tăng giá bán hoặc giảm giá vốn.` : null
  // Bản nháp được phép còn dòng chưa có giá (chờ nhà cung cấp báo); gửi khách thì phải đủ
  const validatePrices = () => {
    const missing = items.filter((item) => item.unit_price <= 0).length
    return missing ? `Còn ${missing} hạng mục chưa có đơn giá.` : null
  }
  const validateSend = () => validate() ?? validatePrices() ?? validateCost() ?? (!paymentMethod.trim() ? 'Nhập phương thức thanh toán.' : !schedule.trim() ? 'Nhập các giai đoạn / thời hạn thanh toán.' : null)

  const persist = (send: boolean) => {
    const error = send ? validateSend() : validate()
    if (error) { toast.error(send ? 'Chưa thể gửi báo giá' : 'Chưa thể lưu báo giá', error); return }
    if (api.apiMode) {
      const payload: QuotationPayload = {
        valid_until: validUntil, note: note.trim() || undefined, discount_amount: parseNum(discount), vat_rate: Number(vat),
        payment_terms: source?.payment_terms || undefined, payment_method: paymentMethod.trim() || undefined, payment_schedule: schedule.trim() || undefined,
        service_conditions: conditions.trim() || undefined, customer_notes: customerNotes.trim() || undefined,
        items: orderByGroup(items).map((item) => ({
          item_name: item.name.trim(), description: item.description, quantity: item.quantity, unit_price: item.unit_price, unit: item.unit, note: item.note,
          category: item.category?.trim() || undefined, days: item.days ?? 1, unit_cost: item.unit_cost ?? 0,
          details: (item.details ?? []).filter((d) => d.name.trim()),
        })),
        template_code: templateCode,
        extra_charges: charges.map((c) => ({ name: c.name.trim(), mode: c.mode, value: c.value })),
        adjustments: adjustments.filter((a) => a.amount).map((a) => ({ name: a.name.trim(), amount: a.amount })),
        included_costs: included.trim() || undefined,
        excluded_costs: excluded.trim() || undefined,
      }
      let savedId = ''
      api.run(async () => {
        // Bản nháp: sửa tại chỗ (PUT). Đã gửi / khách yêu cầu điều chỉnh / hết hiệu lực: lập phiên bản mới
        const saved = source && !isNewVersion ? await quotationApi.update(source.id, payload) : await quotationApi.create(request!.id, payload)
        savedId = saved.id
        if (send) await quotationApi.send(saved.id)
      }, send ? 'Đã gửi báo giá cho khách hàng' : 'Đã lưu nháp báo giá', `${code} · ${money(total)}`).then((ok) => ok && navigate(`/app/quotations/${savedId}`))
      return
    }
    const now = new Date().toISOString()
    const targetId = source && !isNewVersion ? source.id : uid('q')
    const record: Quotation = {
      id: targetId, quotation_code: code, event_request_id: request!.id, customer_id: request!.customer_id, created_by: user.id, version, items: orderByGroup(items),
      extra_charges: breakdown.charges, adjustments: adjustments.filter((a) => a.amount), included_costs: included || undefined, excluded_costs: excluded || undefined,
      discount: parseNum(discount), vat_rate: Number(vat), valid_until: new Date(validUntil).toISOString(), payment_terms: schedule, note,
      payment_method: paymentMethod, payment_schedule: schedule, service_conditions: conditions || undefined, customer_notes: customerNotes || undefined,
      status: send ? 'SENT' : 'DRAFT', sent_at: send ? now : undefined, created_at: source && !isNewVersion ? source.created_at : now,
    }
    commit((draft) => {
      const index = draft.quotations.findIndex((item) => item.id === targetId)
      if (index >= 0) draft.quotations[index] = record
      else draft.quotations.push(record)
      if (send) {
        const req = draft.requests.find((item) => item.id === request!.id)
        if (req) { req.status = 'QUOTED'; req.updated_at = now }
        draft.notifications.unshift({ id: uid('n'), user_role: 'CUSTOMER', title: 'Báo giá mới', body: `${code} phiên bản ${version} đang chờ bạn phản hồi.`, link: `/khach-hang/bao-gia/${targetId}`, read: false, created_at: now })
      }
    }, { entity_type: 'QUOTATION', entity_id: targetId, action: send ? `Gửi báo giá phiên bản ${version}` : `Lưu nháp báo giá phiên bản ${version}`, to_status: record.status })
    toast.success(send ? 'Đã gửi báo giá cho khách hàng' : 'Đã lưu nháp báo giá', `${code} · v${version} · ${money(total)}`)
    navigate(`/app/quotations/${targetId}`)
  }

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Sự kiện', to: stageLink('all') }, ...(request ? [{ label: request.code, to: `/app/requests/${request.id}` }] : []), { label: source ? `${code} · v${version}` : 'Lập báo giá' }]}
        title={isNewVersion ? `Điều chỉnh báo giá ${code}` : source ? `Chỉnh sửa ${code}` : 'Lập báo giá mới'}
        description={isNewVersion ? `Hệ thống sẽ tạo phiên bản ${version} và lưu lại phiên bản cũ.` : 'Xác định hạng mục dịch vụ, đơn giá và điều kiện áp dụng.'}
        actions={<>
          <Button variant="secondary" icon={<Save className="size-4" />} onClick={() => persist(false)}>Lưu nháp</Button>
          <Button icon={<Send className="size-4" />} onClick={() => { const e = validateSend(); if (e) toast.error('Chưa thể gửi', e); else setConfirmSend(true) }}>Gửi khách hàng</Button>
        </>}
      />

      {lastResponse && lastResponse.response_type === 'REVISION_REQUESTED' && (
        <div className="mb-6">
          <Alert tone="amber" icon={<AlertTriangle className="size-4" />} title="Khách hàng yêu cầu điều chỉnh">
            {lastResponse.content && <p>{lastResponse.content}</p>}
            {revisions.length > 0 ? (
              <ul className="mt-1 list-disc pl-5">{revisions.map((r) => <li key={r.id}><b>{r.item_name}:</b> {r.request}</li>)}</ul>
            ) : !lastResponse.content && 'Không có ghi chú.'}
          </Alert>
        </div>
      )}
      {fromDossier && <div className="mb-6"><Alert tone="indigo" title="Hạng mục theo chi tiết hồ sơ">Mỗi phần khách chọn trong hồ sơ là một mục, mỗi hạng mục là một dòng báo giá ({fromDossier.length} dòng) – nhập số lượng, đơn giá, giá vốn; có thể thêm / bớt dòng. Kế hoạch và tiến độ công việc của sự kiện sẽ chia đúng theo các mục này. <button type="button" className="font-medium underline" onClick={() => applyDossier(fromDossier)}>Điền lại theo hồ sơ</button></Alert></div>}
      {fromPackage && <div className="mb-6"><Alert tone="green" title={`Theo gói “${fromPackage.name}”`}>Hạng mục và VAT đã điền đúng theo gói ({money(fromPackage.price_total)}). Có thể chỉnh trước khi gửi nếu khách cần thay đổi.</Alert></div>}
      {source?.status === 'EXPIRED' && <div className="mb-6"><Alert tone="gray" title="Báo giá trước đã hết hiệu lực">Lập phiên bản mới với thời hạn hiệu lực mới rồi gửi lại cho khách hàng.</Alert></div>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Yêu cầu sự kiện" />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Field label="Chọn yêu cầu" required className="sm:col-span-2">
                {(fid) => <Select id={fid} value={selectedRequest} disabled={!!source} onChange={(e) => selectRequest(e.target.value)} placeholder="— Chọn yêu cầu đã được đánh giá —" options={eligible.map((item) => ({ value: item.id, label: `${item.code} · ${item.requester_name} · ${item.event_type}` }))} />}
              </Field>
              {request && (
                <div className="grid gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:col-span-2 sm:grid-cols-4">
                  <div><p className="text-xs text-slate-500">Ngày tổ chức</p><p className="font-medium">{date(request.expected_start_time)}</p></div>
                  <div><p className="text-xs text-slate-500">Số khách</p><p className="font-medium">{request.guest_count}</p></div>
                  <div><p className="text-xs text-slate-500">Ngân sách KH</p><p className="font-medium">{money(request.expected_budget)}</p></div>
                  <div><p className="text-xs text-slate-500">Chi phí ước tính</p><p className="font-medium">{money(evaluation?.estimated_cost)}</p></div>
                </div>
              )}
              {/* Bước 4: thông tin khách hàng, yêu cầu tổ chức và kết quả đánh giá yêu cầu */}
              {request && (
                <div className="grid gap-3 text-sm sm:col-span-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-200 p-4">
                    <p className="text-xs font-semibold text-slate-500 uppercase">Khách hàng & yêu cầu</p>
                    <p className="mt-1 font-medium text-slate-900">{request.requester_name}</p>
                    <p className="text-slate-600">{request.requester_phone} · {request.requester_email}</p>
                    <p className="mt-1 text-slate-600">{request.event_type}{request.expected_location ? ` · ${request.expected_location}` : ''}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-4">
                    <p className="text-xs font-semibold text-slate-500 uppercase">Kết quả đánh giá yêu cầu</p>
                    {evaluation ? (
                      <dl className="mt-1 space-y-1 text-slate-700">
                        {evaluation.conclusion && <div><dt className="inline text-slate-500">Kết luận: </dt><dd className="inline">{evaluation.conclusion}</dd></div>}
                        {evaluation.scope_note && <div><dt className="inline text-slate-500">Phạm vi: </dt><dd className="inline">{evaluation.scope_note}</dd></div>}
                        {evaluation.resource_note && <div><dt className="inline text-slate-500">Điều kiện / nguồn lực: </dt><dd className="inline">{evaluation.resource_note}</dd></div>}
                        {evaluation.risk_note && <div><dt className="inline text-slate-500">Rủi ro: </dt><dd className="inline">{evaluation.risk_note}</dd></div>}
                      </dl>
                    ) : <p className="mt-1 text-slate-500">Chưa có phiếu đánh giá.</p>}
                  </div>
                </div>
              )}
            </div>
          </Card>

          {api.apiMode && <TemplatePicker templates={templates} eventType={request?.event_type} guests={request?.guest_count ?? 0} hasItems={items.some((i) => i.name.trim() && i.unit_price > 0)}
            onApply={(template) => { setItems(() => itemsFromTemplate(template, request?.guest_count ?? template.base_guests)); setTemplateCode(template.code); toast.success('Đã áp dụng mẫu', `${template.name} – kiểm tra lại số lượng, đơn giá trước khi gửi`) }} />}

          <StaffingNotice items={items} setItems={setItems} guests={request?.guest_count ?? 0} />

          <QuotationItemsEditor items={items} setItems={setItems} revisionFor={revisionFor} showCost={api.apiMode} />

          <QuoteAdjustmentsEditor charges={charges} setCharges={setCharges} adjustments={adjustments} setAdjustments={setAdjustments} subtotal={subtotal} />

          <Card>
            <CardHeader title="Điều kiện & ghi chú báo giá" />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Field label="Hiệu lực đến" required>
                {(fid) => <Input id={fid} type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />}
              </Field>
              <Field label="Thuế VAT">
                {(fid) => <Select id={fid} value={vat} onChange={(e) => setVat(e.target.value)} options={[{ value: '0', label: 'Không VAT' }, { value: '8', label: 'VAT 8%' }, { value: '10', label: 'VAT 10%' }]} />}
              </Field>
              <Field label="Phương thức thanh toán" required className="sm:col-span-2">
                {(fid) => <Input id={fid} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} placeholder="Chuyển khoản ngân hàng / tiền mặt..." />}
              </Field>
              <Field label="Các giai đoạn / thời hạn thanh toán" required className="sm:col-span-2">
                {(fid) => <Textarea id={fid} rows={2} value={schedule} onChange={(e) => setSchedule(e.target.value)} />}
              </Field>
              <Field label="Chi phí đã bao gồm">
                {(fid) => <Textarea id={fid} rows={3} value={included} onChange={(e) => setIncluded(e.target.value)} placeholder="Vận chuyển nội thành, nhân sự vận hành, bảo hiểm thiết bị..." />}
              </Field>
              <Field label="Chi phí chưa bao gồm">
                {(fid) => <Textarea id={fid} rows={3} value={excluded} onChange={(e) => setExcluded(e.target.value)} placeholder="Phí giấy phép, ăn uống của khách, chi phí ngoài giờ..." />}
              </Field>
              <Field label="Điều kiện cung cấp dịch vụ" className="sm:col-span-2">
                {(fid) => <Textarea id={fid} rows={2} value={conditions} onChange={(e) => setConditions(e.target.value)} placeholder="Phạm vi, thời gian setup, chi phí phát sinh ngoài báo giá..." />}
              </Field>
              <Field label="Nội dung khách hàng cần lưu ý" className="sm:col-span-2">
                {(fid) => <Textarea id={fid} rows={2} value={customerNotes} onChange={(e) => setCustomerNotes(e.target.value)} placeholder="Báo giá đã bao gồm chi phí vận chuyển nội thành..." />}
              </Field>
              <Field label="Ghi chú" className="sm:col-span-2">
                {(fid) => <Textarea id={fid} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}
              </Field>
            </div>
          </Card>
        </div>

        <aside>
          <Card className="sticky top-24">
            <CardHeader title="Tổng hợp báo giá" description={`${code} · Phiên bản ${version}`} />
            <div className="space-y-3 p-5 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Tổng các nhóm</span><span className="font-medium tabular-nums">{money(subtotal)}</span></div>
              {breakdown.charges.map((c, i) => <div key={i} className="flex justify-between text-xs"><span className="text-slate-500">+ {c.name || 'Chi phí tổng hợp'}{c.mode === 'percent' ? ` (${c.value}%)` : ''}</span><span className="tabular-nums">{money(c.amount)}</span></div>)}
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Chiết khấu</span>
                <div className="w-40"><Input inputMode="numeric" className="text-right" value={parseNum(discount) ? parseNum(discount).toLocaleString('vi-VN') : ''} onChange={(e) => setDiscount(e.target.value)} placeholder="0" /></div>
              </div>
              <div className="flex justify-between"><span className="text-slate-500">Giá trị trước VAT</span><span className="tabular-nums">{money(breakdown.taxable)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">VAT ({vat}%)</span><span className="tabular-nums">{money(breakdown.vat)}</span></div>
              {adjustments.filter((a) => a.amount).map((a, i) => <div key={i} className="flex justify-between text-xs"><span className="text-slate-500">{a.amount > 0 ? '+' : '−'} {a.name || 'Điều chỉnh'}</span><span className="tabular-nums">{money(a.amount)}</span></div>)}
              <div className="flex items-end justify-between border-t border-slate-200 pt-4">
                <span className="font-semibold text-slate-900">Tổng cộng</span>
                <span className="text-2xl font-semibold tracking-tight text-brand-700 tabular-nums">{money(total)}</span>
              </div>
              {api.apiMode && <MarginPanel net={finance.net} cost={cost} />}
              {request && (
                <div className={`mt-2 rounded-lg p-3 text-xs ${budgetDiff > 0 ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>
                  {budgetDiff > 0 ? `Vượt ngân sách khách hàng ${money(budgetDiff)} (${Math.round((budgetDiff / request.expected_budget) * 100)}%).` : `Trong ngân sách khách hàng, còn dư ${money(-budgetDiff)}.`}
                </div>
              )}
            </div>
          </Card>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmSend}
        onClose={() => setConfirmSend(false)}
        onConfirm={() => persist(true)}
        title="Gửi báo giá cho khách hàng?"
        message={<>Báo giá <b>{code} · v{version}</b> trị giá <b>{money(total)}</b> sẽ được gửi tới <b>{request?.requester_email}</b>. Sau khi gửi, mọi chỉnh sửa sẽ tạo phiên bản mới.</>}
        confirmLabel="Gửi báo giá"
      />
    </>
  )
}
