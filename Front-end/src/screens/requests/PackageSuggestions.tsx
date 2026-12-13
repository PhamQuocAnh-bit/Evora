import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { CheckCircle2, Eye, Package, Send, X } from 'lucide-react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Form'
import { Modal } from '../../components/ui/Overlay'
import { useToast } from '../../components/ui/Toast'
import type { ApiRequest } from '../../data/api/contracts'
import { packageApi, packageMatches, type ApiPackage } from '../../data/api/operations'
import { quotationGroups } from '../../data/selectors'
import { useStore } from '../../data/store'
import { money, num } from '../../utils/format'
import { durationLabel } from '../packages/packageUtils'

/**
 * Gói sự kiện phù hợp với hồ sơ đang lập (cùng loại, số khách ±30%, giá chênh ngân sách ≤ 50 triệu – như máy chủ).
 * CSKH bấm "Áp dụng gói" ⇒ hồ sơ ghi gói + điền số khách, ngân sách, thời lượng, nhóm dịch vụ; "Bỏ gói" để gỡ.
 * Khách đồng ý gói ⇒ "Chuyển Quản lý duyệt": hồ sơ "Chờ duyệt" ngay (không lập / gửi báo giá); Quản lý duyệt ⇒ báo giá gói ghi khách đã chấp nhận ⇒ tạo sự kiện.
 */
