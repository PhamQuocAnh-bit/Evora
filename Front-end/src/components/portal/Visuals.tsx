import { useEffect, useState, type CSSProperties } from 'react'
import { cn } from '../../utils/format'

function remaining(target: string) {
  const diff = Math.max(0, new Date(target).getTime() - Date.now())
  return {
    done: diff === 0,
    days: Math.floor(diff / 86400000),
    hours: Math.floor((diff / 3600000) % 24),
    minutes: Math.floor((diff / 60000) % 60),
    seconds: Math.floor((diff / 1000) % 60),
  }
}

/** Đồng hồ đếm ngược tới ngày diễn ra sự kiện, cập nhật mỗi giây */
export function Countdown({ target, tone = 'light', size = 'md' }: { target: string; tone?: 'light' | 'dark'; size?: 'sm' | 'md' }) {
  const [time, setTime] = useState(() => remaining(target))
  useEffect(() => {
    const timer = window.setInterval(() => setTime(remaining(target)), 1000)
    return () => window.clearInterval(timer)
  }, [target])

  if (time.done) return <p className={cn('text-sm font-semibold', tone === 'light' ? 'text-white' : 'text-slate-900')}>Sự kiện đã diễn ra 🎉</p>

  const units = [
    { value: time.days, label: 'Ngày' },
    { value: time.hours, label: 'Giờ' },
    { value: time.minutes, label: 'Phút' },
    { value: time.seconds, label: 'Giây' },
  ]
  return (
    <div className="flex gap-2 sm:gap-3" role="timer" aria-label={`Còn ${time.days} ngày ${time.hours} giờ`}>
      {units.map((unit) => (
        <div
          key={unit.label}
          className={cn(
            'flex flex-col items-center justify-center rounded-xl backdrop-blur-md',
            size === 'md' ? 'min-w-16 px-3 py-2.5 sm:min-w-20 sm:py-3' : 'min-w-12 px-2 py-1.5',
            tone === 'light' ? 'bg-white/15 text-white ring-1 ring-white/25' : 'bg-white text-slate-900 shadow-card ring-1 ring-slate-200',
          )}
        >
          <span className={cn('font-semibold tabular-nums leading-none', size === 'md' ? 'text-2xl sm:text-3xl' : 'text-lg')}>{String(unit.value).padStart(2, '0')}</span>
          <span className={cn('mt-1 text-[11px] font-medium tracking-wider uppercase', tone === 'light' ? 'text-white/70' : 'text-slate-500')}>{unit.label}</span>
        </div>
      ))}
    </div>
  )
}

/** Vòng tròn tiến độ với gradient */
export function ProgressRing({ value, size = 120, stroke = 10, label = 'hoàn thành', tone = 'dark' }: { value: number; size?: number; stroke?: number; label?: string; tone?: 'light' | 'dark' }) {
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const clamped = Math.max(0, Math.min(100, value))
  const id = `ring-${size}-${stroke}`
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="size-full -rotate-90">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#818cf8" />
            <stop offset="100%" stopColor="#c084fc" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={tone === 'light' ? 'rgb(255 255 255 / 0.2)' : '#eef2ff'} strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={`url(#${id})`} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={circumference * (1 - clamped / 100)}
          className="transition-[stroke-dashoffset] duration-1000 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={cn('font-semibold tabular-nums', size >= 110 ? 'text-3xl' : 'text-xl', tone === 'light' ? 'text-white' : 'text-slate-900')}>{clamped}%</span>
        <span className={cn('text-[11px]', tone === 'light' ? 'text-white/70' : 'text-slate-500')}>{label}</span>
      </div>
    </div>
  )
}

/** Nền gradient nhiều lớp dùng cho các khối hero của cổng khách hàng */
export function AuroraBackground({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}>
      <div className="absolute -top-32 -left-24 size-[28rem] rounded-full bg-brand-500/30 blur-3xl" />
      <div className="absolute -top-20 right-0 size-[24rem] rounded-full bg-fuchsia-500/20 blur-3xl" />
      <div className="absolute -bottom-40 left-1/3 size-[26rem] rounded-full bg-sky-400/20 blur-3xl" />
    </div>
  )
}

