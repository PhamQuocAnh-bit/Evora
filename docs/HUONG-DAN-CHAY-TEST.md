# Hướng dẫn chạy và kiểm thử Backend + Front-end

Kiến trúc hiện tại: **Identity Service** (8081, gộp Auth + User) · **Event Service** (8083) · **Front-end** (5173).
Mọi lệnh chạy trong PowerShell, từ thư mục gốc `D:\PTIT\DoAnTotNghiep\Code`.

## 0. Chuẩn bị (làm một lần)

- PostgreSQL đang chạy ở `localhost:5432` (user `postgres`).
- Hai database: `event-user-service` (Identity) và `event-service` (Event). Bảng tự tạo khi service khởi động lần đầu.
- Máy ít RAM: đóng bớt Chrome/ứng dụng nặng trước khi build Rust (cần khoảng 2 GB trống).

Sinh file cấu hình `.env` cho các service và `Front-end/.env.local`:

```powershell
node scripts/setup-env.mjs --pg-password 123456 --identity-db event-user-service --event-db event-service
```

Chạy lại lệnh này bất cứ lúc nào cũng được: secret cũ được giữ nên không mất phiên đăng nhập.

> **Email khi dev/test: `SMTP_HOST` để trống** trong `Identity Service/.env` (hoặc comment dòng đó). Mã OTP vẫn ghi vào
> `.build/tmp/dev-otp.log` nên đăng ký và các script kiểm thử vẫn chạy, nhưng không có thư thật nào được gửi. Log khởi động
> Identity phải có dòng `SMTP_HOST not set: OTP emails are not delivered`. **Chỉ bật lại SMTP khi chủ đồ án yêu cầu demo
> gửi mail thật** (mục 6.1), demo xong tắt lại. Các script kiểm thử tự tạo tài khoản với địa chỉ `@evora.test`
> (tên miền dành riêng, không nhận được thư); tài khoản mẫu `*@evora.vn` giữ nguyên.

## 1. Test đơn vị Backend (không cần database)

Mọi thứ build trên ổ D: bộ cài Rust ở `D:\rust` (biến `RUSTUP_HOME`, `CARGO_HOME` đã đặt sẵn – mở cửa sổ PowerShell **mới**),
thư mục build ở `.build\target-*`, file tạm ở `.build\tmp`. Chế độ **release** (bản tối ưu), dùng chung với bước 2.

```powershell
$env:CARGO_INCREMENTAL = '0'; $env:TEMP = "$PWD\.build\tmp"; $env:TMP = $env:TEMP
cd "Identity Service"; $env:CARGO_TARGET_DIR = "..\.build\target-auth";  cargo test --release --offline -j1; cd ..
cd "Event Service";    $env:CARGO_TARGET_DIR = "..\.build\target-auth";  cargo test --release --offline -j1; cd ..
```

Kết quả mong đợi: Identity `≥ 72 passed`, Event `19 passed`.
Lần build release đầu tiên mất khoảng 15–25 phút (biên dịch tối ưu, 1 luồng); các lần sau chỉ build lại phần thay đổi.
Nếu gặp `memory allocation failed` hoặc `STATUS_STACK_BUFFER_OVERRUN`: máy hết RAM, đóng bớt ứng dụng rồi chạy lại.

