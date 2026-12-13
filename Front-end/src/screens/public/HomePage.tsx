import { useRef, type PointerEvent } from 'react'
import {
  ArrowRight, BadgeCheck, Bell, CalendarCheck2, ClipboardCheck, FileText, Gift, Headphones, LineChart, Mic2, PartyPopper,
  PlayCircle, Presentation, Quote, Rocket, Star, Users,
} from 'lucide-react'
import { IntroVideo, type IntroVideoHandle } from '../../components/portal/IntroVideo'
import { AuroraBackground, Countdown, ProgressRing, StageLights } from '../../components/portal/Visuals'
import { Button, ButtonLink } from '../../components/ui/Button'
import { BRAND } from '../../constants/brand'
import { useReveal } from '../../utils/useReveal'

const CLIENTS = ['TechVina', 'GreenHome', 'VietBank', 'SunPharma', 'AutoPlus', 'HanoiFood']

const SERVICES = [
  { icon: <PartyPopper />, title: 'Year End Party', text: 'Đêm tiệc theo concept riêng, sân khấu LED và chương trình giải trí trọn gói.', image: '/images/gala-dinner.jpg', span: 'lg:col-span-2 lg:row-span-2' },
  { icon: <Presentation />, title: 'Hội nghị – Hội thảo', text: 'Hội nghị khách hàng, đại hội cổ đông chuyên nghiệp.', image: '/images/conference-hero.jpg' },
  { icon: <Rocket />, title: 'Ra mắt sản phẩm', text: 'Launching tạo hiệu ứng truyền thông.', image: '/images/conference-stage.jpg' },
  { icon: <Gift />, title: 'Lễ kỷ niệm', text: 'Kỷ niệm thành lập, vinh danh, khánh thành.', image: '/images/celebration.jpg' },
  { icon: <Users />, title: 'Team building', text: 'Gắn kết đội ngũ kết hợp du lịch & gala.', image: '/images/team-planning.jpg' },
  { icon: <Mic2 />, title: 'Sự kiện âm nhạc', text: 'Đêm nhạc, lễ hội ngoài trời quy mô lớn.', image: '/images/audience.jpg', span: 'sm:col-span-2 lg:col-span-4' },
]

const PROCESS = [
  { icon: <FileText />, title: 'Gửi yêu cầu', text: 'Mô tả ý tưởng trực tuyến chỉ trong 3 phút.' },
  { icon: <Headphones />, title: 'Tư vấn', text: 'Chuyên viên liên hệ trong 24 giờ.' },
  { icon: <BadgeCheck />, title: 'Báo giá', text: 'Minh bạch từng hạng mục, vừa vặn ngân sách của bạn.' },
  { icon: <ClipboardCheck />, title: 'Lên kịch bản', text: 'Kịch bản chi tiết đến từng phút, được bạn duyệt trước.' },
  { icon: <CalendarCheck2 />, title: 'Ngày diễn ra', text: 'Đội vận hành có mặt từ sớm, xử lý mọi tình huống tại chỗ.' },
  { icon: <LineChart />, title: 'Tổng kết', text: 'Hình ảnh, số liệu và bài học cho sự kiện kế tiếp.' },
]

const TESTIMONIALS = [
  { name: 'Lý Hải Yến', role: 'Trưởng phòng Hành chính · TechVina', text: 'Chúng tôi chỉ gửi một ý tưởng sơ sài, Evora trả lại một đêm tiệc vượt mong đợi. Cả công ty vẫn còn nhắc đến màn mở màn.' },
  { name: 'Trịnh Công Sơn', role: 'Giám đốc Marketing · GreenHome', text: 'Báo giá rõ ràng, góp ý được tiếp thu ngay. Đội ngũ Evora làm việc như người trong nhà – tận tâm và cực kỳ chuyên nghiệp.' },
  { name: 'Đinh Thị Hồng', role: 'Ngân hàng VietBank', text: 'Hội nghị 200 khách diễn ra đúng kịch bản. Báo cáo tổng kết chi tiết giúp chúng tôi lên kế hoạch cho năm sau.' },
]

// Ngày demo cho đồng hồ đếm ngược trên hero
const DEMO_TARGET = new Date(Date.now() + 24 * 86400000 + 6 * 3600000).toISOString()