const BEAMS = [
  { left: '12%', beam: 'rgb(167 139 250 / 0.9)', from: '-28deg', to: '18deg', dur: '9s', delay: '0s' },
  { left: '34%', beam: 'rgb(244 114 182 / 0.85)', from: '22deg', to: '-14deg', dur: '11s', delay: '-3s' },
  { left: '62%', beam: 'rgb(125 211 252 / 0.8)', from: '-16deg', to: '26deg', dur: '10s', delay: '-6s' },
  { left: '86%', beam: 'rgb(253 186 116 / 0.8)', from: '26deg', to: '-22deg', dur: '12s', delay: '-2s' },
]

// Vị trí hạt sáng cố định (không ngẫu nhiên mỗi lần render)
const PARTICLES = Array.from({ length: 34 }, (_, i) => {
  const r = (n: number) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1
  return {
    left: `${(r(1) * 100).toFixed(1)}%`,
    size: 2 + Math.round(r(2) * 6),
    dur: `${(9 + r(3) * 12).toFixed(1)}s`,
    delay: `${(-r(4) * 20).toFixed(1)}s`,
    drift: `${Math.round((r(5) - 0.5) * 160)}px`,
    o: (0.35 + r(6) * 0.55).toFixed(2),
  }
})

const LASERS = [
  { laser: 'rgb(232 121 249)', from: '-62deg', to: '18deg', dur: '5.5s', delay: '0s' },
  { laser: 'rgb(167 139 250)', from: '-35deg', to: '45deg', dur: '7s', delay: '-2s' },
  { laser: 'rgb(56 189 248)', from: '-15deg', to: '62deg', dur: '6.2s', delay: '-4s' },
  { laser: 'rgb(251 191 36)', from: '58deg', to: '-30deg', dur: '8s', delay: '-1s' },
  { laser: 'rgb(244 114 182)', from: '40deg', to: '-55deg', dur: '6.8s', delay: '-3s' },
  { laser: 'rgb(129 140 248)', from: '20deg', to: '-64deg', dur: '9s', delay: '-5s' },
]

const seeded = (i: number, n: number) => ((Math.sin(i * 91.17 + n * 47.31) * 24634.6345) % 1 + 1) % 1
const STARS = Array.from({ length: 40 }, (_, i) => ({
  left: `${(seeded(i, 1) * 100).toFixed(1)}%`,
  top: `${(seeded(i, 2) * 70).toFixed(1)}%`,
  size: seeded(i, 3) > 0.85 ? 3 : 2,
  dur: `${(2 + seeded(i, 4) * 3).toFixed(1)}s`,
  delay: `${(-seeded(i, 5) * 5).toFixed(1)}s`,
}))
const BARS = Array.from({ length: 48 }, (_, i) => ({
  peak: (0.25 + seeded(i, 6) * 0.75).toFixed(2),
  dur: `${(0.45 + seeded(i, 7) * 0.7).toFixed(2)}s`,
  delay: `${(-seeded(i, 8)).toFixed(2)}s`,
}))

/** Nền hero động: laser và đèn beam quét, spotlight theo chuột, sao lấp lánh, hạt sáng, equalizer, sàn LED */
export function StageLights({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}>
      <div className="stage-spotlight" />
      <div className="stage-glow" />
      <div className="stage-floor" />
      {STARS.map((s, i) => (
        <span key={`s${i}`} className="stage-star" style={{ left: s.left, top: s.top, width: s.size, height: s.size, '--dur': s.dur, '--delay': s.delay } as CSSProperties} />
      ))}
      <div className="stage-eq">
        {BARS.map((b, i) => <span key={i} style={{ '--peak': b.peak, '--dur': b.dur, '--delay': b.delay } as CSSProperties} />)}
      </div>
      {LASERS.map((l) => (
        <span key={l.laser} className="stage-laser" style={{ '--laser': l.laser, '--from': l.from, '--to': l.to, '--dur': l.dur, '--delay': l.delay } as CSSProperties} />
      ))}
      <div className="stage-laser-flare" />
      {BEAMS.map((b) => (
        <span key={b.left} className="stage-beam" style={{ left: b.left, '--beam': b.beam, '--from': b.from, '--to': b.to, '--dur': b.dur, '--delay': b.delay } as CSSProperties} />
      ))}
      {PARTICLES.map((p, i) => (
        <span key={i} className="stage-particle" style={{ left: p.left, width: p.size, height: p.size, '--dur': p.dur, '--delay': p.delay, '--drift': p.drift, '--o': p.o } as CSSProperties} />
      ))}
    </div>
  )
}
