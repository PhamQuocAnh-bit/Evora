import { statusTone } from '../lib/format'

export function StatusPill({ label, status }: { label: string; status: string }) {
  return <span className={`status-pill inline-flex items-center tone-${statusTone(status)}`}><span className="status-dot" />{label}</span>
}
