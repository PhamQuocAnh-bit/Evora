function Bar({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-md bg-slate-200/70 ${className}`} />
}

export function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Đang tải">
      <Bar className="h-3 w-40" />
      <Bar className="mt-3 h-7 w-72" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="rounded-xl border border-slate-200 bg-white p-5">
            <Bar className="h-3 w-24" />
            <Bar className="mt-4 h-7 w-20" />
          </div>
        ))}
      </div>
      <div className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
        {Array.from({ length: 6 }, (_, index) => <Bar key={index} className="mb-4 h-4 w-full last:mb-0" />)}
      </div>
    </div>
  )
}

export function FullPageLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50">
      <div className="size-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
    </div>
  )
}