export function PackageSuggestions({ dossier, editable, dirty, onApplied }: { dossier: ApiRequest; editable: boolean; dirty: boolean; onApplied: () => void }) {
  const toast = useToast()
  const [packages, setPackages] = useState<ApiPackage[] | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [busy, setBusy] = useState(false)
  // Gói đang mở xem báo giá chi tiết để tư vấn cho khách
  const [viewing, setViewing] = useState<ApiPackage | null>(null)
  // Xác nhận "Khách đồng ý gói" – chọn Quản lý kiểm tra & gửi báo giá
  const { data } = useStore()
  const managers = data.users.filter((u) => u.role === 'MANAGER' && u.status === 'ACTIVE')
  const [confirming, setConfirming] = useState(false)
  const [managerId, setManagerId] = useState('')
  useEffect(() => { packageApi.list().then(setPackages).catch(() => setPackages([])) }, [])
  if (!packages?.length) return null

  const applied = packages.find((p) => p.id === dossier.package_id)
  const matching = packages.filter((p) => packageMatches(p, dossier.event_type, dossier.guest_count, dossier.expected_budget))
  const sameType = packages.filter((p) => packageMatches(p, dossier.event_type, null, null))
  const shown = showAll ? packages : matching.length ? matching : sameType

  const apply = async (packageId: string | null, label: string) => {
    setBusy(true)
    try {
      await packageApi.apply(dossier.id, packageId)
      toast.success(packageId ? 'Đã áp dụng gói' : 'Đã bỏ gói', label)
      setViewing(null)
      onApplied()
    } catch (e) {
      toast.error('Chưa thực hiện được', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const accept = async () => {
    const manager = managerId || managers[0]?.id
    if (!manager) { toast.error('Chưa có tài khoản Quản lý trong hệ thống'); return }
    setBusy(true)
    try {
      await packageApi.accept(dossier.id, manager)
      toast.success('Đã chuyển Quản lý duyệt', 'Hồ sơ "Chờ duyệt" – Quản lý xác nhận là sự kiện được duyệt.')
      setConfirming(false)
      onApplied()
    } catch (e) {
      toast.error('Chưa thực hiện được', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="border-b border-slate-100 bg-brand-50/30 px-5 py-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Package className="size-4 text-brand-600" />Gói sự kiện phù hợp</p>
        <button type="button" onClick={() => setShowAll((s) => !s)} className="text-xs font-medium text-brand-700 hover:underline">{showAll ? 'Chỉ gói phù hợp' : `Xem tất cả ${packages.length} gói`}</button>
      </div>
      {applied && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200">
          <span>Hồ sơ đang dùng gói <b>{applied.name}</b> · {money(applied.price_total)} – báo giá và kế hoạch sẽ lấy theo gói.</span>
          {editable && (
            <span className="flex gap-2">
              <Button size="sm" variant="ghost" icon={<X className="size-4" />} disabled={busy} onClick={() => void apply(null, applied.name)}>Bỏ gói</Button>
              <Button size="sm" variant="success" icon={<Send className="size-4" />} disabled={busy || dirty} title={dirty ? 'Lưu nháp hồ sơ trước' : undefined} onClick={() => setConfirming(true)}>Khách đồng ý gói – Chuyển Quản lý duyệt</Button>
            </span>
          )}
        </div>
      )}
      {!shown.length ? (
        <p className="text-sm text-slate-500">Chưa có gói cho loại sự kiện “{dossier.event_type}”. Bấm “Xem tất cả” để xem các gói khác.</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((p) => {
            const isApplied = p.id === dossier.package_id
            const fits = matching.includes(p)
            return (
              <li key={p.id} className={`flex flex-col rounded-lg border bg-white p-3 text-sm ${isApplied ? 'border-emerald-400 ring-1 ring-emerald-300' : 'border-slate-200'}`}>
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/app/packages/${p.id}`} className="font-medium text-slate-900 hover:text-brand-700">{p.name}</Link>
                  {fits && !isApplied && <Badge tone="green" dot={false}>Phù hợp</Badge>}
                </div>
                <p className="mt-1 text-xs text-slate-500">{p.guest_count} khách · {durationLabel(p.duration_hours)} · {p.items.length} hạng mục · {p.tasks.length} công việc</p>
                <p className="mt-1 text-xs text-slate-600">{p.service_groups.join(' · ')}</p>
                <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                  <span className="font-semibold text-brand-700 tabular-nums">{money(p.price_total)}</span>
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="ghost" icon={<Eye className="size-4" />} onClick={() => setViewing(p)}>Xem báo giá</Button>
                    {editable && !isApplied && (
                      <Button size="sm" variant="secondary" disabled={busy || dirty} title={dirty ? 'Lưu nháp hồ sơ trước khi áp dụng gói' : undefined} onClick={() => void apply(p.id, p.name)}>Áp dụng</Button>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {editable && <p className="mt-3 text-xs text-slate-500">Bấm “Xem báo giá” để tư vấn chi tiết cho khách. Khách quan tâm thì “Áp dụng” – hồ sơ được điền số khách, ngân sách (= giá gói), thời lượng. Khách đồng ý gói thì bấm “Chuyển Quản lý duyệt”: không cần lập / gửi báo giá, Quản lý xác nhận là sự kiện được duyệt.</p>}
      <Modal open={confirming && !!applied} onClose={() => setConfirming(false)} title="Khách đồng ý gói – chuyển Quản lý duyệt"
        description={applied ? `${applied.name} · ${money(applied.price_total)}` : undefined}
        footer={<><Button variant="secondary" onClick={() => setConfirming(false)}>Hủy</Button><Button variant="success" icon={<Send className="size-4" />} loading={busy} onClick={() => void accept()}>Xác nhận chuyển</Button></>}>
        <div className="space-y-3 text-sm text-slate-600">
          <ul className="list-disc space-y-1 pl-5">
            <li>Hồ sơ chuyển <b>“Chờ duyệt”</b> – không cần lập và gửi báo giá (khách đã xem báo giá chi tiết của gói).</li>
            <li>Quản lý <b>duyệt hồ sơ</b> ⇒ báo giá theo gói được ghi “khách đã chấp nhận” (tổng = giá gói), sự kiện được duyệt.</li>
            <li>Sau đó Quản lý <b>tạo sự kiện</b> (bước 6).</li>
          </ul>
          <label className="block">
            <span className="mb-1 block font-medium text-slate-700">Quản lý duyệt hồ sơ</span>
            <Select value={managerId || managers[0]?.id || ''} onChange={(e) => setManagerId(e.target.value)} aria-label="Quản lý duyệt hồ sơ"
              options={managers.map((m) => ({ value: m.id, label: m.full_name }))} />
          </label>
          <p className="text-xs text-slate-500">Hồ sơ cần đủ các mục bắt buộc (*) như khi chuyển đánh giá.</p>
        </div>
      </Modal>
      <PackageQuoteModal pkg={viewing} onClose={() => setViewing(null)}
        footer={viewing && editable && viewing.id !== dossier.package_id ? (
          <Button variant="success" icon={<CheckCircle2 className="size-4" />} disabled={busy || dirty} title={dirty ? 'Lưu nháp hồ sơ trước khi áp dụng gói' : undefined} onClick={() => void apply(viewing.id, viewing.name)}>Áp dụng gói vào hồ sơ</Button>
        ) : undefined} />
    </div>
  )
}

/** Báo giá chi tiết của gói để CSKH tư vấn ngay trên trang hồ sơ (không hiện giá vốn) */
function PackageQuoteModal({ pkg, onClose, footer }: { pkg: ApiPackage | null; onClose: () => void; footer?: ReactNode }) {
  if (!pkg) return null
  const items = pkg.items.map((i) => ({ ...i, category: i.category ?? undefined }))
  const groups = quotationGroups(items)
  const subtotal = groups.reduce((sum, g) => sum + g.total, 0)
  const phases = [...new Set(pkg.tasks.map((t) => t.phase_name))]
  return (
    <Modal open onClose={onClose} size="xl" title={pkg.name}
      description={`${pkg.event_type} · ${pkg.guest_count} khách · ${durationLabel(pkg.duration_hours)}${pkg.description ? ` – ${pkg.description}` : ''}`}
      footer={<><Button variant="secondary" onClick={onClose}>Đóng</Button>{footer}</>}>
      <div className="max-h-[60vh] space-y-5 overflow-y-auto text-sm">
        <table className="w-full">
          <thead className="border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase">
            <tr><th className="py-2 text-left">Hạng mục</th><th className="py-2 text-left">ĐVT</th><th className="py-2 text-right">SL</th><th className="py-2 text-right">Ngày</th><th className="py-2 text-right">Đơn giá</th><th className="py-2 text-right">Thành tiền</th></tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.name} className="divide-y divide-slate-100">
              <tr className="bg-slate-50"><td colSpan={5} className="px-2 py-1.5 text-xs font-semibold text-slate-600 uppercase">{g.name}</td><td className="px-2 py-1.5 text-right text-xs font-semibold tabular-nums">{num(g.total)}</td></tr>
              {g.items.map((i, index) => (
                <tr key={`${g.name}-${index}`} className="align-top">
                  <td className="py-2 pr-2 pl-6"><p className="font-medium text-slate-900">{i.item_name}</p>{i.description && <p className="text-xs text-slate-500">{i.description}</p>}</td>
                  <td className="py-2 text-slate-600">{i.unit}</td>
                  <td className="py-2 text-right tabular-nums">{num(i.quantity)}</td>
                  <td className="py-2 text-right tabular-nums">{num(i.days)}</td>
                  <td className="py-2 text-right tabular-nums">{num(i.unit_price)}</td>
                  <td className="py-2 text-right font-medium tabular-nums">{num(i.quantity * i.days * i.unit_price)}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
        <dl className="ml-auto max-w-xs space-y-1">
          <div className="flex justify-between"><dt className="text-slate-500">Tổng các nhóm</dt><dd className="tabular-nums">{money(subtotal)}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-500">VAT {pkg.vat_rate}%</dt><dd className="tabular-nums">{money(pkg.price_total - subtotal)}</dd></div>
          <div className="flex justify-between border-t border-slate-200 pt-1.5 font-semibold"><dt>Giá trọn gói</dt><dd className="text-brand-700 tabular-nums">{money(pkg.price_total)}</dd></div>
        </dl>
        <div>
          <p className="mb-1.5 text-xs font-semibold text-slate-600 uppercase">Công việc đã có sẵn ({pkg.tasks.length})</p>
          <ul className="space-y-1">
            {phases.map((phase) => (
              <li key={phase}><b className="text-slate-800">{phase}:</b> <span className="text-slate-600">{pkg.tasks.filter((t) => t.phase_name === phase).map((t) => t.title).join(' · ')}</span></li>
            ))}
          </ul>
        </div>
      </div>
    </Modal>
  )
}
