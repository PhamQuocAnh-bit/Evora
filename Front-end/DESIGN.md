# Evora – Thiết kế giao diện (v3.0)

## 0. Nhận diện thương hiệu

| Thành phần | Mô tả |
|---|---|
| Tên | **Evora** (Event + Aura – "hào quang của mỗi sự kiện"). Đổi tại `src/constants/brand.ts` |
| Slogan | *Trọn vẹn từng khoảnh khắc* |
| Logo | Chữ "e" mềm mại ôm ngôi sao lấp lánh, trên nền bo tròn gradient hoàng hôn – `LogoMark` trong `components/layout/Logo.tsx`, `public/favicon.svg` |
| Wordmark | `evora.` chữ thường, đậm, dấu chấm gradient Fuchsia → Cam |
| Màu chính | Evora Violet `#7C3AED` (thang `brand-50…900`) |
| Gradient thương hiệu | `#7C3AED → #C026D3 → #FB923C` (`bg-brand-gradient`, `text-brand-gradient`) |
| Nền tối | Evora Ink `#0B0817 / #140F26` – sidebar nội bộ, hero cổng khách hàng, cổng nhân viên |
| Hiệu ứng | Aurora (quầng sáng mờ tím/hồng/xanh), thẻ kính mờ (glassmorphism), ảnh sự kiện thật làm điểm nhấn |

### Hai trải nghiệm tách biệt

- **Cổng khách hàng** (`/dang-nhap`, `/khach-hang`): cảm xúc, nhiều hình ảnh, đếm ngược trực tiếp, vòng tiến độ, hành trình 6 mốc, thanh tab dưới đáy trên mobile, đăng nhập Google.
- **Cổng nhân viên** (`/noi-bo/dang-nhap`, `/app`): nền tối bảo mật, dashboard dữ liệu dày đặc, sidebar Ink, tối ưu thao tác nghiệp vụ.

> Các mục bên dưới mô tả hệ thống nội bộ; màu Indigo trong phiên bản trước đã được thay bằng Evora Violet.

Hệ thống web app quản lý quy trình tổ chức sự kiện. Thiết kế bám theo bộ tài liệu dự án: *Yêu cầu chức năng & phi chức năng v1.1* (FR-01 → FR-31, NFR-01 → NFR-15), *Mô tả Use Case v2.0* (UC-01 → UC-18) và *ERD & Data Dictionary v1.0*.

Phong cách tham chiếu các hệ thống SaaS doanh nghiệp lớn (Atlassian Jira, Linear, Stripe Dashboard, Ant Design Pro): **nền sáng, bố cục sidebar + topbar, dữ liệu dạng bảng, trạng thái luôn có chữ + màu, thao tác chính luôn ở góc phải tiêu đề trang**.

---

## 1. Design system

### 1.1 Màu sắc

| Token | Giá trị | Dùng cho |
|---|---|---|
| `brand-600` | `#4F46E5` (Indigo) | Nút chính, link, menu đang chọn, focus ring |
| `brand-50 / 100` | `#EEF2FF / #E0E7FF` | Nền menu đang chọn, highlight nhẹ |
| `slate-900` | `#0F172A` | Tiêu đề, chữ chính |
| `slate-500` | `#64748B` | Chữ phụ, nhãn |
| `slate-200` | `#E2E8F0` | Viền card, đường kẻ bảng |
| `slate-50` | `#F8FAFC` | Nền ứng dụng |
| Sidebar | `#0F172A` → `slate-900` | Sidebar tối giúp tách vùng điều hướng / nội dung |

**Màu trạng thái** (badge có chấm tròn + chữ, không bao giờ chỉ dùng màu):

