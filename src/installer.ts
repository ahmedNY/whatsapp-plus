import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { PROJECT_ROOT } from './config.js';

const execFileAsync = promisify(execFile);

const WEBVIEW2_POLICY_KEY =
  'HKCU\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments';
const WHATSAPP_EXE_NAME = 'WhatsApp.Root.exe';
const WHATSAPP_APP_AUMID = '5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App';
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const RUN_VALUE_NAME = 'WhatsAppPlus';

export async function getWebView2PolicyValue(): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(
      'reg.exe',
      ['query', WEBVIEW2_POLICY_KEY, '/v', WHATSAPP_EXE_NAME],
      { windowsHide: true }
    );
    const match = stdout.match(/REG_SZ\s+(.+)/i);
    return match ? match[1].trim() : null;
  } catch {
    return null;
  }
}

export async function ensureWebView2Policy(cdpPort: number): Promise<boolean> {
  const desired = `--remote-debugging-port=${cdpPort}`;
  const current = await getWebView2PolicyValue();
  if (current === desired) return false;

  try {
    await execFileAsync(
      'reg.exe',
      ['add', WEBVIEW2_POLICY_KEY, '/v', WHATSAPP_EXE_NAME, '/t', 'REG_SZ', '/d', desired, '/f'],
      { windowsHide: true }
    );
    return true;
  } catch {
    // Standard non-admin users may not have write access to HKCU\Software\Policies;
    // process-scoped WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS handles relaunch without admin.
    return false;
  }
}

export async function removeWebView2Policy(): Promise<void> {
  try {
    await execFileAsync(
      'reg.exe',
      ['delete', WEBVIEW2_POLICY_KEY, '/v', WHATSAPP_EXE_NAME, '/f'],
      { windowsHide: true }
    );
  } catch {
    // Already absent or not writable
  }
}

export async function setAutoStart(enabled: boolean): Promise<void> {
  if (enabled) {
    const vbsPath = path.join(PROJECT_ROOT, 'scripts', 'launch-hidden.vbs');
    const cmd = `wscript.exe "${vbsPath}"`;
    await execFileAsync(
      'reg.exe',
      ['add', RUN_KEY, '/v', RUN_VALUE_NAME, '/t', 'REG_SZ', '/d', cmd, '/f'],
      { windowsHide: true }
    );
  } else {
    try {
      await execFileAsync('reg.exe', ['delete', RUN_KEY, '/v', RUN_VALUE_NAME, '/f'], {
        windowsHide: true,
      });
    } catch {
      // Already absent
    }
  }
}

export async function getWhatsAppExePath(): Promise<string | null> {
  const ps = `(Get-AppxPackage "5319275A.WhatsAppDesktop" | Select-Object -First 1).InstallLocation`;
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', ps],
    { windowsHide: true, timeout: 6000 }
  );
  const installLoc = stdout.trim();
  if (!installLoc) return null;
  const exe = path.join(installLoc, WHATSAPP_EXE_NAME);
  return fs.existsSync(exe) ? exe : null;
}

export async function getWhatsAppCdpStatus(
  cdpPort: number
): Promise<{ runningPid: number | null; hasDebugFlag: boolean }> {
  const ps = `
$wa = Get-Process -Name "WhatsApp.Root" -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $wa) {
  $wa = Get-Process -Name "WhatsApp.Root" -ErrorAction SilentlyContinue | Select-Object -First 1
}
if (-not $wa) { Write-Output "NONE"; exit 0 }
$wv = Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -match "WhatsApp\.Root\.exe" -and $_.CommandLine -match "--remote-debugging-port=${cdpPort}" } | Select-Object -First 1
$has = if ($wv) { "1" } else { "0" }
Write-Output "$($wa.Id)|$has"
`.trim();

  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', ps],
    { windowsHide: true, timeout: 6000 }
  );
  const trimmed = stdout.trim();
  if (!trimmed || trimmed === 'NONE') {
    return { runningPid: null, hasDebugFlag: false };
  }
  const [pidStr, hasStr] = trimmed.split('|');
  const pid = Number(pidStr);
  return {
    runningPid: Number.isFinite(pid) ? pid : null,
    hasDebugFlag: hasStr === '1',
  };
}

export async function restartWhatsAppDesktop(cdpPort = 19222): Promise<void> {
  const psStop = `Get-Process -Name "WhatsApp.Root" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue`;
  await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', psStop],
    { windowsHide: true, timeout: 8000 }
  ).catch(() => undefined);

  await new Promise((r) => setTimeout(r, 900));

  const exe = await getWhatsAppExePath();
  if (exe) {
    const child = spawn(exe, [], {
      detached: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${cdpPort}`,
      },
    });
    child.unref();
    return;
  }

  await execFileAsync('explorer.exe', [`shell:AppsFolder\\${WHATSAPP_APP_AUMID}`], {
    windowsHide: true,
  });
}

export async function openFolderInExplorer(dirPath: string): Promise<void> {
  await execFileAsync('explorer.exe', [dirPath], { windowsHide: true }).catch(() => undefined);
}

export async function openFileInNotepad(filePath: string): Promise<void> {
  const child = spawn('notepad.exe', [filePath], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
}
