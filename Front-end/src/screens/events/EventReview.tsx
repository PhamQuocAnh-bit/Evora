import { useEffect, useState } from 'react'
import { Star } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Textarea } from '../../components/ui/Form'
import { useToast } from '../../components/ui/Toast'
import type { ApiEventReview } from '../../data/api/contracts'
import { eventApi } from '../../data/api/endpoints'
import { cn, date } from '../../utils/format'

const RATING = ['', 'Rất không hài lòng', 'Chưa hài lòng', 'Bình thường', 'Hài lòng', 'Rất hài lòng']

/** Đánh giá của khách sau khi sự kiện hoàn thành. `canReview`: khách hàng của sự kiện, gửi một lần; nhân viên chỉ xem. */
export function EventReviewPanel({ eventId, canReview }: { eventId: string; canReview: boolean }) {
  const toast = useToast()
  const [review, setReview] = useState<ApiEventReview | null | undefined>(undefined)
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    eventApi.getReview(eventId).then((r) => { if (alive) setReview(r) }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [eventId])

  const send = async () => {
    setBusy(true)
    try {
      setReview(await eventApi.review(eventId, { rating, comment: comment.trim() || undefined }))
      toast.success('Cảm ơn bạn đã đánh giá')
    } catch (error) {
      toast.error('Chưa gửi được đánh giá', (error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
      <h2 className="font-semibold text-slate-900">{canReview && !review ? 'Bạn hài lòng với sự kiện này không?' : 'Đánh giá của khách hàng'}</h2>
      {failed ? <p className="mt-2 text-sm text-red-600">Không tải được đánh giá.</p>
        : review === undefined ? <p className="mt-2 text-sm text-slate-500">Đang tải…</p>
          : review ? (
            <div className="mt-3">
              <div className="flex flex-wrap items-center gap-3"><span className="flex text-amber-400" role="img" aria-label={`${review.rating} trên 5 sao`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cn('size-5', n <= review.rating && 'fill-current')} />)}</span><span className="text-sm text-slate-600">{RATING[review.rating]} · {date(review.created_at)}</span></div>
              {review.comment && <p className="mt-3 text-sm whitespace-pre-line text-slate-700">{review.comment}</p>}
            </div>
          ) : !canReview ? <p className="mt-2 text-sm text-slate-500">Khách hàng chưa gửi đánh giá.</p> : (
            <div className="mt-3 space-y-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <div className="-ml-1.5 flex" role="radiogroup" aria-label="Số sao">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} sao – ${RATING[n]}`} onClick={() => setRating(n)} className="rounded-lg p-1.5 text-amber-400 transition hover:scale-110"><Star className={cn('size-8', n <= rating && 'fill-current')} /></button>
                  ))}
                </div>
                <span className="text-sm text-slate-600">{RATING[rating]}</span>
              </div>
              <Textarea aria-label="Nhận xét" value={comment} maxLength={2000} onChange={(e) => setComment(e.target.value)} placeholder="Điều bạn hài lòng hoặc muốn chúng tôi cải thiện (không bắt buộc)" />
              <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-slate-500">Đánh giá chỉ gửi được một lần.</p><Button disabled={!rating} loading={busy} onClick={send}>Gửi đánh giá</Button></div>
            </div>
          )}
    </section>
  )
}
