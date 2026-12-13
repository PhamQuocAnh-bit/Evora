import { useCallback, useEffect, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Badge } from '../../components/ui/Badge'
import { Button, IconButton } from '../../components/ui/Button'
import { Alert, Card, EmptyState } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { Checkbox, Field, Input, Textarea } from '../../components/ui/Form'
import { ConfirmDialog, Drawer } from '../../components/ui/Overlay'
import { Tabs } from '../../components/ui/Tabs'
import type { Tone } from '../../constants/status'
import type { ApiCatalogItem, ApiCatalogKind } from '../../data/api/contracts'
import { catalogApi } from '../../data/api/endpoints'
import { useApi } from '../../data/api/useApi'
import { cn } from '../../utils/format'

const KIND: Record<ApiCatalogKind, { label: string; one: string; hint: string }> = {
  event_type: { label: 'Loại sự kiện', one: 'loại sự kiện', hint: 'Hiện trong biểu mẫu yêu cầu, hồ sơ sự kiện, gói sự kiện và bộ lọc.' },
  service: { label: 'Dịch vụ', one: 'dịch vụ', hint: 'Các nhóm dịch vụ được chọn khi soạn gói sự kiện.' },
  status: { label: 'Trạng thái', one: 'trạng thái', hint: 'Đổi tên hiển thị và màu. Mã trạng thái gắn với quy trình nên không thêm hoặc xóa được.' },
}
const GROUP: Record<string, string> = { request: 'Yêu cầu', quotation: 'Báo giá', event: 'Sự kiện', task: 'Công việc' }
const TONES: { value: Tone; label: string }[] = [
  { value: 'gray', label: 'Xám' }, { value: 'blue', label: 'Xanh dương' }, { value: 'indigo', label: 'Chàm' }, { value: 'violet', label: 'Tím' }, { value: 'teal', label: 'Xanh ngọc' },
  { value: 'green', label: 'Xanh lá' }, { value: 'amber', label: 'Vàng' }, { value: 'orange', label: 'Cam' }, { value: 'red', label: 'Đỏ' },
]

interface Draft { id?: string; kind: ApiCatalogKind; code: string; name: string; description: string; tone: Tone; sort_order: string; is_active: boolean }

