// Chi phí nhân sự trong báo giá (góp ý GVHD 17/12/2026): khách phải thấy rõ phần tiền trả cho người làm.
import type { QuotationItem } from '../../types/models'
import { normalize } from '../../utils/format'

/** Nhóm "Nhân sự…" hoặc hạng mục tính theo đầu người như MC, PG, lễ tân */
const STAFF_WORDS = /nhan su|nhan vien|ky thuat vien|\bmc\b|\bpg\b|\bpb\b|le tan|bao ve|dieu phoi|ca si|vu doan|phien dich|tinh nguyen/

export const isStaffingItem = (item: Pick<QuotationItem, 'name' | 'category'>) => STAFF_WORDS.test(normalize(`${item.category ?? ''} ${item.name}`))

export const staffingTotal = (items: QuotationItem[]) => items.filter(isStaffingItem).reduce((sum, i) => sum + i.quantity * (i.days ?? 1) * i.unit_price, 0)

/** Dòng chi tiết đã đánh dấu cho khách xem */
export const visibleDetails = (item: Pick<QuotationItem, 'details'>) => (item.details ?? []).filter((d) => d.customer_visible)
