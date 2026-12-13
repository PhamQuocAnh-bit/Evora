# Khởi động Identity (8081), Event (8083), File (8084) và Notification (8085) Service (hai service sau chỉ khi đã có .env);
# -Gateway bật thêm Kong (8080).
# Identity Service thay Auth Service + User Service (kiến trúc v2.0).
# Dùng: powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1 [-Gateway] [-Test | -Demo] [-NoBuild]
#   -Test    (T-704) chạy trên DB TEST (event-user-service-test, event-service-test, event-file-service-test): sinh
#            .build\test-env\<Service>\.env (scripts/test-db.mjs prepare) và chạy service với thư mục làm việc đó.
#            Cùng cổng 8081/8083/8084 ⇒ THAY bản dev đang chạy. Trở về dev: chạy lại script KHÔNG có -Test.
#   -Demo    (T-702) chạy trên DB DEMO cho buổi bảo vệ (evora-demo-*): sinh .build\demo-env\<Service>\.env
#            (scripts/demo-db.mjs prepare). e2e TỪ CHỐI chạy ở chế độ này. Trở về dev: chạy lại script KHÔNG cờ.
#   -NoBuild bỏ bước cargo build, chỉ bật lại exe đã build (chuyển dev ⇄ test trong vài giây).
# Ghi .build\run\backend-mode.json (chế độ, DB, PID) – scripts/e2e/guard.mjs dùng để từ chối chạy e2e trên DB dev.
# Yêu cầu: đã chạy `node scripts/setup-env.mjs --pg-password ...` để có file .env (và API Gateway\kong.yml).
param([switch]$Gateway, [switch]$Test, [switch]$Demo, [switch]$NoBuild)
$ErrorActionPreference = 'Stop'
if ($Test -and $Demo) { throw 'Chọn một trong -Test hoặc -Demo' }
$root = Split-Path -Parent $PSScriptRoot

# Build hoàn toàn trên ổ D: bộ cài Rust ở D:\rust (RUSTUP_HOME/CARGO_HOME), file tạm và thư mục build cạnh mã nguồn.
# Cửa sổ PowerShell mở trước khi đổi biến môi trường chưa có các biến này nên đặt lại ở đây.
if (Test-Path 'D:\rust\cargo\bin\cargo.exe') {
  $env:RUSTUP_HOME = 'D:\rust\rustup'
  $env:CARGO_HOME = 'D:\rust\cargo'
  if ($env:Path -notlike '*D:\rust\cargo\bin*') { $env:Path = "D:\rust\cargo\bin;$env:Path" }
}
# Không gọi Docker (chủ đồ án 07/11): Evora không cần Redis – Event Service tự dùng bộ nhớ cho giữ xác minh / cập nhật
# tức thì (PostgreSQL vẫn là chốt chặn cuối). Tránh mọi thao tác Docker trên máy dùng chung (GOFA).
$build = Join-Path $root '.build'
New-Item -ItemType Directory -Force -Path (Join-Path $build 'tmp') | Out-Null
$env:TEMP = Join-Path $build 'tmp'
$env:TMP = $env:TEMP

# Identity dùng chung thư mục build với Auth cũ: cùng bộ dependency nên không phải biên dịch lại
$services = @(
  @{ Name = 'Identity Service'; Target = 'target-auth';  Exe = 'identity-service.exe'; Port = 8081 },
  # Event dùng chung thư mục build với Identity: thư viện đã biên dịch được dùng lại, khỏi build lần hai
  @{ Name = 'Event Service';    Target = 'target-auth';  Exe = 'event-service.exe';    Port = 8083 }
)
# File Service (T-300): chỉ chạy khi đã sinh File Service\.env (setup-env.mjs) – chưa có thì bỏ qua, không chặn hai service kia.
# Dùng chung thư mục build target-auth (ổ D ít chỗ). Kho mặc định là local (.build\file-storage) – KHÔNG gọi Docker;
# File Service\docker-compose.yml (MinIO) chỉ là tài liệu cho production.
if (Test-Path (Join-Path $root 'File Service\.env')) {
  $services += @{ Name = 'File Service'; Target = 'target-auth'; Exe = 'file-service.exe'; Port = 8084 }
} else {
  Write-Host '  Chưa có File Service\.env – bỏ qua File Service (chạy scripts/setup-env.mjs để bật)' -ForegroundColor Yellow
}
# Notification Service (T-310): nhận sự kiện outbox của Event (thông báo trong hệ thống + nhật ký email). Chưa có .env thì bỏ qua –
# Event vẫn chạy, sự kiện nằm chờ trong outbox_events tới khi Notification được bật.
if (Test-Path (Join-Path $root 'Notification Service\.env')) {
  $services += @{ Name = 'Notification Service'; Target = 'target-auth'; Exe = 'notification-service.exe'; Port = 8085 }
} else {
  Write-Host '  Chưa có Notification Service\.env – bỏ qua Notification Service (chạy scripts/setup-env.mjs để bật)' -ForegroundColor Yellow
}

