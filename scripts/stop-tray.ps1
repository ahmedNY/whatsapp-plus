Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='tray_windows_release.exe'" -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.CommandLine -match "whatsapp-plus\.cjs|whatsapp-plus|tray_windows_release") {
        Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
    }
}
exit 0