## 2. Khởi động Backend

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1
```

Script tự tắt bản cũ, build, mở mỗi service trong một cửa sổ thu nhỏ rồi kiểm tra sức khỏe:
`✓ Identity Service: ok` và `✓ Event Service: ok`.

## 2b. DB dùng khi kiểm thử tự động (T-704 – quyết định chủ đồ án 07/11)

**Mặc định: e2e/api-test chạy thẳng trên DB dev** (`event-user-service`, `event-service`, `event-file-service`).
Dữ liệu test (email `@evora.test`) ở lại DB dev và được **dọn một lần khi dự án hoàn thành (T-707)**. Script chỉ in cảnh báo
`⚠ Kiểm thử chạy trên DB DEV…`, không chặn. Trước lần chạy e2e đầu tiên đã sao lưu: `.build\backup\*-20261107-pre-e2e.dump`
(khôi phục: `pg_restore --clean -d <tên DB> <file .dump>`).

**Tùy chọn – chế độ TEST (DB riêng, không làm bẩn DB dev):**

| DB dev | DB test (danh sách cố định) |
|---|---|
| `event-user-service` (Identity) | `event-user-service-test` |
| `event-service` (Event) | `event-service-test` |
| `event-file-service` (File) | `event-file-service-test` |

```powershell
# 1) (Tùy chọn) tạo lại DB test sạch: DROP + CREATE đúng 3 DB test ở trên, xóa kho tệp .build\file-storage-test
node scripts/test-db.mjs reset
# 2) Chuyển backend sang DB test (cùng cổng 8081/8083/8084 ⇒ THAY bản dev đang chạy; -NoBuild = khỏi build lại)
powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1 -Test -NoBuild
# 3) Chạy kiểm thử (run-all đối chiếu số bản ghi DB dev trước/sau – khác là FAIL)
node scripts/e2e/run-all.mjs
# 4) TRỞ VỀ DEV khi xong (front-end dùng DB test cho tới khi chạy lệnh này)
powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1 -NoBuild
```

Cơ chế:
- `scripts/test-db.mjs prepare` (start-backend `-Test` tự gọi) sinh `.build\test-env\<Service>\.env` từ `.env` dev, chỉ
  đổi `DATABASE_URL` sang DB test, kho tệp sang `.build\file-storage-test`, bỏ `REDIS_URL` (Event dùng bộ nhớ),
  `SMTP_HOST=` (không gửi mail thật); tạo DB test nếu chưa có. Migration nhúng trong exe nên tự chạy khi service khởi động.
  `status` in tên DB dev/test. Chỉ CREATE/DROP đúng 3 tên trong bảng trên.
- `start-backend.ps1` luôn ghi `.build\run\backend-mode.json` (chế độ, tên DB, PID từng service). `scripts/e2e/guard.mjs`
  coi là chế độ test khi chế độ = `test`, tên DB đúng bảng trên **và** PID đang lắng nghe từng cổng khớp file; ngược lại là dev.
- Script e2e đọc `.env` theo chế độ đó (`serviceEnvFile()`; `lib-db.mjs` → `DBS`); `DEV_DBS` luôn là DB dev.
- DB test mới tạo chưa có dữ liệu nền: `directory` (cần > 100 khách), `staffing`, `files` có thể FAIL do thiếu dữ liệu /
  429 trên DB test trống (lần chạy 07/11: 4 bộ đầu đạt, 4 bộ sau lỗi vì lý do này – chưa xử lý vì chế độ test chỉ là tùy chọn).
- Báo người đang kiểm thử thủ công **trước** khi chuyển chế độ.

## 3. Test tích hợp Backend (cần bước 2)

```powershell
node scripts/api-test.mjs
```

- 49 ca kiểm thử: bảo mật Identity (khóa tài khoản, xoay refresh token, quên mật khẩu OTP, vai trò trong token…),
  phân quyền API, và trọn luồng nghiệp vụ UC-01 → UC-18 (yêu cầu → báo giá → sự kiện → hoàn tất).
- Tự tạo tài khoản mẫu (admin, manager, cskh, event_manager, event_staff, customer); mật khẩu chung nằm ở
  `Front-end/.env.local` → `VITE_DEV_SEED_PASSWORD`.
- Kết quả in ra màn hình và ghi vào `TEST-REPORT.md`. Mong đợi: `Kết quả: 49/49 đạt`.
- **Chờ ít nhất 1 phút giữa hai lần chạy**: ca cuối cố tình vượt giới hạn đăng nhập nên IP bị chặn 1 phút.

Chỉ tạo tài khoản mẫu (không chạy test): `node scripts/seed-dev.mjs`.

## 3b. Chạy toàn bộ e2e một lượt (khuyến nghị khi nghiệm thu)

```powershell
node scripts/e2e/run-all.mjs
```

Chạy trên DB dev (mặc định) hoặc DB test (mục 2b). Luôn chạy `seed-dev` trước; in số bản ghi DB dev trước/sau (chế độ test: khác là FAIL).
Có thêm bộ `files` (30 ca, T-300, tự dọn) khi File Service 8084 đang chạy.
Chạy lần lượt rồi in bảng tổng kết; **exit code ≠ 0 nếu có bộ nào FAIL**. Thứ tự và số ca mong đợi hiện tại:

| Bộ | Lệnh | Số ca mong đợi | Nội dung |
|---|---|---|---|
| phase1 | `scripts/e2e/phase1.mjs` | **36/36** | GĐ1 UC-01..04 + thông báo |
| phase2 | `scripts/e2e/phase2.mjs` | **50/50** | GĐ2 UC-05..07 + T-004 (báo giá hết hiệu lực) |
| phase3 | `scripts/e2e/phase3.mjs` | **45/45** | GĐ3 UC-08 lập kế hoạch + UC-09 xác nhận kế hoạch |
| directory | `scripts/e2e/directory.mjs` | **16/16** | T-005 danh bạ nhân sự lọc ở SQL (`?role=`, `?q=`, internal) |
| api-test | `scripts/api-test.mjs` | **49/49** | Tích hợp Identity + Event, UC-01 → UC-18 |
| staffing | `scripts/e2e/staffing.mjs` | **32/32** | GĐ3 UC-10 phân công (T-303) |
| related | `scripts/e2e/related.mjs` | **41/41** | T-705 dữ liệu gom `/requests/related`, `/events/related` giữ phạm vi quyền |
| files | `scripts/e2e/files.mjs` | **30/30** | T-300 File Service (khi 8084 đang chạy) |

`run-all` **tự chờ 65 giây trước `api-test`** để tránh lỗi `429 RATE_LIMITED` (giới hạn chung **300 request/phút/IP** của Identity, và ca cuối api-test cố tình vượt giới hạn đăng nhập). Chạy riêng từng bộ vẫn được; nếu chạy nhiều bộ liên tiếp mà gặp 429 thì chờ ~1 phút rồi chạy lại — đây là rate limit, không phải lỗi sản phẩm.

**Lưu ý dữ liệu test:**
- Khi kiểm thử, **tắt SMTP** (không gửi mail thật về hộp thư chủ đồ án); OTP đăng ký ghi vào `OTP_DEV_FILE` (`.build/tmp/dev-otp.log`). Các script e2e đọc OTP từ file này.
- Mọi email test dùng domain **`@evora.test`** (không dùng Gmail/địa chỉ thật).
- `directory.mjs` chỉ tạo bù khách khi DB chưa đủ > 100 (giãn nhịp theo lô) để tránh rate limit.

## 4. Front-end

Kiểm tra kiểu và build bản production (không cần backend):

```powershell
cd Front-end
npm run typecheck
npm run build
```

Chạy giao diện (cần bước 2):

```powershell
cd Front-end
npm run dev          # mở http://localhost:5173
```

Test front-end ↔ backend: gọi đúng các API front-end dùng, đi qua proxy Vite (cần bước 2 và `npm run dev` đang chạy):

```powershell
node scripts/fe-proxy-test.mjs     # mong đợi 15/15 bước đạt
```

## 5. Kiểm thử thủ công trên giao diện

| Chức năng | Cách thử |
|---|---|
| Đăng ký (OTP email) | Trang Đăng ký → điền thông tin → **Gửi mã xác thực** → nhập mã 6 số → tài khoản được tạo và tự đăng nhập. Chưa cấu hình SMTP thì lấy mã ở file `.build/tmp/dev-otp.log` (dòng cuối có email của bạn) |
| Đăng nhập Google | Cần cấu hình `GOOGLE_CLIENT_ID` (mục 6) → trang Đăng nhập → **Tiếp tục với Google** |
| Trang chủ khi đã đăng nhập | Bấm logo hoặc mục **Trang chủ** (khách hàng); nút **Trang chủ** trên thanh trên cùng (nhân viên) |
| Tài khoản mẫu | Đăng nhập `admin@evora.vn`, `bao.pham@evora.vn` (manager)… với mật khẩu trong `VITE_DEV_SEED_PASSWORD` (chạy `seed-dev.mjs` trước) |
| Quên mật khẩu (FR-04) | Trang Quên mật khẩu → nhập email → **mã OTP hiện trong cửa sổ Identity Service** (dòng `DEV ONLY: password reset code`) → nhập mã và mật khẩu mới |
| Khóa tài khoản | Đăng nhập admin → Quản lý người dùng → khóa một tài khoản → tài khoản đó không đăng nhập/làm mới phiên được nữa |
| Luồng sự kiện | Khách gửi yêu cầu → CSKH tiếp nhận → Manager đánh giá, lập báo giá → Khách đồng ý → Manager tạo sự kiện… |

Chưa cấu hình email (mục 6) thì giao diện báo "Máy chủ chưa cấu hình gửi email" và mã nằm ở dòng cuối `.build/tmp/dev-otp.log`.

## 6. Cấu hình gửi email thật và đăng nhập Google

### 6.1 Gửi OTP qua Gmail
Chỉ làm khi cần demo mail thật – khi dev/test để `SMTP_HOST` trống (xem mục 0), tránh gửi thư thật mỗi lần chạy kiểm thử.

1. Tài khoản Gmail dùng để gửi: myaccount.google.com → *Bảo mật* → bật **Xác minh 2 bước**.
2. Mở myaccount.google.com/apppasswords → đặt tên (vd. `Evora`) → **Tạo** → chép mã 16 ký tự (*App Password*).
   Không dùng mật khẩu Gmail thường – Google từ chối.
3. Chạy (thay giá trị của bạn; các giá trị được giữ cho những lần chạy sau):
   ```powershell
   node scripts/setup-env.mjs --pg-password 123456 --identity-db event-user-service --event-db event-service `
     --smtp-host smtp.gmail.com --smtp-port 465 --smtp-username ban@gmail.com --smtp-password "xxxx xxxx xxxx xxxx"
   ```
