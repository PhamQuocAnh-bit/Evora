import { useLocation, useNavigate } from 'react-router'
import { PageHeader } from '../../components/layout/PageHeader'
import { Card } from '../../components/ui/Card'
import { useToast } from '../../components/ui/Toast'
import { requestApi } from '../../data/api/endpoints'
import { customerOf } from '../../data/selectors'
import { useCurrentUser, useStore } from '../../data/store'
import { emptyRequest, RequestForm, useCreateRequest } from './RequestForm'

export interface RequestCustomer { id: string; full_name: string; email: string; phone: string | null }

export function RequestCreatePage() {
  const { data, apiMode, reload } = useStore()
  const user = useCurrentUser()
  const navigate = useNavigate()
  const toast = useToast()
  const create = useCreateRequest()
  const isCustomer = user.role === 'CUSTOMER'
  // Mở từ hồ sơ khách hàng: điền sẵn liên hệ và gắn yêu cầu vào tài khoản của khách
  const chosen = (useLocation().state as { customer?: RequestCustomer } | null)?.customer

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={isCustomer ? 'Gửi yêu cầu tổ chức sự kiện' : 'Tạo yêu cầu mới'}
        description={isCustomer ? 'Thông tin liên hệ được lấy từ tài khoản của bạn.' : chosen ? `Yêu cầu được tạo cho khách hàng ${chosen.full_name} và hiện trong tài khoản của khách.` : 'Ghi nhận yêu cầu nhận qua điện thoại, email, fanpage hoặc gặp trực tiếp.'}
        breadcrumbs={[{ label: 'Yêu cầu sự kiện', to: '/app/requests' }, { label: 'Tạo mới' }]}
      />
      <Card className="p-6 sm:p-8">
        <RequestForm
          initial={emptyRequest(isCustomer ? { requester_name: user.full_name, requester_email: user.email, requester_phone: user.phone } : { source: 'PHONE', ...(chosen && { requester_name: chosen.full_name, requester_email: chosen.email, requester_phone: chosen.phone ?? '' }) })}
          lockContact={isCustomer || !!chosen}
          showSource={!isCustomer}
          submitLabel={isCustomer ? 'Gửi yêu cầu' : 'Lưu yêu cầu'}
          onCancel={() => navigate(-1)}
          onSubmit={async (values) => {
            try {
              const record = await create(values, isCustomer ? customerOf(data, user)?.id : chosen?.id)
              // Khách gặp trực tiếp: đã liên hệ được ngay tại chỗ ⇒ ghi nhận liên hệ rồi mở thẳng Hồ sơ sự kiện để lập luôn
              if (apiMode && !isCustomer && values.source === 'DIRECT') {
                await requestApi.addContact(record.id, { contacted_at: new Date().toISOString(), channel: 'meeting', result: 'reached', note: 'Khách đến gặp trực tiếp – lập hồ sơ ngay' })
                await reload()
                toast.success('Đã tạo yêu cầu', `Mã ${record.code} – mời hoàn thiện Hồ sơ sự kiện cùng khách.`)
                navigate(`/app/requests/${record.id}?tab=info`)
                return
              }
              toast.success('Đã tạo yêu cầu', `Mã yêu cầu ${record.code}.`)
              navigate(`/app/requests/${record.id}`)
            } catch (error) {
              toast.error('Chưa tạo được yêu cầu', (error as Error).message)
            }
          }}
        />
      </Card>
    </div>
  )
}
