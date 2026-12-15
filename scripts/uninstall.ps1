$ErrorActionPreference = 'Stop'

$regPath = "HKCU:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
if (Test-Path $regPath) {
    Remove-ItemProperty -Path $regPath -Name "WhatsApp.Root.exe" -ErrorAction SilentlyContinue
    Write-Host "[WhatsApp Plus] Removed WebView2 policy for WhatsApp.Root.exe." -ForegroundColor Yellow
}

$runPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
if (Test-Path $runPath) {
    Remove-ItemProperty -Path $runPath -Name "WhatsAppPlus" -ErrorAction SilentlyContinue
    Write-Host "[WhatsApp Plus] Removed Windows startup entry." -ForegroundColor Yellow
}

$shortcutPath = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\WhatsApp Plus.lnk"
if (Test-Path $shortcutPath) {
    Remove-Item -Path $shortcutPath -Force -ErrorAction SilentlyContinue
    Write-Host "[WhatsApp Plus] Removed Start Menu shortcut." -ForegroundColor Yellow
}

Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='tray_windows_release.exe'" | ForEach-Object {
    if ($_.CommandLine -match "whatsapp-plus") {
        Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
    }
}

Write-Host "[WhatsApp Plus] Uninstalled. Restart WhatsApp Desktop to fully unload the mod." -ForegroundColor Green
