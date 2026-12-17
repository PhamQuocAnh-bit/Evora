# Đưa Evora lên evora.io.vn

Một máy chủ Ubuntu chạy 4 service, PostgreSQL và Caddy (giao diện, HTTPS, chuyển tiếp `/api`). GitHub Actions build sẵn, máy chủ chỉ tải về.

## 1. Máy chủ

- Ubuntu 24.04, kiến trúc **x86_64** (không chọn máy ARM), đĩa 30 GB.
- RAM 2 GB là thoải mái. Máy miễn phí thường chỉ 1 GB: chỉ hợp để demo, ít người dùng, và phải thêm swap:

```sh
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

- Mở cổng 22, 80, 443 (TCP) và 443 (UDP). Không mở cổng nào khác.
- Dùng địa chỉ IP tĩnh.

## 2. Tên miền (Tenten → quản lý DNS của evora.io.vn)

| Loại | Tên | Giá trị |
|---|---|---|
| A | `@` | IP máy chủ |
| A | `www` | IP máy chủ |

Kiểm tra: `nslookup evora.io.vn` phải ra đúng IP trước khi làm bước 4.

## 3. Build (trên GitHub)

1. Gộp code vào `main`, tab **Actions** → **images** chạy xong và có dấu xanh.
2. Trang cá nhân GitHub → **Packages** → từng gói `evora-*` → **Package settings** → **Change visibility** → Public, để máy chủ tải được mà không cần đăng nhập. Image không chứa khóa bí mật.
3. Muốn có nút đăng nhập Google / Facebook: thêm `GOOGLE_CLIENT_ID`, `FACEBOOK_APP_ID` ở **Settings → Secrets and variables → Actions → Variables** rồi chạy lại. Thêm `https://evora.io.vn` vào danh sách nguồn được phép trong trang cấu hình của Google / Facebook.

## 4. Cài trên máy chủ

```sh
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && exit      # đăng nhập SSH lại
git clone https://github.com/PhamQuocAnh-bit/Evora.git && cd Evora/deploy
sh init-env.sh
nano .env                                  # điền ADMIN_EMAIL, SMTP_USERNAME, SMTP_PASSWORD
docker compose pull && docker compose up -d
docker compose ps
```

Mở https://evora.io.vn. Đăng ký bằng đúng `ADMIN_EMAIL` để có tài khoản quản trị, rồi tạo tài khoản nhân viên trong phần Người dùng.

`SMTP_PASSWORD` với Gmail là "Mật khẩu ứng dụng" 16 ký tự, không phải mật khẩu Gmail. Thiếu phần này thì không gửi được mã xác minh, nên không ai đăng ký được.

## 5. Vận hành

| Việc | Lệnh (trong `Evora/deploy`) |
|---|---|
| Cập nhật bản mới | `git pull && docker compose pull && docker compose up -d` |
| Xem lỗi | `docker compose logs --tail 100 event` |
| Sao lưu | `sh backup.sh` |
| Sao lưu mỗi đêm | `crontab -e`, thêm `0 2 * * * cd ~/Evora/deploy && sh backup.sh` |
| Quay lại bản cũ | đặt `TAG=<mã commit>` trong `.env` rồi `docker compose up -d` |

Tải bản sao lưu về máy khác. Không chạy `docker compose down -v`: lệnh này xóa cả database.

## 6. Lưu tệp lên Cloudflare R2 (không bắt buộc)

Mặc định tệp nằm trên máy chủ. Muốn dùng R2: đặt `STORAGE_DRIVER=s3`, điền các dòng `S3_`, và thêm `https://evora.io.vn` vào CORS của bucket (GET, PUT, HEAD). Tệp cũ không tự chuyển sang.

## 7. Chi phí

Phần mềm, HTTPS, GitHub Actions cho kho công khai đều miễn phí. Chỉ máy chủ tính tiền: đặt cảnh báo chi phí ngay khi tạo, không tạo thêm database riêng, Load Balancer hay NAT Gateway.