| Tone | Ý nghĩa | Ví dụ |
|---|---|---|
| Xám | Chưa bắt đầu / nháp | Nháp, Chưa phân công, Chờ lập kế hoạch |
| Xanh dương / Indigo | Đang chờ xử lý / đang chạy | Chờ tiếp nhận, Đang thực hiện |
| Tím | Đang trao đổi | Đang tư vấn, Đang lập kế hoạch |
| Vàng / Cam | Cần chú ý / chờ duyệt | Chờ xác nhận, Yêu cầu điều chỉnh, Tạm dừng |
| Xanh lá | Hoàn tất / chấp thuận | Hoàn thành, Đã đồng ý, Đã thanh toán |
| Đỏ | Lỗi / từ chối / trễ | Gặp vấn đề, Từ chối, Quá hạn |

### 1.2 Chữ

- Font **Inter** (hỗ trợ tiếng Việt tốt), fallback hệ thống.
- Tiêu đề trang 20–24px/600 · Tiêu đề card 14px/600 · Nội dung 14px/400 · Nhãn & meta 12px/500.
- Số liệu dùng `tabular-nums` để cột tiền thẳng hàng.

### 1.3 Khoảng cách, bo góc, đổ bóng

- Lưới 4px; padding card 20px; khoảng cách giữa các khối 24px.
- Bo góc: nút/input `8px`, card `12px`, modal `16px`.
- Đổ bóng rất nhẹ cho card (`shadow-card`), đậm hơn cho dropdown/modal (`shadow-pop`).

### 1.4 Thành phần (components)

| Nhóm | Thành phần |
|---|---|
| Điều khiển | Button (primary, secondary, ghost, danger, success, link) · IconButton · Input · Select · Textarea · SearchInput · Segmented filter · Checkbox |
| Hiển thị | Badge / StatusBadge · Tag · Avatar / AvatarGroup · Progress · StatCard · DescriptionList · Alert · EmptyState |
| Bố cục | Card / CardHeader · PageHeader (breadcrumb + tiêu đề + hành động) · Tabs |
| Dữ liệu | DataTable (sắp xếp, phân trang, click hàng mở chi tiết, cuộn ngang trên mobile) · Biểu đồ SVG (cột, donut, đường) |
| Lớp phủ | Modal · Drawer (form dài bên phải) · ConfirmDialog · Dropdown menu · Toast thông báo |

### 1.5 Nguyên tắc tương tác

- Mọi thao tác thay đổi trạng thái → hộp xác nhận + toast kết quả + ghi vào lịch sử thao tác (FR-31).
- Form kiểm tra dữ liệu ngay khi nhập: email, số điện thoại, ngày, ngân sách, số khách (NFR-11).
- Trạng thái rỗng, đang tải, lỗi đều có màn hình riêng.
- Hỗ trợ bàn phím, focus ring rõ ràng, tôn trọng `prefers-reduced-motion`.

---

## 2. Bố cục tổng thể

### 2.1 Khu vực công khai (khách vãng lai)

```
┌──────────────────────────────────────────────────────────────┐
│ LOGO EventFlow   Dịch vụ  Quy trình  Dự án   [Đăng nhập][Gửi yêu cầu] │
├──────────────────────────────────────────────────────────────┤
│  HERO: tiêu đề lớn + mô tả + 2 CTA      │   Ảnh sự kiện thật    │
│  Số liệu tin cậy: 500+ sự kiện · 98% hài lòng · 12 năm       │
├──────────────────────────────────────────────────────────────┤
│  Dịch vụ (6 thẻ icon)                                         │
│  Quy trình 6 bước: Yêu cầu → Tư vấn → Báo giá → Kế hoạch → Triển khai → Tổng kết │
│  Dự án tiêu biểu (lưới ảnh)                                   │
│  CTA cuối trang + Footer                                       │
└──────────────────────────────────────────────────────────────┘
```

### 2.2 Màn xác thực (Đăng nhập · Đăng ký · Quên mật khẩu OTP)

```
┌───────────────────────────┬──────────────────────────────────┐
│  Logo                     │                                  │
│  Đăng nhập                │     Ảnh sự kiện + trích dẫn       │
│  [Email          ]        │     khách hàng (ẩn trên mobile)   │
│  [Mật khẩu    👁 ]        │                                  │
│  ☐ Ghi nhớ   Quên mật khẩu?│                                  │
│  [      Đăng nhập      ]  │                                  │
│  Tài khoản demo theo vai trò│                                 │
└───────────────────────────┴──────────────────────────────────┘
```

