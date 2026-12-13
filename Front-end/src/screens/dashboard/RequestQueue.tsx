import { useNavigate } from 'react-router'
import { StatusBadge } from '../../components/ui/Badge'
import { Card, CardHeader } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { REQUEST_STATUS } from '../../constants/status'
import { useHolds } from '../../data/api/useHolds'
import { userName } from '../../data/selectors'
import { useStore } from '../../data/store'
import { useToast } from '../../components/ui/Toast'
import type { EventRequest } from '../../types/models'
import { compactMoney, date, relative } from '../../utils/format'

export function RequestQueue({ requests, title }: { requests: EventRequest[]; title: string }) {
  const navigate = useNavigate()
  const { data } = useStore()
  const toast = useToast()
  // Hồ sơ đồng nghiệp đang mở (giữ xác minh) – không cho mở trùng
  const { heldByOther } = useHolds(requests.some((r) => r.status === 'NEW'))
  return (
    <Card>
      <CardHeader title={title} description={`${requests.length} yêu cầu`} />
      <DataTable
        rows={requests}
        rowKey={(row) => row.id}
        onRowClick={(row) => {
          const hold = row.status === 'NEW' ? heldByOther(row.id) : undefined
          if (hold) { toast.info('Hồ sơ đang được xác minh', `${userName(data, hold.user_id)} đang mở hồ sơ này.`); return }
          navigate(`/app/requests/${row.id}`)
        }}
        pageSize={5}
        dense
        empty={{ title: 'Không có yêu cầu cần xử lý', description: 'Bạn đã xử lý hết hàng đợi.' }}
        columns={[
          { key: 'code', header: 'Yêu cầu', cell: (row) => (
            <div>
              <p className="font-medium text-slate-900">{row.requester_name}</p>
              <p className="text-xs text-slate-500">{row.code} · {relative(row.created_at)}</p>
            </div>
          ) },
          { key: 'type', header: 'Loại sự kiện', cell: (row) => <span className="text-slate-700">{row.event_type}</span>, hideOnMobile: true },
          { key: 'date', header: 'Ngày tổ chức', cell: (row) => date(row.expected_start_time), hideOnMobile: true },
          { key: 'budget', header: 'Ngân sách', align: 'right', cell: (row) => compactMoney(row.expected_budget) },
          { key: 'status', header: 'Trạng thái', cell: (row) => {
            const hold = row.status === 'NEW' ? heldByOther(row.id) : undefined
            return hold
              ? <div className="cursor-not-allowed"><span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">🔒 Đang xác minh</span><p className="mt-1 text-[11px] text-amber-700">{userName(data, hold.user_id)}</p></div>
              : <StatusBadge map={REQUEST_STATUS} value={row.status} />
          } },
        ]}
      />
    </Card>
  )
}
