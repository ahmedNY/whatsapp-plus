$ErrorActionPreference = 'SilentlyContinue'
$rootDir = Split-Path -Parent $PSScriptRoot

# 1. Start WhatsApp Plus tray service if not already running
$trayRunning = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object {
    ($_.CommandLine -match "whatsapp-plus\.cjs") -or
    ($_.CommandLine -match "whatsapp-plus" -and $_.CommandLine -match "index\.js")
}
if (-not $trayRunning) {
    $vbsTray = Join-Path $PSScriptRoot "launch-hidden.vbs"
    Start-Process "wscript.exe" "`"$vbsTray`""
}

# 2. Launch WhatsApp Desktop with CDP port 19222 if not already running with the flag
$cdpPort = 19222
$settingsPath = Join-Path $env:LOCALAPPDATA "WhatsAppPlus\settings.json"
if (Test-Path $settingsPath) {
    $cfg = (Get-Content $settingsPath -Raw).TrimStart([char]0xFEFF) | ConvertFrom-Json
    if ($cfg.cdpPort) { $cdpPort = [int]$cfg.cdpPort }
}

$wvHooked = Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object {
    $_.CommandLine -match "WhatsApp\.Root\.exe" -and $_.CommandLine -match "--remote-debugging-port=$cdpPort"
}

if ($wvHooked) {
    Start-Process "explorer.exe" "shell:AppsFolder\5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App"
} else {
    Get-Process -Name "WhatsApp.Root" | Stop-Process -Force
    Start-Sleep -Milliseconds 700
    $installLoc = (Get-AppxPackage "5319275A.WhatsAppDesktop" | Select-Object -First 1).InstallLocation
    $exe = if ($installLoc) { Join-Path $installLoc "WhatsApp.Root.exe" } else { $null }
    if ($exe -and (Test-Path $exe)) {
        $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=$cdpPort"
        Start-Process -FilePath $exe
        Remove-Item Env:\WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
    } else {
        Start-Process "explorer.exe" "shell:AppsFolder\5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App"
    }
}
