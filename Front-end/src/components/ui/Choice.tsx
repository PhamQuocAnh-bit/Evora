import { useState } from 'react'
import { Check, Plus } from 'lucide-react'
import { cn } from '../../utils/format'
import { Input, Select } from './Form'

/**
 * Góp ý GVHD 16/11/2026: hạn chế gõ chữ – chọn từ danh sách hay gặp, chỉ gõ khi chọn "Khác".
 * Giá trị vẫn là chuỗi (máy chủ không đổi kiểu dữ liệu), nhiều lựa chọn nối bằng "; ".
 */
export const OTHER = '__other__'
const SEP = '; '

export function splitChoices(value?: string | null): string[] {
  return (value ?? '').split(/;\s*|\n/).map((v) => v.trim()).filter(Boolean)
}
export function joinChoices(values: string[]): string {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))].join(SEP)
}

/** Select một giá trị + "Khác…" mở ô nhập */
export function SelectOther({ id, value, onChange, options, placeholder = '— Chọn —', disabled, otherPlaceholder = 'Nhập nội dung khác' }: {
  id?: string; value: string; onChange: (value: string) => void; options: string[]; placeholder?: string; disabled?: boolean; otherPlaceholder?: string
}) {
  const known = options.includes(value)
  const [other, setOther] = useState(!!value && !known)
  return (
    <div className="space-y-2">
      <Select
        id={id}
        disabled={disabled}
        value={other ? OTHER : value}
        placeholder={placeholder}
        onChange={(e) => {
          if (e.target.value === OTHER) { setOther(true); onChange('') } else { setOther(false); onChange(e.target.value) }
        }}
        options={[...options.map((o) => ({ value: o, label: o })), { value: OTHER, label: 'Khác…' }]}
      />
      {other && <Input autoFocus disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)} placeholder={otherPlaceholder} />}
    </div>
  )
}

/**
 * Nhóm chip chọn nhiều + thêm lựa chọn "Khác" (giá trị chuỗi nối "; ").
 * `suggest`: chỉ là câu gợi ý cho một ô nhập tự do đi kèm (chọn 1, không tách theo "; ", không thêm chip cho nội dung đang gõ, không có nút "Khác").
 */
export function ChipMulti({ value, onChange, options, disabled, single, suggest }: {
  value: string; onChange: (value: string) => void; options: string[]; disabled?: boolean; single?: boolean; suggest?: boolean
}) {
  const one = single || suggest
  // Chọn 1: giữ nguyên chuỗi (không tách) – tránh nội dung có "; " / xuống dòng bị vỡ thành nhiều chip
  const selected = one ? (value.trim() ? [value.trim()] : []) : splitChoices(value)
  const [draft, setDraft] = useState('')
  const [adding, setAdding] = useState(false)
  const all = suggest ? options : [...options, ...selected.filter((s) => !options.includes(s))]
  const toggle = (option: string) => {
    if (one) { onChange(selected.includes(option) ? '' : option); return }
    onChange(joinChoices(selected.includes(option) ? selected.filter((s) => s !== option) : [...selected, option]))
  }
  const add = () => {
    const text = draft.trim()
    if (text) onChange(one ? text : joinChoices([...selected, text]))
    setDraft('')
    setAdding(false)
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {all.map((option) => {
        const on = selected.includes(option)
        return (
          <button key={option} type="button" disabled={disabled} onClick={() => toggle(option)} aria-pressed={on}
            className={cn('inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-left text-xs font-medium ring-1 sm:py-1 transition disabled:opacity-70',
              on ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-300 hover:ring-brand-400')}>
            {on && <Check className="size-3" />}{option}
          </button>
        )
      })}
      {!disabled && !suggest && (adding ? (
        <span className="inline-flex items-center gap-1">
          <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={add} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } if (e.key === 'Escape') setAdding(false) }}
            className="h-7 w-44 rounded-full px-3 text-xs ring-1 ring-brand-400 focus:outline-none" placeholder="Nhập rồi Enter" />
        </span>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium border border-dashed border-brand-300 text-brand-700 hover:bg-brand-50">
          <Plus className="size-3" />Khác
        </button>
      ))}
    </div>
  )
}

