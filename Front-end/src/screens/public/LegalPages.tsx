import type { ReactNode } from 'react'
import { BRAND } from '../../constants/brand'

const UPDATED = '18/12/2026'

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="mx-auto max-w-3xl px-6 py-16 sm:py-20">
      <h1 className="font-display text-4xl font-semibold tracking-[-0.01em] text-ink-900">{title}</h1>
      <p className="mt-3 text-sm text-slate-500">Cập nhật ngày {UPDATED}</p>
      <div className="mt-10 space-y-8 text-slate-700">{children}</div>
    </article>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 leading-relaxed">
      <h2 className="text-lg font-semibold text-ink-900">{title}</h2>
      {children}
    </section>
  )
}

const LIST = 'list-disc space-y-1.5 pl-5'

export function PrivacyPage() {
  return (
    <LegalPage title="Chính sách bảo mật">
      <p className="leading-relaxed">{BRAND.name} (evora.io.vn) là hệ thống quản lý sự kiện được xây dựng trong khuôn khổ đồ án tốt nghiệp. Trang này cho biết hệ thống lưu thông tin gì của bạn và dùng vào việc gì.</p>
      <Section title="Thông tin được thu thập">
        <ul className={LIST}>
          <li>Tài khoản: họ tên, email, số điện thoại và mật khẩu. Mật khẩu được băm, không lưu dạng đọc được.</li>
          <li>Công việc: yêu cầu tổ chức sự kiện, báo giá, trao đổi, đánh giá và tệp bạn gửi lên.</li>
          <li>An toàn: thời điểm, địa chỉ IP và trình duyệt của các lần đăng nhập.</li>
        </ul>
      </Section>
      <Section title="Khi bạn đăng nhập bằng Google">
        <p>{BRAND.name} chỉ xin quyền xem email và hồ sơ cơ bản (tên, ảnh đại diện). Email và tên được dùng để tạo và nhận ra tài khoản của bạn; ảnh đại diện không được lưu. Hệ thống không đọc Gmail, Drive, danh bạ hay dữ liệu Google nào khác, và không lưu mật khẩu Google.</p>
      </Section>
      <Section title="Mục đích sử dụng">
        <ul className={LIST}>
          <li>Xác thực tài khoản và gửi mã xác minh.</li>
          <li>Tiếp nhận yêu cầu, lập báo giá và theo dõi sự kiện của bạn.</li>
          <li>Phát hiện đăng nhập bất thường.</li>
        </ul>
        <p>Thông tin không được bán, không dùng để quảng cáo.</p>
      </Section>
      <Section title="Ai xem được thông tin">
        <p>Nhân viên phụ trách sự kiện của bạn và người quản trị hệ thống. Dữ liệu được lưu trên máy chủ Amazon Web Services tại Sydney, Úc; email gửi đi qua dịch vụ Gmail. Kết nối tới trang web được mã hóa bằng HTTPS.</p>
      </Section>
      <Section title="Lưu trữ và xóa dữ liệu">
        <p>Dữ liệu được giữ trong thời gian hệ thống hoạt động. Trình duyệt lưu phiên đăng nhập để bạn không phải đăng nhập lại; đăng xuất sẽ xóa phiên này.</p>
        <p>Muốn xem, sửa hoặc xóa dữ liệu, hãy gửi yêu cầu tới email hỗ trợ hiển thị trên màn hình đăng nhập Google của {BRAND.name}. Bạn cũng có thể thu hồi quyền truy cập bất cứ lúc nào tại <a className="font-medium text-brand-600 underline" href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer">trang Kết nối của tài khoản Google</a>.</p>
      </Section>
    </LegalPage>
  )
}

export function TermsPage() {
  return (
    <LegalPage title="Điều khoản sử dụng">
      <p className="leading-relaxed">Khi dùng {BRAND.name} (evora.io.vn), bạn đồng ý với các điều khoản dưới đây.</p>
      <Section title="Phạm vi dịch vụ">
        <p>{BRAND.name} là hệ thống phục vụ đồ án tốt nghiệp, dùng để trình diễn quy trình tổ chức sự kiện. Báo giá, hợp đồng và thanh toán trên hệ thống chỉ mang tính minh họa, không phát sinh giao dịch thật.</p>
      </Section>
      <Section title="Trách nhiệm của bạn">
        <ul className={LIST}>
          <li>Cung cấp thông tin đúng và giữ kín mật khẩu của mình.</li>
          <li>Không gửi nội dung vi phạm pháp luật, dữ liệu nhạy cảm hoặc thông tin của người khác khi chưa được đồng ý.</li>
          <li>Không can thiệp trái phép vào hoạt động của hệ thống.</li>
        </ul>
      </Section>
      <Section title="Giới hạn">
        <p>Hệ thống có thể tạm ngừng, thay đổi hoặc xóa dữ liệu thử nghiệm. Tài khoản vi phạm điều khoản có thể bị khóa.</p>
      </Section>
    </LegalPage>
  )
}