### 2.3 Ứng dụng nội bộ (sau đăng nhập)

```
┌────────────┬─────────────────────────────────────────────────┐
│ ◆ EventFlow│ ☰  🔍 Tìm kiếm (Ctrl K)        Vai trò ▾  🔔3  (Avatar)▾│
│            ├─────────────────────────────────────────────────┤
│ TỔNG QUAN  │ Trang chủ / Yêu cầu sự kiện                      │
│ ▣ Dashboard│ Yêu cầu sự kiện                 [Xuất] [+ Tạo mới]│
│ NGHIỆP VỤ  │ ┌─────────────────────────────────────────────┐ │
│ ▣ Yêu cầu  │ │ [Tất cả 11][Chờ tiếp nhận 2][Đang tư vấn 1] 🔍│ │
│ ▣ Khách hàng│ ├─────────────────────────────────────────────┤ │
│ ▣ Báo giá  │ │ Mã   Khách hàng   Loại   Ngày   Ngân sách  TT │ │
│ ▣ Sự kiện  │ │ ...                                          │ │
│ ▣ Công việc│ │                              ‹ 1 2 3 ›       │ │
│ HỆ THỐNG   │ └─────────────────────────────────────────────┘ │
│ ▣ Báo cáo  │                                                 │
│ ▣ Tài khoản│                                                 │
│ (Avatar)   │                                                 │
└────────────┴─────────────────────────────────────────────────┘
```

- Sidebar 256px, tối; thu gọn còn icon 72px; trên mobile thành drawer trượt.
- Menu **chỉ hiện chức năng đúng vai trò** (AC-01, NFR-02).
- Topbar: tìm kiếm toàn cục, chuyển vai trò (chế độ demo), chuông thông báo, menu tài khoản.

---

## 3. Sơ đồ màn hình theo vai trò

| Màn hình | Đường dẫn | Admin | Sales/CSKH | Quản lý | QL sự kiện | Nhân viên | Khách hàng | Use case / FR |
|---|---|:-:|:-:|:-:|:-:|:-:|:-:|---|
| Trang chủ công khai | `/` | | | | | | ● | — |
| Gửi yêu cầu | `/gui-yeu-cau` | | | | | | ● | UC-01 · FR-08 |
| Đăng nhập / Đăng ký / Quên MK | `/dang-nhap` … | ● | ● | ● | ● | ● | ● | FR-01→04 |
| Dashboard (theo vai trò) | `/app` | ● | ● | ● | ● | ● | ● | FR-30 |
| Danh sách yêu cầu | `/app/requests` | ● | ● | ● | | | ● | UC-02 · FR-09 |
| Chi tiết yêu cầu (tư vấn, hồ sơ, đánh giá) | `/app/requests/:id` | ● | ● | ● | | | ● | UC-02,03,04 · FR-10→12 |
| Khách hàng | `/app/customers` | ● | ● | | | | | FR-07 |
| Báo giá | `/app/quotations` | ● | ● | ● | | | ● | FR-13→17 |
| Lập / sửa báo giá | `/app/quotations/new` | | | ● | | | | UC-05 · FR-13,16 |
| Chi tiết báo giá + phản hồi + phiên bản | `/app/quotations/:id` | ● | ● | ● | | | ● | UC-06 · FR-14,15,17 |
| Sự kiện | `/app/events` | ● | | ● | ● | ● | ● | FR-18,19 |
| Chi tiết sự kiện (7 tab) | `/app/events/:id` | ● | | ● | ● | ● | ● | UC-07→18 |
| Công việc của tôi (Kanban) | `/app/my-tasks` | | | | | ● | | UC-11 · FR-22→24,28 |
| Báo cáo | `/app/reports` | ● | | ● | | | | FR-30 |
| Tài khoản người dùng | `/app/admin/users` | ● | | | | | | FR-05 |
| Vai trò & phân quyền | `/app/admin/roles` | ● | | | | | | FR-06 |
| Lịch sử thao tác | `/app/admin/audit` | ● | | | | | | FR-31 |
| Hồ sơ cá nhân | `/app/profile` | ● | ● | ● | ● | ● | ● | — |