4. Kiểm tra cấu hình mà không cần mở giao diện:
   ```powershell
   cd "Identity Service"; ..\.build\target-auth\release\identity-service.exe send-test-email ban@gmail.com; cd ..
   ```
   In `OK – đã gửi` là thành công; nếu lỗi, thông báo nói rõ lý do (sai App Password, bị chặn cổng…).
5. Khởi động lại backend (bước 2). Đăng ký / Quên mật khẩu sẽ nhận mã qua email (xem cả thư mục Spam).

### 6.2 Đăng nhập Google
1. console.cloud.google.com → chọn/tạo project (vd. `Evora`).
2. *APIs & Services* → **OAuth consent screen** → User type **External** → điền tên ứng dụng, email hỗ trợ → lưu.
   Ở mục **Test users**, thêm các Gmail sẽ dùng để thử (ứng dụng đang ở chế độ *Testing* chỉ cho các tài khoản này đăng nhập).
3. *APIs & Services* → **Credentials** → *Create credentials* → **OAuth client ID** → loại **Web application**.
   *Authorized JavaScript origins*: thêm `http://localhost:5173` và `http://127.0.0.1:5173`. Không cần *redirect URI*.
4. Chép **Client ID** (dạng `1234567890-abc...apps.googleusercontent.com`, không phải Client secret), rồi chạy:
   ```powershell
   node scripts/setup-env.mjs --pg-password 123456 --identity-db event-user-service --event-db event-service --google-client-id <client-id>
   ```
