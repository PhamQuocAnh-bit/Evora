import type { AppData, EventRecord, EventRequest, EventTask, Quotation, User } from '../types/models'

export function quotationSubtotal(quotation: Pick<Quotation, 'items'>) {
  // GĐ6: thành tiền = SL × số ngày × đơn giá
  return quotation.items.reduce((sum, item) => sum + item.quantity * (item.days ?? 1) * item.unit_price, 0)
}

/** GĐ6: tổng giá vốn NỘI BỘ */
export function quotationCost(quotation: Pick<Quotation, 'items'>) {
  return quotation.items.reduce((sum, item) => sum + item.quantity * (item.days ?? 1) * (item.unit_cost ?? 0), 0)
}

type QuoteLike = Pick<Quotation, 'items' | 'discount' | 'vat_rate'> & Partial<Pick<Quotation, 'extra_charges' | 'adjustments'>>

/** Cùng công thức với máy chủ: (Tổng các nhóm + Chi phí tổng hợp − Chiết khấu) × (1 + VAT%) + Các khoản điều chỉnh */
export function quotationBreakdown(quotation: QuoteLike) {
  const subtotal = quotationSubtotal(quotation)
  const charges = (quotation.extra_charges ?? []).map((c) => ({ ...c, amount: c.mode === 'percent' ? Math.round((subtotal * c.value) / 100) : c.value }))
  const chargesTotal = charges.reduce((sum, c) => sum + c.amount, 0)
  const taxable = Math.max(0, subtotal + chargesTotal - quotation.discount)
  const vat = Math.round((taxable * quotation.vat_rate) / 100)
  const adjustmentsTotal = (quotation.adjustments ?? []).reduce((sum, a) => sum + a.amount, 0)
  return { subtotal, charges, chargesTotal, taxable, vat, adjustmentsTotal, total: taxable + vat + adjustmentsTotal }
}

export function quotationTotal(quotation: QuoteLike) {
  return quotationBreakdown(quotation).total
}

/** Tổng từng nhóm hạng mục, theo thứ tự xuất hiện */
export function quotationGroups<T extends { category?: string; quantity: number; days?: number; unit_price: number }>(items: T[]) {
  const groups: { name: string; items: T[]; total: number }[] = []
  for (const item of items) {
    const name = item.category?.trim() || 'Hạng mục khác'
    let group = groups.find((g) => g.name === name)
    if (!group) groups.push((group = { name, items: [], total: 0 }))
    group.items.push(item)
    group.total += item.quantity * (item.days ?? 1) * item.unit_price
  }
  return groups
}

export function eventProgress(tasks: EventTask[]) {
  if (!tasks.length) return 0
  return Math.round(tasks.reduce((sum, task) => sum + task.progress, 0) / tasks.length)
}

export function costSummary(data: AppData, eventId: string) {
  const list = data.costs.filter((item) => item.event_id === eventId)
  const estimated = list.filter((item) => item.cost_type === 'ESTIMATED').reduce((s, i) => s + i.amount, 0)
  const actual = list.filter((item) => item.cost_type === 'ACTUAL').reduce((s, i) => s + i.amount, 0)
  const extra = list.filter((item) => item.cost_type === 'EXTRA').reduce((s, i) => s + i.amount, 0)
  return { list, estimated, actual, extra, spent: actual + extra }
}

export function paymentSummary(data: AppData, eventId: string) {
  const list = data.payments.filter((item) => item.event_id === eventId)
  const total = list.reduce((s, i) => s + i.amount, 0)
  const paid = list.filter((item) => item.status === 'PAID').reduce((s, i) => s + i.amount, 0)
  return { list, total, paid, remaining: total - paid }
}

export function isOverdue(task: EventTask) {
  // Chế độ API: máy chủ quyết định "Trễ hạn" (quá hạn, chưa xong / chưa chờ xác nhận – UC-12 7b)
  if (task.overdue !== undefined) return task.overdue
  return task.status !== 'DONE' && new Date(task.due_date).getTime() < Date.now()
}

export function userName(data: AppData, id?: string) {
  if (!id) return '—'
  return data.users.find((item) => item.id === id)?.full_name ?? 'Không xác định'
}

export function customerOf(data: AppData, user: User) {
  return data.customers.find((item) => item.user_id === user.id)
}

// Phạm vi dữ liệu theo vai trò (NFR-02)
export function visibleRequests(data: AppData, user: User): EventRequest[] {
  if (user.role === 'CUSTOMER') {
    const customer = customerOf(data, user)
    return data.requests.filter((item) => item.customer_id === customer?.id || item.requester_email === user.email)
  }
  if (user.role === 'MANAGER') {
    return data.requests.filter((item) => !['NEW', 'RECEIVED', 'CONSULTING'].includes(item.status))
  }
  return data.requests
}

export function visibleEvents(data: AppData, user: User): EventRecord[] {
  switch (user.role) {
    case 'CUSTOMER': {
      const customer = customerOf(data, user)
      return data.events.filter((item) => item.customer_id === customer?.id)
    }
    case 'EVENT_MANAGER':
      return data.events.filter((item) => item.event_manager_id === user.id)
    case 'STAFF':
      return data.events.filter((item) => item.member_ids.includes(user.id))
    default:
      return data.events
  }
}

export function visibleQuotations(data: AppData, user: User): Quotation[] {
  if (user.role === 'CUSTOMER') {
    const ids = new Set(visibleRequests(data, user).map((item) => item.id))
    return data.quotations.filter((item) => ids.has(item.event_request_id) && item.status !== 'DRAFT')
  }
  return data.quotations
}

/** Chỉ giữ phiên bản mới nhất của mỗi mã báo giá */
export function latestQuotations(list: Quotation[]) {
  const map = new Map<string, Quotation>()
  for (const item of list) {
    const current = map.get(item.quotation_code)
    if (!current || current.version < item.version) map.set(item.quotation_code, item)
  }
  return [...map.values()].sort((a, b) => b.created_at.localeCompare(a.created_at))
}

export function nextCode(prefix: string, existing: string[]) {
  const max = existing.reduce((m, code) => Math.max(m, Number(code.split('-').at(-1)) || 0), 100)
  return `${prefix}-${new Date().getFullYear()}-${max + 1}`
}