---

## 4. Wireframe các màn chính

### 4.1 Dashboard (khác nhau theo vai trò)

```
Chào buổi sáng, Trần Thu Hà 👋                     [+ Tạo yêu cầu]
┌──────────┬──────────┬──────────┬──────────┐
│Yêu cầu mới│Đang tư vấn│Chờ báo giá│Tỷ lệ chốt │   ← 4 StatCard
│    2  ↑12%│    1     │    1     │   64%    │
└──────────┴──────────┴──────────┴──────────┘
┌─────────────────────────────┬────────────────────┐
│ Biểu đồ yêu cầu theo tháng   │ Phễu chuyển đổi     │
│ (cột)                         │ (donut + chú thích) │
├─────────────────────────────┼────────────────────┤
│ Việc cần xử lý ngay (bảng)    │ Hoạt động gần đây   │
│                               │ (timeline)          │
└─────────────────────────────┴────────────────────┘
```

| Vai trò | 4 chỉ số chính | Khối nội dung |
|---|---|---|
| Admin | Người dùng, yêu cầu, sự kiện đang chạy, doanh thu hợp đồng | Biểu đồ, phân bố vai trò, nhật ký hệ thống |
| Sales/CSKH | Yêu cầu mới, đang tư vấn, đã chuyển QL, tỷ lệ chốt | Hàng đợi tiếp nhận, lịch hẹn liên hệ |
| Quản lý | Chờ đánh giá, chờ báo giá, kế hoạch chờ duyệt, doanh thu | Phê duyệt cần làm, sự kiện đang chạy |
| QL sự kiện | Sự kiện phụ trách, việc trễ hạn, chờ xác nhận, vấn đề mở | Tiến độ từng sự kiện, việc cần duyệt |
| Nhân viên | Việc được giao, đang làm, chờ duyệt, trễ hạn | Việc hôm nay, sự kiện sắp tới |
| Khách hàng | Yêu cầu, báo giá chờ phản hồi, sự kiện, tiến độ | Sự kiện của tôi, cập nhật mới |

### 4.2 Chi tiết yêu cầu (UC-02 → UC-04)

```
Yêu cầu sự kiện / YC-2026-107
Hội nghị - Hội thảo · Cao Thị Ngọc Bích  [Đang tư vấn]   [Chuyển Quản lý ▸]
┌──────────────────────────────────────┬──────────────────┐
│ Stepper: Gửi ● Tiếp nhận ● Tư vấn ◐ Đánh giá ○ Báo giá ○ Sự kiện ○ │
├──────────────────────────────────────┼──────────────────┤
│ [Thông tin] [Nhật ký tư vấn] [Đánh giá] [Báo giá]│ Khách hàng │
│                                      │ (card liên hệ)   │
│ Nội dung tab                         │ Người phụ trách  │
│                                      │ Lịch sử trạng thái│
└──────────────────────────────────────┴──────────────────┘
```

### 4.3 Lập báo giá (UC-05)

```
Lập báo giá BG-105 · v1                         [Lưu nháp] [Gửi khách hàng]
┌─────────────────────────────────────────────┬────────────────────┐
│ Hạng mục        ĐVT   SL    Đơn giá   Thành tiền 🗑│ Tóm tắt            │
│ [            ] [   ] [  ] [       ]  ...       │ Tạm tính           │
│ + Thêm hạng mục                                 │ Chiết khấu [    ]  │
│                                                 │ VAT [8%]           │
│ Điều kiện thanh toán [textarea]                 │ TỔNG CỘNG (lớn)    │
│ Hiệu lực đến [date]                             │ Ngân sách KH so sánh│
└─────────────────────────────────────────────┴────────────────────┘
```

### 4.4 Chi tiết sự kiện (UC-07 → UC-18)

