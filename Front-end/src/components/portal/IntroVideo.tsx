import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { Play } from 'lucide-react'
import { cn } from '../../utils/format'

export interface IntroVideoHandle { play: () => void }

/**
 * Phim giới thiệu công ty – phát CÓ TIẾNG khi người xem bấm (trình duyệt chặn tự phát có tiếng).
 * Trước khi phát: ảnh bìa + nút Play có vòng sáng lan toả.
 */
export const IntroVideo = forwardRef<IntroVideoHandle, { src: string; poster: string; title: string; className?: string }>(
  function IntroVideo({ src, poster, title, className }, ref) {
    const video = useRef<HTMLVideoElement>(null)
    const [started, setStarted] = useState(false)

    const play = () => {
      const element = video.current
      if (!element) return
      setStarted(true)
      element.muted = false
      element.volume = 1
      void element.play().catch(() => {
        // Một số trình duyệt vẫn chặn: phát không tiếng, người xem bật tiếng bằng thanh điều khiển
        element.muted = true
        void element.play()
      })
    }
    useImperativeHandle(ref, () => ({ play }))

    return (
      <div className={cn('group relative overflow-hidden rounded-[2rem] bg-black shadow-2xl shadow-fuchsia-900/30 ring-1 ring-white/10', className)}>
        <video
          ref={video}
          className="aspect-video w-full object-cover"
          src={src}
          poster={poster}
          preload="metadata"
          playsInline
          controls={started}
          onEnded={() => setStarted(false)}
          aria-label={title}
        />
        {!started && (
          <button
            type="button"
            onClick={play}
            className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-[radial-gradient(circle_at_center,rgb(11_8_23/0.15),rgb(11_8_23/0.65))] text-white transition hover:bg-[radial-gradient(circle_at_center,rgb(11_8_23/0.05),rgb(11_8_23/0.55))]"
            aria-label={`Phát video: ${title}`}
          >
            <span className="relative flex size-20 items-center justify-center sm:size-24">
              <span className="play-ring absolute inset-0 rounded-full bg-white/40" />
              <span className="play-ring absolute inset-0 rounded-full bg-fuchsia-400/40 [animation-delay:1.1s]" />
              <span className="relative flex size-full items-center justify-center rounded-full bg-white text-ink-950 shadow-2xl transition group-hover:scale-110">
                <Play className="ml-1 size-8 fill-current sm:size-10" />
              </span>
            </span>
          </button>
        )}
      </div>
    )
  },
)