5. Khởi động lại backend (bước 2) **và** `npm run dev` (Vite chỉ đọc `VITE_GOOGLE_CLIENT_ID` khi khởi động).
6. Trang Đăng nhập hoặc Đăng ký → **Tiếp tục với Google / Đăng ký với Google** → chọn tài khoản → vào cổng khách hàng.

### 6.3 Đăng nhập / đăng ký bằng Facebook
1. developers.facebook.com → **My Apps** → **Create App** → mục đích *Authenticate and request data from users with Facebook Login*
   → loại *Consumer* (nếu được hỏi) → đặt tên (vd. `Evora`) → tạo.
2. **Use cases** → *Authentication and account creation* → **Customize** → bật quyền **email** (bên cạnh `public_profile`).
3. **App settings → Basic**: chép **App ID** và bấm *Show* để chép **App Secret**. Ô *App domains* điền `localhost`.
   Cuối trang **Add platform → Website**, *Site URL* = `http://localhost:5173/` → lưu.
4. **Facebook Login → Settings**: bật *Login with the JavaScript SDK*; *Allowed Domains for the JavaScript SDK* thêm `http://localhost:5173`.
5. Ứng dụng đang ở chế độ **Development**: chỉ tài khoản có vai trò trong app (Admin/Developer/Tester – mục **App roles**) đăng nhập được.
   Thêm tài khoản Facebook dùng để thử vào **App roles → Testers** (người đó phải chấp nhận lời mời).
