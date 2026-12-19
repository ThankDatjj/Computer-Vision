# start_share.ps1 — Khởi chạy toàn bộ hệ thống UniMart CV và chia sẻ ra Internet qua Cloudflare Tunnel
param(
    [switch]$NoBrowser,
    [switch]$LocalOnly,
    [switch]$SkipYolo,
    [string]$NgrokDomain
)

$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Write-Host "`n=================================================================" -ForegroundColor Cyan
Write-Host "   🚀 UNIMART COMPUTER VISION - BẬT CHIA SẺ TRANG WEB QUA MẠNG   " -ForegroundColor Yellow
Write-Host "=================================================================`n" -ForegroundColor Cyan

# 1. Kiểm tra ngrok

if (-not $LocalOnly) {
    $ngrokCmd = Get-Command ngrok -ErrorAction SilentlyContinue
    if (-not $ngrokCmd) {
        $wingetPackageRoot = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
        $ngrokExe = Get-ChildItem -LiteralPath $wingetPackageRoot -Filter 'ngrok.exe' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
        if ($ngrokExe) {
            $ngrokCmd = @{ Source = $ngrokExe }
        } else {
            Write-Host "Khong tim thay ngrok.exe. Cai dat bang: winget install --id Ngrok.Ngrok -e" -ForegroundColor Red
            Exit 1
        }
    }
    $ngrokExe = if ($ngrokCmd.Source) { $ngrokCmd.Source } else { $ngrokCmd.Path }
}

