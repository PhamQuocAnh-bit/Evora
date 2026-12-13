import { CalendarRange } from 'lucide-react'
import { Link } from 'react-router'

export function Brand({ light = false, compact = false }: { light?: boolean; compact?: boolean }) {
  return <Link to="/" className={`brand ${light ? 'brand-light' : ''}`} aria-label="EventFlow - trang chủ">
    <span className="brand-mark"><CalendarRange size={22} strokeWidth={2.2} /></span>
    {!compact && <span className="brand-word">event<span>flow</span><i>.</i></span>}
  </Link>
}