export function HomePage() {
  useReveal()
  const intro = useRef<IntroVideoHandle>(null)
  const introSection = useRef<HTMLElement>(null)
  // Cuộn tới phim giới thiệu và phát có tiếng (lần bấm này là thao tác của người dùng nên trình duyệt cho phép)
  const watchIntro = () => {
    introSection.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    intro.current?.play()
  }
  // Đèn spotlight bám theo con trỏ trên hero (ghi thẳng biến CSS, không render lại React)
  const spotlight = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty('--mx', `${e.clientX - box.left}px`)
    e.currentTarget.style.setProperty('--my', `${e.clientY - box.top}px`)
  }
  return (
    <div className="bg-ink-950 text-white">
      <section className="relative overflow-hidden bg-ink-950 text-white" onPointerMove={spotlight}>
        {/* Nền động "sân khấu sống": đèn beam quét, hạt sáng, sàn LED (tự dừng khi người dùng giảm chuyển động) */}
        <AuroraBackground />
        <StageLights />
        <div className="absolute inset-0 bg-[linear-gradient(90deg,rgb(11_8_23/0.85)_0%,rgb(11_8_23/0.45)_45%,transparent_75%)]" />
        <div className="absolute inset-0 bg-[radial-gradient(rgb(255_255_255/0.08)_1px,transparent_1px)] bg-[size:28px_28px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-4 pt-16 pb-24 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:px-8 lg:pt-24 lg:pb-32">
          <div className="animate-pop-in">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white/90 ring-1 ring-white/15 backdrop-blur">
              <PartyPopper className="size-3.5 text-amber-300" /> {BRAND.tagline}
            </span>
            <h1 className="mt-7 animate-rise font-display text-[42px] leading-[1.04] font-medium tracking-[-0.02em] sm:text-6xl lg:text-[72px]">
              Biến mỗi sự kiện thành <span className="text-shimmer bg-[linear-gradient(100deg,#c4b5fd,#f0abfc_30%,#fff7ed_45%,#fdba74_60%,#c4b5fd)] bg-[length:250%_100%] bg-clip-text text-transparent">khoảnh khắc đáng nhớ</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/70">
              Bạn mang đến ý tưởng – Evora lo phần còn lại. Từ concept, sân khấu, âm thanh ánh sáng đến từng phút trên chương trình, chúng tôi biến điều bạn hình dung thành một đêm khiến khách mời nhắc mãi.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <ButtonLink to="/gui-yeu-cau" size="lg" className="h-12 rounded-full! bg-brand-gradient! px-7 text-base shadow-xl shadow-fuchsia-600/30" iconRight={<ArrowRight className="size-4" />}>Bắt đầu sự kiện của bạn</ButtonLink>
              <Button size="lg" variant="ghost" onClick={watchIntro} className="h-12 rounded-full! px-7 text-base text-white! ring-1 ring-white/20 hover:bg-white/10!" icon={<PlayCircle className="size-5" />}>Xem phim giới thiệu</Button>
            </div>
            <div className="mt-12 flex items-center gap-4">
              <div className="flex -space-x-2.5">
                {['from-violet-400 to-fuchsia-400', 'from-amber-300 to-orange-400', 'from-sky-300 to-indigo-400', 'from-emerald-300 to-teal-400'].map((g) => <span key={g} className={`size-9 rounded-full bg-gradient-to-br ring-2 ring-ink-950 ${g}`} />)}
              </div>
              <div className="text-sm">
                <div className="flex text-amber-400">{Array.from({ length: 5 }, (_, i) => <Star key={i} className="size-4 fill-current" />)}</div>
                <p className="mt-0.5 text-white/60"><b className="text-white">4.9/5</b> từ hơn 300 doanh nghiệp</p>
              </div>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
            <div className="grid grid-cols-5 grid-rows-6 gap-3 sm:gap-4">
              <img src="/images/venue-hero.jpg" alt={`Sân khấu sự kiện do ${BRAND.name} tổ chức`} className="col-span-3 row-span-4 size-full rounded-3xl object-cover shadow-2xl ring-1 ring-white/10" />
              <img src="/images/celebration.jpg" alt="" className="col-span-2 row-span-3 size-full rounded-3xl object-cover ring-1 ring-white/10" />
              <img src="/images/gala-dinner.jpg" alt="" className="col-span-2 row-span-3 size-full rounded-3xl object-cover ring-1 ring-white/10" />
              <img src="/images/audience.jpg" alt="" className="col-span-3 row-span-2 size-full rounded-3xl object-cover ring-1 ring-white/10" />
            </div>
            <div className="absolute -bottom-10 -left-4 hidden animate-float rounded-2xl bg-white/10 p-4 shadow-2xl ring-1 ring-white/20 backdrop-blur-xl sm:block">
              <p className="mb-2.5 text-xs text-white/70">Year End Party 2026 · bắt đầu sau</p>
              <Countdown target={DEMO_TARGET} size="sm" />
            </div>
            <div className="absolute top-6 -right-3 hidden animate-float-slow items-center gap-3 rounded-2xl bg-white/10 p-3 pr-5 text-white shadow-2xl ring-1 ring-white/20 backdrop-blur-xl sm:flex">
              <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-400/20 text-emerald-300"><BadgeCheck className="size-5" /></span>
              <div><p className="text-sm font-semibold">Báo giá đã được duyệt</p><p className="text-xs text-white/60">vừa xong · BG-101 v2</p></div>
            </div>
            <div className="absolute -right-4 bottom-16 hidden animate-float rounded-2xl bg-white/10 p-3 shadow-2xl ring-1 ring-white/20 backdrop-blur-xl lg:block">
              <ProgressRing value={68} size={84} stroke={8} tone="light" label="tiến độ" />
            </div>
          </div>
        </div>

        <div className="relative border-t border-white/10 py-8">
          <p className="text-center text-[11px] font-medium tracking-[0.3em] text-white/40 uppercase">Được hơn 120 doanh nghiệp tin chọn</p>
          <div className="mt-5 overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_15%,black_85%,transparent)]">
            <div className="flex w-max animate-marquee gap-16 pr-16 hover:[animation-play-state:paused]">
              {[...CLIENTS, ...CLIENTS, ...CLIENTS, ...CLIENTS].map((name, index) => (
                <span key={index} className="font-display text-2xl font-semibold tracking-tight whitespace-nowrap text-white/35 transition hover:text-white/90">{name}</span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Phim giới thiệu công ty (có tiếng, phát khi người xem bấm) */}
      <section ref={introSection} id="gioi-thieu" className="relative scroll-mt-20 overflow-hidden bg-ink-950 pb-24 text-white">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-fuchsia-400/50 to-transparent" />
        <div className="pointer-events-none absolute left-1/2 top-24 -ml-[30rem] h-[30rem] w-[60rem] rounded-full bg-brand-600/25 blur-3xl" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pt-20 sm:px-6 lg:grid-cols-[0.8fr_1.2fr] lg:px-8">
          <div className="reveal">
            <p className="text-xs font-semibold tracking-[0.3em] text-fuchsia-300 uppercase">Về {BRAND.name}</p>
            <h2 className="mt-4 font-display text-4xl leading-tight font-medium tracking-tight sm:text-5xl">Phía sau mỗi khoảnh khắc là một đội ngũ vận hành chuyên nghiệp</h2>
            <p className="mt-5 text-lg leading-relaxed text-white/65">Từ phòng điều khiển âm thanh – ánh sáng đến từng chi tiết trên sân khấu, {BRAND.name} theo sát sự kiện của bạn trong mọi giây.</p>
            <ul className="mt-7 space-y-3 text-white/80">
              {['Đội kỹ thuật âm thanh, ánh sáng, LED riêng', 'Điều phối trực tiếp tại phòng điều khiển', 'Một đầu mối phụ trách xuyên suốt, từ buổi tư vấn đến khi khách mời ra về'].map((item) => (
                <li key={item} className="flex items-center gap-3"><BadgeCheck className="size-5 shrink-0 text-fuchsia-300" />{item}</li>
              ))}
            </ul>
          </div>
          <div className="reveal relative">
            <div className="absolute -inset-3 rounded-[2.5rem] bg-[conic-gradient(from_180deg,#8b5cf6,#ec4899,#f59e0b,#38bdf8,#8b5cf6)] opacity-40 blur-2xl" />
            <IntroVideo ref={intro} src="/videos/evora-intro.mp4" poster="/videos/evora-intro-poster.jpg" title={`Phim giới thiệu ${BRAND.name}`} className="relative" />
          </div>
        </div>
      </section>

      <section className="mx-auto -mt-px max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <dl className="grid grid-cols-2 gap-6 lg:grid-cols-4">
          {[['500+', 'Sự kiện đã tổ chức'], ['98%', 'Khách hàng hài lòng'], ['120+', 'Doanh nghiệp đồng hành'], ['24h', 'Phản hồi yêu cầu']].map(([value, label]) => (
            <div key={label} className="reveal text-center">
              <dd className="text-brand-gradient font-display text-5xl font-semibold tracking-tight sm:text-6xl">{value}</dd>
              <dt className="mt-2 text-sm text-white/50">{label}</dt>
            </div>
          ))}
        </dl>
      </section>

      <section id="dich-vu" className="scroll-mt-20 bg-[#0f0b1f] py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <p className="text-brand-gradient text-sm font-semibold">Dịch vụ</p>
            <h2 className="mt-2 font-display text-3xl font-semibold tracking-[-0.01em] text-white sm:text-[44px] sm:leading-tight">Mỗi loại hình, một dấu ấn riêng</h2>
            <p className="mt-3 text-white/60">Đội ngũ giàu kinh nghiệm cùng mạng lưới đối tác địa điểm, kỹ thuật, ẩm thực trên toàn quốc.</p>
          </div>
          <div className="mt-12 grid auto-rows-[220px] gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {SERVICES.map((service) => (
              <div key={service.title} className={`reveal group relative overflow-hidden rounded-3xl ${service.span ?? ''}`}>
                <img src={service.image} alt="" loading="lazy" className="absolute inset-0 size-full object-cover transition duration-700 group-hover:scale-110" />
                <div className="absolute inset-0 bg-gradient-to-t from-ink-950/90 via-ink-950/30 to-transparent transition group-hover:from-brand-900/90" />
                <div className="absolute inset-x-0 bottom-0 p-5 text-white">
                  <span className="flex size-10 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/20 backdrop-blur [&>svg]:size-5">{service.icon}</span>
                  <h3 className="mt-3 text-lg font-semibold">{service.title}</h3>
                  <p className="mt-1 max-w-sm text-sm text-white/75">{service.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="quy-trinh" className="scroll-mt-20 py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-brand-gradient text-sm font-semibold">Quy trình</p>
            <h2 className="mt-2 font-display text-3xl font-semibold tracking-[-0.01em] text-white sm:text-[44px] sm:leading-tight">Bạn lên ý tưởng, chúng tôi lo trọn vẹn</h2>
            <p className="mt-3 text-white/60">Sáu bước rõ ràng – không phát sinh bất ngờ, không phải chạy theo nhắc việc.</p>
          </div>
          <ol className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {PROCESS.map((step, index) => (
              <li key={step.title} style={{ transitionDelay: `${index * 70}ms` }} className="reveal group relative overflow-hidden rounded-3xl border border-white/10 bg-white/[0.03] p-6 backdrop-blur transition hover:-translate-y-1 hover:border-fuchsia-400/40 hover:bg-white/[0.06] hover:shadow-2xl hover:shadow-fuchsia-900/30">
                <span className="absolute -top-4 -right-2 text-8xl font-bold text-white/[0.05] transition group-hover:text-fuchsia-400/15">{index + 1}</span>
                <span className="relative flex size-12 items-center justify-center rounded-2xl bg-brand-gradient text-white shadow-lg shadow-fuchsia-500/20 [&>svg]:size-5">{step.icon}</span>
                <p className="relative mt-5 font-semibold text-white">{step.title}</p>
                <p className="relative mt-1 text-sm text-white/50">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="du-an" className="scroll-mt-20 py-6">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-[2rem] bg-[#140f2b] ring-1 ring-white/10 px-6 py-14 text-white sm:px-12 lg:py-16">
            <AuroraBackground className="opacity-70" />
            <div className="relative grid items-center gap-12 lg:grid-cols-2">
              <div>
                <p className="text-sm font-semibold text-fuchsia-300">Cổng khách hàng {BRAND.name}</p>
                <h2 className="mt-2 font-display text-3xl font-semibold tracking-[-0.01em] sm:text-[44px] sm:leading-tight">Sự kiện của bạn, minh bạch trong tầm tay</h2>
                <ul className="mt-8 space-y-4">
                  {[
                    [<Bell key="b" />, 'Thông báo ngay khi có cập nhật quan trọng'],
                    [<ClipboardCheck key="c" />, 'Xem tiến độ từng hạng mục và góp ý trực tiếp'],
                    [<FileText key="f" />, 'So sánh phiên bản báo giá, phản hồi chỉ với một chạm'],
                  ].map(([icon, text]) => (
                    <li key={text as string} className="flex items-center gap-3 text-white/80"><span className="flex size-9 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15 [&>svg]:size-4">{icon}</span>{text}</li>
                  ))}
                </ul>
                <ButtonLink to="/dang-ky" size="lg" className="mt-9 rounded-full! bg-white! px-7 text-ink-900! hover:bg-brand-50!" iconRight={<ArrowRight className="size-4" />}>Tạo tài khoản miễn phí</ButtonLink>
              </div>
              <div className="relative rounded-3xl bg-white/[0.06] p-5 ring-1 ring-white/15 backdrop-blur">
                <div className="flex items-center gap-4 rounded-2xl bg-white/10 p-4 text-white ring-1 ring-white/15">
                  <img src="/images/gala-dinner.jpg" alt="" className="size-16 rounded-xl object-cover" />
                  <div className="min-w-0 flex-1"><p className="text-xs text-white/50">SK-2026-101 · Đang thực hiện</p><p className="truncate font-semibold">TechVina Year End Party</p><div className="mt-2 h-1.5 rounded-full bg-white/10"><div className="h-full w-[68%] rounded-full bg-brand-gradient" /></div></div>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-3 text-center">
                  {[['17/25', 'Hạng mục'], ['24', 'Ngày nữa'], ['40%', 'Đã thanh toán']].map(([v, l]) => <div key={l} className="rounded-2xl bg-white/10 py-4"><p className="text-xl font-semibold">{v}</p><p className="text-xs text-white/60">{l}</p></div>)}
                </div>
                <div className="mt-3 flex items-start gap-3 rounded-2xl bg-white/10 p-4 text-sm">
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-emerald-400/20 text-emerald-300"><BadgeCheck className="size-4" /></span>
                  <p className="text-white/80"><b className="text-white">Thiết kế key visual</b> đã hoàn thành · 2 giờ trước</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-brand-gradient text-sm font-semibold">Khách hàng nói gì</p>
            <h2 className="mt-2 font-display text-3xl font-semibold tracking-[-0.01em] text-white sm:text-[44px] sm:leading-tight">Niềm tin được xây dựng từ từng sự kiện</h2>
          </div>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {TESTIMONIALS.map((item) => (
              <figure key={item.name} className="reveal flex flex-col rounded-3xl border border-white/10 bg-white/[0.03] p-7 backdrop-blur transition hover:border-fuchsia-400/30 hover:bg-white/[0.06]">
                <Quote className="size-8 text-fuchsia-300/50" />
                <blockquote className="mt-4 flex-1 leading-relaxed text-white/80">“{item.text}”</blockquote>
                <figcaption className="mt-6 flex items-center gap-3 border-t border-white/10 pt-5">
                  <span className="flex size-10 items-center justify-center rounded-full bg-brand-gradient text-sm font-semibold text-white">{item.name.split(' ').at(-1)?.[0]}</span>
                  <span><span className="block text-sm font-semibold text-white">{item.name}</span><span className="block text-xs text-white/50">{item.role}</span></span>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      <section className="pb-24">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-[2rem] bg-brand-gradient px-6 py-16 text-center shadow-2xl shadow-fuchsia-500/20 sm:px-12">
            <div className="absolute -top-24 -left-16 size-72 rounded-full bg-white/20 blur-3xl" />
            <div className="absolute -right-10 -bottom-24 size-72 rounded-full bg-amber-300/30 blur-3xl" />
            <h2 className="relative font-display text-3xl font-semibold tracking-[-0.01em] text-white sm:text-5xl">Sẵn sàng cho khoảnh khắc tiếp theo?</h2>
            <p className="relative mx-auto mt-3 max-w-xl text-white/85">Gửi yêu cầu hôm nay để nhận tư vấn miễn phí và báo giá chi tiết trong 48 giờ.</p>
            <div className="relative mt-9 flex flex-col justify-center gap-3 sm:flex-row">
              <ButtonLink to="/gui-yeu-cau" size="lg" className="h-12 rounded-full! bg-white! px-7 text-base text-brand-700! hover:bg-brand-50!">Gửi yêu cầu miễn phí</ButtonLink>
              <ButtonLink to="/dang-ky" size="lg" variant="ghost" className="h-12 rounded-full! px-7 text-base text-white! ring-1 ring-white/50 hover:bg-white/10!">Tạo tài khoản</ButtonLink>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