# Giảm thời gian gián đoạn: (1) build mọi service trong khi bản cũ VẪN CHẠY, (2) build xong mới tắt bản cũ,
# chép exe mới sang .build\run và bật lại (gián đoạn vài giây). Service chạy từ bản chép trong .build\run nên
# không khóa file exe trong thư mục build – lần build sau không bị lỗi "file đang được dùng".
$runDir = Join-Path $build 'run'
New-Item -ItemType Directory -Force -Path $runDir | Out-Null
$processName = { param($svc) [IO.Path]::GetFileNameWithoutExtension($svc.Exe) }
$modeFile = Join-Path $runDir 'backend-mode.json'

# T-704: chế độ test – sinh .env test + tạo DB test nếu chưa có (không bao giờ đụng DB dev)
if ($Test) {
  Write-Host 'Chế độ TEST: chuẩn bị DB test (scripts/test-db.mjs prepare)...' -ForegroundColor Cyan
  & node (Join-Path $root 'scripts\test-db.mjs') prepare | Out-Host
  if ($LASTEXITCODE -ne 0) { throw 'Không chuẩn bị được DB test – backend đang chạy được giữ nguyên' }
}
# T-702: chế độ demo – sinh .env demo + tạo DB demo nếu chưa có (không bao giờ đụng DB dev / test)
if ($Demo) {
  Write-Host 'Chế độ DEMO: chuẩn bị DB demo (scripts/demo-db.mjs prepare)...' -ForegroundColor Cyan
  & node (Join-Path $root 'scripts\demo-db.mjs') prepare | Out-Host
  if ($LASTEXITCODE -ne 0) { throw 'Không chuẩn bị được DB demo – backend đang chạy được giữ nguyên' }
}
# Thư mục làm việc của service: dev = thư mục mã nguồn (.env dev); test = .build\test-env\<Service> (.env test)
$workDir = { param($svc) if ($Test) { Join-Path $build ("test-env\" + $svc.Name) } elseif ($Demo) { Join-Path $build ("demo-env\" + $svc.Name) } else { Join-Path $root $svc.Name } }
$dbOf = { param($svc)
  $line = Get-Content (Join-Path (& $workDir $svc) '.env') -Encoding UTF8 | Where-Object { $_ -like 'DATABASE_URL=*' } | Select-Object -First 1
  if (-not $line) { throw "Thiếu DATABASE_URL trong .env của $($svc.Name)" }
  [Uri]::UnescapeDataString(([Uri]$line.Substring(13).Trim('"')).AbsolutePath.TrimStart('/'))
}

if ($NoBuild) { Write-Host 'Bỏ qua build (-NoBuild) – dùng exe đã build' -ForegroundColor Yellow }
foreach ($svc in $services) {
  if ($NoBuild) {
    if (-not (Test-Path (Join-Path $build "$($svc.Target)\release\$($svc.Exe)"))) { throw "Chưa có bản build $($svc.Exe) – chạy lại không kèm -NoBuild" }
    continue
  }
  $dir = Join-Path $root $svc.Name
  if (-not (Test-Path (Join-Path $dir '.env'))) { throw "Thiếu $($svc.Name)\.env – chạy scripts/setup-env.mjs trước." }
  $targetDir = Join-Path $build $svc.Target
  # Bản cũ được bật thẳng từ thư mục build (cách chạy trước đây) thì đang khóa exe: chỉ trường hợp này mới phải tắt trước
  Get-Process (& $processName $svc) -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($targetDir, [StringComparison]::OrdinalIgnoreCase) } | Stop-Process -Force
  Write-Host "Đang build $($svc.Name) (bản đang chạy vẫn phục vụ)..." -ForegroundColor Cyan
  Push-Location $dir
  try {
    $env:CARGO_TARGET_DIR = $targetDir
    # Bản release (tối ưu). Máy ít RAM: biên dịch 1 luồng, tắt incremental (-j2 từng làm rustc hết bộ nhớ)
    $env:CARGO_INCREMENTAL = '0'
    # PowerShell 5.1 + ErrorActionPreference=Stop coi mọi dòng cargo ghi ra stderr (kể cả "Compiling", "warning") là lỗi
    # dừng script khi đầu ra bị chuyển hướng (vd. chạy nền, ghi log) – exe mới không được chép sang .build\run (lỗi 06/11).
    # Tạm hạ về Continue, gộp stderr thành văn bản, chỉ dựa vào mã thoát của cargo.
    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
      cargo build --release --offline -j1 2>&1 | ForEach-Object { "$_" } | Out-Host
      $buildExit = $LASTEXITCODE
    } finally { $ErrorActionPreference = $previousPreference }
    if ($buildExit -ne 0) { throw "Build $($svc.Name) thất bại (mã $buildExit) – bản đang chạy được giữ nguyên" }
  } finally { Pop-Location }
}

# Xóa dấu chế độ cũ TRƯỚC khi tắt service: nếu script dừng giữa chừng, guard e2e sẽ từ chối (an toàn mặc định)
Remove-Item $modeFile -Force -ErrorAction SilentlyContinue
$mode = if ($Test) { 'test' } elseif ($Demo) { 'demo' } else { 'dev' }
$started = @()
foreach ($svc in $services) {
  $dir = & $workDir $svc
  $database = & $dbOf $svc
  $built = Join-Path (Join-Path $build $svc.Target) "release\$($svc.Exe)"
  $running = Join-Path $runDir $svc.Exe
  Get-Process (& $processName $svc) -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep -Milliseconds 500
  Copy-Item $built $running -Force
  # Log của service: .build\tmp\<tên>[-test]-run.log / .err (để tra cứu khi service tự tắt)
  $logBase = Join-Path $build ("tmp\" + (& $processName $svc) + $(if ($Test) { '-test' } elseif ($Demo) { '-demo' } else { '' }))
  # Tạo tiến trình qua WMI (Win32_Process.Create) thay Start-Process -Redirect…: Start-Process cho service con kế thừa
  # handle stdout/stderr của shell gọi script ⇒ người gọi chạy nền / chuyển hướng đầu ra bị treo tới khi service tắt (07/11).
  # cmd.exe /c chỉ để ghi log ra file; service là tiến trình con của cmd, không giữ handle nào của shell gọi.
  $hidden = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
  $cmdLine = "cmd.exe /d /c `"`"$running`" > `"$logBase-run.log`" 2> `"$logBase-run.err`"`""
  $created = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmdLine; CurrentDirectory = $dir; ProcessStartupInformation = $hidden }
  if ($created.ReturnValue -ne 0) { throw "Không bật được $($svc.Name) (Win32_Process.Create mã $($created.ReturnValue))" }
  $started += [ordered]@{ name = $svc.Name; port = $svc.Port; pid = $null; database = $database }
  Write-Host "  → $($svc.Name) [$mode, DB $database] chạy tại http://127.0.0.1:$($svc.Port) (log: $logBase-run.log)" -ForegroundColor Green
}
# PID ghi vào backend-mode.json = tiến trình đang LISTEN trên cổng (guard e2e so khớp đúng PID này)
foreach ($entry in $started) {
  for ($i = 0; $i -lt 40 -and -not $entry.pid; $i++) {
    $listen = Get-NetTCPConnection -LocalPort $entry.port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($listen) { $entry.pid = [int]$listen.OwningProcess } else { Start-Sleep -Milliseconds 500 }
  }
  if (-not $entry.pid) { Write-Host "  ✗ $($entry.name) chưa lắng nghe cổng $($entry.port) sau 20 s" -ForegroundColor Red }
}
$modeJson = [ordered]@{ mode = $mode; started_at = (Get-Date).ToString('o'); services = $started } | ConvertTo-Json -Depth 4
[IO.File]::WriteAllText($modeFile, $modeJson, (New-Object System.Text.UTF8Encoding($false)))
if ($Demo) { Write-Host "CHẾ ĐỘ DEMO – front-end/API đang dùng DB demo (evora-demo-*). Trở về dev: powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1 -NoBuild" -ForegroundColor Magenta }
if ($Test) { Write-Host "CHẾ ĐỘ TEST – front-end/API đang dùng DB test. Trở về dev: powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1 -NoBuild" -ForegroundColor Magenta }

Start-Sleep -Seconds 3
foreach ($svc in $services) {
  try {
    $health = Invoke-RestMethod "http://127.0.0.1:$($svc.Port)/health" -TimeoutSec 5
    Write-Host "✓ $($svc.Name): $($health.status)" -ForegroundColor Green
  } catch { Write-Host "✗ $($svc.Name) chưa phản hồi – xem log trong .build\tmp\*-run.log / *-run.err" -ForegroundColor Red }
}

if ($Gateway) {
  $gatewayDir = Join-Path $root 'API Gateway'
  if (-not (Test-Path (Join-Path $gatewayDir 'kong.yml'))) { throw "Thiếu API Gateway\kong.yml – chạy scripts/setup-env.mjs trước." }
  docker compose -f (Join-Path $gatewayDir 'docker-compose.yml') up -d | Out-Host
  if ($LASTEXITCODE -ne 0) { throw 'Không khởi động được Kong – kiểm tra Docker Desktop đang chạy' }
  Start-Sleep -Seconds 5
  try {
    Invoke-RestMethod 'http://127.0.0.1:8100/status' -TimeoutSec 5 | Out-Null
    Write-Host '✓ API Gateway (Kong): http://127.0.0.1:8080 – metrics tại http://127.0.0.1:8100/metrics' -ForegroundColor Green
  } catch { Write-Host '✗ Kong chưa phản hồi – xem: docker compose -f "API Gateway\docker-compose.yml" logs kong' -ForegroundColor Red }
}