6. Chạy trong cửa sổ PowerShell riêng (App Secret là bí mật – không dán vào chat):
   ```powershell
   node scripts/setup-env.mjs --pg-password 123456 --identity-db event-user-service --event-db event-service `
     --facebook-app-id <App ID> --facebook-app-secret <App Secret>
   ```
7. Khởi động lại backend (bước 2) **và** `npm run dev`. Trang Đăng nhập / Đăng ký → **Tiếp tục với Facebook / Đăng ký với Facebook**.

Tài khoản Facebook tạo bằng số điện thoại (không có email) hoặc từ chối chia sẻ email sẽ nhận thông báo
"Tài khoản không cung cấp email" – hệ thống cần email để định danh khách hàng.

Khi triển khai thật, bỏ `OTP_DEV_LOG` và `OTP_DEV_FILE` khỏi `Identity Service/.env`.

## 7. Lỗi thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| `Thiếu Identity Service\.env` | Chạy lại bước 0 |
| Build Rust báo hết bộ nhớ | Đóng bớt ứng dụng; script đã build 1 luồng |
| `api-test` báo 429 RATE_LIMITED | Chờ 1 phút rồi chạy lại |
| Front-end báo "Không kết nối được máy chủ" | Backend chưa chạy → bước 2 |
| `password authentication failed` khi khởi động service | Sai mật khẩu PostgreSQL → chạy lại bước 0 với mật khẩu đúng |
| Đăng ký báo "Không gửi được email xác thực" | Sai cấu hình SMTP (xem cửa sổ Identity Service) – kiểm tra App Password |
| "Đăng nhập Google chưa được bật trên máy chủ" | Chưa có `GOOGLE_CLIENT_ID` → mục 6 |

## 7. Không dùng Redis / Docker trên máy dev (chủ đồ án 07/11/2026)

- Evora **không cần Redis**: giữ xác minh hồ sơ + cập nhật tức thì chạy trong bộ nhớ của Event Service (PostgreSQL vẫn là
  chốt chặn cuối khi tiếp nhận) – đủ cho 1 instance khi dev/demo. `REDIS_URL` trong `Event Service/.env` để **trống**.
- `scripts\start-backend.ps1` **không gọi Docker** (đã bỏ bước bật container `evora-redis`). Không mở Docker Desktop cho Evora;
  máy dùng chung với dự án khác (GOFA) – **không** chạy bất kỳ lệnh `docker` nào (nhất là `prune`, `rm`, `compose down`).
- Ngoại lệ duy nhất: cờ `-Gateway` (Kong qua `docker compose`) – chỉ dùng khi chủ đồ án yêu cầu trình diễn Gateway.
- Cấu hình giữ xác minh: `HOLD_SECONDS`, `HOLD_MAX_EXTENSIONS` trong `Event Service/.env`.
- Production nhiều instance: đặt `REDIS_URL` tới Redis riêng (ngoài máy dev) – Event tự dùng khi có.


## Chạy dữ liệu demo cho buổi bảo vệ (T-702)
DB demo **riêng** (`evora-demo-identity`, `evora-demo-event`, `evora-demo-file`, `evora-demo-notification`) – không đụng DB dev / test. Chỉ chạy khi máy đủ RAM (đóng bớt Chrome / VS Code).
1. Bật backend chế độ demo (tự sinh `.env` demo + tạo DB demo, cùng cổng ⇒ thay bản dev):
   `powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1 -Demo` (đã build sẵn thì thêm `-NoBuild`)
2. Nạp dữ liệu: `node scripts/seed-demo.mjs` (~25–35 phút). Script in DB đang dùng, **từ chối** nếu backend không ở chế độ demo hoặc DB demo đã có dữ liệu. Nạp lại từ đầu: `node scripts/seed-demo.mjs --reset`.
3. Tài khoản (`@evora.test`): `admin`, `quanly` (Quản lý), `qlsk`, `qlsk2` (QLSK), `nhanvien`..`nhanvien4`, `ketoan`, `cskh`, `khachhang` (+ `khachhang01..16`). Mật khẩu: `DEMO_PASSWORD` trong `.build/demo-env/demo.env` (sinh tự động, không vào repo).
4. Sự kiện trình diễn: **A** "Hội nghị khách hàng Sora 2026" (đang thực hiện, đủ luồng GĐ6), **B** "Gala tri ân khách hàng Hòa Phát" (bấm Hoàn tất ở tab Tổng kết), **C** "Year End Party TechVina 2025" (đã hoàn tất), sự kiện tạm dừng / bị hủy (UC-16), hồ sơ / báo giá / kế hoạch đang chờ (GĐ1–3).
5. Trong chế độ demo **mọi e2e tự dừng** (không làm bẩn dữ liệu bảo vệ). Trạng thái DB: `node scripts/demo-db.mjs status`.
6. Về dev: `powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1 -NoBuild`.
