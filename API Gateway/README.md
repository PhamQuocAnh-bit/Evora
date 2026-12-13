# API Gateway (Kong, chế độ DB-less)

Cửa vào duy nhất của front-end. Kong định tuyến tới các service, kiểm tra chữ ký JWT, giới hạn tần suất theo IP,
xử lý CORS, gắn `X-Request-Id` và xuất metrics cho Prometheus. Không có database: toàn bộ cấu hình nằm trong `kong.yml`.

| Cổng | Dùng cho |
|---|---|
| `127.0.0.1:8080` | Proxy – front-end gọi vào đây |
| `127.0.0.1:8100` | Status: `/status` (sức khỏe), `/metrics` (Prometheus) |

Admin API tắt; muốn đổi cấu hình thì sửa `kong.template.yml`, chạy lại `setup-env.mjs` và khởi động lại Kong.

## Định tuyến

| Đường dẫn | Chuyển tới | Kiểm tra JWT |
|---|---|---|
| `/api/auth/*` | Identity Service `:8081` | Không (đăng ký, đăng nhập, làm mới token) |
| `/api/users/*` | Identity Service `:8081` (API người dùng, chức danh, quyền) | Có |
| `/api/events/*` | Event Service `:8083` | Có |
| `POST /api/events/requests` | Event Service `/requests` | Không – khách chưa đăng nhập vẫn gửi yêu cầu (UC-01) |
| `/api/auth/auth/introspect`, `/api/auth/internal/*`, `/api/users/internal/*`, `/api/events/internal/*` | – | Chặn, trả 404: chỉ dùng giữa các service |

Gateway chỉ chặn sớm token sai chữ ký hoặc hết hạn. Các service **vẫn tự kiểm tra** token, `aud`, `typ`, vai trò
và quyền sở hữu dữ liệu – không service nào tin mù quáng vào Gateway.

## Chạy

```powershell
node scripts/setup-env.mjs --pg-password <mật khẩu> --gateway   # sinh kong.yml + bật chế độ gateway cho front-end
powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1 -Gateway
cd Front-end; npm run dev                                        # /api → http://127.0.0.1:8080
```

Bỏ `--gateway` thì front-end quay về gọi thẳng từng service qua proxy của Vite.
Yêu cầu Docker Desktop đang chạy; Kong gọi các service trên máy qua `host.docker.internal`.

## Ghi chú bảo mật

- `kong.yml` chứa secret ký token (HS256 dùng chung giữa Identity Service, Event Service và Gateway) nên không commit.
  Hướng nâng cấp production: Identity ký bất đối xứng (ES256), Gateway và service chỉ cần khóa công khai.
- Giới hạn tần suất của Kong tính theo IP kết nối thật. Service bật `TRUST_PROXY_HEADERS` và lấy địa chỉ **cuối cùng**
  trong `X-Forwarded-For` (do proxy gắn), nên client không né được giới hạn đăng nhập bằng cách tự gửi header này.
- `rate-limiting` dùng `policy: local` – đúng khi chạy một instance Kong; nhiều instance thì chuyển sang `redis`.
