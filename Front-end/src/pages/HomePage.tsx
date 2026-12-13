import { ArrowDown, ArrowRight, ArrowUpRight, CalendarCheck2, Clapperboard, Lightbulb, MoveUpRight, UsersRound } from 'lucide-react'
import { Link } from 'react-router'

const services = [
  { icon: Lightbulb, number: '01', title: 'Ý tưởng & chiến lược', text: 'Lắng nghe mục tiêu, định hình câu chuyện và xây dựng concept phù hợp với từng thương hiệu.' },
  { icon: Clapperboard, number: '02', title: 'Sản xuất & triển khai', text: 'Từ sân khấu, hình ảnh đến từng chi tiết vận hành, mọi hạng mục đều có kế hoạch rõ ràng.' },
  { icon: UsersRound, number: '03', title: 'Điều phối & trải nghiệm', text: 'Kết nối nhân sự, nhà cung cấp và khách mời để mọi khoảnh khắc diễn ra liền mạch.' },
]

const projects = [
  { title: 'Hội nghị & diễn đàn', category: 'Sự kiện doanh nghiệp', image: '/images/conference-stage.jpg', alt: 'Hội nghị với sân khấu và khán giả' },
  { title: 'Gala & tri ân', category: 'Trải nghiệm thương hiệu', image: '/images/gala-dinner.jpg', alt: 'Không gian bàn tiệc sự kiện' },
  { title: 'Ra mắt sản phẩm', category: 'Sự kiện sáng tạo', image: '/images/celebration.jpg', alt: 'Không khí lễ ra mắt sôi động' },
]

export function HomePage() {
  return <>
    <section className="hero" aria-labelledby="hero-title">
      <img className="hero-image" src="/images/celebration.jpg" alt="Khán giả hòa mình vào một sự kiện với sân khấu và ánh sáng" />
      <div className="hero-shade" />
      <div className="site-container hero-content">
        <div className="hero-copy animate-rise">
          <div className="hero-eyebrow"><span className="eyebrow-line" /> EVENT DESIGN & OPERATIONS</div>
          <h1 id="hero-title">EventFlow<span className="hero-period">.</span></h1>
          <p className="hero-heading-sub">Biến ý tưởng thành<br />trải nghiệm đáng nhớ.</p>
          <p className="hero-description">Một đối tác đồng hành từ bản brief đầu tiên đến giây phút chương trình khép lại.</p>
          <div className="hero-actions">
            <Link className="button button-coral" to="/yeu-cau">Kể chúng tôi về sự kiện <ArrowUpRight size={19} /></Link>
            <a className="hero-link" href="#du-an">Khám phá dự án <ArrowRight size={18} /></a>
          </div>
        </div>
        <a className="hero-scroll" href="#dich-vu" aria-label="Cuộn đến dịch vụ"><ArrowDown size={18} /> <span>CUỘN ĐỂ KHÁM PHÁ</span></a>
        <div className="hero-side-note">TỪ Ý TƯỞNG ĐẾN HIỆN THỰC <span>— 2026</span></div>
      </div>
    </section>

    <section className="approach-strip" aria-label="Phương pháp làm việc">
      <div className="site-container approach-grid">
        <div><span>01 / LẮNG NGHE</span><strong>Hiểu đúng mục tiêu</strong></div>
        <div><span>02 / KIẾN TẠO</span><strong>Thiết kế trải nghiệm</strong></div>
        <div><span>03 / ĐỒNG HÀNH</span><strong>Vận hành đến cùng</strong></div>
        <ArrowUpRight className="approach-icon" size={28} strokeWidth={1.5} />
      </div>
    </section>

    <section className="services-section section-space" id="dich-vu">
      <div className="site-container">
        <div className="section-heading-row">
          <div><p className="section-eyebrow">DỊCH VỤ CỦA CHÚNG TÔI</p><h2>Chỉn chu trong từng<br /><em>điểm chạm.</em></h2></div>
          <p className="section-intro">Mỗi sự kiện là một câu chuyện riêng. Chúng tôi thiết kế và vận hành để câu chuyện ấy được cảm nhận trọn vẹn.</p>
        </div>
        <div className="services-grid">
          {services.map(({ icon: Icon, number, title, text }) => <div className="service-item" key={number}>
            <div className="service-top"><span>{number} / 03</span><Icon size={30} strokeWidth={1.6} /></div>
            <h3>{title}</h3><p>{text}</p><Link to="/yeu-cau" aria-label={`Tìm hiểu ${title}`}><ArrowUpRight size={20} /></Link>
          </div>)}
        </div>
      </div>
    </section>

    <section className="feature-band" id="quy-trinh">
      <div className="site-container feature-grid">
        <div className="feature-image-wrap"><img src="/images/team-planning.jpg" alt="Đội ngũ cùng trao đổi kế hoạch tổ chức sự kiện" loading="lazy" /><span className="feature-image-tag"><CalendarCheck2 size={16} /> KẾ HOẠCH RÕ RÀNG</span></div>
        <div className="feature-content"><p className="section-eyebrow">CÁCH CHÚNG TÔI LÀM VIỆC</p><h2>Mọi chi tiết đều có người <em>đồng hành.</em></h2><p>Từ tiếp nhận yêu cầu, tư vấn, báo giá đến phân công và theo dõi tiến độ, mỗi bước đều được kết nối trong một quy trình minh bạch.</p>
          <div className="feature-steps"><div><span>01</span><strong>Khởi đầu từ nhu cầu của bạn</strong></div><div><span>02</span><strong>Cùng thiết kế phương án phù hợp</strong></div><div><span>03</span><strong>Theo sát từng mốc triển khai</strong></div></div>
          <Link className="inline-cta" to="/yeu-cau">Bắt đầu dự án của bạn <ArrowUpRight size={18} /></Link>
        </div>
      </div>
    </section>

    <section className="projects-section section-space" id="du-an">
      <div className="site-container">
        <div className="section-heading-row projects-heading"><div><p className="section-eyebrow">DẤU ẤN SỰ KIỆN</p><h2>Không gian cho những<br /><em>khoảnh khắc lớn.</em></h2></div><p className="section-intro">Từ hội nghị chuyên nghiệp đến đêm gala giàu cảm xúc, mỗi hình thức đều được chăm chút theo cách riêng.</p></div>
        <div className="project-grid">{projects.map((project) => <Link to="/yeu-cau" className="project-item" key={project.title}>
          <div className="project-image"><img src={project.image} alt={project.alt} loading="lazy" /><span className="project-arrow"><MoveUpRight size={20} /></span></div>
          <div className="project-caption"><div><span>{project.category}</span><h3>{project.title}</h3></div><ArrowRight size={20} /></div>
        </Link>)}</div>
      </div>
    </section>

    <section className="contact-band"><div className="site-container contact-band-inner"><div><p className="section-eyebrow">SỰ KIỆN TIẾP THEO CỦA BẠN</p><h2>Hãy bắt đầu bằng<br />một cuộc trò chuyện.</h2></div><Link className="button button-white" to="/yeu-cau">Gửi yêu cầu ngay <ArrowUpRight size={19} /></Link></div></section>
  </>
}
