# WhatsApp Plus

Reusable, update-resilient voice note transcription mod for **WhatsApp Desktop** (Microsoft Store / Edge WebView2) using the **Vercel AI SDK** (`ai` + `@ai-sdk/google`), controlled from a Windows system tray app (`systray2`).

## Features
- **Update-resilient attachment**: Never modifies `C:\Program Files\WindowsApps\...` or WhatsApp protocol traffic. Resolves `WhatsApp.Root.exe` dynamically via `Get-AppxPackage` and attaches via Edge WebView2 CDP (`--remote-debugging-port=19222`), with optional per-app Registry Policy when installed elevated.
- **Auto-transcribe incoming voice notes**: Detects incoming voice notes (`ptt` / `audio`) in real time—even in unopened chats—using WhatsApp Web's local `lru-media-array-buffer-cache` / `MsgCollection` without sending `"read"` or `"played"` receipts.
- **In-chat transcript + manual button**: Renders the transcript directly beneath each voice note bubble and adds a **Transcribe** button on older uncached voice notes.
- **Windows Toast notifications**: Pops a Windows Toast notification with sender name + transcript when a new voice note finishes transcribing.
- **System Tray (`systray2`) controls**:
  - Live connection status (`Connected (WhatsApp Desktop)` / `Waiting for WhatsApp...`)
  - Pause / Resume transcription service
  - **Settings** submenu:
    - Auto-transcribe new voice notes
    - Summarize voice notes (shows a concise summary alongside the transcript)
    - Suppress default voice-note notifications
    - Model switch: `gemini-3.5-transcribe` (Fast & Accurate, default), `gemini-3.5-flash-lite` (Cheapest), `gemini-3.5-flash`
    - Launch at Windows Startup
  - Re-apply WebView2 Policy and Restart WhatsApp
  - Open Transcripts and Logs Folder

## Setup
1. Put your Gemini API key in `%LocalAppData%\WhatsAppPlus\.env` (or `.env` in the project root during development):
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   ```
   *(Or click **Configure Gemini API Key (.env)** from the system tray menu after installing.)*
2. Install dependencies, build, and register auto-start:
   ```powershell
   npm install
   npm run install-mod
   ```
3. Build a standalone distributable Windows MSI (includes bundled Node runtime, zero Node prerequisite on target PCs):
   ```powershell
   npm run build:msi
   ```
   Output: `release/WhatsAppPlus-1.0.0-arm64.msi` (or pass `-- --arch=x64` with `WHATSAPP_PLUS_NODE_EXE` pointing to an x64 `node.exe`).
4. To uninstall:
   ```powershell
   npm run uninstall-mod
   ```
