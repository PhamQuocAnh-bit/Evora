# Evora – Front-end

Giao diện web app **quản lý quy trình tổ chức sự kiện** (đồ án tốt nghiệp PTIT) của thương hiệu **Evora – Trọn vẹn từng khoảnh khắc**.
React 19 + TypeScript + Tailwind CSS v4 + React Router 7 + lucide-react. Thiết kế & nhận diện thương hiệu: [DESIGN.md](./DESIGN.md).

## Chạy trên máy

Yêu cầu Node.js 20.19+ và **ổ C còn trống vài GB** (npm, Vite, Chrome cần ghi file tạm).

```powershell
cd D:\PTIT\DoAnTotNghiep\Code\Front-end
npm install
npm run dev
```

Trình duyệt tự mở `http://localhost:5173`. **Giữ terminal mở** trong khi dùng. Không mở trực tiếp `index.html` / thư mục `dist`.

Nếu ổ C đầy, chuyển cache và file tạm sang ổ D trước khi chạy:

```powershell
$env:npm_config_cache = 'D:\PTIT\DoAnTotNghiep\Code\Front-end\.npm-cache'
$env:TEMP = 'D:\PTIT\DoAnTotNghiep\Code\Front-end\.tmp'; $env:TMP = $env:TEMP
npm run dev
```

## Hai cổng đăng nhập

| Cổng | Đường dẫn | Dành cho |
|---|---|---|
| Cổng khách hàng | `/dang-nhap` → `/khach-hang` | Khách hàng: email/mật khẩu hoặc **Google** |
| Cổng nhân viên | `/noi-bo/dang-nhap` → `/app` | Admin, Sales/CSKH, Quản lý, Quản lý sự kiện, Nhân viên |

Mỗi cổng từ chối tài khoản của cổng kia. Ứng dụng chạy chế độ **demo** với dữ liệu mẫu trong trình duyệt – mật khẩu bất kỳ ≥ 6 ký tự.

- Khách hàng mẫu: `yen.ly@techvina.vn`
- Nhân viên mẫu: `admin@evora.vn`, `ha.tran@evora.vn` (CSKH), `bao.pham@evora.vn` (Quản lý), `huong.do@evora.vn` (QL sự kiện), `mai.bui@evora.vn` (Nhân viên). Khi chạy `npm run dev`, cổng nhân viên có nút chọn nhanh.
- OTP quên mật khẩu (demo): `123456`. Tìm kiếm nhanh trong hệ thống nội bộ: `Ctrl + K`.

### Bật đăng nhập Google thật

1. Google Cloud Console → *APIs & Services* → *Credentials* → tạo **OAuth client ID** loại *Web application*.
2. Thêm `http://localhost:5173` vào *Authorized JavaScript origins*.
3. Sao chép `.env.example` thành `.env.local`, điền `VITE_GOOGLE_CLIENT_ID=...`, chạy lại `npm run dev`.

Chưa cấu hình thì nút Google hiển thị hướng dẫn và cho dùng thử bằng tài khoản mẫu. Ở chế độ API, front-end gửi access token Google lên Identity Service (`POST /auth/google`) để máy chủ tự xác minh với Google.

## Phạm vi chức năng

| Vai trò | Màn hình chính |
|---|---|
| Khách hàng (cổng riêng) | Tổng quan có đếm ngược sự kiện, theo dõi tiến độ từng hạng mục & góp ý, hành trình sự kiện, lịch thanh toán, yêu cầu, phản hồi báo giá |
| Sales / CSKH | Tiếp nhận yêu cầu, hồ sơ khách hàng, nhật ký tư vấn, chuyển Quản lý |
| Quản lý | Đánh giá yêu cầu, lập/gửi báo giá nhiều phiên bản, tạo sự kiện, duyệt kế hoạch, đổi trạng thái, báo cáo |
| Quản lý sự kiện | Kế hoạch 3 giai đoạn, phân công, xác nhận hoàn thành, chi phí, thanh toán, vấn đề, tổng kết |
| Nhân viên | Kanban công việc, tiến độ, minh chứng, chi phí thực tế, báo vấn đề |
| Admin | Tài khoản, vai trò & ma trận quyền, lịch sử thao tác, báo cáo |

## Cấu trúc thư mục

```
src/
├─ app/            router (lazy-load), guard 2 cổng & theo vai trò, menu
├─ components/     ui/ · layout/ (AppLayout nội bộ, PortalLayout khách hàng, Logo) · portal/ (Countdown, ProgressRing, Google) · charts/
├─ constants/      brand.ts (tên thương hiệu), trạng thái, vai trò
├─ data/           store (localStorage), seed demo, selectors phân quyền dữ liệu
├─ screens/        public · auth · portal (khách hàng) · dashboard · requests · quotations · events · tasks · admin …
├─ types/          kiểu dữ liệu bám ERD
└─ utils/          định dạng, đăng nhập Google
```

Mỗi file mã nguồn ≤ 500 dòng. Đổi tên thương hiệu tại `src/constants/brand.ts`.

## Kiểm tra

```powershell
npm run typecheck
npm run build
```

## Ghi chú

- Lớp `src/data/` là nơi duy nhất đọc/ghi dữ liệu. Chế độ demo dùng `commit(...)` trên dữ liệu seed; chế độ API (`VITE_DATA_MODE=api`) gọi Identity Service (8081 – đăng nhập, người dùng, chức danh) và Event Service (8083) qua `src/data/api/`; proxy cấu hình trong `vite.config.ts`.
- Bản giao diện cũ sao lưu tại `_backup_v0/`. Các thư mục cũ `src/lib`, `src/ui`, `src/pages`, `src/styles`, `src/styles.css` không còn dùng – có thể xóa.
