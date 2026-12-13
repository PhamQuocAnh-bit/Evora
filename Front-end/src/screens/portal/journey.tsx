import { Check } from 'lucide-react'
import type { EventRecord } from '../../types/models'
import { cn } from '../../utils/format'

export const MILESTONES = ['Gửi yêu cầu', 'Chốt báo giá', 'Lập kế hoạch', 'Chuẩn bị', 'Diễn ra', 'Hoàn tất']

/** Vị trí hiện tại của sự kiện trên hành trình khách hàng */
export function journeyStep(event: EventRecord) {
  if (event.status === 'COMPLETED') return MILESTONES.length
  if (['WAITING_PLAN', 'PLANNING', 'PLAN_REVIEW'].includes(event.status)) return 2
  if (new Date(event.start_time).getTime() <= Date.now()) return 4
  return 3
}

export const STAGE_TEXT: Record<string, string> = {
  WAITING_PLAN: 'Đội ngũ đang chuẩn bị lập kế hoạch cho sự kiện của bạn',
  PLANNING: 'Quản lý sự kiện đang xây dựng kế hoạch chi tiết',
  PLAN_REVIEW: 'Kế hoạch đang được Ban quản lý phê duyệt',
  ASSIGNED: 'Đội ngũ đã được phân công, sẵn sàng triển khai',
  IN_PROGRESS: 'Các hạng mục đang được triển khai',
  PAUSED: 'Sự kiện đang tạm dừng – chúng tôi sẽ liên hệ với bạn',
  COMPLETED: 'Sự kiện đã hoàn tất thành công',
  CANCELLED: 'Sự kiện đã bị hủy',
}

export function JourneyTrack({ event, tone = 'dark' }: { event: EventRecord; tone?: 'dark' | 'light' }) {
  const step = journeyStep(event)
  const light = tone === 'light'
  return (
    <ol className="flex items-start">
      {MILESTONES.map((label, index) => {
        const done = index < step
        const active = index === step
        return (
          <li key={label} className="relative flex flex-1 flex-col items-center text-center">
            {index > 0 && <span className={cn('absolute top-3.5 right-1/2 h-0.5 w-full', done || active ? 'bg-gradient-to-r from-brand-500 to-fuchsia-500' : light ? 'bg-white/15' : 'bg-slate-200')} />}
            <span className={cn(
              'relative z-10 flex size-7 items-center justify-center rounded-full text-xs font-semibold transition',
              done && 'bg-gradient-to-br from-brand-500 to-fuchsia-500 text-white shadow-md shadow-fuchsia-500/30',
              active && (light ? 'bg-white text-brand-700 ring-4 ring-white/25' : 'bg-white text-brand-700 ring-4 ring-brand-100'),
              !done && !active && (light ? 'bg-white/10 text-white/50 ring-1 ring-white/20' : 'bg-white text-slate-500 ring-1 ring-slate-200'),
            )}>
              {done ? <Check className="size-4" /> : index + 1}
              {active && <span className="absolute inset-0 animate-ping rounded-full bg-fuchsia-400/30" />}
            </span>
            <span className={cn('mt-2 hidden text-[11px] leading-tight font-medium sm:block', light ? (done || active ? 'text-white' : 'text-white/50') : (done || active ? 'text-slate-900' : 'text-slate-500'))}>{label}</span>
          </li>
        )
      })}
    </ol>
  )
}
