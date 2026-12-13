const currency = new Intl.NumberFormat('vi-VN')

export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(' ')
}

export function money(value: number | null | undefined, suffix = '₫') {
  if (value == null || Number.isNaN(value)) return '—'
  return `${currency.format(Math.round(value))} ${suffix}`
}

export function compactMoney(value: number) {
  if (Math.abs(value) >= 1e9) return `${(value / 1e9).toFixed(1).replace('.0', '')} tỷ`
  if (Math.abs(value) >= 1e6) return `${Math.round(value / 1e6)} tr`
  return currency.format(value)
}

export function num(value: number) {
  return currency.format(value)
}

export function date(value?: string | null) {
  if (!value) return '—'
  return new Date(value).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export function dateTime(value?: string | null) {
  if (!value) return '—'
  return new Date(value).toLocaleString('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

export function relative(value: string) {
  const diff = Date.now() - new Date(value).getTime()
  const minutes = Math.round(diff / 60000)
  if (minutes < 1) return 'vừa xong'
  if (minutes < 60) return `${minutes} phút trước`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} giờ trước`
  const days = Math.round(hours / 24)
  if (days < 30) return `${days} ngày trước`
  return date(value)
}

export function daysUntil(value: string) {
  const start = new Date(); start.setHours(0, 0, 0, 0)
  const end = new Date(value); end.setHours(0, 0, 0, 0)
  return Math.round((end.getTime() - start.getTime()) / 86400000)
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/)
  return ((parts.at(-2)?.[0] ?? '') + (parts.at(-1)?.[0] ?? '')).toUpperCase()
}

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`
}

export function toInputDate(value?: string) {
  if (!value) return ''
  return new Date(value).toISOString().slice(0, 10)
}

export function normalize(value: string) {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()
}
