// GĐ6 – góp ý GVHD 16/11/2026: đánh giá nhanh cho Quản lý trước khi nhận việc:
// quy mô ở mức nào, thời gian chuẩn bị cần / còn, nhân sự cần, ngân sách so với mẫu báo giá, rủi ro, gợi ý ưu tiên.
import { financeCheck, templateQuantity, type ApiTemplate } from '../data/api/operations'

export type Level = 1 | 2 | 3 | 4
export interface Assessment {
  scale: { level: Level; label: string; detail: string }
  prep: { needDays: number; availableDays: number | null; level: 'ok' | 'tight' | 'urgent' | 'critical' | 'unknown'; label: string }
  staff: { total: number; breakdown: { role: string; count: number }[] }
  budget: { estimate: number | null; ratio: number | null; level: 'ok' | 'tight' | 'short' | 'unknown'; label: string }
  risks: string[]
  priority: 'high' | 'medium' | 'low'
}

const SCALE: Record<Level, string> = { 1: 'Nhỏ', 2: 'Vừa', 3: 'Lớn', 4: 'Rất lớn' }

export function scaleLevel(guests: number, budget: number): Level {
  const byGuests: Level = guests > 800 ? 4 : guests > 300 ? 3 : guests >= 100 ? 2 : 1
  const byBudget: Level = budget > 1_500_000_000 ? 4 : budget > 600_000_000 ? 3 : budget >= 200_000_000 ? 2 : 1
  return Math.max(byGuests, byBudget) as Level
}

/** Ước tính trước VAT theo mẫu và số khách */
export function templateEstimate(template: ApiTemplate, guests: number) {
  let net = 0
  let cost = 0
  for (const item of template.items) {
    const qty = templateQuantity(item.quantity_mode, item.quantity, guests || template.base_guests)
    net += qty * item.days * item.unit_price
    cost += qty * item.days * item.unit_cost
  }
  return financeCheck(net, cost)
}

export function assessRequest(input: {
  guests: number; budget: number; start?: string | null; template?: ApiTemplate; services?: string[]; text?: string; now?: Date
}): Assessment {
  const { guests, budget, template, services = [], text = '' } = input
  const level = scaleLevel(guests, budget)
  const lower = text.toLowerCase()
  const risks: string[] = []

  // Thời gian chuẩn bị: mức tối thiểu của mẫu (mặc định 21 ngày) + thêm theo quy mô
  const needDays = (template?.min_prep_days ?? 21) + ({ 1: 0, 2: 0, 3: 7, 4: 14 } as const)[level]
  const now = input.now ?? new Date()
  const availableDays = input.start ? Math.floor((new Date(input.start).getTime() - now.getTime()) / 86400000) : null
  const prepLevel = availableDays === null ? 'unknown' : availableDays >= needDays * 1.2 ? 'ok' : availableDays >= needDays ? 'tight' : availableDays >= needDays * 0.6 ? 'urgent' : 'critical'
  const prepLabel = { ok: 'Đủ thời gian', tight: 'Vừa đủ – bám sát mốc', urgent: 'Gấp – cần tăng nhân sự, chốt nhà cung cấp sớm', critical: 'Rất gấp – rủi ro cao, cân nhắc từ chối hoặc thu hẹp phạm vi', unknown: 'Chưa có ngày tổ chức' }[prepLevel]
  if (prepLevel === 'urgent' || prepLevel === 'critical') risks.push(`Thời gian chuẩn bị ${availableDays} ngày < mức cần ${needDays} ngày`)

  // Nhân sự: theo mẫu (người / 100 khách), tối thiểu 3, cộng 1 QLSK
  const perHundred = template?.staff_per_100_guests ?? 5
  const field = Math.max(3, Math.ceil((Math.max(guests, 1) / 100) * perHundred))
  const breakdown = [
    { role: 'Quản lý sự kiện', count: 1 },
    { role: 'Điều phối / hậu cần', count: Math.max(1, Math.round(field * 0.35)) },
    { role: 'Lễ tân, đón tiếp', count: Math.max(1, Math.round(field * 0.35)) },
    { role: 'Kỹ thuật (âm thanh, ánh sáng, LED)', count: Math.max(1, field - Math.max(1, Math.round(field * 0.35)) * 2) },
  ]
  const total = breakdown.reduce((s, b) => s + b.count, 0)

  // Ngân sách so với ước tính theo mẫu
  const estimate = template ? templateEstimate(template, guests).net : null
  const ratio = estimate && budget ? budget / estimate : null
  const budgetLevel = ratio === null ? 'unknown' : ratio >= 1 ? 'ok' : ratio >= 0.8 ? 'tight' : 'short'
  const budgetLabel = { ok: 'Ngân sách đủ theo mẫu', tight: 'Ngân sách sát – cần cắt giảm / thay hạng mục', short: 'Ngân sách thiếu so với mẫu', unknown: 'Chưa đủ dữ liệu để so' }[budgetLevel]
  if (budgetLevel === 'short') risks.push(`Ngân sách chỉ bằng ${Math.round((ratio ?? 0) * 100)}% ước tính theo mẫu`)

  if (level >= 3) risks.push(`Quy mô ${SCALE[level].toLowerCase()} – cần phương án an ninh, y tế, giao thông`)
  if (lower.includes('ngoài trời')) risks.push('Tổ chức ngoài trời – cần phương án thời tiết')
  if (lower.includes('pháo') || lower.includes('giấy phép')) risks.push('Cần xin giấy phép địa phương')
  if (services.length >= 25) risks.push(`Nhiều hạng mục dịch vụ (${services.length}) – nhiều nhà cung cấp phải điều phối`)
  const month = input.start ? new Date(input.start).getMonth() + 1 : 0
  if (month === 12 || month === 1) risks.push('Mùa cao điểm cuối năm – nhà cung cấp, địa điểm khan hiếm')

  const priority = prepLevel === 'critical' || prepLevel === 'urgent' || level >= 3 ? 'high' : level === 2 ? 'medium' : 'low'
  return {
    scale: { level, label: SCALE[level], detail: `${guests || 0} khách · ngân sách ${(budget / 1_000_000).toLocaleString('vi-VN')} triệu` },
    prep: { needDays, availableDays, level: prepLevel, label: prepLabel },
    staff: { total, breakdown },
    budget: { estimate, ratio, level: budgetLevel, label: budgetLabel },
    risks,
    priority,
  }
}
