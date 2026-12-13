import type { ReactNode } from 'react'
import { CheckCircle2, PartyPopper, Star } from 'lucide-react'
import { BRAND } from '../../constants/brand'
import { AuroraBackground } from '../portal/Visuals'
import { Logo } from './Logo'

/** Khung trang đăng nhập / đăng ký dành cho khách hàng */
export function AuthLayout({ title, description, children, footer }: { title: string; description?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col px-6 py-8 sm:px-12 lg:px-16 xl:px-24">
        <Logo />
        <div className="flex flex-1 items-center py-10">
          <div className="mx-auto w-full max-w-sm animate-pop-in">
            <h1 className="font-display text-[34px] leading-tight font-semibold tracking-[-0.01em] text-ink-900">{title}</h1>
            {description && <p className="mt-2 text-sm text-slate-500">{description}</p>}
            <div className="mt-8">{children}</div>
            {footer && <div className="mt-8 text-center text-sm text-slate-500">{footer}</div>}
          </div>
        </div>
        <p className="text-xs text-slate-500">© {new Date().getFullYear()} {BRAND.name} · Bảo mật · Điều khoản</p>
      </div>

      <div className="relative hidden overflow-hidden bg-ink-950 lg:block">
        <AuroraBackground />
        <div className="absolute inset-0 grid grid-cols-2 gap-4 p-10 opacity-90 xl:p-14">
          <img src="/images/gala-dinner.jpg" alt="" className="h-full w-full rounded-3xl object-cover" />
          <div className="grid grid-rows-2 gap-4">
            <img src="/images/celebration.jpg" alt="" className="h-full w-full rounded-3xl object-cover" />
            <img src="/images/conference-stage.jpg" alt="" className="h-full w-full rounded-3xl object-cover" />
          </div>
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/60 to-ink-950/10" />

        <div className="absolute top-14 right-14 w-64 animate-pop-in rounded-2xl bg-white/10 p-4 text-white shadow-2xl ring-1 ring-white/20 backdrop-blur-xl">
          <p className="flex items-center gap-2 text-xs text-white/70"><PartyPopper className="size-3.5" /> Sự kiện sắp diễn ra</p>
          <p className="mt-1.5 font-semibold">Year End Party 2026</p>
          <div className="mt-3 flex gap-2 text-center">
            {[['24', 'Ngày'], ['06', 'Giờ'], ['42', 'Phút']].map(([value, label]) => (
              <div key={label} className="flex-1 rounded-lg bg-white/10 py-1.5"><p className="text-lg font-semibold tabular-nums">{value}</p><p className="text-[11px] text-white/60 uppercase">{label}</p></div>
            ))}
          </div>
        </div>

        <div className="absolute inset-x-0 bottom-0 p-12 xl:p-16">
          <p className="text-brand-gradient text-sm font-semibold tracking-[0.2em] uppercase">{BRAND.tagline}</p>
          <p className="mt-4 max-w-lg font-display text-4xl leading-tight font-medium text-white">Theo dõi sự kiện của bạn như chính chúng tôi đang làm.</p>
          <ul className="mt-6 space-y-2.5 text-sm text-white/80">
            {['Tiến độ từng hạng mục, cập nhật theo thời gian thực', 'Phản hồi báo giá và góp ý trực tuyến', 'Lịch thanh toán minh bạch, rõ ràng'].map((item) => (
              <li key={item} className="flex items-center gap-2.5"><CheckCircle2 className="size-4 text-fuchsia-300" />{item}</li>
            ))}
          </ul>
          <div className="mt-8 flex items-center gap-3 text-sm text-white/70">
            <div className="flex text-amber-400">{Array.from({ length: 5 }, (_, i) => <Star key={i} className="size-4 fill-current" />)}</div>
            <span><b className="text-white">4.9/5</b> từ hơn 300 khách hàng</span>
          </div>
        </div>
      </div>
    </div>
  )
}
