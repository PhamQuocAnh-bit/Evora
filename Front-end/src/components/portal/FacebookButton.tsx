import { Loader2 } from 'lucide-react'

function FacebookMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
      <path fill="#fff" d="M24 12.07C24 5.41 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.96.93-1.96 1.89v2.26h3.33l-.53 3.49h-2.8V24C19.62 23.1 24 18.1 24 12.07z" />
    </svg>
  )
}

export function FacebookButton({ onClick, loading, label = 'Tiếp tục với Facebook' }: { onClick: () => void; loading?: boolean; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className="flex h-11 w-full items-center justify-center gap-3 rounded-lg bg-[#1877F2] text-sm font-medium text-white shadow-sm transition hover:bg-[#166FE5] disabled:opacity-60"
    >
      {loading ? <Loader2 className="size-5 animate-spin text-white/80" /> : <FacebookMark />}
      {label}
    </button>
  )
}
