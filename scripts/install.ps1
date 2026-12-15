$ErrorActionPreference = 'Stop'
$rootDir = Split-Path -Parent $PSScriptRoot
Set-Location $rootDir

Write-Host "[WhatsApp Plus] Building project..." -ForegroundColor Cyan
npm run build

$regPath = "HKCU:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
try {
    if (!(Test-Path $regPath)) {
        New-Item -Path $regPath -Force -ErrorAction Stop | Out-Null
    }
    New-ItemProperty -Path $regPath -Name "WhatsApp.Root.exe" -Value "--remote-debugging-port=19222" -PropertyType String -Force -ErrorAction Stop | Out-Null
    Write-Host "[WhatsApp Plus] WebView2 AdditionalBrowserArguments policy set for WhatsApp.Root.exe." -ForegroundColor Green
} catch {
    Write-Host "[WhatsApp Plus] HKCU\Software\Policies is read-only without admin; Tray service will auto-attach WhatsApp.Root.exe directly." -ForegroundColor Yellow
}

$runPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$vbsPath = Join-Path $PSScriptRoot "launch-hidden.vbs"
New-ItemProperty -Path $runPath -Name "WhatsAppPlus" -Value "wscript.exe `"$vbsPath`"" -PropertyType String -Force | Out-Null
Write-Host "[WhatsApp Plus] Windows startup entry configured." -ForegroundColor Green

$startMenuDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"
$shortcutPath = Join-Path $startMenuDir "WhatsApp Plus.lnk"
$launchAllVbs = Join-Path $PSScriptRoot "launch-all.vbs"
$iconPath = Join-Path $rootDir "assets\icon.ico"
$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($shortcutPath)
$sc.TargetPath = "$env:SystemRoot\System32\wscript.exe"
$sc.Arguments = "`"$launchAllVbs`""
$sc.WorkingDirectory = $rootDir
$sc.Description = "Launch WhatsApp Desktop with WhatsApp Plus voice transcription"
if (Test-Path $iconPath) { $sc.IconLocation = $iconPath }
$sc.Save()
Write-Host "[WhatsApp Plus] Start Menu shortcut created at $shortcutPath." -ForegroundColor Green

# Stop any previous WhatsApp Plus tray instance
Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='tray_windows_release.exe'" | ForEach-Object {
    if ($_.CommandLine -match "whatsapp-plus") {
        Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
    }
}

Write-Host "[WhatsApp Plus] Starting tray service in background (auto-attaches to WhatsApp Desktop)..." -ForegroundColor Cyan
Start-Process "wscript.exe" "`"$vbsPath`""
Write-Host "[WhatsApp Plus] Installed and running in system tray!" -ForegroundColor Green