# 2. Khởi chạy Python YOLO Service (Port 8001) nếu chưa chạy
$yoloPortActive = Get-NetTCPConnection -LocalPort 8001 -State Listen -ErrorAction SilentlyContinue
if ($SkipYolo) {
    Write-Host "⚠️ Bỏ qua YOLO; chức năng phân tích ảnh sẽ không hoạt động." -ForegroundColor Yellow
} elseif (-not $yoloPortActive) {
    Write-Host "⏳ Đang khởi động dịch vụ Python YOLOv8 (Port 8001)..." -ForegroundColor Cyan
    $pythonExe = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
    $yoloScript = Join-Path $PSScriptRoot "training\yolo_service.py"
    if (Test-Path $pythonExe) {
        Start-Process -FilePath $pythonExe -ArgumentList "`"$yoloScript`"" -WorkingDirectory $PSScriptRoot -WindowStyle Minimized
        Start-Sleep -Seconds 2
        Write-Host "✅ Đã kích hoạt tiến trình YOLOv8 AI Service." -ForegroundColor Green
    } else {
        Write-Host "⚠️ Không tìm thấy .venv\Scripts\python.exe, bạn có thể chạy YOLO thủ công sau." -ForegroundColor Yellow
    }
} else {
    Write-Host "✅ Dịch vụ YOLOv8 (Port 8001) đã đang chạy sẵn sàng." -ForegroundColor Green
}

# 3. Khởi động Node.js Backend Server (Port 4000)
$nodePortActive = Get-NetTCPConnection -LocalPort 4000 -State Listen -ErrorAction SilentlyContinue
if ($nodePortActive) {
    Write-Host "🔄 Tìm thấy backend cũ (PID $($nodePortActive.OwningProcess[0])), đang khởi động lại để nạp mã mới..." -ForegroundColor Yellow
    Stop-Process -Id $nodePortActive.OwningProcess -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 1
}

Write-Host "⏳ Đang khởi động Backend Node.js (Port 4000)..." -ForegroundColor Cyan
$backendDir = Join-Path $PSScriptRoot "backend"
$nodeProcess = Start-Process -FilePath "node" -ArgumentList "server.js" -WorkingDirectory $backendDir -WindowStyle Minimized -PassThru
Start-Sleep -Seconds 2
Write-Host "✅ Backend Node.js đã sẵn sàng trên cổng 4000." -ForegroundColor Green

# 4. Khởi chạy Cloudflare Tunnel
if ($LocalOnly) {
    Write-Host "✅ Chạy local tại http://localhost:4000" -ForegroundColor Green
    if (-not $NoBrowser) { Start-Process "http://localhost:4000" }
    exit 0
}

Write-Host "🌐 Đang khởi động ngrok HTTPS tunnel..." -ForegroundColor Cyan
$ngrokArgs = @("http", "4000", "--log", "stdout")
if ($NgrokDomain) { $ngrokArgs += @("--domain", $NgrokDomain) }
$ngrokProcess = Start-Process -FilePath $ngrokExe -ArgumentList $ngrokArgs -WindowStyle Minimized -PassThru
$tunnelUrl = $null
for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 750
    try {
        $tunnels = Invoke-RestMethod -Uri 'http://127.0.0.1:4040/api/tunnels' -TimeoutSec 2
        $tunnel = $tunnels.tunnels | Where-Object { $_.proto -eq 'https' -and $_.config.addr -match ':4000$' } | Select-Object -First 1
        if ($tunnel) { $tunnelUrl = $tunnel.public_url; break }
    } catch { }
    if ($ngrokProcess.HasExited) { break }
}
if ($tunnelUrl) {
    $backendPid = (Get-NetTCPConnection -LocalPort 4000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess
    if ($backendPid) { Stop-Process -Id $backendPid -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 1 }
    $env:PUBLIC_BASE_URL = $tunnelUrl
    $nodeProcess = Start-Process -FilePath "node" -ArgumentList "server.js" -WorkingDirectory $backendDir -WindowStyle Minimized -PassThru
}

if ($tunnelUrl) {
    Write-Host "`n=================================================================" -ForegroundColor Green
    Write-Host "🎉 TRANG WEB CỦA BẠN ĐÃ ĐƯỢC KẾT NỐI RA TOÀN THẾ GIỚI! " -ForegroundColor Green
    Write-Host "=================================================================`n" -ForegroundColor Green
    Write-Host "👉 LINK CHIA SẺ CÔNG KHAI (HTTPS):" -ForegroundColor Yellow
    Write-Host "   $tunnelUrl" -ForegroundColor White -BackgroundColor DarkGreen
    Write-Host "`n👉 TRÊN MÁY TÍNH CỦA BẠN (LOCAL):" -ForegroundColor Cyan
    Write-Host "   http://localhost:4000`n" -ForegroundColor White
    Write-Host "📌 Ghi chú quan trọng:" -ForegroundColor Gray
    Write-Host "   - Bất kỳ ai ở bất kỳ đâu chỉ cần click vào link trên là truy cập được." -ForegroundColor Gray
    Write-Host "   - Link có sẵn chứng chỉ HTTPS nên Camera trên điện thoại hoạt động 100%!" -ForegroundColor Gray
        Write-Host "   - Khi muốn dừng chia sẻ, nhấn phím bất kỳ tại cửa sổ này.`n" -ForegroundColor Gray
    Write-Host "=================================================================`n" -ForegroundColor Green

    if (-not $NoBrowser) {
        try { Start-Process $tunnelUrl } catch {}
    }

    Write-Host "Nhấn phím bất kỳ hoặc 'Q' để dừng hệ thống..." -ForegroundColor Yellow
    $null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")

    Write-Host "`nĐang dọn dẹp các tiến trình..." -ForegroundColor Yellow
    if ($ngrokProcess -and -not $ngrokProcess.HasExited) { Stop-Process -Id $ngrokProcess.Id -Force -ErrorAction SilentlyContinue }
    Write-Host "✅ Đã đóng ngrok tunnel." -ForegroundColor Green
} else {
    Write-Host "❌ Không lấy được đường link từ Cloudflare trong thời gian quy định." -ForegroundColor Red
    Write-Host "Kiểm tra ngrok đã đăng nhập bằng 'ngrok config add-authtoken ...' và API ngrok tại http://127.0.0.1:4040." -ForegroundColor Yellow
    if ($ngrokProcess -and -not $ngrokProcess.HasExited) { Stop-Process -Id $ngrokProcess.Id -Force -ErrorAction SilentlyContinue }
}