/** Danh sách tích dạng bảng 2 cột: tên mục | ô tích. Mục ngoài danh sách gợi ý (do người dùng thêm) vẫn hiện ra. */
export function ChecklistTable({ selected, onChange, options, disabled, itemHeader = 'Hạng mục', checkHeader = 'Khách cần', allowCustom = true }: {
  selected: string[]; onChange: (next: string[]) => void; options: string[]; disabled?: boolean; itemHeader?: string; checkHeader?: string
  /** Có ô "Khác…" để nhập mục ngoài danh sách (mặc định có) */
  allowCustom?: boolean
}) {
  const [draft, setDraft] = useState('')
  const rows = [...options, ...selected.filter((s) => !options.includes(s))]
  const toggle = (item: string, on: boolean) => onChange(on ? [...selected, item] : selected.filter((s) => s !== item))
  const add = () => {
    const text = draft.trim()
    if (text && !selected.includes(text)) onChange([...selected, text])
    setDraft('')
  }
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs font-semibold text-slate-500 uppercase">
          <tr>
            <th className="px-3 py-2 text-left">{itemHeader}</th>
            <th className="w-28 px-3 py-2 text-center">{checkHeader}{selected.length > 0 && <span className="ml-1 font-normal normal-case">({selected.length})</span>}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((item) => {
            const on = selected.includes(item)
            return (
              <tr key={item} className={cn(on && 'bg-brand-50/50', !disabled && 'cursor-pointer hover:bg-slate-50')} onClick={() => !disabled && toggle(item, !on)}>
                <td className={cn('px-3 py-1.5', on ? 'font-medium text-slate-900' : 'text-slate-600')}>{item}</td>
                <td className="px-3 py-1.5 text-center">
                  <input type="checkbox" checked={on} disabled={disabled} onClick={(e) => e.stopPropagation()} onChange={(e) => toggle(item, e.target.checked)}
                    className="size-4 cursor-pointer rounded border-slate-300 accent-brand-600 disabled:cursor-default" aria-label={`${checkHeader}: ${item}`} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {!disabled && allowCustom && (
        <div className="flex items-center gap-2 border-t border-slate-100 bg-slate-50/60 px-2 py-1.5">
          <Plus className="size-3.5 shrink-0 text-brand-600" />
          <input value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={add} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
            className="h-7 flex-1 bg-transparent text-xs focus:outline-none" placeholder="Khác… (nhập rồi Enter)" aria-label={`Thêm ${itemHeader.toLowerCase()} khác`} />
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ danh mục lựa chọn hay gặp
export { EVENT_TYPES } from '../../constants/status'
export const ORGANIZATION_FORMATS = ['Trực tiếp – trong nhà (hội trường, khách sạn)', 'Trực tiếp – ngoài trời', 'Trực tuyến (online)', 'Kết hợp trực tiếp + trực tuyến (hybrid)', 'Tiệc đứng (cocktail)', 'Tiệc bàn tròn (set menu)']
export const OBJECTIVES = ['Tri ân khách hàng', 'Giới thiệu / ra mắt sản phẩm', 'Gắn kết nội bộ', 'Quảng bá thương hiệu', 'Chia sẻ chuyên môn', 'Kết nối đối tác', 'Tổng kết – khen thưởng', 'Bán hàng / ký kết']
export const AUDIENCES = ['Nhân viên nội bộ', 'Khách hàng', 'Đối tác', 'Khách VIP / lãnh đạo', 'Báo chí, KOL', 'Công chúng', 'Khách quốc tế']
export const SETUP_REQUIREMENTS = ['Setup trước 1 ngày', 'Setup trong buổi sáng', 'Tháo dỡ ngay sau sự kiện', 'Tháo dỡ sáng hôm sau', 'Tổng duyệt trước 1 ngày']
/** Yêu cầu chỉ là ghi chú phục vụ, không phải dịch vụ tính tiền – dùng ở hồ sơ sự kiện */
export const SPECIAL_NOTES = ['Món chay / ăn kiêng', 'Lối đi cho người khuyết tật', 'Khu vực riêng cho khách VIP', 'Khu vực cho trẻ em']
/** Form khách gửi yêu cầu: thêm các dịch vụ khách hay hỏi; khi lập hồ sơ, các dịch vụ này được chuyển thành hạng mục (supportScope.missingServices) */
export const SPECIAL_REQUIREMENTS = ['Phiên dịch / cabin dịch', 'Livestream', 'Chụp ảnh, quay phim', 'Xe đưa đón', 'Lưu trú khách sạn', 'Quà tặng khách mời', 'An ninh, bảo vệ', ...SPECIAL_NOTES]
export const CONSTRAINTS = ['Ngân sách cố định', 'Ngày tổ chức không đổi được', 'Địa điểm đã chốt', 'Cần xin giấy phép', 'Giới hạn giờ âm thanh', 'Không dùng pháo / lửa']
export const CONCEPTS = ['Sang trọng – hiện đại', 'Trẻ trung – năng động', 'Truyền thống – văn hóa Việt', 'Công nghệ – tương lai', 'Thiên nhiên – xanh', 'Theo nhận diện thương hiệu']