```
[ Ảnh bìa sự kiện + overlay tên, mã, trạng thái, ngày, địa điểm ]
                         [Đổi trạng thái ▾] [Gửi kế hoạch] [Hoàn tất]
┌─────────┬─────────┬─────────┬─────────┐
│Tiến độ 54%│Ngân sách │Đã chi    │Còn ... ngày│
└─────────┴─────────┴─────────┴─────────┘
[Tổng quan] [Kế hoạch & công việc] [Chi phí] [Thanh toán] [Vấn đề] [Tài liệu & lịch sử] [Tổng kết]

Tab Kế hoạch & công việc:
  Trước sự kiện (6/8) ▾
   ☐ Đặt LED 3D …   [Cao] 👤👤  15/11  ▓▓▓░░ 60%  [Đang thực hiện] ⋯
  Trong sự kiện (0/2) ▾
  Sau sự kiện (0/2) ▾
```

- **Quản lý sự kiện**: thêm/sửa công việc, phân công, gửi kế hoạch chờ duyệt, duyệt minh chứng, ghi chi phí, thanh toán, vấn đề, tổng kết.
- **Quản lý**: xác nhận / yêu cầu sửa kế hoạch, đổi trạng thái sự kiện (tạm dừng, hủy) kèm lý do.
- **Khách hàng**: chỉ xem tiến độ và bình luận vào việc chưa hoàn thành (FR-25).

### 4.5 Công việc của tôi – Kanban (UC-11)

```
[Bảng Kanban] [Danh sách]                     Lọc: Sự kiện ▾  🔍
┌ Chưa thực hiện 2 ┬ Đang thực hiện 2 ┬ Chờ xác nhận 1 ┬ Gặp vấn đề 1 ┬ Hoàn thành 3 ┐
│ ┌──────────────┐ │                   │                │              │             │
│ │SK-101 · Cao   │ │                   │                │              │             │
│ │Gửi thư mời…   │ │                   │                │              │             │
│ │▓▓░░ 0%  📅 12/11│ │                   │                │              │             │
│ └──────────────┘ │                   │                │              │             │
└──────────────────┴───────────────────┴────────────────┴──────────────┴─────────────┘
Click thẻ → Drawer: cập nhật % tiến độ, trạng thái, tải minh chứng, ghi chi phí, báo vấn đề, bình luận.
```

---

## 5. Responsive (NFR-14)

| Kích thước | Hành vi |
|---|---|
| ≥ 1280px | Sidebar mở, lưới 4 cột chỉ số, panel bên phải ở trang chi tiết |
| 768–1279px | Sidebar thu gọn icon, lưới 2 cột, panel phụ xuống dưới |
| < 768px | Sidebar thành drawer, chỉ số 1–2 cột, bảng cuộn ngang trong card, form 1 cột, nút hành động full-width |

---

## 6. Kiến trúc mã nguồn

```
src/
├─ app/            Router, bảo vệ route theo vai trò, cấu hình menu
├─ components/
│  ├─ ui/          Button, Form, Badge, Card, Overlay, Tabs, Toast, DataTable, Dropdown
│  ├─ layout/      AppLayout, Sidebar, Topbar, PublicLayout, AuthLayout, PageHeader
│  └─ charts/      BarChart, DonutChart (SVG thuần, không thêm thư viện)
├─ constants/      Nhãn & màu trạng thái, vai trò, ma trận quyền
├─ data/           Store (localStorage), seed demo, selectors phân quyền dữ liệu
├─ screens/        Các màn hình theo module (public, auth, dashboard, requests, …)
├─ types/          Kiểu dữ liệu bám ERD
└─ utils/          Định dạng tiền, ngày, chuỗi
```

- React 19 + TypeScript + Tailwind CSS v4 + React Router 7 + lucide-react.
- **Mỗi file ≤ 500 dòng.**
- Chế độ demo dùng dữ liệu mẫu lưu trong trình duyệt; lớp `data/` tách riêng để thay bằng API của Auth / User / Event Service.