/** Admin quản lý danh mục loại sự kiện, dịch vụ và trạng thái */
export function CatalogsPage() {
  const api = useApi()
  const [kind, setKind] = useState<ApiCatalogKind>('event_type')
  const [items, setItems] = useState<ApiCatalogItem[] | null>(null)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [nameError, setNameError] = useState('')
  const [removing, setRemoving] = useState<ApiCatalogItem | null>(null)

  const load = useCallback(() => catalogApi.list(true).then((list) => { setItems(list); setError('') }).catch((e: Error) => setError(e.message)), [])
  useEffect(() => { if (api.apiMode) void load() }, [api.apiMode, load])

  const rows = (items ?? []).filter((item) => item.kind === kind)
  const open = (item?: ApiCatalogItem) => {
    setNameError('')
    setDraft(item
      ? { id: item.id, kind: item.kind, code: item.code, name: item.name, description: item.description ?? '', tone: (item.tone as Tone | null) ?? 'gray', sort_order: String(item.sort_order), is_active: item.is_active }
      : { kind, code: '', name: '', description: '', tone: 'gray', sort_order: String(Math.max(0, ...rows.map((r) => r.sort_order)) + 10), is_active: true })
  }
  const save = async () => {
    if (!draft) return
    if (!draft.name.trim()) { setNameError('Nhập tên danh mục.'); return }
    const input = { name: draft.name.trim(), description: draft.description.trim() || undefined, tone: draft.kind === 'status' ? draft.tone : undefined, sort_order: Number(draft.sort_order) || 0, is_active: draft.is_active }
    const ok = await api.run(() => (draft.id ? catalogApi.update(draft.id, input) : catalogApi.create({ ...input, kind: draft.kind })), draft.id ? 'Đã cập nhật danh mục' : 'Đã thêm danh mục', input.name)
    if (ok) { setDraft(null); await load() }
  }
  const remove = async (item: ApiCatalogItem) => {
    if (await api.run(() => catalogApi.remove(item.id), 'Đã xóa danh mục', item.name)) await load()
  }

  return (
    <>
      <PageHeader
        title="Danh mục"
        description="Loại sự kiện, dịch vụ và trạng thái dùng chung trên toàn hệ thống."
        breadcrumbs={[{ label: 'Quản trị' }, { label: 'Danh mục' }]}
        actions={api.apiMode && kind !== 'status' && <Button icon={<Plus className="size-4" />} onClick={() => open()}>Thêm {KIND[kind].one}</Button>}
      />
      {!api.apiMode ? <Card><EmptyState title="Cần kết nối máy chủ" description="Danh mục chỉ chỉnh được khi giao diện chạy cùng backend." /></Card> : (
        <Card>
          <div className="px-4 pt-4"><Tabs value={kind} onChange={setKind} items={(Object.keys(KIND) as ApiCatalogKind[]).map((key) => ({ value: key, label: KIND[key].label, count: items?.filter((i) => i.kind === key).length }))} /></div>
          <p className="px-4 py-3 text-sm text-slate-500">{KIND[kind].hint}</p>
          {error && <div className="px-4 pb-4"><Alert tone="red">Không tải được danh mục: {error}</Alert></div>}
          <DataTable
            key={kind}
            rows={rows}
            rowKey={(r) => r.id}
            onRowClick={open}
            pageSize={20}
            empty={{ title: items || error ? 'Chưa có mục nào' : 'Đang tải…' }}
            columns={[
              { key: 'name', header: 'Tên hiển thị', cell: (r) => (
                <div className="min-w-0">
                  {r.kind === 'status' ? <Badge tone={(r.tone as Tone | null) ?? 'gray'}>{r.name}</Badge> : <p className={cn('font-medium', r.is_active ? 'text-slate-900' : 'text-slate-500')}>{r.name}</p>}
                  {r.description && <p className="mt-0.5 text-xs text-slate-500">{r.description}</p>}
                </div>
              ) },
              ...(kind === 'status' ? [
                { key: 'group', header: 'Đối tượng', cell: (r: ApiCatalogItem) => GROUP[r.group_code] ?? r.group_code },
                { key: 'code', header: 'Mã', hideOnMobile: true, cell: (r: ApiCatalogItem) => <span className="font-mono text-xs text-slate-500">{r.code}</span> },
              ] : [
                { key: 'order', header: 'Thứ tự', hideOnMobile: true, cell: (r: ApiCatalogItem) => <span className="text-slate-500 tabular-nums">{r.sort_order}</span> },
                { key: 'active', header: 'Hiển thị', cell: (r: ApiCatalogItem) => <Badge tone={r.is_active ? 'green' : 'gray'}>{r.is_active ? 'Đang dùng' : 'Đang ẩn'}</Badge> },
              ]),
              { key: 'actions', header: '', align: 'right' as const, cell: (r) => (
                <span className="inline-flex gap-1">
                  <IconButton size="sm" label={`Sửa ${r.name}`} onClick={(e) => { e.stopPropagation(); open(r) }}><Pencil className="size-4" /></IconButton>
                  {r.kind !== 'status' && <IconButton size="sm" label={`Xóa ${r.name}`} className="hover:text-red-600!" onClick={(e) => { e.stopPropagation(); setRemoving(r) }}><Trash2 className="size-4" /></IconButton>}
                </span>
              ) },
            ]}
          />
        </Card>
      )}

      <Drawer
        open={!!draft}
        onClose={() => setDraft(null)}
        width="max-w-md"
        title={draft && `${draft.id ? 'Sửa' : 'Thêm'} ${KIND[draft.kind].one}`}
        description={draft?.kind === 'status' ? `Mã quy trình: ${draft.code}` : undefined}
        footer={<><Button variant="secondary" onClick={() => setDraft(null)}>Hủy</Button><Button loading={api.busy} onClick={save}>Lưu</Button></>}
      >
        {draft && (
          <div className="space-y-4">
            <Field label="Tên hiển thị" required error={nameError}>{(id) => <Input id={id} autoFocus maxLength={100} value={draft.name} invalid={!!nameError} onChange={(e) => { setDraft({ ...draft, name: e.target.value }); setNameError('') }} />}</Field>
            <Field label="Mô tả">{(id) => <Textarea id={id} maxLength={500} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />}</Field>
            {draft.kind === 'status' ? (
              <div>
                <p className="mb-2 text-sm font-medium text-slate-700">Màu hiển thị</p>
                <div className="flex flex-wrap gap-2">
                  {TONES.map((tone) => (
                    <button key={tone.value} type="button" aria-pressed={draft.tone === tone.value} onClick={() => setDraft({ ...draft, tone: tone.value })} className={cn('rounded-lg p-1.5 ring-1 transition', draft.tone === tone.value ? 'ring-2 ring-brand-500' : 'ring-slate-200 hover:ring-slate-300')}>
                      <Badge tone={tone.value}>{tone.label}</Badge>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <Field label="Thứ tự" hint="Số nhỏ đứng trước.">{(id) => <Input id={id} type="number" inputMode="numeric" min={0} value={draft.sort_order} onChange={(e) => setDraft({ ...draft, sort_order: e.target.value })} />}</Field>
                <Checkbox label="Hiển thị để chọn trong biểu mẫu" checked={draft.is_active} onChange={(value) => setDraft({ ...draft, is_active: value })} />
              </>
            )}
          </div>
        )}
      </Drawer>
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} onConfirm={() => removing && void remove(removing)} tone="danger" title={`Xóa ${removing ? KIND[removing.kind].one : ''}?`} message={<><b>{removing?.name}</b> sẽ không còn trong danh sách chọn. Mục đã được dùng thì không xóa được, hãy ẩn đi.</>} confirmLabel="Xóa" />
    </>
  )
}
